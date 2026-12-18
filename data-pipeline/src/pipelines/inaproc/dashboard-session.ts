// Headful-browser session for data.inaproc.id/realisasi.
//
// One Chrome instance and one page are reused for the whole queue of scopes/details. We never forge
// the dashboard's request headers: we open the Realisasi page with its own filter query parameters
// (and click its own "Berikutnya" / package links) so the page's JavaScript makes the signed
// requests, then intercept the JSON responses through raw Chrome DevTools Protocol.
import { CdpPage, launchChrome, type CdpEvent, type LaunchedChrome } from '../../lib/chrome-cdp.ts';
import {
  DASHBOARD_DETAIL_PATH,
  DASHBOARD_JADWAL_PATH,
  HARVEST_PAGE_LIMIT,
  detailRequestKind,
  detailRequestMatches,
  jadwalRequestMatches,
  parseTableResponse,
  realisasiDetailUrl,
  realisasiFilterUrl,
  realisasiListUrl,
  tableRequestMatches,
  type DetailKind,
  type TableResponse,
} from './dashboard-parse.ts';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class HarvestBlockedError extends Error {}
export class HarvestHttpError extends Error {
  status: number;
  url: string;
  constructor(status: number, url: string, message = `dashboard API answered HTTP ${status}`) {
    super(message);
    this.status = status;
    this.url = url;
  }
}
export class DetailLinkNotFoundError extends Error {}

export interface ApiResponse {
  seq: number;
  requestId: string;
  url: string;
  status: number;
  body: string | null;
  headers: Record<string, string>;
  receivedAt: number;
}

interface Waiter {
  predicate: (response: ApiResponse) => boolean;
  resolve: (response: ApiResponse) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
  sinceSeq: number;
  label: string;
  done: boolean;
}

export interface ExpectedResponse {
  promise: Promise<ApiResponse>;
  cancel: () => void;
}

export interface ListScope {
  year: number;
  institutionCode: string;
}

export interface CapturedDetail {
  kode: string;
  kind: DetailKind;
  sourceUrl: string;
  detail: unknown;
  jadwal: unknown | null;
  fetchedAt: Date;
}

export interface DashboardSessionOptions {
  /** Minimum pause after the previous dashboard API response before triggering the next action. */
  delayMs?: number;
  executable?: string;
  timeoutMs?: number;
}

/** Non-API browser requests we do not need; blocking them makes page loads lighter. */
const BLOCKED_URL_PATTERNS = [
  '*google-analytics.com*',
  '*googletagmanager.com*',
  '*cloudflareinsights.com*',
  '*cdn-cgi/rum*',
  '*doubleclick.net*',
  '*googleadservices.com*',
];

function jsonBody(response: ApiResponse): unknown {
  if (response.body === null) throw new Error(`empty body from ${response.url}`);
  try {
    return JSON.parse(response.body);
  } catch {
    throw new Error(`response from ${response.url} is not JSON: ${response.body.slice(0, 160)}`);
  }
}

export class DashboardSession {
  private readonly chrome: LaunchedChrome;
  private readonly page: CdpPage;
  private readonly timeoutMs: number;
  private delayMs: number;
  private readonly unsubscribe: (() => void)[] = [];
  private readonly requests = new Map<string, { url: string; status: number; headers: Record<string, string> }>();
  private readonly recent: ApiResponse[] = [];
  private readonly waiters = new Set<Waiter>();
  private seq = 0;
  private lastApiResponseAt = 0;
  private closed = false;

  private constructor(chrome: LaunchedChrome, page: CdpPage, opts: DashboardSessionOptions) {
    this.chrome = chrome;
    this.page = page;
    this.delayMs = opts.delayMs ?? 1000;
    this.timeoutMs = opts.timeoutMs ?? 30_000;
  }

  static async start(opts: DashboardSessionOptions = {}): Promise<DashboardSession> {
    const chrome = await launchChrome({ executable: opts.executable });
    let page: CdpPage | null = null;
    try {
      const pageCreated = await CdpPage.create(chrome.connection);
      page = pageCreated;
      await pageCreated.setBlockedUrls(BLOCKED_URL_PATTERNS);
      const session = new DashboardSession(chrome, pageCreated, opts);
      session.attachNetwork();
      return session;
    } catch (err) {
      await page?.close().catch(() => {});
      await chrome.close();
      throw err;
    }
  }

  setDelay(delayMs: number): void {
    this.delayMs = Math.max(0, delayMs);
  }

  isAlive(): boolean {
    return !this.closed && this.page.isAlive();
  }

  private attachNetwork(): void {
    this.unsubscribe.push(
      this.page.onEvent((event: CdpEvent) => {
        if (this.closed) return;
        if (event.method === 'Network.requestWillBeSent') {
          const request = event.params.request as { url?: string } | undefined;
          const url = request?.url ?? '';
          if (this.isDashboardApi(url)) {
            this.requests.set(event.params.requestId as string, { url, status: 0, headers: {} });
          }
          return;
        }
        if (event.method === 'Network.responseReceived') {
          const record = this.requests.get(event.params.requestId as string);
          const response = event.params.response as { url?: string; status?: number; headers?: Record<string, string> } | undefined;
          if (record && response) {
            record.status = Number(response.status ?? 0);
            record.headers = response.headers ?? {};
            if (response.url) record.url = response.url;
          }
          return;
        }
        if (event.method === 'Network.loadingFinished') {
          const requestId = event.params.requestId as string;
          const record = this.requests.get(requestId);
          if (!record) return;
          this.requests.delete(requestId);
          void this.captureBody(requestId, record);
          return;
        }
        if (event.method === 'Network.loadingFailed') {
          const requestId = event.params.requestId as string;
          const record = this.requests.get(requestId);
          if (record) this.requests.delete(requestId);
        }
      }),
    );
  }

  private isDashboardApi(url: string): boolean {
    return url.startsWith('https://data.inaproc.id/dashboard-api/');
  }

  private async captureBody(requestId: string, record: { url: string; status: number; headers: Record<string, string> }): Promise<void> {
    let body: string | null = null;
    try {
      const result = await this.page.send<{ body: string; base64Encoded?: boolean }>('Network.getResponseBody', { requestId }, 10_000);
      body = result.base64Encoded ? Buffer.from(result.body, 'base64').toString('utf8') : result.body;
    } catch {
      body = null;
    }
    this.emitApiResponse({ requestId, url: record.url, status: record.status, body, headers: record.headers, receivedAt: Date.now() });
  }

  private emitApiResponse(partial: Omit<ApiResponse, 'seq'>): void {
    const response: ApiResponse = { ...partial, seq: ++this.seq };
    this.lastApiResponseAt = Date.now();
    this.recent.push({ ...response, body: null });
    if (this.recent.length > 30) this.recent.shift();
    for (const waiter of [...this.waiters]) {
      if (waiter.done || response.seq <= waiter.sinceSeq) continue;
      let matches = false;
      try {
        matches = waiter.predicate(response);
      } catch {
        matches = false;
      }
      if (!matches) continue;
      waiter.done = true;
      clearTimeout(waiter.timer);
      this.waiters.delete(waiter);
      waiter.resolve(response);
    }
  }

  expectResponse(predicate: (response: ApiResponse) => boolean, label: string, timeoutMs = this.timeoutMs): ExpectedResponse {
    let waiter!: Waiter;
    const promise = new Promise<ApiResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (waiter.done) return;
        waiter.done = true;
        this.waiters.delete(waiter);
        const seen = this.recent
          .slice(-5)
          .map((r) => `${r.status} ${new URL(r.url).pathname}${new URL(r.url).search}`)
          .join(', ');
        reject(new Error(`${label}: no matching dashboard response within ${timeoutMs} ms (recent: ${seen})`));
      }, timeoutMs);
      waiter = { predicate, resolve, reject, timer, sinceSeq: this.seq, label, done: false };
      this.waiters.add(waiter);
    });
    void promise.catch(() => {});
    return {
      promise,
      cancel: () => {
        if (waiter.done) return;
        waiter.done = true;
        clearTimeout(waiter.timer);
        this.waiters.delete(waiter);
      },
    };
  }

  /** Wait until the previous dashboard response is at least `delayMs` old (polite pacing). */
  async pause(): Promise<void> {
    if (this.delayMs <= 0 || this.lastApiResponseAt === 0) return;
    const wait = this.delayMs - (Date.now() - this.lastApiResponseAt);
    if (wait > 0) await sleep(wait);
  }

  async detectBlock(): Promise<string | null> {
    try {
      const info = await this.page.evaluate<{ title: string; text: string; href: string }>(`(() => ({
        title: document.title || '',
        text: (document.body?.innerText || '').slice(0, 1500),
        href: location.href
      }))()`);
      if (/akses ditolak|just a moment|attention required|access denied|verify you are human|cf-challenge/i.test(`${info.title}\n${info.text}`)) {
        return `${info.title} (${info.href})`;
      }
    } catch {
      /* page may be navigating */
    }
    return null;
  }

  private async waitForDom(expression: string, timeoutMs = 10_000, label = 'page state'): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        if (await this.page.evaluate<boolean>(expression)) return;
      } catch {
        /* page transitioning */
      }
      await sleep(100);
    }
    throw new Error(`timed out waiting for ${label}`);
  }

  /** Give React a moment to paint the rows of the page we just received (best effort). */
  private async waitForTableRendered(expectedRows: number): Promise<void> {
    if (expectedRows <= 0) return;
    try {
      await this.waitForDom(
        `document.querySelectorAll('tbody tr').length >= ${expectedRows}`,
        3000,
        'table rows to render',
      );
    } catch {
      /* a changed layout must not make the harvest fail; the next action has its own wait */
    }
  }

  private async retryAfterMs(response: ApiResponse): Promise<number> {
    const header = Object.entries(response.headers).find(([k]) => k.toLowerCase() === 'retry-after')?.[1];
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds * 1000, 120_000);
    return Math.min(Math.max(this.delayMs * 5, 5000), 60_000);
  }

  private assertTableForScope(table: TableResponse, scope: ListScope): void {
    if (!table.filters) return;
    const tahun = Number(table.filters.tahun);
    if (Number.isInteger(tahun) && tahun !== scope.year) {
      throw new Error(`table response is for year ${tahun}, expected ${scope.year}`);
    }
    if (Array.isArray(table.filters.instansi)) {
      const codes = (table.filters.instansi as unknown[]).map(String);
      if (!codes.includes(scope.institutionCode)) {
        throw new Error(`table response is for institutions ${codes.join(',') || '(none)'}, expected ${scope.institutionCode}`);
      }
    }
  }

  /**
   * Open the Realisasi list page for one (year, institution) filter via its URL query parameters,
   * so the page's own client issues the signed table request we intercept.
   */
  async openListPage(
    scope: ListScope,
    opts: { page?: number; cursor?: string | null; timeoutMs?: number; retries?: number } = {},
  ): Promise<{ response: ApiResponse; table: TableResponse; url: string }> {
    const page = opts.page ?? 1;
    const cursor = opts.cursor ?? null;
    const url = realisasiListUrl({ year: scope.year, institutionCode: scope.institutionCode, limit: HARVEST_PAGE_LIMIT, page, cursor });
    const retries = opts.retries ?? 1;
    let lastError: Error = new Error('list page failed');
    for (let attempt = 0; attempt <= retries; attempt++) {
      const waiter = this.expectResponse(
        (r) => tableRequestMatches(r.url, { year: scope.year, institutionCode: scope.institutionCode, page, cursor }),
        `table ${scope.institutionCode} ${scope.year} page ${page}`,
        opts.timeoutMs ?? this.timeoutMs,
      );
      try {
        await this.pause();
        await this.page.navigate(url);
        const response = await waiter.promise;
        if (response.status === 429) {
          const wait = await this.retryAfterMs(response);
          await sleep(wait);
          throw new HarvestHttpError(429, response.url, `rate limited; waited ${Math.round(wait / 1000)} s`);
        }
        if (response.status !== 200) throw new HarvestHttpError(response.status, response.url);
        const table = parseTableResponse(response.body ?? '');
        this.assertTableForScope(table, scope);
        await this.waitForTableRendered(table.rows.length);
        return { response, table, url };
      } catch (err) {
        waiter.cancel();
        lastError = err instanceof Error ? err : new Error(String(err));
        const block = await this.detectBlock();
        if (block) throw new HarvestBlockedError(`data.inaproc.id rejected the browser session: ${block}`);
        if (attempt < retries) await sleep(1500);
      }
    }
    throw lastError;
  }

  /** Capture the next page by clicking the page's own "Berikutnya" button; recover via direct URL if needed. */
  async clickNextPage(
    scope: ListScope,
    expected: { page: number; cursor: string },
    fallbackUrl: string,
    opts: { timeoutMs?: number } = {},
  ): Promise<{ response: ApiResponse; table: TableResponse }> {
    const timeoutMs = opts.timeoutMs ?? this.timeoutMs;
    const predicate = (r: ApiResponse) =>
      tableRequestMatches(r.url, { year: scope.year, institutionCode: scope.institutionCode, page: expected.page, cursor: expected.cursor });
    const waiter = this.expectResponse(predicate, `table ${scope.institutionCode} ${scope.year} page ${expected.page}`, timeoutMs);
    try {
      await this.pause();
      const clicked = await this.page.evaluate<string>(`(() => {
        const buttons = [...document.querySelectorAll('button')];
        const b = buttons.find((el) => !el.disabled && (el.textContent || '').includes('Berikutnya'));
        if (!b) return '';
        b.click();
        return (b.textContent || '').trim();
      })()`);
      if (!clicked) throw new Error('the "Berikutnya" button is missing or disabled');
      const response = await waiter.promise;
      waiter.cancel();
      if (response.status === 429) {
        const wait = await this.retryAfterMs(response);
        await sleep(wait);
        throw new HarvestHttpError(429, response.url, `rate limited; waited ${Math.round(wait / 1000)} s`);
      }
      if (response.status !== 200) throw new HarvestHttpError(response.status, response.url);
      const table = parseTableResponse(response.body ?? '');
      if (table.page !== expected.page) throw new Error(`expected page ${expected.page}, got ${table.page}`);
      this.assertTableForScope(table, scope);
      await this.waitForTableRendered(table.rows.length);
      return { response, table };
    } catch (err) {
      waiter.cancel();
      if (err instanceof HarvestHttpError || err instanceof HarvestBlockedError) throw err;
      // Recover by opening the exact page URL (includes limit + cursor); one retry.
      const retryWaiter = this.expectResponse(predicate, `table ${scope.institutionCode} ${scope.year} page ${expected.page} (reload)`, timeoutMs);
      try {
        await this.pause();
        await this.page.navigate(fallbackUrl);
        const response = await retryWaiter.promise;
        retryWaiter.cancel();
        if (response.status !== 200) throw new HarvestHttpError(response.status, response.url);
        const table = parseTableResponse(response.body ?? '');
        if (table.page !== expected.page) throw new Error(`expected page ${expected.page}, got ${table.page}`);
        this.assertTableForScope(table, scope);
        await this.waitForTableRendered(table.rows.length);
        return { response, table };
      } catch (recoveryError) {
        retryWaiter.cancel();
        const block = await this.detectBlock();
        if (block) throw new HarvestBlockedError(`data.inaproc.id rejected the browser session: ${block}`);
        throw recoveryError;
      }
    }
  }

  private detailLinkExpression(kode: string): string {
    return `(() => {
      const kode = ${JSON.stringify(kode)};
      for (const a of document.querySelectorAll('tbody a.ina-table__link')) {
        try {
          const u = new URL(a.href, location.origin);
          if (u.searchParams.get('kode') === kode && u.searchParams.get('detail_sumber')) {
            a.click();
            return u.toString();
          }
        } catch {}
      }
      return null;
    })()`;
  }

  private async returnToList(): Promise<void> {
    let clicked = false;
    const clickDeadline = Date.now() + 5000;
    while (Date.now() < clickDeadline) {
      try {
        clicked = await this.page.evaluate<boolean>(`(() => {
          const b = [...document.querySelectorAll('button')].find((el) => (el.textContent || '').includes('Kembali ke daftar'));
          if (!b) return false;
          b.click();
          return true;
        })()`);
      } catch {
        clicked = false;
      }
      if (clicked) break;
      await sleep(100);
    }
    if (!clicked) throw new Error('detail view did not show the "Kembali ke daftar" button');
    await this.waitForDom(
      `(() => {
        if (new URL(location.href).searchParams.get('kode')) return false;
        const body = document.body ? document.body.innerText : '';
        return document.querySelectorAll('tbody tr').length > 0 || body.includes('Tidak ada data') || body.includes('Pilih instansi');
      })()`,
      10_000,
      'list view after closing detail',
    );
  }

  /**
   * Click the package code link of one row on the current list page, intercept its detail response
   * (and tender schedule), then return to the list. Returns null when that code is not on this page.
   */
  async captureDetailFromCurrentPage(
    scope: ListScope,
    kode: string,
    kind: DetailKind,
    opts: { timeoutMs?: number; jadwalTimeoutMs?: number } = {},
  ): Promise<CapturedDetail | null> {
    const timeoutMs = opts.timeoutMs ?? this.timeoutMs;
    const detailWaiter = this.expectResponse(
      (r) => detailRequestMatches(r.url, { kind, kode }),
      `${kind} detail ${kode}`,
      timeoutMs,
    );
    const jadwalWaiter =
      kind === 'tender'
        ? this.expectResponse(
            (r) => detailRequestKind(r.url) === 'jadwal',
            `jadwal ${kode}`,
            opts.jadwalTimeoutMs ?? Math.min(timeoutMs, 6000),
          )
        : null;
    let clicked = false;
    let clickedHref: string | null = null;
    try {
      await this.pause();
      clickedHref = await this.page.evaluate<string | null>(this.detailLinkExpression(kode));
      if (!clickedHref) return null;
      clicked = true;
      const response = await detailWaiter.promise;
      if (response.status === 429) {
        const wait = await this.retryAfterMs(response);
        await sleep(wait);
        throw new HarvestHttpError(429, response.url, `rate limited; waited ${Math.round(wait / 1000)} s`);
      }
      if (response.status !== 200) throw new HarvestHttpError(response.status, response.url);
      const raw = jsonBody(response);
      if (!raw || typeof raw !== 'object' || !('detail' in raw)) {
        throw new Error(`unexpected detail response shape for ${kode}`);
      }
      const detail = (raw as { detail: unknown }).detail;
      let jadwal: unknown | null = null;
      if (kind === 'tender' && detail && typeof detail === 'object') {
        const kodeTender = String((detail as Record<string, unknown>).kode_tender ?? kode);
        try {
          const jresp = await jadwalWaiter!.promise;
          if (jresp.status === 200 && jadwalRequestMatches(jresp.url, { kodeTender })) {
            const jraw = jsonBody(jresp) as { jadwal?: unknown } | null;
            if (jraw && Array.isArray(jraw.jadwal)) jadwal = jraw.jadwal;
          }
        } catch {
          jadwal = null;
        }
      }
      return { kode, kind, sourceUrl: clickedHref, detail, jadwal, fetchedAt: new Date() };
    } finally {
      detailWaiter.cancel();
      jadwalWaiter?.cancel();
      if (clicked) await this.returnToList().catch(() => {});
    }
  }

  /**
   * Fallback for packages whose institution code is unknown (not linkable via an institution filter):
   * open the detail page URL directly and intercept its detail response.
   */
  async captureDetailByUrl(
    kode: string,
    kind: DetailKind,
    year: number,
    opts: { timeoutMs?: number; jadwalTimeoutMs?: number } = {},
  ): Promise<CapturedDetail> {
    const timeoutMs = opts.timeoutMs ?? this.timeoutMs;
    const detailSumber = kind === 'ekatalog' ? 'E-Katalog 6.0' : 'Tender';
    const url = realisasiDetailUrl({ year, kode, detailSumber });
    const detailWaiter = this.expectResponse((r) => detailRequestMatches(r.url, { kind, kode }), `${kind} detail ${kode}`, timeoutMs);
    const jadwalWaiter =
      kind === 'tender'
        ? this.expectResponse(
            (r) => detailRequestKind(r.url) === 'jadwal',
            `jadwal ${kode}`,
            opts.jadwalTimeoutMs ?? Math.min(timeoutMs, 6000),
          )
        : null;
    try {
      await this.pause();
      await this.page.navigate(url);
      const response = await detailWaiter.promise;
      if (response.status !== 200) throw new HarvestHttpError(response.status, response.url);
      const raw = jsonBody(response);
      if (!raw || typeof raw !== 'object' || !('detail' in raw)) {
        throw new Error(`unexpected detail response shape for ${kode}`);
      }
      const detail = (raw as { detail: unknown }).detail;
      let jadwal: unknown | null = null;
      if (kind === 'tender' && detail && typeof detail === 'object') {
        const kodeTender = String((detail as Record<string, unknown>).kode_tender ?? kode);
        try {
          const jresp = await jadwalWaiter!.promise;
          if (jresp.status === 200 && jadwalRequestMatches(jresp.url, { kodeTender })) {
            const jraw = jsonBody(jresp) as { jadwal?: unknown } | null;
            if (jraw && Array.isArray(jraw.jadwal)) jadwal = jraw.jadwal;
          }
        } catch {
          jadwal = null;
        }
      }
      return { kode, kind, sourceUrl: url, detail, jadwal, fetchedAt: new Date() };
    } finally {
      detailWaiter.cancel();
      jadwalWaiter?.cancel();
    }
  }

  /** Dashboard institution list for a year and institution type (jenis 1..5), fetched via the page. */
  async fetchKlpdList(year: number, jenis: string): Promise<{ code: string; name: string }[]> {
    const url = realisasiFilterUrl({ year, jenis });
    const predicate = (r: ApiResponse) => {
      try {
        const u = new URL(r.url);
        return (
          u.pathname === '/dashboard-api/filter/klpd' &&
          u.searchParams.get('tahun') === String(year) &&
          u.searchParams.get('jenis') === jenis
        );
      } catch {
        return false;
      }
    };
    let lastError: Error = new Error('filter/klpd failed');
    for (let attempt = 0; attempt <= 1; attempt++) {
      const waiter = this.expectResponse(predicate, `institution list jenis=${jenis} ${year}`, this.timeoutMs);
      try {
        await this.pause();
        await this.page.navigate(url);
        const response = await waiter.promise;
        if (response.status !== 200) throw new HarvestHttpError(response.status, response.url);
        const raw = jsonBody(response) as { items?: unknown } | null;
        const items = Array.isArray(raw?.items) ? raw.items : [];
        const out: { code: string; name: string }[] = [];
        for (const item of items) {
          if (!item || typeof item !== 'object') continue;
          const code = String((item as Record<string, unknown>).kode ?? '').trim();
          const name = String((item as Record<string, unknown>).nama ?? '').trim();
          if (/^[A-Z]{1,3}\d{1,5}$/.test(code)) out.push({ code, name });
        }
        return out;
      } catch (err) {
        waiter.cancel();
        lastError = err instanceof Error ? err : new Error(String(err));
        const block = await this.detectBlock();
        if (block) throw new HarvestBlockedError(`data.inaproc.id rejected the browser session: ${block}`);
        if (attempt < 1) await sleep(1500);
      }
    }
    throw lastError;
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    for (const waiter of [...this.waiters]) {
      waiter.done = true;
      clearTimeout(waiter.timer);
      waiter.reject(new Error('session closed'));
    }
    this.waiters.clear();
    for (const off of this.unsubscribe) off();
    await this.page.close().catch(() => {});
    await this.chrome.close().catch(() => {});
  }
}

// Keep path constants referenced for callers that only import the error classes.
export const DASHBOARD_PATHS = { table: '/dashboard-api/realisasi/table', detail: DASHBOARD_DETAIL_PATH, jadwal: DASHBOARD_JADWAL_PATH };
