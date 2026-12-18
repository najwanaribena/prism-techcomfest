// HTTP session for data.inaproc.id/realisasi dashboard API.
//
// The dashboard's frontend JS signs each /dashboard-api request with:
//   x-request-time = Date.now().toString()
//   x-secret       = base64(reverse(x-request-time))
// (verified in the public page bundle on 2026-12-18; direct fetch with these headers returns
// HTTP 200 without any browser/cookies). We keep the calls sequential with a polite delay,
// respect 429 Retry-After, and validate every response just like before.
import {
  DASHBOARD_DETAIL_PATH,
  DASHBOARD_EKATALOG_DETAIL_PATH,
  DASHBOARD_JADWAL_PATH,
  DASHBOARD_TABLE_PATH,
  HARVEST_PAGE_LIMIT,
  INAPROC_ORIGIN,
  parseTableResponse,
  realisasiDetailUrl,
  type DetailKind,
  type TableResponse,
} from './dashboard-parse.ts';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';

export class HarvestBlockedError extends Error {}
export class HarvestHttpError extends Error {
  status: number;
  url: string;
  constructor(status: number, url: string, message = `dashboard API answered HTTP ${status}`) {
    super(message);
    this.name = 'HarvestHttpError';
    this.status = status;
    this.url = url;
  }
}

export interface HttpResult {
  url: string;
  status: number;
  headers: Record<string, string>;
  text: string;
  receivedAt: number;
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

export class RequestGate {
  private pausedUntil = 0;

  async wait(): Promise<void> {
    for (;;) {
      const wait = this.pausedUntil - Date.now();
      if (wait <= 0) return;
      await sleep(Math.min(wait, 5_000));
    }
  }

  pause(ms: number): void {
    if (ms > 0) this.pausedUntil = Math.max(this.pausedUntil, Date.now() + ms);
  }
}

export interface DashboardSessionOptions {
  /** Minimum pause after the previous dashboard API response before the next request. */
  delayMs?: number;
  timeoutMs?: number;
  retries?: number;
  /** Injectable for unit tests; defaults to global fetch. */
  fetchImpl?: typeof fetch;
  /** Shared cooldown gate so a 429 pauses every worker session. */
  gate?: RequestGate;
}

/** Headers the dashboard page's JS sends for a signed /dashboard-api request. */
export function inaprocSignedHeaders(nowMs = Date.now()): Record<string, string> {
  const requestTime = String(Math.trunc(nowMs));
  const secret = Buffer.from(requestTime.split('').reverse().join(''), 'utf8').toString('base64');
  const headers: Record<string, string> = {
    accept: 'application/json',
    'accept-language': 'en-US,en;q=0.9,id;q=0.8',
    'cache-control': 'no-cache',
    pragma: 'no-cache',
    referer: `${INAPROC_ORIGIN}/realisasi`,
    'sec-ch-ua': '"Chromium";v="158", "Not.A/Brand";v="24", "Google Chrome";v="158"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"Linux"',
    'sec-fetch-dest': 'empty',
    'sec-fetch-mode': 'cors',
    'sec-fetch-site': 'same-origin',
    'user-agent': process.env.INAPROC_USER_AGENT?.trim() || DEFAULT_USER_AGENT,
    'x-request-time': requestTime,
    'x-secret': secret,
  };
  const cookie = process.env.INAPROC_COOKIE?.trim();
  if (cookie) headers.cookie = cookie;
  return headers;
}

/** Direct API URL for a table page (same query shape the dashboard page uses). */
export function dashboardTableApiUrl(opts: {
  year: number;
  institutionCode?: string | null;
  limit?: number;
  page?: number;
  cursor?: string | null;
}): string {
  const url = new URL(DASHBOARD_TABLE_PATH, INAPROC_ORIGIN);
  url.searchParams.set('tahun', String(opts.year));
  if (opts.institutionCode) url.searchParams.set('instansi', opts.institutionCode);
  const page = opts.page ?? 1;
  if (page > 1) {
    url.searchParams.set('page', String(page));
    if (opts.cursor) url.searchParams.set('cursor', opts.cursor);
  }
  url.searchParams.set('limit', String(opts.limit ?? HARVEST_PAGE_LIMIT));
  return url.toString();
}

function parseJsonBody(result: HttpResult): unknown {
  if (!result.text.trim()) throw new Error(`empty body from ${result.url}`);
  try {
    return JSON.parse(result.text);
  } catch {
    throw new Error(`response from ${result.url} is not JSON: ${result.text.slice(0, 160)}`);
  }
}

export class DashboardSession {
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly fetchImpl: typeof fetch;
  private readonly gate: RequestGate;
  private delayMs: number;
  private lastResponseAt = 0;
  private closed = false;

  private constructor(opts: DashboardSessionOptions) {
    this.delayMs = opts.delayMs ?? 1000;
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.retries = opts.retries ?? 2;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.gate = opts.gate ?? new RequestGate();
  }

  static async start(opts: DashboardSessionOptions = {}): Promise<DashboardSession> {
    return new DashboardSession(opts);
  }

  setDelay(delayMs: number): void {
    this.delayMs = Math.max(0, delayMs);
  }

  isAlive(): boolean {
    return !this.closed;
  }

  async close(): Promise<void> {
    this.closed = true;
  }

  private async pause(): Promise<void> {
    await this.gate.wait();
    if (this.delayMs > 0 && this.lastResponseAt > 0) {
      const wait = this.delayMs - (Date.now() - this.lastResponseAt);
      if (wait > 0) await sleep(wait);
    }
    await this.gate.wait();
  }

  private retryAfterMs(header: string | null): number {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds * 1000, 120_000);
    if (header) {
      const dateMs = Date.parse(header);
      if (Number.isFinite(dateMs)) return Math.min(Math.max(dateMs - Date.now(), 0), 120_000);
    }
    return Math.min(Math.max(this.delayMs * 5, 5000), 60_000);
  }

  private async request(url: string, opts: { retries?: number } = {}): Promise<HttpResult> {
    const retries = opts.retries ?? this.retries;
    let lastError: Error = new HarvestHttpError(500, url);
    for (let attempt = 0; attempt <= retries; attempt++) {
      await this.pause();
      let res: Response;
      try {
        res = await this.fetchImpl(url, {
          method: 'GET',
          headers: inaprocSignedHeaders(),
          signal: AbortSignal.timeout(this.timeoutMs),
          redirect: 'follow',
        });
      } catch (err) {
        this.lastResponseAt = Date.now();
        lastError = new Error(
          `request failed for ${url}: ${err instanceof Error ? err.message : String(err)}`,
        );
        if (attempt < retries) {
          await sleep(Math.min(1000 * (attempt + 1), 5000));
          continue;
        }
        throw lastError;
      }

      this.lastResponseAt = Date.now();
      const text = await res.text().catch(() => '');

      if (res.status === 401 || res.status === 403) {
        throw new HarvestHttpError(
          res.status,
          url,
          `dashboard API answered HTTP ${res.status}${text ? `: ${text.slice(0, 160)}` : ''}`,
        );
      }
      if (res.status === 429) {
        const wait = this.retryAfterMs(res.headers.get('retry-after'));
        this.gate.pause(wait);
        await sleep(wait);
        this.lastResponseAt = Date.now();
        lastError = new HarvestHttpError(429, url, `rate limited; waited ${Math.round(wait / 1000)} s`);
        if (attempt < retries) continue;
        throw lastError;
      }
      if (res.status >= 500) {
        lastError = new HarvestHttpError(res.status, url);
        if (attempt < retries) {
          await sleep(Math.min(1000 * (attempt + 1), 5000));
          continue;
        }
        throw lastError;
      }
      if (res.status !== 200) throw new HarvestHttpError(res.status, url);

      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      if (
        contentType.includes('text/html') ||
        /^\s*<!doctype html|^\s*<html/i.test(text.slice(0, 200))
      ) {
        throw new HarvestBlockedError(
          `data.inaproc.id returned HTML instead of JSON (likely Cloudflare challenge, HTTP ${res.status})`,
        );
      }

      return {
        url,
        status: res.status,
        headers: Object.fromEntries(res.headers.entries()),
        text,
        receivedAt: Date.now(),
      };
    }
    throw lastError;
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
        throw new Error(
          `table response is for institutions ${codes.join(',') || '(none)'}, expected ${scope.institutionCode}`,
        );
      }
    }
  }

  async openListPage(
    scope: ListScope,
    opts: { page?: number; cursor?: string | null; retries?: number } = {},
  ): Promise<{ response: HttpResult; table: TableResponse; url: string }> {
    const page = opts.page ?? 1;
    const cursor = opts.cursor ?? null;
    const url = dashboardTableApiUrl({
      year: scope.year,
      institutionCode: scope.institutionCode,
      limit: HARVEST_PAGE_LIMIT,
      page,
      cursor,
    });
    const response = await this.request(url, { retries: opts.retries });
    const table = parseTableResponse(response.text);
    if (table.page !== page) throw new Error(`expected page ${page}, got ${table.page}`);
    this.assertTableForScope(table, scope);
    return { response, table, url };
  }

  /** Fetch the next table page directly (previously needed clicking "Berikutnya" in the browser). */
  async clickNextPage(
    scope: ListScope,
    expected: { page: number; cursor: string },
    _fallbackUrl?: string,
  ): Promise<{ response: HttpResult; table: TableResponse }> {
    const { response, table } = await this.openListPage(scope, {
      page: expected.page,
      cursor: expected.cursor,
    });
    return { response, table };
  }

  async captureDetailByUrl(
    kode: string,
    kind: DetailKind,
    year: number,
  ): Promise<CapturedDetail> {
    const detailSumber = kind === 'ekatalog' ? 'E-Katalog 6.0' : 'Tender';
    const sourceUrl = realisasiDetailUrl({ year, kode, detailSumber });
    const apiPath =
      kind === 'ekatalog'
        ? `${DASHBOARD_EKATALOG_DETAIL_PATH}?kode=${encodeURIComponent(kode)}`
        : `${DASHBOARD_DETAIL_PATH}?kode=${encodeURIComponent(kode)}`;
    const response = await this.request(`${INAPROC_ORIGIN}${apiPath}`);
    const raw = parseJsonBody(response);
    if (!raw || typeof raw !== 'object' || !('detail' in raw)) {
      throw new Error(`unexpected detail response shape for ${kode}`);
    }
    const detail = (raw as { detail: unknown }).detail;
    let jadwal: unknown | null = null;
    if (kind === 'tender' && detail && typeof detail === 'object') {
      const kodeTender = String((detail as Record<string, unknown>).kode_tender ?? kode);
      try {
        const jres = await this.request(
          `${INAPROC_ORIGIN}${DASHBOARD_JADWAL_PATH}?kode_tender=${encodeURIComponent(kodeTender)}`,
          { retries: 0 },
        );
        const jraw = parseJsonBody(jres) as { jadwal?: unknown } | null;
        if (jraw && Array.isArray(jraw.jadwal)) jadwal = jraw.jadwal;
      } catch (err) {
        if (err instanceof HarvestHttpError && (err.status === 401 || err.status === 403)) throw err;
        if (err instanceof HarvestBlockedError) throw err;
        jadwal = null;
      }
    }
    return { kode, kind, sourceUrl, detail, jadwal, fetchedAt: new Date() };
  }

  /** Dashboard institution list for a year and institution type (jenis 1..5). */
  async fetchKlpdList(year: number, jenis: string): Promise<{ code: string; name: string }[]> {
    const url = new URL('/dashboard-api/filter/klpd', INAPROC_ORIGIN);
    url.searchParams.set('tahun', String(year));
    url.searchParams.set('jenis', jenis);
    const response = await this.request(url.toString());
    const raw = parseJsonBody(response) as { items?: unknown } | null;
    const items = Array.isArray(raw?.items) ? raw.items : [];
    const out: { code: string; name: string }[] = [];
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const code = String((item as Record<string, unknown>).kode ?? '').trim();
      const name = String((item as Record<string, unknown>).nama ?? '').trim();
      if (/^[A-Z]{1,3}\d{1,5}$/.test(code)) out.push({ code, name });
    }
    return out;
  }
}

// Keep path constants referenced for callers that only import the error classes.
export const DASHBOARD_PATHS = {
  table: DASHBOARD_TABLE_PATH,
  detail: DASHBOARD_DETAIL_PATH,
  jadwal: DASHBOARD_JADWAL_PATH,
};
