import type {
  ApiErrorBody,
  IndicatorId,
  IndicatorRankingResponse,
  IndicatorRankingRow,
  IndicatorStatus,
  IngestionRun,
  Institution,
  InstitutionDetail,
  InstitutionIndicatorsResponse,
  InstitutionKind,
  InstitutionRankingResponse,
  InstitutionRankingRow,
  MetaSource,
  One,
  Page,
  ProvincesResponse,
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
  InstitutionRealizationResponse,
  LiveRealizationFacetsResponse,
  LiveRealizationListResponse,
  LiveRealizationSummaryResponse,
  RealizationCoverageResponse,
  HarvestRequestResponse,
  HarvestProvisionalRowsResponse,
  RealizationDetailResponse,
  RealizationListResponse,
} from '../types/api';

const PROXY_BASE = '/api/prism';
export const API_MODE: 'live' | 'fixture' = 'live';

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

export function seedApiCache(entries: Record<string, unknown> | undefined, ttlMs = 120_000): void {
  if (!entries) return;
  for (const [key, value] of Object.entries(entries)) {
    if (value !== undefined && value !== null) {
      setCached(key, value, ttlMs);
    }
  }
}

export function peekApiCache<T>(
  path: string,
  params?: Record<string, string | number | undefined | null>
): T | null {
  return getCached<T>(buildUrl(path, params));
}

function buildUrl(
  path: string,
  params?: Record<string, string | number | undefined | null>
): string {
  const url = `${PROXY_BASE}${path}`;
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

async function fetchJson<T>(
  path: string,
  params?: Record<string, string | number | undefined | null>,
  ttlMs = 300_000
): Promise<T> {
  const url = buildUrl(path, params);
  const cached = getCached<T>(url);
  if (cached !== null) return cached;

  const res = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });

  if (!res.ok) {
    let code =
      res.status === 401
        ? 'unauthorized'
        : res.status === 404
          ? 'not_found'
          : res.status === 400
            ? 'invalid_request'
            : res.status === 503
              ? 'service_unavailable'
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

export interface InstitutionsQuery {
  q?: string;
  kind?: InstitutionKind | '';
  limit?: number;
  offset?: number;
}

export async function getInstitutions(params: InstitutionsQuery = {}): Promise<Page<Institution>> {
  return fetchJson<Page<Institution>>(
    '/institutions',
    {
      q: params.q?.trim(),
      kind: params.kind || undefined,
      limit: params.limit ?? 20,
      offset: params.offset ?? 0,
    },
    300_000
  );
}

export async function getInstitutionDetail(
  code: string
): Promise<InstitutionDetail & { _fixturePartial?: boolean }> {
  const res = await fetchJson<One<InstitutionDetail>>(
    `/institutions/${encodeURIComponent(code.trim())}`,
    undefined,
    300_000
  );
  return res.data;
}

export async function getInstitutionTenderStats(
  code: string,
  params: { from?: number; to?: number } = {}
): Promise<TenderYearStatsResponse & { _fixturePartial?: boolean }> {
  return fetchJson<TenderYearStatsResponse>(
    `/institutions/${encodeURIComponent(code.trim())}/tender-stats`,
    { from: params.from, to: params.to },
    300_000
  );
}

export async function getInstitutionTopSuppliers(
  code: string,
  params: { from?: number; to?: number; limit?: number } = {}
): Promise<TopSuppliersResponse & { _fixturePartial?: boolean }> {
  return fetchJson<TopSuppliersResponse>(
    `/institutions/${encodeURIComponent(code.trim())}/top-suppliers`,
    { from: params.from, to: params.to, limit: params.limit ?? 10 },
    300_000
  );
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
  const q = params.q?.trim();
  if (q && q.length < 2) {
    throw new ApiClientError(400, 'invalid_request', 'Kata kunci pencarian minimal 2 karakter.');
  }
  return fetchJson<Page<Tender>>(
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
      limit: params.limit ?? 20,
      offset: params.offset ?? 0,
    },
    300_000
  );
}

export async function getTenderDetail(
  ocid: string
): Promise<TenderDetail & { _fixturePartial?: boolean }> {
  const res = await fetchJson<One<TenderDetail>>(
    `/tenders/${encodeURIComponent(ocid.trim())}`,
    undefined,
    300_000
  );
  return res.data;
}

export async function getSuppliers(
  params: { q?: string; limit?: number; offset?: number } = {}
): Promise<Page<Supplier>> {
  const q = params.q?.trim();
  if (q && q.length < 2) {
    throw new ApiClientError(400, 'invalid_request', 'Kata kunci pencarian minimal 2 karakter.');
  }
  return fetchJson<Page<Supplier>>(
    '/suppliers',
    { q, limit: params.limit ?? 20, offset: params.offset ?? 0 },
    300_000
  );
}

export async function getSupplierDetail(
  id: string
): Promise<SupplierDetail & { _fixturePartial?: boolean }> {
  const res = await fetchJson<One<SupplierDetail>>(
    `/suppliers/${encodeURIComponent(id.trim())}`,
    undefined,
    300_000
  );
  return res.data;
}

export async function getYearlyTenderStats(): Promise<TenderYearStatsResponse> {
  return fetchJson<TenderYearStatsResponse>('/stats/tenders-yearly', undefined, 300_000);
}

export interface RupQuery {
  institution?: string;
  year?: string | number;
  q?: string;
  jenis_pengadaan?: string;
  metode?: string;
  provinsi?: string;
  kabkota?: string;
  sumber_dana?: string;
  min_pagu?: string | number;
  max_pagu?: string | number;
  sort?: 'newest' | 'pagu_desc';
  limit?: number;
  offset?: number;
}

export async function getRupList(params: RupQuery = {}): Promise<RupListResponse> {
  const q = params.q?.trim();
  if (q && q.length < 2) {
    throw new ApiClientError(400, 'invalid_request', 'Kata kunci pencarian minimal 2 karakter.');
  }
  return fetchJson<RupListResponse>(
    '/rup',
    {
      institution: params.institution || undefined,
      year: params.year || undefined,
      q,
      jenis_pengadaan: params.jenis_pengadaan || undefined,
      metode: params.metode || undefined,
      provinsi: params.provinsi || undefined,
      kabkota: params.kabkota || undefined,
      sumber_dana: params.sumber_dana || undefined,
      min_pagu: params.min_pagu || undefined,
      max_pagu: params.max_pagu || undefined,
      sort: params.sort ?? 'newest',
      limit: params.limit ?? 20,
      offset: params.offset ?? 0,
    },
    60_000
  );
}

export async function getRupDetail(
  kodeRup: string
): Promise<RupDetailResponse & { _fixturePartial?: boolean }> {
  const clean = kodeRup.trim();
  if (!/^\d+$/.test(clean)) {
    throw new ApiClientError(400, 'invalid_request', 'Kode RUP harus berupa angka saja.');
  }
  const res = await fetchJson<One<RupDetailResponse>>(
    `/rup/${encodeURIComponent(clean)}`,
    undefined,
    60_000
  );
  return res.data;
}

export async function getSources(): Promise<MetaSource[]> {
  const res = await fetchJson<One<MetaSource[]>>('/meta/sources', undefined, 300_000);
  return res.data;
}

export async function getIngestionRuns(limit = 20): Promise<IngestionRun[]> {
  const res = await fetchJson<One<IngestionRun[]>>('/meta/ingestion-runs', { limit }, 60_000);
  return res.data;
}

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
  return fetchJson<InstitutionRankingResponse>(
    '/institutions/rankings',
    {
      year: params.year ?? 2025,
      kind: params.kind || undefined,
      metric: params.metric ?? 'realization_ratio',
      order: params.order ?? 'desc',
      min_rup_value: params.min_rup_value,
      limit: params.limit ?? 20,
      offset: params.offset ?? 0,
    },
    300_000
  );
}

export async function getInstitutionRupSummary(
  code: string,
  params: { year?: string | number } = {}
): Promise<RupSummaryResponse & { _fixturePartial?: boolean }> {
  return fetchJson<RupSummaryResponse>(
    `/institutions/${encodeURIComponent(code.trim())}/rup-summary`,
    { year: params.year || undefined },
    60_000
  );
}

export async function getRupFacets(
  params: { year?: string | number; institution?: string; provinsi?: string } = {}
): Promise<RupFacetsResponse & { _fixturePartial?: boolean }> {
  return fetchJson<RupFacetsResponse>(
    '/rup/facets',
    {
      year: params.year || undefined,
      institution: params.institution || undefined,
      provinsi: params.provinsi || undefined,
    },
    60_000
  );
}

export async function getProvinces(
  params: { rup_year?: string | number } = {}
): Promise<ProvincesResponse> {
  return fetchJson<ProvincesResponse>(
    '/regions/provinces',
    { rup_year: params.rup_year || undefined },
    300_000
  );
}

export async function getIndicatorRankings(params: {
  indicator: IndicatorId;
  kind?: InstitutionKind | '';
  status?: IndicatorStatus | '';
  order?: 'desc' | 'asc';
  limit?: number;
  offset?: number;
}): Promise<IndicatorRankingResponse> {
  return fetchJson<IndicatorRankingResponse>(
    '/indicators',
    {
      indicator: params.indicator,
      kind: params.kind || undefined,
      status: params.status || undefined,
      order: params.order ?? 'desc',
      limit: params.limit ?? 50,
      offset: params.offset ?? 0,
    },
    300_000
  );
}

export async function getInstitutionIndicators(
  code: string
): Promise<InstitutionIndicatorsResponse> {
  return fetchJson<InstitutionIndicatorsResponse>(
    `/institutions/${encodeURIComponent(code.trim())}/indicators`,
    {},
    300_000
  );
}

/**
 * Fetch all kabupaten & kota institutions from LKPP 2025 rankings + full institution catalog
 * (for kab/kota without LKPP ranking rows, we still resolve code & logo). Cached for 5 minutes.
 */
export async function getAllKabKotaData(year = 2025): Promise<{
  rankings: InstitutionRankingRow[];
  institutions: Institution[];
}> {
  const cacheKey = `kabkota-all:${year}`;
  const cached = getCached<{ rankings: InstitutionRankingRow[]; institutions: Institution[] }>(cacheKey);
  if (cached) return cached;

  async function fetchAllPages<T>(
    fetcher: (offset: number) => Promise<{ data: T[]; meta: { total: number } }>
  ): Promise<T[]> {
    const first = await fetcher(0);
    const items = [...first.data];
    const total = first.meta.total;
    const offsets: number[] = [];
    for (let off = 100; off < total; off += 100) offsets.push(off);
    if (offsets.length > 0) {
      const pages = await Promise.all(offsets.map((off) => fetcher(off)));
      for (const p of pages) items.push(...p.data);
    }
    return items;
  }

  const [kabRank, kotaRank, kabInst, kotaInst] = await Promise.all([
    fetchAllPages((offset) => getInstitutionRankings({ year, kind: 'kabupaten', limit: 100, offset })),
    fetchAllPages((offset) => getInstitutionRankings({ year, kind: 'kota', limit: 100, offset })),
    fetchAllPages((offset) => getInstitutions({ kind: 'kabupaten', limit: 100, offset })),
    fetchAllPages((offset) => getInstitutions({ kind: 'kota', limit: 100, offset })),
  ]);

  const result = {
    rankings: [...kabRank, ...kotaRank],
    institutions: [...kabInst, ...kotaInst],
  };
  setCached(cacheKey, result, 300_000);
  return result;
}

/** Fetch all kabupaten & kota tender indicator rows (both indicators) for map coloring. */
export async function getAllKabKotaIndicators(): Promise<IndicatorRankingRow[]> {
  const cacheKey = 'kabkota-indicators-all';
  const cached = getCached<IndicatorRankingRow[]>(cacheKey);
  if (cached) return cached;

  async function fetchKind(indicator: IndicatorId, kind: 'kabupaten' | 'kota') {
    const first = await getIndicatorRankings({ indicator, kind, limit: 100, offset: 0 });
    const items = [...first.data];
    const offsets: number[] = [];
    for (let off = 100; off < first.meta.total; off += 100) offsets.push(off);
    if (offsets.length > 0) {
      const pages = await Promise.all(
        offsets.map((offset) => getIndicatorRankings({ indicator, kind, limit: 100, offset }))
      );
      for (const p of pages) items.push(...p.data);
    }
    return items;
  }

  const parts = await Promise.all([
    fetchKind('award_near_hps', 'kabupaten'),
    fetchKind('award_near_hps', 'kota'),
    fetchKind('top_supplier_share', 'kabupaten'),
    fetchKind('top_supplier_share', 'kota'),
  ]);
  const merged = parts.flat();
  setCached(cacheKey, merged, 300_000);
  return merged;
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
  } catch {
    // fallback ke kode default bila request gagal
  }
  return FIXTURE_SAMPLE_LINKS.institutionCode;
}

// ---------------------------------------------------------------------------
// Realisasi per paket/pesanan (Data INAPROC)
// ---------------------------------------------------------------------------

export interface RealizationQuery {
  institution?: string;
  year?: number | string;
  sumber_transaksi?: string;
  q?: string;
  supplier?: string;
  status?: string;
  kode_paket?: string;
  kode_rup?: string;
  order?: 'nilai_desc' | 'nilai_asc';
  limit?: number;
  offset?: number;
}

export async function getRealizationList(
  params: RealizationQuery = {}
): Promise<RealizationListResponse> {
  // The API needs at least 2 characters for q/supplier; shorter input means "no filter".
  const text = (v?: string) => (v && v.trim().length >= 2 ? v.trim() : undefined);
  return fetchJson<RealizationListResponse>(
    '/realization',
    {
      institution: params.institution || undefined,
      year: params.year || undefined,
      sumber_transaksi: params.sumber_transaksi || undefined,
      q: text(params.q),
      supplier: text(params.supplier),
      status: params.status || undefined,
      kode_paket: params.kode_paket || undefined,
      kode_rup: params.kode_rup || undefined,
      order: params.order ?? 'nilai_desc',
      limit: params.limit ?? 20,
      offset: params.offset ?? 0,
    },
    120_000
  );
}

export async function getRealizationCoverage(): Promise<RealizationCoverageResponse> {
  return fetchJson<RealizationCoverageResponse>('/realization/coverage', undefined, 120_000);
}

export async function getInstitutionRealization(
  code: string,
  params: { year?: number | string } = {}
): Promise<InstitutionRealizationResponse> {
  return fetchJson<InstitutionRealizationResponse>(
    `/institutions/${encodeURIComponent(code.trim())}/realization`,
    { year: params.year || undefined },
    120_000
  );
}

export async function getRealizationDetail(
  kodePaket: string,
  opts: { year?: number | string; sumber_transaksi?: string } = {}
): Promise<RealizationDetailResponse> {
  return fetchJson<RealizationDetailResponse>(
    `/realization/${encodeURIComponent(kodePaket.trim())}/detail`,
    {
      year: opts.year || undefined,
      sumber_transaksi: opts.sumber_transaksi || undefined,
    },
    300_000
  );
}

export type LiveRealizationSortBy =
  | ''
  | 'nama_paket'
  | 'total_nilai'
  | 'nilai_pdn'
  | 'nilai_umk'
  | 'nilai_pagu';

export interface LiveRealizationQuery {
  year?: number | string;
  jenis_instansi?: string;
  institution?: string;
  satker?: string;
  sumber_transaksi?: string;
  sumber_dana?: string;
  metode_pengadaan?: string;
  status_paket?: string;
  is_tahun_jamak?: string;
  search_paket?: string;
  search_penyedia?: string;
  search_kode?: string;
  search_kode_rup?: string;
  sort_by?: LiveRealizationSortBy;
  sort_dir?: 'asc' | 'desc';
  limit?: number;
  page?: number;
  cursor?: string | null;
}

function buildLiveRealizationParams(params: LiveRealizationQuery, includePagination: boolean) {
  const clean = (v?: string) => (v && v.trim() ? v.trim() : undefined);
  return {
    year: params.year || undefined,
    jenis_instansi: clean(params.jenis_instansi),
    institution: clean(params.institution),
    satker: clean(params.satker),
    sumber_transaksi: clean(params.sumber_transaksi),
    sumber_dana: clean(params.sumber_dana),
    metode_pengadaan: clean(params.metode_pengadaan),
    status_paket: clean(params.status_paket),
    is_tahun_jamak: clean(params.is_tahun_jamak),
    search_paket: clean(params.search_paket),
    search_penyedia: clean(params.search_penyedia),
    search_kode: clean(params.search_kode),
    search_kode_rup: clean(params.search_kode_rup),
    sort_by: params.sort_by || undefined,
    sort_dir: params.sort_by ? (params.sort_dir ?? 'desc') : undefined,
    ...(includePagination
      ? {
          limit: params.limit ?? 20,
          page: params.page && params.page > 1 ? params.page : undefined,
          cursor: params.page && params.page > 1 ? clean(params.cursor ?? undefined) : undefined,
        }
      : {}),
  };
}

export async function getRealizationLiveList(
  params: LiveRealizationQuery = {}
): Promise<LiveRealizationListResponse> {
  return fetchJson<LiveRealizationListResponse>(
    '/realization/live',
    buildLiveRealizationParams(params, true),
    60_000
  );
}

export async function getRealizationLiveSummary(
  params: LiveRealizationQuery = {}
): Promise<LiveRealizationSummaryResponse> {
  return fetchJson<LiveRealizationSummaryResponse>(
    '/realization/live/summary',
    buildLiveRealizationParams(params, false),
    60_000
  );
}

export async function getRealizationLiveFacets(
  params: {
    year?: number | string;
    jenis_instansi?: string;
    institution?: string;
    sumber_transaksi?: string;
  } = {}
): Promise<LiveRealizationFacetsResponse> {
  return fetchJson<LiveRealizationFacetsResponse>(
    '/realization/live/facets',
    {
      year: params.year || undefined,
      jenis_instansi: params.jenis_instansi || undefined,
      institution: params.institution || undefined,
      sumber_transaksi: params.sumber_transaksi || undefined,
    },
    300_000
  );
}

/** Drop cached responses whose proxy path starts with `pathPrefix` (e.g. after a harvest finished). */
export function invalidateApiCache(pathPrefix: string): void {
  const prefix = `${PROXY_BASE}${pathPrefix}`;
  for (const key of [...responseCache.keys()]) {
    if (key.startsWith(prefix)) responseCache.delete(key);
  }
}

export type HarvestRequestBody = { institution: string; year?: number } | { kode_paket: string };

/**
 * Ask the Data API to fetch missing INAPROC data (institution table or one package detail).
 * Returns at once with the queued request; poll getHarvestRequest until done or failed.
 */
export async function requestHarvest(body: HarvestRequestBody): Promise<HarvestRequestResponse> {
  const res = await fetch(`${PROXY_BASE}/realization/harvest-requests`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as
    | (HarvestRequestResponse & Partial<ApiErrorBody>)
    | null;
  if (!res.ok || !json?.data) {
    throw new ApiClientError(
      res.status,
      json?.error?.code ?? 'internal_error',
      json?.error?.message ?? `Server API mengembalikan status ${res.status}.`
    );
  }
  return json;
}

export async function getHarvestRequest(id: number): Promise<HarvestRequestResponse> {
  return fetchJson<HarvestRequestResponse>(`/realization/harvest-requests/${id}`, undefined, 0);
}

/** Rows captured so far by a running table harvest (provisional), paged in dashboard order. */
export async function getHarvestRequestRows(
  id: number,
  params: { offset: number; limit: number }
): Promise<HarvestProvisionalRowsResponse> {
  return fetchJson<HarvestProvisionalRowsResponse>(
    `/realization/harvest-requests/${id}/rows`,
    { offset: params.offset, limit: Math.min(params.limit, 100) },
    0
  );
}
