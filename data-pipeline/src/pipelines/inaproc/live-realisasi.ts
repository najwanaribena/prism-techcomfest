// On-the-fly client for data.inaproc.id/realisasi dashboard API (table, summary, facets).
//
// Lets the PRISM web app browse and filter ALL INAPROC Realisasi records (default: current budget
// year) without requiring every institution's full table to be harvested first. Every upstream
// request uses the dashboard's signed headers, is cached in memory (short TTL for tables/summaries,
// longer TTL for filter lists), and de-duplicates identical in-flight requests.
import type { Sql } from '../../db/client.ts';
import { matchInstitution, normalizeName } from '../../lib/institution-names.ts';
import {
  DASHBOARD_TABLE_PATH,
  INAPROC_ORIGIN,
  currentJakartaYear,
  parseTableResponse,
  textOrNull,
} from './dashboard-parse.ts';
import { inaprocSignedHeaders } from './dashboard-session.ts';
import { inaprocDetailUrl, parseKodeRups, parseSatker } from './realisasi-parse.ts';
import {
  JENIS_INSTANSI_OPTIONS,
  jenisCodeForKind,
  normalizeInaprocSumberCodes,
  parseInstitutionCodes,
  parseJenisInstansiCodes,
  parseTahunJamakFilter,
  splitFilterList,
} from './realization-filters.ts';

const TABLE_CACHE_MS = 60_000;
const SUMMARY_CACHE_MS = 60_000;
const LAST_UPDATE_CACHE_MS = 5 * 60_000;
const DYNAMIC_FACET_CACHE_MS = 10 * 60_000;
const STATIC_FACET_CACHE_MS = 30 * 60_000;
const FETCH_TIMEOUT_MS = 15_000;
const MAX_CACHE_ENTRIES = 250;

export const LIVE_REALISASI_MIN_YEAR = 2022;

export class LiveInaprocError extends Error {
  status: 502 | 503 | 504;
  code: string;
  constructor(status: 502 | 503 | 504, code: string, message: string) {
    super(message);
    this.name = 'LiveInaprocError';
    this.status = status;
    this.code = code;
  }
}

interface CacheEntry {
  expiresAt: number;
  value: unknown;
}

const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<unknown>>();

function getCache<T>(key: string): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCache(key: string, value: unknown, ttlMs: number): void {
  if (ttlMs <= 0) return;
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

async function cachedFetchJson<T>(url: string, ttlMs: number, parse: (text: string) => T): Promise<T> {
  const hit = getCache<T>(url);
  if (hit !== null) return hit;

  const existing = inFlight.get(url);
  if (existing) return existing as Promise<T>;

  const promise = (async (): Promise<T> => {
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'GET',
        headers: inaprocSignedHeaders(),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        redirect: 'follow',
      });
    } catch (err) {
      const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      throw new LiveInaprocError(
        isTimeout ? 504 : 502,
        isTimeout ? 'upstream_timeout' : 'upstream_unreachable',
        isTimeout
          ? 'Permintaan ke data.inaproc.id melebihi batas waktu.'
          : 'Tidak dapat menghubungi data.inaproc.id saat ini.',
      );
    }

    const text = await res.text().catch(() => '');
    if (res.status === 429) {
      throw new LiveInaprocError(503, 'upstream_rate_limited', 'data.inaproc.id sedang membatasi permintaan. Coba lagi sebentar.');
    }
    if (res.status === 401 || res.status === 403) {
      throw new LiveInaprocError(502, 'upstream_blocked', `data.inaproc.id menolak permintaan (HTTP ${res.status}).`);
    }
    if (!res.ok) {
      throw new LiveInaprocError(502, 'upstream_error', `data.inaproc.id mengembalikan HTTP ${res.status}.`);
    }
    const ct = (res.headers.get('content-type') ?? '').toLowerCase();
    if (ct.includes('text/html') || /^\s*<!doctype html|^\s*<html/i.test(text.slice(0, 200))) {
      throw new LiveInaprocError(502, 'upstream_blocked', 'data.inaproc.id mengembalikan halaman HTML, bukan JSON.');
    }

    try {
      const parsed = parse(text);
      setCache(url, parsed, ttlMs);
      return parsed;
    } catch (err) {
      throw new LiveInaprocError(
        502,
        'upstream_invalid',
        `Format respons data.inaproc.id tidak dikenali: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  })().finally(() => {
    inFlight.delete(url);
  });

  inFlight.set(url, promise);
  return promise;
}

export interface LiveRealisasiFilterParams {
  year?: number;
  jenis_instansi?: string;
  institution?: string;
  satker?: string;
  sumber_transaksi?: string;
  sumber_dana?: string;
  metode_pengadaan?: string;
  status_paket?: string;
  status?: string;
  is_tahun_jamak?: string;
  q?: string;
  search_paket?: string;
  search_penyedia?: string;
  supplier?: string;
  search_kode?: string;
  kode_paket?: string;
  search_kode_rup?: string;
  kode_rup?: string;
  sort_by?: string;
  sort_dir?: 'asc' | 'desc';
  order?: 'nilai_desc' | 'nilai_asc';
  limit?: number;
  page?: number;
  cursor?: string;
}

/** Build query parameters accepted by /dashboard-api/realisasi/table and /summary. */
export function buildInaprocRealisasiParams(p: LiveRealisasiFilterParams, opts: { includePagination?: boolean } = {}): {
  year: number;
  params: URLSearchParams;
} {
  const year = p.year ?? currentJakartaYear();
  const params = new URLSearchParams();
  params.set('tahun', String(year));

  const jenis = parseJenisInstansiCodes(p.jenis_instansi);
  if (jenis.length) params.set('jenis', jenis.join(','));

  const insts = parseInstitutionCodes(p.institution);
  if (insts.length) params.set('instansi', insts.join(','));

  const satkers = splitFilterList(p.satker);
  if (satkers.length) params.set('satker', satkers.join(','));

  const sumber = normalizeInaprocSumberCodes(p.sumber_transaksi);
  if (sumber.length) params.set('sumber', sumber.join(','));

  const funds = splitFilterList(p.sumber_dana);
  if (funds.length) params.set('sumber_dana', funds.join(','));

  const methods = splitFilterList(p.metode_pengadaan);
  if (methods.length) params.set('metode_pengadaan', methods.join(','));

  const statuses = splitFilterList(p.status_paket ?? p.status);
  if (statuses.length) params.set('status_paket', statuses.join(','));

  const jamak = parseTahunJamakFilter(p.is_tahun_jamak);
  if (jamak !== null) params.set('is_tahun_jamak', jamak ? 'Ya' : 'No');

  const paket = (p.search_paket ?? p.q ?? '').trim();
  if (paket) params.set('search_paket', paket);

  const penyedia = (p.search_penyedia ?? p.supplier ?? '').trim();
  if (penyedia) params.set('search_penyedia', penyedia);

  const kode = (p.search_kode ?? p.kode_paket ?? '').trim();
  if (kode) params.set('search_kode', kode);

  const kodeRup = (p.search_kode_rup ?? p.kode_rup ?? '').trim();
  if (kodeRup) params.set('search_kode_rup', kodeRup);

  if (p.order === 'nilai_asc') {
    params.set('sort_by', 'total_nilai');
    params.set('sort_dir', 'asc');
  } else if (p.order === 'nilai_desc') {
    params.set('sort_by', 'total_nilai');
    params.set('sort_dir', 'desc');
  } else if (p.sort_by) {
    params.set('sort_by', p.sort_by);
    params.set('sort_dir', p.sort_dir === 'asc' ? 'asc' : 'desc');
  }

  if (opts.includePagination) {
    const rawLimit = p.limit ?? 20;
    const snappedLimit = rawLimit >= 100 ? 100 : rawLimit >= 50 ? 50 : 20;
    params.set('limit', String(snappedLimit));
    const page = p.page ?? 1;
    if (page > 1) {
      params.set('page', String(page));
      if (p.cursor?.trim()) params.set('cursor', p.cursor.trim());
    }
  }

  return { year, params };
}

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '' || v === '-') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseBoolYesNo(v: unknown): boolean | null {
  if (typeof v === 'boolean') return v;
  const s = textOrNull(v)?.toLowerCase();
  if (!s) return null;
  if (s === 'ya' || s === 'yes' || s === 'true') return true;
  if (s === 'no' || s === 'tidak' || s === 'false') return false;
  return null;
}

const INST_INDEX_CACHE_MS = 10 * 60_000;
let instIndexPromise: Promise<{ official: Map<string, string>; aliases: Map<string, string> }> | null = null;
let instIndexExpiresAt = 0;

async function loadInstitutionIndex(sql: Sql) {
  if (instIndexPromise && Date.now() < instIndexExpiresAt) return instIndexPromise;
  instIndexExpiresAt = Date.now() + INST_INDEX_CACHE_MS;
  instIndexPromise = (async () => {
    const [insts, aliasRows] = await Promise.all([
      sql<{ code: string; name: string }[]>`select code, name from institutions`,
      sql<{ code: string; alias: string }[]>`
        select institution_code as code, alias from institution_aliases where institution_code is not null`,
    ]);
    const official = new Map<string, string>();
    for (const r of insts) official.set(normalizeName(r.name), r.code);
    const aliases = new Map<string, string>();
    for (const r of aliasRows) aliases.set(normalizeName(r.alias), r.code);
    return { official, aliases };
  })().catch((err) => {
    instIndexPromise = null;
    instIndexExpiresAt = 0;
    throw err;
  });
  return instIndexPromise;
}

/** Deterministically resolve INAPROC institution names to K/L/PD codes using the cached index. */
async function resolveInstitutionCodesByName(sql: Sql, names: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (names.length === 0) return out;
  const { official, aliases } = await loadInstitutionIndex(sql);
  for (const raw of names) {
    const key = normalizeName(raw);
    if (!key || out.has(key)) continue;
    const direct = matchInstitution(raw, undefined, official).code ?? aliases.get(key) ?? null;
    if (direct) out.set(key, direct);
  }
  return out;
}

export async function fetchLiveLastUpdate(): Promise<string | null> {
  try {
    const url = `${INAPROC_ORIGIN}/dashboard-api/last-update`;
    const parsed = await cachedFetchJson<{ lastUpdate?: string }>(url, LAST_UPDATE_CACHE_MS, (t) => JSON.parse(t));
    return typeof parsed.lastUpdate === 'string' && parsed.lastUpdate.trim() ? parsed.lastUpdate.trim() : null;
  } catch {
    return null;
  }
}

export interface LiveRealizationRow {
  id: string;
  institution: { code: string | null; name_in_source: string };
  satker: { name: string; code: string | null };
  kode_paket: string;
  kode_rups: string[];
  year: number;
  sumber_transaksi: string;
  sumber_dana: string | null;
  supplier_name: string | null;
  metode_pengadaan: string | null;
  jenis_pengadaan: string | null;
  nama: string;
  line: { no: number; of: number };
  status_paket: string | null;
  tahapan_pengadaan: string | null;
  nilai_pagu: number | null;
  total_nilai: number | null;
  nilai_pdn: number | null;
  nilai_umk: number | null;
  is_tahun_jamak: boolean | null;
  informasi_tahun_jamak: string | null;
  inaproc_url: string | null;
}

export async function fetchLiveRealisasiTable(sql: Sql, p: LiveRealisasiFilterParams) {
  const { year, params } = buildInaprocRealisasiParams(p, { includePagination: true });
  const url = `${INAPROC_ORIGIN}${DASHBOARD_TABLE_PATH}?${params.toString()}`;
  const [table, lastUpdate] = await Promise.all([
    cachedFetchJson(url, TABLE_CACHE_MS, parseTableResponse),
    fetchLiveLastUpdate(),
  ]);

  const rawNames = table.rows.map((r) => String(r.nama_instansi ?? '').trim()).filter(Boolean);
  const codeByName = await resolveInstitutionCodesByName(sql, rawNames);

  // Number repeated (sumber_transaksi, kode_paket) rows within this page (multi-line E-Katalog 5.0).
  const groupTotals = new Map<string, number>();
  for (const r of table.rows) {
    const k = `${String(r.sumber_transaksi ?? '')}\u0000${String(r.kode_paket ?? '')}`;
    groupTotals.set(k, (groupTotals.get(k) ?? 0) + 1);
  }
  const groupSeen = new Map<string, number>();

  const rows: LiveRealizationRow[] = table.rows.map((r, idx) => {
    const instName = String(r.nama_instansi ?? '').trim();
    const kodePaket = String(r.kode_paket ?? '').trim();
    const sumber = String(r.sumber_transaksi ?? '').trim();
    const rowYear = Number.isInteger(Number(r.tahun_anggaran)) ? Number(r.tahun_anggaran) : year;
    const satker = parseSatker(String(r.nama_satuan_kerja ?? ''));
    const kodeRups = parseKodeRups(textOrNull(r.kode_rup));
    const gk = `${sumber}\u0000${kodePaket}`;
    const lineNo = (groupSeen.get(gk) ?? 0) + 1;
    groupSeen.set(gk, lineNo);
    const linesOf = groupTotals.get(gk) ?? 1;

    return {
      id: `${rowYear}:${kodePaket}:${lineNo}:${idx}`,
      institution: {
        code: codeByName.get(normalizeName(instName)) ?? null,
        name_in_source: instName || '-',
      },
      satker,
      kode_paket: kodePaket,
      kode_rups: kodeRups,
      year: rowYear,
      sumber_transaksi: sumber || '-',
      sumber_dana: textOrNull(r.sumber_dana),
      supplier_name: textOrNull(r.nama_penyedia),
      metode_pengadaan: textOrNull(r.metode_pengadaan),
      jenis_pengadaan: textOrNull(r.jenis_pengadaan),
      nama: String(r.nama_paket ?? '').trim() || '-',
      line: { no: lineNo, of: linesOf },
      status_paket: textOrNull(r.status_paket),
      tahapan_pengadaan: textOrNull(r.tahapan_pengadaan),
      nilai_pagu: numOrNull(r.nilai_pagu),
      total_nilai: numOrNull(r.total_nilai),
      nilai_pdn: numOrNull(r.nilai_pdn),
      nilai_umk: numOrNull(r.nilai_umk),
      is_tahun_jamak: parseBoolYesNo(r.is_tahun_jamak),
      informasi_tahun_jamak: textOrNull(r.informasi_tahun_jamak),
      inaproc_url: kodePaket && sumber ? inaprocDetailUrl(sumber, kodePaket, rowYear) : null,
    };
  });

  return {
    data: rows,
    meta: {
      total: table.totalRows,
      page: table.page,
      limit: table.limit,
      has_more: table.hasMore,
      next_cursor: table.nextCursor,
      year,
      last_update: lastUpdate,
    },
    provenance: {
      source_id: 'inaproc' as const,
      source_url: url,
      fetched_at: new Date().toISOString(),
      mode: 'live' as const,
    },
  };
}

export async function fetchLiveRealisasiSummary(p: LiveRealisasiFilterParams) {
  const { year, params } = buildInaprocRealisasiParams(p, { includePagination: false });
  const url = `${INAPROC_ORIGIN}/dashboard-api/realisasi/summary?${params.toString()}`;
  const [raw, lastUpdate] = await Promise.all([
    cachedFetchJson<Record<string, any>>(url, SUMMARY_CACHE_MS, (t) => JSON.parse(t)),
    fetchLiveLastUpdate(),
  ]);
  const summary = (raw?.summary && typeof raw.summary === 'object' ? raw.summary : {}) as Record<string, unknown>;
  return {
    data: {
      jumlah_paket: Number.isFinite(Number(summary.jumlah_paket)) ? Number(summary.jumlah_paket) : 0,
      total_nilai: numOrNull(summary.total_nilai),
      year,
      last_update: lastUpdate,
    },
    provenance: {
      source_id: 'inaproc' as const,
      source_url: url,
      fetched_at: new Date().toISOString(),
      mode: 'live' as const,
    },
  };
}

interface InaprocOptionItem {
  value: string;
  label: string;
}

function parseKodeNamaItems(text: string): InaprocOptionItem[] {
  const raw = JSON.parse(text) as { items?: unknown };
  const items = Array.isArray(raw?.items) ? raw.items : [];
  const out: InaprocOptionItem[] = [];
  for (const item of items) {
    if (typeof item === 'string') {
      const s = item.trim();
      if (s) out.push({ value: s, label: s });
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const value = String(obj.kode ?? obj.value ?? '').trim();
    const label = String(obj.nama ?? obj.label ?? value).trim();
    if (value) out.push({ value, label: label || value });
  }
  return out;
}

export async function fetchLiveRealisasiFacets(
  sql: Sql,
  q: { year?: number; jenis_instansi?: string; institution?: string; sumber_transaksi?: string },
) {
  const currentYear = currentJakartaYear();
  const year = q.year ?? currentYear;
  const years: number[] = [];
  for (let y = currentYear + 1; y >= LIVE_REALISASI_MIN_YEAR; y--) years.push(y);

  const jenisCodes = parseJenisInstansiCodes(q.jenis_instansi);
  const instCodes = parseInstitutionCodes(q.institution);
  const sumberCodes = normalizeInaprocSumberCodes(q.sumber_transaksi);

  // INAPROC's /filter/satker requires `jenis` for Kementerian/Lembaga codes (e.g. K1);
  // infer `jenis` from our institutions table when the caller supplied institution without jenis_instansi.
  let satkerJenis = jenisCodes;
  if (instCodes.length > 0 && satkerJenis.length === 0) {
    const kindRows = await sql<{ kind: string | null }[]>`
      select distinct kind from institutions where code = any(${instCodes}::text[]) and kind is not null`;
    satkerJenis = kindRows.map((r) => jenisCodeForKind(r.kind)).filter((v): v is string => v !== null);
  }

  const klpdUrl =
    jenisCodes.length > 0
      ? `${INAPROC_ORIGIN}/dashboard-api/filter/klpd?tahun=${year}&jenis=${encodeURIComponent(jenisCodes.join(','))}`
      : null;

  const satkerUrl =
    instCodes.length > 0
      ? `${INAPROC_ORIGIN}/dashboard-api/filter/satker?tahun=${year}${
          satkerJenis.length ? `&jenis=${encodeURIComponent(satkerJenis.join(','))}` : ''
        }&instansi=${encodeURIComponent(instCodes.join(','))}`
      : null;

  const statusUrl =
    sumberCodes.length > 0
      ? `${INAPROC_ORIGIN}/dashboard-api/realisasi/filters/status-paket?sumber=${encodeURIComponent(sumberCodes.join(','))}`
      : null;

  const safeFetch = async (url: string | null, ttlMs: number): Promise<InaprocOptionItem[]> => {
    if (!url) return [];
    try {
      return await cachedFetchJson(url, ttlMs, parseKodeNamaItems);
    } catch {
      return [];
    }
  };

  const [instansi, satker, sumberTransaksi, sumberDana, metodePengadaan, statusPaket, lastUpdate] = await Promise.all([
    safeFetch(klpdUrl, DYNAMIC_FACET_CACHE_MS),
    safeFetch(satkerUrl, DYNAMIC_FACET_CACHE_MS),
    safeFetch(`${INAPROC_ORIGIN}/dashboard-api/realisasi/filters/sumber-transaksi`, STATIC_FACET_CACHE_MS),
    safeFetch(`${INAPROC_ORIGIN}/dashboard-api/realisasi/filters/sumber-dana`, STATIC_FACET_CACHE_MS),
    safeFetch(`${INAPROC_ORIGIN}/dashboard-api/realisasi/filters/metode-pengadaan`, STATIC_FACET_CACHE_MS),
    safeFetch(statusUrl, DYNAMIC_FACET_CACHE_MS),
    fetchLiveLastUpdate(),
  ]);

  return {
    data: {
      default_year: currentYear,
      tahun: years,
      jenis_instansi: JENIS_INSTANSI_OPTIONS.map((o) => ({ value: o.value, kind: o.kind, label: o.label })),
      instansi,
      satker,
      sumber_transaksi: sumberTransaksi,
      sumber_dana: sumberDana,
      metode_pengadaan: metodePengadaan,
      status_paket: statusPaket,
      tahun_jamak: [
        { value: 'Ya', label: 'Ya' },
        { value: 'No', label: 'Tidak' },
      ],
      last_update: lastUpdate,
    },
  };
}
