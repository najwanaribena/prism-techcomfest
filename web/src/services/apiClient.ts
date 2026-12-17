import type {
  ApiErrorBody,
  IngestionRun,
  Institution,
  InstitutionDetail,
  InstitutionKind,
  InstitutionRankingResponse,
  MetaSource,
  One,
  Page,
  RankingMetric,
  RupDetailResponse,
  RupFacetsResponse,
  RupListResponse,
  RupSummaryResponse,
  Supplier,
  SupplierDetail,
  Tender,
  TenderCategory,
  TenderDetail,
  TenderYearStatsResponse,
  TopSuppliersResponse,
} from '../types/api';

import institutionsListFixture from '../data/fixtures/institutions.list.json';
import institutionsDetailFixture from '../data/fixtures/institutions.detail.json';
import institutionsRankingsFixture from '../data/fixtures/institutions.rankings.json';
import institutionsRupSummaryFixture from '../data/fixtures/institutions.rup-summary.json';
import institutionsTenderStatsFixture from '../data/fixtures/institutions.tender-stats.json';
import institutionsTopSuppliersFixture from '../data/fixtures/institutions.top-suppliers.json';
import tendersListFixture from '../data/fixtures/tenders.list.json';
import tendersDetailFixture from '../data/fixtures/tenders.detail.json';
import suppliersListFixture from '../data/fixtures/suppliers.list.json';
import suppliersDetailFixture from '../data/fixtures/suppliers.detail.json';
import statsTendersYearlyFixture from '../data/fixtures/stats.tenders-yearly.json';
import rupListFixture from '../data/fixtures/rup.list.json';
import rupFacetsFixture from '../data/fixtures/rup.facets.json';
import rupDetailNewFixture from '../data/fixtures/rup.detail-new.json';
import rupDetailWithOcdsFixture from '../data/fixtures/rup.detail-with-ocds.json';
import rupDetailNotFoundFixture from '../data/fixtures/rup.detail-not-found.json';
import metaSourcesFixture from '../data/fixtures/meta.sources.json';
import metaIngestionRunsFixture from '../data/fixtures/meta.ingestion-runs.json';

const rawBase = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');
const rawApiKey = (import.meta.env.VITE_API_KEY ?? '').trim();
export const API_BASE_URL = rawBase;
export const API_MODE: 'live' | 'fixture' = rawBase.length > 0 ? 'live' : 'fixture';

export class ApiClientError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

interface CacheEntry {
  expiresAt: number;
  value: unknown;
}

const responseCache = new Map<string, CacheEntry>();

function getCached<T>(key: string): T | null {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    responseCache.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCached(key: string, value: unknown, ttlMs: number): void {
  if (ttlMs <= 0) return;
  responseCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

function buildUrl(
  path: string,
  params?: Record<string, string | number | undefined | null>
): string {
  const url = `${API_BASE_URL}${path}`;
  if (!params) return url;
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      sp.set(k, String(v).trim());
    }
  }
  const qs = sp.toString();
  return qs ? `${url}?${qs}` : url;
}

async function fetchLiveJson<T>(
  path: string,
  params?: Record<string, string | number | undefined | null>,
  ttlMs = 300_000
): Promise<T> {
  const url = buildUrl(path, params);
  const cached = getCached<T>(url);
  if (cached !== null) return cached;

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (rawApiKey) {
    headers['X-API-Key'] = rawApiKey;
  }

  const res = await fetch(url, {
    method: 'GET',
    headers,
  });

  if (!res.ok) {
    let code =
      res.status === 401
        ? 'unauthorized'
        : res.status === 404
          ? 'not_found'
          : res.status === 400
            ? 'invalid_request'
            : 'internal_error';
    let message = `Server API mengembalikan status ${res.status}.`;
    try {
      const body = (await res.json()) as Partial<ApiErrorBody>;
      if (body.error?.code) code = body.error.code;
      if (body.error?.message) message = body.error.message;
    } catch {
      // keep default message
    }
    throw new ApiClientError(res.status, code, message);
  }

  const json = (await res.json()) as T;
  setCached(url, json, ttlMs);
  return json;
}

async function fixtureDelay<T>(value: T, ms = 60): Promise<T> {
  await new Promise((r) => window.setTimeout(r, ms));
  return value;
}

// Kumpulan entitas nyata yang sudah ada di file api-examples/ (tidak mengarang data baru)
const fxInstitutions = (institutionsListFixture as Page<Institution>).data;
const fxInstitutionDetail = (institutionsDetailFixture as One<InstitutionDetail>).data;
const fxInstitutionRankings = institutionsRankingsFixture as InstitutionRankingResponse;
const fxInstitutionRupSummary = institutionsRupSummaryFixture as RupSummaryResponse;
const fxInstitutionTenderStats = institutionsTenderStatsFixture as TenderYearStatsResponse;
const fxInstitutionTopSuppliers = institutionsTopSuppliersFixture as TopSuppliersResponse;
const fxTendersList = (tendersListFixture as Page<Tender>).data;
const fxTenderDetail = (tendersDetailFixture as One<TenderDetail>).data;
const fxSuppliersList = (suppliersListFixture as Page<Supplier>).data;
const fxSupplierDetail = (suppliersDetailFixture as One<SupplierDetail>).data;
const fxStatsYearly = statsTendersYearlyFixture as TenderYearStatsResponse;
const fxRupList = rupListFixture as RupListResponse;
const fxRupFacets = rupFacetsFixture as RupFacetsResponse;
const fxRupDetailNew = (rupDetailNewFixture as One<RupDetailResponse>).data;
const fxRupDetailWithOcds = (rupDetailWithOcdsFixture as One<RupDetailResponse>).data;
const fxRupDetailNotFound = (rupDetailNotFoundFixture as One<RupDetailResponse>).data;
const fxMetaSources = (metaSourcesFixture as One<MetaSource[]>).data;
const fxMetaRuns = (metaIngestionRunsFixture as One<IngestionRun[]>).data;

// Gabungkan daftar nyata dari fixtures (dedup berdasarkan ID) agar contoh tetap kaya saat offline
const allFixtureInstitutions: Institution[] = Array.from(
  new Map<string, Institution>(
    (
      [
        ...fxInstitutions,
        {
          code: 'K38',
          name: fxTenderDetail.buyer.name ?? 'Kementerian Agraria dan Tata Ruang/BPN',
          kind: 'kementerian',
          code_prefix: 'K',
          provenance: fxTenderDetail.provenance,
        },
        {
          code: 'K73',
          name: 'Kementerian Pekerjaan Umum',
          kind: 'kementerian',
          code_prefix: 'K',
          provenance: fxRupList.data[0].provenance,
        },
        {
          code: 'D181',
          name: 'Kota Surabaya',
          kind: 'kota',
          code_prefix: 'D',
          provenance: fxRupList.data[1].provenance,
        },
        {
          code: 'L40',
          name: 'Mahkamah Agung',
          kind: 'lembaga',
          code_prefix: 'L',
          provenance: fxRupDetailNew.package!.provenance,
        },
      ] satisfies Institution[]
    ).map((i) => [i.code, i] as const)
  ).values()
);

const allFixtureTenders: Tender[] = Array.from(
  new Map<string, Tender>(
    [fxTenderDetail, ...fxTendersList].map((t) => [t.ocid, t])
  ).values()
);

const allFixtureSuppliers: Supplier[] = Array.from(
  new Map<string, Supplier>(
    [fxSupplierDetail, ...fxSuppliersList].map((s) => [s.supplier_id, s])
  ).values()
);

const allFixtureRupPackages = Array.from(
  new Map(
    [
      ...(fxRupDetailNew.package ? [fxRupDetailNew.package] : []),
      ...fxRupList.data,
    ].map((r) => [r.kode_rup, r])
  ).values()
);

export interface InstitutionsQuery {
  q?: string;
  kind?: InstitutionKind | '';
  limit?: number;
  offset?: number;
}

export async function getInstitutions(params: InstitutionsQuery = {}): Promise<Page<Institution>> {
  const limit = params.limit ?? 20;
  const offset = params.offset ?? 0;
  const q = params.q?.trim();
  if (API_MODE === 'live') {
    return fetchLiveJson<Page<Institution>>(
      '/institutions',
      { q, kind: params.kind || undefined, limit, offset },
      300_000
    );
  }
  let rows = allFixtureInstitutions;
  if (q) {
    const low = q.toLowerCase();
    rows = rows.filter(
      (r) => r.name.toLowerCase().includes(low) || r.code.toLowerCase().includes(low)
    );
  }
  if (params.kind) {
    rows = rows.filter((r) => r.kind === params.kind);
  }
  return fixtureDelay({
    data: rows.slice(offset, offset + limit),
    meta: { total: rows.length, limit, offset },
  });
}

export async function getInstitutionDetail(
  code: string
): Promise<InstitutionDetail & { _fixturePartial?: boolean }> {
  const clean = code.trim();
  if (API_MODE === 'live') {
    const res = await fetchLiveJson<One<InstitutionDetail>>(
      `/institutions/${encodeURIComponent(clean)}`,
      undefined,
      300_000
    );
    return res.data;
  }
  if (clean.toUpperCase() === fxInstitutionDetail.code.toUpperCase()) {
    return fixtureDelay(fxInstitutionDetail);
  }
  const basic = allFixtureInstitutions.find((i) => i.code.toUpperCase() === clean.toUpperCase());
  if (basic) {
    return fixtureDelay({
      ...basic,
      aliases: [],
      aggregates: [],
      _fixturePartial: true,
    });
  }
  throw new ApiClientError(404, 'not_found', `Instansi ${clean} tidak ditemukan.`);
}

export async function getInstitutionTenderStats(
  code: string,
  params: { from?: number; to?: number } = {}
): Promise<TenderYearStatsResponse & { _fixturePartial?: boolean }> {
  const clean = code.trim();
  if (API_MODE === 'live') {
    return fetchLiveJson<TenderYearStatsResponse>(
      `/institutions/${encodeURIComponent(clean)}/tender-stats`,
      { from: params.from, to: params.to },
      300_000
    );
  }
  if (clean.toUpperCase() === 'D142') {
    const filtered = fxInstitutionTenderStats.data.filter((row) => {
      if (params.from && row.year < params.from) return false;
      if (params.to && row.year > params.to) return false;
      return true;
    });
    return fixtureDelay({ data: filtered, notes: fxInstitutionTenderStats.notes });
  }
  return fixtureDelay({ data: [], notes: [], _fixturePartial: true });
}

export async function getInstitutionTopSuppliers(
  code: string,
  params: { from?: number; to?: number; limit?: number } = {}
): Promise<TopSuppliersResponse & { _fixturePartial?: boolean }> {
  const clean = code.trim();
  if (API_MODE === 'live') {
    return fetchLiveJson<TopSuppliersResponse>(
      `/institutions/${encodeURIComponent(clean)}/top-suppliers`,
      { from: params.from, to: params.to, limit: params.limit ?? 10 },
      300_000
    );
  }
  if (clean.toUpperCase() === 'D142') {
    const lim = params.limit ?? 10;
    return fixtureDelay({
      ...fxInstitutionTopSuppliers,
      data: fxInstitutionTopSuppliers.data.slice(0, lim),
    });
  }
  return fixtureDelay({
    data: [],
    concentration: {
      total_award_value: 0,
      suppliers: 0,
      top1_share: null,
      top5_share: null,
      hhi: null,
    },
    notes: [],
    _fixturePartial: true,
  });
}

export interface TendersQuery {
  institution?: string;
  year?: string | number;
  category?: TenderCategory | '';
  supplier?: string;
  kode_rup?: string;
  q?: string;
  min_award?: string | number;
  max_award?: string | number;
  sort?: 'date_desc' | 'date_asc' | 'award_desc';
  limit?: number;
  offset?: number;
}

export async function getTenders(params: TendersQuery = {}): Promise<Page<Tender>> {
  const limit = params.limit ?? 20;
  const offset = params.offset ?? 0;
  const q = params.q?.trim();
  if (q && q.length < 2) {
    throw new ApiClientError(400, 'invalid_request', 'Kata kunci pencarian minimal 2 karakter.');
  }
  if (API_MODE === 'live') {
    return fetchLiveJson<Page<Tender>>(
      '/tenders',
      {
        institution: params.institution || undefined,
        year: params.year || undefined,
        category: params.category || undefined,
        supplier: params.supplier || undefined,
        kode_rup: params.kode_rup || undefined,
        q,
        min_award: params.min_award || undefined,
        max_award: params.max_award || undefined,
        sort: params.sort ?? 'date_desc',
        limit,
        offset,
      },
      300_000
    );
  }
  let rows = [...allFixtureTenders];
  if (params.institution) {
    const inst = params.institution.trim().toUpperCase();
    rows = rows.filter(
      (r) =>
        r.buyer.institution_code?.toUpperCase() === inst ||
        r.buyer.id?.toUpperCase() === inst
    );
  }
  if (params.year) {
    const yr = String(params.year);
    rows = rows.filter((r) => (r.award_date ?? r.release_date ?? '').startsWith(yr));
  }
  if (params.category) {
    rows = rows.filter((r) => r.main_category === params.category);
  }
  if (params.supplier) {
    rows = rows.filter((r) => r.suppliers.some((s) => s.id === params.supplier));
  }
  if (params.kode_rup) {
    rows = rows.filter((r) => r.kode_rup === params.kode_rup);
  }
  if (q) {
    const low = q.toLowerCase();
    rows = rows.filter((r) => (r.title ?? '').toLowerCase().includes(low));
  }
  if (params.min_award !== undefined && params.min_award !== '') {
    const min = Number(params.min_award);
    if (!Number.isNaN(min)) rows = rows.filter((r) => (r.award_value ?? 0) >= min);
  }
  if (params.max_award !== undefined && params.max_award !== '') {
    const max = Number(params.max_award);
    if (!Number.isNaN(max)) rows = rows.filter((r) => (r.award_value ?? 0) <= max);
  }
  const sort = params.sort ?? 'date_desc';
  rows.sort((a, b) => {
    if (sort === 'award_desc') return (b.award_value ?? 0) - (a.award_value ?? 0);
    const da = a.award_date ?? a.release_date ?? '';
    const db = b.award_date ?? b.release_date ?? '';
    return sort === 'date_asc' ? da.localeCompare(db) : db.localeCompare(da);
  });
  return fixtureDelay({
    data: rows.slice(offset, offset + limit),
    meta: { total: rows.length, limit, offset },
  });
}

export async function getTenderDetail(
  ocid: string
): Promise<TenderDetail & { _fixturePartial?: boolean }> {
  const clean = ocid.trim();
  if (API_MODE === 'live') {
    const res = await fetchLiveJson<One<TenderDetail>>(
      `/tenders/${encodeURIComponent(clean)}`,
      undefined,
      300_000
    );
    return res.data;
  }
  if (clean === fxTenderDetail.ocid) {
    return fixtureDelay(fxTenderDetail);
  }
  const basic = fxTendersList.find((t) => t.ocid === clean);
  if (basic) {
    return fixtureDelay({
      ...basic,
      status: null,
      status_details: null,
      date_published: null,
      buyer_classification: null,
      plan: null,
      links: {
        sirup: basic.kode_rup
          ? `https://sirup.inaproc.id/sirup/rup/detailPaketPenyedia2020?idPaket=${basic.kode_rup}`
          : null,
      },
      notes: fxTenderDetail.notes,
      _fixturePartial: true,
    });
  }
  throw new ApiClientError(404, 'not_found', `Tender ${clean} tidak ditemukan.`);
}

export async function getSuppliers(
  params: { q?: string; limit?: number; offset?: number } = {}
): Promise<Page<Supplier>> {
  const limit = params.limit ?? 20;
  const offset = params.offset ?? 0;
  const q = params.q?.trim();
  if (q && q.length < 2) {
    throw new ApiClientError(400, 'invalid_request', 'Kata kunci pencarian minimal 2 karakter.');
  }
  if (API_MODE === 'live') {
    return fetchLiveJson<Page<Supplier>>('/suppliers', { q, limit, offset }, 300_000);
  }
  let rows = [...allFixtureSuppliers];
  if (q) {
    const low = q.toLowerCase();
    rows = rows.filter(
      (s) =>
        (s.name ?? '').toLowerCase().includes(low) ||
        s.supplier_id.toLowerCase().includes(low)
    );
  }
  rows.sort((a, b) => (b.award_value ?? 0) - (a.award_value ?? 0));
  return fixtureDelay({
    data: rows.slice(offset, offset + limit),
    meta: { total: rows.length, limit, offset },
  });
}

export async function getSupplierDetail(
  id: string
): Promise<SupplierDetail & { _fixturePartial?: boolean }> {
  const clean = id.trim();
  if (API_MODE === 'live') {
    const res = await fetchLiveJson<One<SupplierDetail>>(
      `/suppliers/${encodeURIComponent(clean)}`,
      undefined,
      300_000
    );
    return res.data;
  }
  if (clean === fxSupplierDetail.supplier_id) {
    return fixtureDelay(fxSupplierDetail);
  }
  const basic = fxSuppliersList.find((s) => s.supplier_id === clean);
  if (basic) {
    return fixtureDelay({
      ...basic,
      names: basic.name ? [{ name: basic.name, awards: basic.awards }] : [],
      by_year: [],
      top_buyers: [],
      notes: fxSupplierDetail.notes,
      _fixturePartial: true,
    });
  }
  throw new ApiClientError(404, 'not_found', `Penyedia ${clean} tidak ditemukan.`);
}

export async function getYearlyTenderStats(): Promise<TenderYearStatsResponse> {
  if (API_MODE === 'live') {
    return fetchLiveJson<TenderYearStatsResponse>('/stats/tenders-yearly', undefined, 300_000);
  }
  return fixtureDelay(fxStatsYearly);
}

export interface RupQuery {
  institution?: string;
  year?: string | number;
  q?: string;
  jenis_pengadaan?: string;
  metode?: string;
  sumber_dana?: string;
  min_pagu?: string | number;
  max_pagu?: string | number;
  sort?: 'newest' | 'pagu_desc';
  limit?: number;
  offset?: number;
}

export async function getRupList(params: RupQuery = {}): Promise<RupListResponse> {
  const limit = params.limit ?? 20;
  const offset = params.offset ?? 0;
  const q = params.q?.trim();
  if (q && q.length < 2) {
    throw new ApiClientError(400, 'invalid_request', 'Kata kunci pencarian minimal 2 karakter.');
  }
  if (API_MODE === 'live') {
    return fetchLiveJson<RupListResponse>(
      '/rup',
      {
        institution: params.institution || undefined,
        year: params.year || undefined,
        q,
        jenis_pengadaan: params.jenis_pengadaan || undefined,
        metode: params.metode || undefined,
        sumber_dana: params.sumber_dana || undefined,
        min_pagu: params.min_pagu || undefined,
        max_pagu: params.max_pagu || undefined,
        sort: params.sort ?? 'newest',
        limit,
        offset,
      },
      60_000
    );
  }
  let rows = [...allFixtureRupPackages];
  if (params.institution) {
    const inst = params.institution.trim().toUpperCase();
    rows = rows.filter((r) => r.institution.code?.toUpperCase() === inst);
  }
  if (params.year) {
    rows = rows.filter((r) => String(r.tahun_anggaran) === String(params.year));
  }
  if (params.jenis_pengadaan) {
    rows = rows.filter((r) => r.jenis_pengadaan === params.jenis_pengadaan);
  }
  if (params.metode) {
    rows = rows.filter((r) => r.metode === params.metode);
  }
  if (params.sumber_dana) {
    const target = params.sumber_dana.trim();
    rows = rows.filter((r) =>
      (r.sumber_dana ?? '')
        .split(',')
        .map((s) => s.trim())
        .includes(target)
    );
  }
  if (q) {
    const low = q.toLowerCase();
    rows = rows.filter(
      (r) =>
        (r.nama_paket ?? '').toLowerCase().includes(low) ||
        r.kode_rup.includes(low)
    );
  }
  if (params.min_pagu !== undefined && params.min_pagu !== '') {
    const min = Number(params.min_pagu);
    if (!Number.isNaN(min)) rows = rows.filter((r) => (r.pagu ?? 0) >= min);
  }
  if (params.max_pagu !== undefined && params.max_pagu !== '') {
    const max = Number(params.max_pagu);
    if (!Number.isNaN(max)) rows = rows.filter((r) => (r.pagu ?? 0) <= max);
  }
  const sort = params.sort ?? 'newest';
  rows.sort((a, b) => {
    if (sort === 'pagu_desc') return (b.pagu ?? 0) - (a.pagu ?? 0);
    return Number(b.kode_rup) - Number(a.kode_rup);
  });
  return fixtureDelay({
    data: rows.slice(offset, offset + limit),
    meta: { total: rows.length, limit, offset },
    coverage: fxRupList.coverage,
    notes: fxRupList.notes,
  });
}

export async function getRupDetail(
  kodeRup: string
): Promise<RupDetailResponse & { _fixturePartial?: boolean }> {
  const clean = kodeRup.trim();
  if (!/^\d+$/.test(clean)) {
    throw new ApiClientError(400, 'invalid_request', 'Kode RUP harus berupa angka saja.');
  }
  if (API_MODE === 'live') {
    const res = await fetchLiveJson<One<RupDetailResponse>>(
      `/rup/${encodeURIComponent(clean)}`,
      undefined,
      60_000
    );
    return res.data;
  }
  if (clean === '69436151') return fixtureDelay(fxRupDetailNew, 140);
  if (clean === '43480353') return fixtureDelay(fxRupDetailWithOcds, 140);
  const pkg = allFixtureRupPackages.find((p) => p.kode_rup === clean);
  if (pkg) {
    return fixtureDelay({
      kode_rup: pkg.kode_rup,
      package: pkg,
      detail_status: 'unavailable',
      detail: null,
      ocds: { plan: null, tenders: [] },
      links: {
        sirup: `https://sirup.inaproc.id/sirup/rup/detailPaketPenyedia2020?idPaket=${pkg.kode_rup}`,
      },
      notes: fxRupList.notes,
      _fixturePartial: true,
    });
  }
  return fixtureDelay({
    ...fxRupDetailNotFound,
    kode_rup: clean,
    links: {
      sirup: `https://sirup.inaproc.id/sirup/rup/detailPaketPenyedia2020?idPaket=${clean}`,
    },
  });
}

export async function getSources(): Promise<MetaSource[]> {
  if (API_MODE === 'live') {
    const res = await fetchLiveJson<One<MetaSource[]>>('/meta/sources', undefined, 300_000);
    return res.data;
  }
  return fixtureDelay(fxMetaSources);
}

export async function getIngestionRuns(limit = 20): Promise<IngestionRun[]> {
  if (API_MODE === 'live') {
    const res = await fetchLiveJson<One<IngestionRun[]>>(
      '/meta/ingestion-runs',
      { limit },
      60_000
    );
    return res.data;
  }
  return fixtureDelay(fxMetaRuns.slice(0, limit));
}

// --- Endpoint v0.4 (rankings, rup-summary, rup/facets) ---

export interface InstitutionRankingsQuery {
  year?: number;
  kind?: InstitutionKind | '';
  metric?: RankingMetric;
  order?: 'desc' | 'asc';
  min_rup_value?: number;
  limit?: number;
  offset?: number;
}

export async function getInstitutionRankings(
  params: InstitutionRankingsQuery = {}
): Promise<InstitutionRankingResponse & { _fixturePartial?: boolean }> {
  const year = params.year ?? 2025;
  const metric = params.metric ?? 'realization_ratio';
  const order = params.order ?? 'desc';
  const limit = params.limit ?? 20;
  const offset = params.offset ?? 0;

  if (API_MODE === 'live') {
    return fetchLiveJson<InstitutionRankingResponse>(
      '/institutions/rankings',
      {
        year,
        kind: params.kind || undefined,
        metric,
        order,
        min_rup_value: params.min_rup_value,
        limit,
        offset,
      },
      300_000
    );
  }

  let rows = [...fxInstitutionRankings.data];
  if (params.kind) {
    rows = rows.filter((r) => r.kind === params.kind);
  }
  rows.sort((a, b) => {
    const va = a[metric] ?? -Infinity;
    const vb = b[metric] ?? -Infinity;
    return order === 'asc' ? va - vb : vb - va;
  });

  return fixtureDelay({
    ...fxInstitutionRankings,
    data: rows.slice(offset, offset + limit),
    meta: { total: rows.length, limit, offset },
    _fixturePartial: true,
  });
}

export async function getInstitutionRupSummary(
  code: string,
  params: { year?: string | number } = {}
): Promise<RupSummaryResponse & { _fixturePartial?: boolean }> {
  const clean = code.trim();
  if (API_MODE === 'live') {
    return fetchLiveJson<RupSummaryResponse>(
      `/institutions/${encodeURIComponent(clean)}/rup-summary`,
      { year: params.year || undefined },
      60_000
    );
  }

  if (clean.toUpperCase() === 'K73' && (!params.year || String(params.year) === '2027')) {
    return fixtureDelay({ ...fxInstitutionRupSummary, _fixturePartial: true });
  }

  return fixtureDelay({
    data: { packages: 0, pagu: 0, by_jenis_metode: [] },
    coverage: fxInstitutionRupSummary.coverage,
    notes: fxInstitutionRupSummary.notes,
    _fixturePartial: true,
  });
}

export async function getRupFacets(
  params: { year?: string | number; institution?: string } = {}
): Promise<RupFacetsResponse & { _fixturePartial?: boolean }> {
  if (API_MODE === 'live') {
    return fetchLiveJson<RupFacetsResponse>(
      '/rup/facets',
      {
        year: params.year || undefined,
        institution: params.institution || undefined,
      },
      60_000
    );
  }

  return fixtureDelay({ ...fxRupFacets, _fixturePartial: true });
}

export const FIXTURE_SAMPLE_LINKS = {
  institutionCode: 'D142',
  tenderOcid: 'ocds-20h3g7-10000065',
  supplierId: '298064-1',
  rupWithOcds: '43480353',
  rupNew: '69436151',
};

export async function getRandomInstitutionCode(): Promise<string> {
  try {
    if (API_MODE === 'live') {
      const randomOffset = Math.floor(Math.random() * 11) * 50;
      const ranked = await getInstitutionRankings({
        year: 2025,
        limit: 50,
        offset: randomOffset,
      });
      if (ranked.data.length > 0) {
        return ranked.data[Math.floor(Math.random() * ranked.data.length)].code;
      }
      const fallback = await getInstitutions({ limit: 50, offset: 0 });
      if (fallback.data.length > 0) {
        return fallback.data[Math.floor(Math.random() * fallback.data.length)].code;
      }
    } else {
      const pool = allFixtureInstitutions;
      if (pool.length > 0) {
        return pool[Math.floor(Math.random() * pool.length)].code;
      }
    }
  } catch {
    // fallback ke kode default bila request gagal
  }
  return FIXTURE_SAMPLE_LINKS.institutionCode;
}
