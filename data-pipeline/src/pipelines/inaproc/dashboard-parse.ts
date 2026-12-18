// Pure helpers for harvesting data.inaproc.id/realisasi through the signed dashboard HTTP API:
// URL builders, CLI argument parsing, table response validation and detail normalisation.
// No I/O here, so it can be unit-tested and reused by the harvester jobs.
export const INAPROC_ORIGIN = 'https://data.inaproc.id';
export const DASHBOARD_TABLE_PATH = '/dashboard-api/realisasi/table';
export const DASHBOARD_DETAIL_PATH = '/dashboard-api/realisasi/detail';
export const DASHBOARD_EKATALOG_DETAIL_PATH = '/dashboard-api/realisasi/detail/ekatalog';
export const DASHBOARD_JADWAL_PATH = '/dashboard-api/realisasi/detail/jadwal';

/** Rows per page understood by the dashboard; 100 is the largest option in its UI. */
export const HARVEST_PAGE_LIMIT = 100;

/** Source labels that have a useful detail response (verified 2026-12-18). */
export const EKATALOG_DETAIL_SOURCES = ['E-Katalog Versi 6.0'];
export const TENDER_DETAIL_SOURCES = ['Tender', 'Tender Versi 5', 'Tender v5', 'SPSE ICB'];
export const TENDER_DETAIL_SOURCES_SQL = TENDER_DETAIL_SOURCES.map((s) => `'${s.replace(/'/g, "''")}'`).join(', ');
export const EKATALOG_DETAIL_SOURCES_SQL = EKATALOG_DETAIL_SOURCES.map((s) => `'${s.replace(/'/g, "''")}'`).join(', ');

export type DetailKind = 'ekatalog' | 'tender';
export const DETAIL_KINDS: DetailKind[] = ['ekatalog', 'tender'];

export function detailKindForSource(sumberTransaksi: string): DetailKind | null {
  const label = sumberTransaksi.trim();
  if (EKATALOG_DETAIL_SOURCES.includes(label)) return 'ekatalog';
  if (TENDER_DETAIL_SOURCES.includes(label)) return 'tender';
  return null;
}

export function currentJakartaYear(): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jakarta', year: 'numeric' }).format(new Date()));
}

export function realisasiListUrl(opts: {
  year: number;
  institutionCode?: string | null;
  limit?: number;
  page?: number;
  cursor?: string | null;
}): string {
  const url = new URL('/realisasi', INAPROC_ORIGIN);
  url.searchParams.set('tahun', String(opts.year));
  if (opts.institutionCode) url.searchParams.set('instansi', opts.institutionCode);
  if (opts.page && opts.page > 1) {
    url.searchParams.set('page', String(opts.page));
    if (opts.cursor) url.searchParams.set('cursor', opts.cursor);
  }
  url.searchParams.set('limit', String(opts.limit ?? HARVEST_PAGE_LIMIT));
  return url.toString();
}

export function realisasiDetailUrl(opts: { year: number; kode: string; detailSumber: string }): string {
  const url = new URL('/realisasi', INAPROC_ORIGIN);
  url.searchParams.set('tahun', String(opts.year));
  url.searchParams.set('kode', opts.kode);
  url.searchParams.set('detail_sumber', opts.detailSumber);
  return url.toString();
}

export function realisasiFilterUrl(opts: { year: number; jenis: string }): string {
  const url = new URL('/realisasi', INAPROC_ORIGIN);
  url.searchParams.set('tahun', String(opts.year));
  url.searchParams.set('jenis', opts.jenis);
  return url.toString();
}

/** Does this dashboard API request URL belong to the table request we are waiting for? */
export function tableRequestMatches(
  rawUrl: string,
  expected: { year: number; institutionCode?: string | null; page?: number; cursor?: string | null },
): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.origin !== INAPROC_ORIGIN || url.pathname !== DASHBOARD_TABLE_PATH) return false;
  if (url.searchParams.get('tahun') !== String(expected.year)) return false;
  if (expected.institutionCode && url.searchParams.get('instansi') !== expected.institutionCode) return false;
  const page = Number(url.searchParams.get('page') ?? '1');
  const cursor = url.searchParams.get('cursor') ?? '';
  if (expected.page && expected.page > 1) {
    if (!Number.isInteger(page) || page !== expected.page) return false;
    if (expected.cursor !== undefined && cursor !== (expected.cursor ?? '')) return false;
  } else {
    if (page > 1 || cursor) return false;
  }
  return true;
}

export type DashboardDetailKind = DetailKind | 'jadwal';

export function detailRequestKind(rawUrl: string): DashboardDetailKind | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.origin !== INAPROC_ORIGIN) return null;
  if (url.pathname === DASHBOARD_EKATALOG_DETAIL_PATH) return 'ekatalog';
  if (url.pathname === DASHBOARD_JADWAL_PATH) return 'jadwal';
  if (url.pathname === DASHBOARD_DETAIL_PATH) return 'tender';
  return null;
}

export function detailRequestMatches(rawUrl: string, expected: { kind: DetailKind; kode: string }): boolean {
  const kind = detailRequestKind(rawUrl);
  if (kind !== expected.kind) return false;
  const url = new URL(rawUrl);
  return url.searchParams.get('kode') === expected.kode;
}

export function jadwalRequestMatches(rawUrl: string, expected: { kodeTender: string }): boolean {
  if (detailRequestKind(rawUrl) !== 'jadwal') return false;
  const url = new URL(rawUrl);
  return url.searchParams.get('kode_tender') === expected.kodeTender;
}

export interface TableResponse {
  rows: Record<string, unknown>[];
  totalRows: number;
  page: number;
  limit: number;
  hasMore: boolean;
  nextCursor: string | null;
  filters: Record<string, unknown> | null;
}

/** Validate and read a /dashboard-api/realisasi/table response body. */
export function parseTableResponse(body: string): TableResponse {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    throw new Error(`dashboard table response is not JSON: ${body.slice(0, 160)}`);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('dashboard table response is not an object');
  const j = raw as Record<string, any>;
  if (!Array.isArray(j.tableRows)) throw new Error('dashboard table response has no tableRows array');
  const totalRows = Number(j.tableTotalRows);
  if (!Number.isInteger(totalRows) || totalRows < 0) throw new Error('dashboard table response has an invalid tableTotalRows');
  for (const row of j.tableRows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('dashboard table row is not an object');
  }
  const state = (j.tableState && typeof j.tableState === 'object' ? j.tableState : {}) as Record<string, unknown>;
  const page = Number(state.page ?? 1);
  const limit = Number(state.limit ?? j.tableRows.length);
  const pag = (j.tablePagination && typeof j.tablePagination === 'object' ? j.tablePagination : {}) as Record<string, unknown>;
  const hasMore = pag.hasMore === true;
  const nextCursor = typeof pag.nextCursor === 'string' && pag.nextCursor.trim() ? pag.nextCursor.trim() : null;
  if (!Number.isInteger(page) || page < 1) throw new Error('dashboard table response has an invalid page');
  if (!Number.isInteger(limit) || limit < 1) throw new Error('dashboard table response has an invalid limit');
  if (hasMore && !nextCursor) throw new Error('dashboard table pagination says hasMore but has no nextCursor');
  return {
    rows: j.tableRows as Record<string, unknown>[],
    totalRows,
    page,
    limit,
    hasMore,
    nextCursor,
    filters: j.filters && typeof j.filters === 'object' ? (j.filters as Record<string, unknown>) : null,
  };
}

// --- CLI argument parsing ----------------------------------------------------------------

const USAGE_HARVEST =
  'Usage: run inaproc:harvest [--year=YYYY] [--all | --institution=CODE[,CODE…]] [--limit=N] [--refresh] [--delay-ms=N] [--max-pages=N] [--concurrency=N]';
const USAGE_DETAILS =
  'Usage: run inaproc:harvest-details [--year=YYYY] [--institution=CODE[,CODE…]] [--kode=KODE_PAKET[,…]] [--kind=ekatalog|tender|all] [--limit=N] [--refresh] [--delay-ms=N] [--concurrency=N]';
export const DEFAULT_DETAIL_LIMIT = 500;
export const DEFAULT_MAX_PAGES = 5000;

function parseInstitutionList(value: string): string[] {
  const out: string[] = [];
  for (const part of value.split(',')) {
    const code = part.trim().toUpperCase();
    if (!code) continue;
    if (!/^[A-Z]{1,3}\d{1,5}$/.test(code)) throw new Error(`invalid institution code "${part}"`);
    out.push(code);
  }
  return out;
}

interface RawFlags {
  values: Map<string, string[]>;
  booleans: Set<string>;
}

function parseFlags(args: string[], valueKeys: Set<string>, booleanKeys: Set<string>, usage: string): RawFlags {
  const values = new Map<string, string[]>();
  const booleans = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const word = args[i]!;
    if (!word.startsWith('--')) throw new Error(`unexpected argument "${word}"\n${usage}`);
    const eq = word.indexOf('=');
    const key = eq >= 0 ? word.slice(2, eq) : word.slice(2);
    if (booleanKeys.has(key)) {
      if (eq >= 0) throw new Error(`flag --${key} does not take a value\n${usage}`);
      booleans.add(key);
      continue;
    }
    if (!valueKeys.has(key)) throw new Error(`unknown option --${key}\n${usage}`);
    let value: string | undefined;
    if (eq >= 0) value = word.slice(eq + 1);
    else {
      value = args[++i];
      if (value === undefined || value.startsWith('--')) throw new Error(`option --${key} needs a value\n${usage}`);
    }
    if (value === '') throw new Error(`option --${key} needs a non-empty value\n${usage}`);
    const list = values.get(key) ?? [];
    list.push(value);
    values.set(key, list);
  }
  return { values, booleans };
}

function parseYear(value: string): number {
  const year = Number(value);
  if (!Number.isInteger(year) || year < 2018 || year > 2100) throw new Error(`invalid year "${value}"`);
  return year;
}

function parsePositiveInt(value: string, name: string, { allowZero = false } = {}): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < (allowZero ? 0 : 1)) throw new Error(`invalid ${name} "${value}"`);
  return n;
}

export interface HarvestArgs {
  year: number;
  institutions: string[];
  all: boolean;
  limit: number | null;
  refresh: boolean;
  delayMs: number | null;
  maxPages: number;
  concurrency: number | null;
}

export function parseHarvestArgs(args: string[]): HarvestArgs {
  const flags = parseFlags(args, new Set(['year', 'institution', 'limit', 'delay-ms', 'max-pages', 'concurrency']), new Set(['all', 'refresh']), USAGE_HARVEST);
  const year = flags.values.has('year') ? parseYear(flags.values.get('year')!.at(-1)!) : currentJakartaYear();
  const institutions = [...new Set((flags.values.get('institution') ?? []).flatMap(parseInstitutionList))];
  const all = flags.booleans.has('all');
  if (all && institutions.length > 0) throw new Error(`use either --all or --institution, not both\n${USAGE_HARVEST}`);
  if (!all && institutions.length === 0) throw new Error(`choose --all or --institution=CODE\n${USAGE_HARVEST}`);
  const limit = flags.values.has('limit') ? parsePositiveInt(flags.values.get('limit')!.at(-1)!, 'limit') : null;
  const delayMs = flags.values.has('delay-ms') ? parsePositiveInt(flags.values.get('delay-ms')!.at(-1)!, 'delay-ms', { allowZero: true }) : null;
  const maxPages = flags.values.has('max-pages') ? parsePositiveInt(flags.values.get('max-pages')!.at(-1)!, 'max-pages') : DEFAULT_MAX_PAGES;
  const concurrency = flags.values.has('concurrency') ? parsePositiveInt(flags.values.get('concurrency')!.at(-1)!, 'concurrency') : null;
  return { year, institutions, all, limit, refresh: flags.booleans.has('refresh'), delayMs, maxPages, concurrency };
}

export interface DetailHarvestArgs {
  year: number | null;
  institutions: string[];
  /** Only these packages; they are opened directly by detail URL instead of via the list page. */
  kodes: string[];
  kinds: DetailKind[];
  limit: number;
  refresh: boolean;
  delayMs: number | null;
  concurrency: number | null;
}

export function parseDetailHarvestArgs(args: string[]): DetailHarvestArgs {
  const flags = parseFlags(args, new Set(['year', 'institution', 'kode', 'kind', 'limit', 'delay-ms', 'concurrency']), new Set(['refresh']), USAGE_DETAILS);
  const year = flags.values.has('year') ? parseYear(flags.values.get('year')!.at(-1)!) : null;
  const institutions = [...new Set((flags.values.get('institution') ?? []).flatMap(parseInstitutionList))];
  let kinds: DetailKind[] = [...DETAIL_KINDS];
  if (flags.values.has('kind')) {
    const raw = flags.values.get('kind')!.at(-1)!.trim().toLowerCase();
    if (raw === 'all') kinds = [...DETAIL_KINDS];
    else if (raw === 'ekatalog' || raw === 'tender') kinds = [raw];
    else throw new Error(`invalid kind "${raw}"\n${USAGE_DETAILS}`);
  }
  const limit = flags.values.has('limit')
    ? parsePositiveInt(flags.values.get('limit')!.at(-1)!, 'limit', { allowZero: true })
    : DEFAULT_DETAIL_LIMIT;
  const delayMs = flags.values.has('delay-ms')
    ? parsePositiveInt(flags.values.get('delay-ms')!.at(-1)!, 'delay-ms', { allowZero: true })
    : null;
  const concurrency = flags.values.has('concurrency') ? parsePositiveInt(flags.values.get('concurrency')!.at(-1)!, 'concurrency') : null;
  const kodes = [
    ...new Set(
      (flags.values.get('kode') ?? []).flatMap((v) =>
        v
          .split(',')
          .map((k) => k.trim())
          .filter(Boolean),
      ),
    ),
  ];
  for (const kode of kodes) {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(kode)) throw new Error(`invalid kode_paket "${kode}"\n${USAGE_DETAILS}`);
  }
  return { year, institutions, kodes, kinds, limit, refresh: flags.booleans.has('refresh'), delayMs, concurrency };
}

// --- Detail normalisation ----------------------------------------------------------------

export function textOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    const s = value.trim();
    return s === '' || s === '-' ? null : s;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return null;
}

/** Decimal text for a numeric JSON value; null for empty or "-"; throws on unexpected text. */
export function amountOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('non-finite amount');
    const s = String(value);
    return /[eE]/.test(s) ? value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 10 }) : s;
  }
  if (typeof value === 'string') {
    const s = value.trim();
    if (s === '' || s === '-') return null;
    if (!/^-?\d+(\.\d+)?$/.test(s)) throw new Error(`unexpected amount "${s}"`);
    return s;
  }
  throw new Error('unexpected amount type');
}

export interface EkatalogItemInput {
  line_no: number;
  order_id: string | null;
  kode_produk: string | null;
  nama_produk: string | null;
  kode_kategori: string | null;
  nama_kategori: string | null;
  harga_asli: string | null;
  harga_satuan: string | null;
  kuantitas: string | null;
  subtotal: string | null;
  is_inovasi: boolean | null;
  tahun_anggaran: number | null;
}

/** Validate the raw `detail` object of /dashboard-api/realisasi/detail/ekatalog and extract its barang lines. */
export function normalizeEkatalogDetail(detail: unknown): { items: EkatalogItemInput[]; pesanan: Record<string, unknown> | null } {
  if (!detail || typeof detail !== 'object' || Array.isArray(detail)) throw new Error('ekatalog detail is not an object');
  const d = detail as Record<string, unknown>;
  const pesanan = d.pesanan && typeof d.pesanan === 'object' && !Array.isArray(d.pesanan) ? (d.pesanan as Record<string, unknown>) : null;
  const barang = d.barang;
  const items: EkatalogItemInput[] = [];
  if (barang !== undefined && barang !== null) {
    if (!Array.isArray(barang)) throw new Error('ekatalog detail.barang is not an array');
    barang.forEach((raw, i) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`ekatalog detail.barang[${i}] is not an object`);
      const b = raw as Record<string, unknown>;
      const tahun = b.tahun_anggaran === null || b.tahun_anggaran === undefined ? null : Number(b.tahun_anggaran);
      items.push({
        line_no: i + 1,
        order_id: textOrNull(b.order_id),
        kode_produk: textOrNull(b.kode_produk),
        nama_produk: textOrNull(b.nama_produk),
        kode_kategori: textOrNull(b.kode_kategori),
        nama_kategori: textOrNull(b.nama_kategori),
        harga_asli: amountOrNull(b.harga_asli),
        harga_satuan: amountOrNull(b.harga_satuan),
        kuantitas: amountOrNull(b.kuantitas),
        subtotal: amountOrNull(b.subtotal),
        is_inovasi: typeof b.is_inovasi === 'boolean' ? b.is_inovasi : null,
        tahun_anggaran: Number.isInteger(tahun) ? tahun : null,
      });
    });
  }
  return { items, pesanan };
}

/** `lokasi` in E-Katalog detail is a JSON-encoded array string (or an array already). */
export function parseLokasi(lokasi: unknown): Record<string, unknown>[] | null {
  let value = lokasi;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(value)) return null;
  return value.filter((v): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v));
}
