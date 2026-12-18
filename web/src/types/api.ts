export interface PageMeta {
  total: number;
  limit: number;
  offset: number;
}

export interface Page<T> {
  data: T[];
  meta: PageMeta;
}

export interface One<T> {
  data: T;
}

export interface ApiErrorBody {
  error: {
    code: 'invalid_request' | 'not_found' | 'internal_error' | string;
    message: string;
  };
}

export type SourceId = 'lkpp_portal' | 'ocds_icw' | 'sirup' | 'inaproc' | string;

export interface Provenance {
  source_id: SourceId;
  ingestion_run_id: number | null;
  fetched_at: string | null;
}

export type InstitutionKind =
  | 'kementerian'
  | 'lembaga'
  | 'provinsi'
  | 'kabupaten'
  | 'kota'
  | 'lainnya';

export interface Institution {
  code: string;
  name: string;
  kind: InstitutionKind | null;
  code_prefix: string;
  provenance: Provenance;
}

export interface InstitutionAlias {
  source_id: string;
  alias: string;
  method: 'exact' | 'rule' | 'manual' | 'unmatched';
  evidence: string | null;
}

export interface InstitutionAggregate {
  dataset: string;
  year: number;
  metric: 'rup_value_idr' | 'realization_value_idr' | 'pdn_realization_value_idr' | string;
  value: number | null;
  name_in_source: string;
  provenance: Provenance;
}

export interface InstitutionDetail extends Institution {
  aliases: InstitutionAlias[];
  aggregates: InstitutionAggregate[];
}

export type TenderCategory = 'goods' | 'works' | 'services';

export interface TenderYearStat {
  year: number;
  main_category: TenderCategory | null;
  tenders: number;
  tenders_with_buyer?: number;
  award_value: number | null;
  tender_min_value: number | null;
}

export interface TenderYearStatsResponse {
  data: TenderYearStat[];
  notes: string[];
}

export interface TopSupplierRow {
  supplier_id: string;
  name: string | null;
  awards: number;
  award_value: number;
  share: number;
}

export interface TopSuppliersResponse {
  data: TopSupplierRow[];
  concentration: {
    total_award_value: number;
    suppliers: number;
    top1_share: number | null;
    top5_share: number | null;
    hhi: number | null;
  };
  notes: string[];
}

export interface Tender {
  ocid: string;
  tender_id: string;
  title: string | null;
  release_date: string | null;
  date_quality: 'ok' | 'implausible' | 'missing';
  main_category: TenderCategory | null;
  item_classification: string | null;
  buyer: {
    id: string | null;
    name: string | null;
    unit_name: string | null;
    institution_code: string | null;
  };
  procuring_entity_name: string | null;
  tender_min_value: number | null;
  award_value: number | null;
  award_date: string | null;
  suppliers: { id: string; name: string | null }[];
  kode_rup: string | null;
  provenance: Provenance;
}

export interface TenderDetail extends Tender {
  status: string | null;
  status_details: string | null;
  date_published: string | null;
  buyer_classification: string | null;
  plan: {
    ocid: string;
    budget_amount: number | null;
    budget_source: string | null;
    budget_year: number | null;
  } | null;
  links: { sirup: string | null };
  notes: string[];
}

export interface Supplier {
  supplier_id: string;
  name: string | null;
  name_variants: number;
  awards: number;
  award_value: number | null;
  buyers: number;
  first_year: number | null;
  last_year: number | null;
}

export interface SupplierDetail extends Supplier {
  names: { name: string | null; awards: number }[];
  by_year: { year: number; awards: number; award_value: number | null }[];
  top_buyers: {
    buyer_id: string | null;
    institution_name: string | null;
    awards: number;
    award_value: number | null;
  }[];
  notes: string[];
}

export interface RupPackage {
  kode_rup: string;
  tahun_anggaran: number;
  nama_paket: string | null;
  pagu: number | null;
  institution: { code: string | null; name: string | null; known: boolean };
  satker: { id: string | null; name: string | null };
  lokasi: string | null;
  lokasi_provinsi: string | null;
  lokasi_kabkota: string | null;
  jenis_pengadaan: string | null;
  metode: string | null;
  sumber_dana: string | null;
  pemilihan_month: string | null;
  is_pdn: boolean | null;
  is_umk: boolean | null;
  provenance: Provenance;
}

export interface RupCoverage {
  tahun_anggaran: number;
  packages_stored: number;
  source_total: number | null;
  collecting_since: string | null;
  last_success_at: string | null;
}

export interface RupListResponse extends Page<RupPackage> {
  coverage: RupCoverage[];
  notes: string[];
}

export type RupDetailStatus = 'fresh' | 'cached' | 'stale' | 'not_found' | 'unavailable';

export interface RupDetailPayload {
  nama_paket: string | null;
  kldi_name: string | null;
  satker_name: string | null;
  tahun_anggaran: number | null;
  lokasi: { provinsi: string | null; kabupaten_kota: string | null; detail: string | null }[];
  volume: string | null;
  uraian: string | null;
  spesifikasi: string | null;
  is_pdn: boolean | null;
  is_umk: boolean | null;
  pra_dipa: boolean | null;
  sumber_dana: {
    sumber_dana: string | null;
    tahun_anggaran: string | null;
    klpd: string | null;
    mak: string | null;
    pagu: number | null;
  }[];
  jenis_pengadaan: { jenis: string | null; pagu: number | null }[];
  total_pagu: number | null;
  metode_pemilihan: string | null;
  pemanfaatan: { mulai: string | null; akhir: string | null } | null;
  jadwal_kontrak: { mulai: string | null; akhir: string | null } | null;
  jadwal_pemilihan: { mulai: string | null; akhir: string | null } | null;
  tanggal_umumkan: string | null;
  fetched_at: string;
  source_url: string;
}

export interface RupDetailResponse {
  kode_rup: string;
  package: RupPackage | null;
  detail_status: RupDetailStatus;
  detail: RupDetailPayload | null;
  ocds: {
    plan: { ocid: string; budget_amount: number | null; budget_year: number | null } | null;
    tenders: { ocid: string; title: string | null; award_value: number | null }[];
  };
  links: { sirup: string };
  notes: string[];
}

export interface MetaSource {
  id: string;
  name: string;
  publisher: string;
  is_official: boolean;
  homepage_url: string | null;
  license: string | null;
  license_url: string | null;
  access_method: string | null;
  notes: string | null;
  last_success_at: string | null;
}

export interface IngestionRun {
  id: number;
  source_id: string;
  job: string;
  status: 'running' | 'succeeded' | 'failed' | 'skipped' | string;
  started_at: string | null;
  finished_at: string | null;
  rows_read: number | null;
  rows_upserted: number | null;
  rows_rejected: number | null;
  artifact_url: string | null;
  artifact_sha256: string | null;
  message: string | null;
}

export const RUP_JENIS_OPTIONS = [
  'Barang',
  'Jasa Lainnya',
  'Jasa Konsultansi',
  'Pekerjaan Konstruksi',
  'Terintegrasi',
] as const;

export const RUP_METODE_OPTIONS = [
  'Pengadaan Langsung',
  'E-Purchasing',
  'Dikecualikan',
  'Penunjukan Langsung',
  'Tender',
  'Seleksi',
  'Tender Cepat',
] as const;

export const INSTITUTION_KIND_OPTIONS: Array<{ value: InstitutionKind; label: string }> = [
  { value: 'kementerian', label: 'Kementerian' },
  { value: 'lembaga', label: 'Lembaga' },
  { value: 'provinsi', label: 'Pemerintah Provinsi' },
  { value: 'kabupaten', label: 'Pemerintah Kabupaten' },
  { value: 'kota', label: 'Pemerintah Kota' },
  { value: 'lainnya', label: 'Lainnya' },
];

export const TENDER_CATEGORY_LABELS: Record<TenderCategory, string> = {
  goods: 'Barang',
  works: 'Pekerjaan Konstruksi',
  services: 'Jasa',
};

// Endpoint v0.4 (api-interface.md)
export type RankingMetric =
  | 'realization_value'
  | 'rup_value'
  | 'pdn_value'
  | 'realization_ratio'
  | 'pdn_share';

export interface InstitutionRankingRow {
  rank: number | null;
  code: string;
  name: string;
  kind: InstitutionKind | null;
  rup_value: number | null;
  realization_value: number | null;
  realization_ratio: number | null;
  pdn_value: number | null;
  pdn_share: number | null;
}

export interface InstitutionRankingCoverage {
  year: number;
  available_years: number[];
  institutions_in_source: number;
  linked: number;
  not_linked: number;
  fetched_at: string | null;
}

export interface InstitutionRankingResponse extends Page<InstitutionRankingRow> {
  coverage?: InstitutionRankingCoverage;
  notes: string[];
}

export interface RupSummaryRow {
  jenis_pengadaan: string | null;
  metode: string | null;
  packages: number;
  pagu: number | null;
}

export interface RupSummaryResponse {
  data: {
    packages: number;
    pagu: number | null;
    by_jenis_metode: RupSummaryRow[];
  };
  coverage: RupCoverage[];
  notes: string[];
}

export interface RupFacetOption<T = string> {
  value: T;
  count: number;
}

export interface RupFacetsResponse {
  data: {
    tahun_anggaran: RupFacetOption<number>[];
    jenis_pengadaan: RupFacetOption<string>[];
    metode: RupFacetOption<string>[];
    sumber_dana: RupFacetOption<string>[];
  };
  coverage: RupCoverage[];
}

// Endpoint v0.5 (§8.2 & §8.4: indikator & peta provinsi)
export type IndicatorId = 'award_near_hps' | 'top_supplier_share';
export type IndicatorStatus = 'review' | 'typical' | 'insufficient_data';

export interface IndicatorValue {
  id: IndicatorId;
  label: string;
  value: number | null;
  numerator: number | null;
  denominator: number;
  peer_median: number | null;
  peer_p90: number | null;
  percentile: number | null;
  status: IndicatorStatus;
}

export interface IndicatorDefinition {
  id: string;
  label: string;
  description: string;
  method: string;
  inputs: string[];
  limitations: string[];
}

export interface IndicatorRankingRow {
  institution: { code: string; name: string; kind: string | null };
  peer_group: string;
  tenders: number;
  indicator: IndicatorValue;
}

export interface IndicatorRankingResponse extends Page<IndicatorRankingRow> {
  definition: IndicatorDefinition;
  period: { from: number; to: number };
  notes: string[];
}

export interface InstitutionIndicatorsResponse {
  data: {
    institution: { code: string; name: string; kind: string | null };
    peer_group: string;
    peer_count: number;
    tenders: number;
    award_value: number | null;
    suppliers: number;
    hhi: number | null;
    indicators: IndicatorValue[];
    review_count: number;
  };
  period: { from: number; to: number };
  notes: string[];
}

export interface ProvinceRow {
  province: string;
  province_key: string;
  institution: { code: string; name: string } | null;
  provincial_government: {
    year: number;
    rup_value: number | null;
    realization_value: number | null;
    realization_ratio: number | null;
    pdn_realization_value: number | null;
    pdn_share: number | null;
  } | null;
  rup_by_location: {
    packages: number;
    pagu: number | null;
  };
}

export interface ProvincesResponse {
  data: ProvinceRow[];
  lkpp: { year: number | null; fetched_at: string | null };
  coverage: RupCoverage[];
  notes: string[];
}

// ---------------------------------------------------------------------------
// Realisasi per paket/pesanan (Data INAPROC) — data-pipeline/docs/api-interface.md §8.5
// ---------------------------------------------------------------------------

export interface RealizationLine {
  id: number;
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
  is_tahun_jamak?: boolean | null;
  informasi_tahun_jamak?: string | null;
  inaproc_url: string | null;
  provenance: {
    source_id: 'inaproc';
    file_name: string;
    downloaded_at: string | null;
    ingestion_run_id: number;
  };
}

export interface RealizationListResponse extends Page<RealizationLine> {
  notes: string[];
}

export interface LiveRealizationLine {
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

export interface LiveRealizationProvenance {
  source_id: 'inaproc';
  source_url: string;
  fetched_at: string;
  mode: 'live';
}

export interface LiveRealizationListResponse {
  data: LiveRealizationLine[];
  meta: {
    total: number;
    page: number;
    limit: number;
    has_more: boolean;
    next_cursor: string | null;
    year: number;
    last_update: string | null;
  };
  provenance: LiveRealizationProvenance;
  notes: string[];
}

export interface LiveRealizationSummaryResponse {
  data: {
    jumlah_paket: number;
    total_nilai: number | null;
    year: number;
    last_update: string | null;
  };
  provenance: LiveRealizationProvenance;
  notes: string[];
}

export interface LiveFacetOption {
  value: string;
  label: string;
}

export interface LiveRealizationFacetsResponse {
  data: {
    default_year: number;
    tahun: number[];
    jenis_instansi: Array<{ value: string; kind: string; label: string }>;
    instansi: LiveFacetOption[];
    satker: LiveFacetOption[];
    sumber_transaksi: LiveFacetOption[];
    sumber_dana: LiveFacetOption[];
    metode_pengadaan: LiveFacetOption[];
    status_paket: LiveFacetOption[];
    tahun_jamak: LiveFacetOption[];
    last_update: string | null;
  };
  notes: string[];
}

export interface RealizationGroup {
  value: string | null;
  orders: number;
  lines: number;
  total_nilai: number | null;
}

export interface RealizationCoverageRow {
  institution: { code: string | null; name: string | null; name_in_source: string };
  year: number;
  sumber_transaksi: string;
  rows: number;
  total_nilai: number | null;
  downloaded_at: string | null;
}

export interface RealizationCoverageResponse {
  data: RealizationCoverageRow[];
  totals: { institutions: number; rows: number; total_nilai: number | null };
  notes: string[];
}

export interface InstitutionRealizationResponse {
  data: {
    institution: { code: string; name: string };
    loaded: boolean;
    year: number | null;
    available_years: number[];
    orders: number;
    lines: number;
    total_nilai: number | null;
    nilai_pdn: number | null;
    pdn_share: number | null;
    nilai_umk: number | null;
    by_sumber_transaksi: RealizationGroup[];
    by_status: RealizationGroup[];
    by_jenis_pengadaan: RealizationGroup[];
    top_suppliers: { name: string; orders: number; total_nilai: number | null; share: number | null }[];
    lkpp_comparison: {
      year: number;
      lkpp_realization_value: number | null;
      loaded_share: number | null;
    } | null;
  };
  coverage: RealizationCoverageRow[];
  notes: string[];
}

export interface RealizationDetailProvenance {
  source_id: 'inaproc';
  source_url: string;
  fetched_at: string;
  ingestion_run_id: number;
}

export interface EkatalogItemDetail {
  line_no: number;
  order_id: string | null;
  kode_produk: string | null;
  nama_produk: string | null;
  kode_kategori: string | null;
  nama_kategori: string | null;
  harga_asli: number | null;
  harga_satuan: number | null;
  kuantitas: number | null;
  subtotal: number | null;
  is_inovasi: boolean | null;
  tahun_anggaran: number | null;
}

export interface RealizationDetailResponse {
  data: {
    kode_paket: string;
    ekatalog: {
      has_detail: boolean;
      sumber_transaksi: string | null;
      year: number | null;
      institution_code: string | null;
      provenance: RealizationDetailProvenance;
      pesanan: {
        order_id: string | null;
        jenis_klpd: string | null;
        nama_klpd: string | null;
        nama_satker: string | null;
        nama_paket: string | null;
        jenis_pengadaan: string | null;
        metode_pengadaan: string | null;
        lokasi: Record<string, unknown>[] | null;
        data_rup: Record<string, unknown>[];
      } | null;
      items: EkatalogItemDetail[];
    } | null;
    tender: {
      has_detail: boolean;
      sumber_transaksi: string | null;
      year: number | null;
      institution_code: string | null;
      provenance: RealizationDetailProvenance;
      detail: Record<string, unknown> | null;
      jadwal: Record<string, unknown>[] | null;
    } | null;
  };
  notes: string[];
}

/** On-demand INAPROC harvest request (POST /realization/harvest-requests, api-interface §8.6). */
export interface HarvestRequest {
  id: number | null;
  kind: 'scope' | 'detail';
  institution_code: string | null;
  year: number | null;
  kode_paket: string | null;
  detail_kind: 'ekatalog' | 'tender' | null;
  status: 'queued' | 'running' | 'done' | 'failed';
  queue_position: number | null;
  progress: { rows_captured: number; rows_total: number | null; pages: number } | null;
  /** Provisional first dashboard page while a table harvest runs (not validated, incomplete). */
  preview: Array<{
    kode_paket?: string | null;
    nama_paket?: string | null;
    nama_satuan_kerja?: string | null;
    nama_penyedia?: string | null;
    sumber_transaksi?: string | null;
    status_paket?: string | null;
    total_nilai?: number | null;
  }> | null;
  requested_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  message: string | null;
}

/** One row captured so far by a running table harvest (provisional, not validated). */
export type HarvestProvisionalRow = NonNullable<HarvestRequest['preview']>[number];

export interface HarvestProvisionalRowsResponse {
  data: HarvestProvisionalRow[];
  meta: { loaded: number; rows_total: number | null; offset: number; limit: number; status: HarvestRequest['status'] };
  notes: string[];
}

export interface HarvestRequestResponse {
  data: HarvestRequest;
  notes: string[];
}
