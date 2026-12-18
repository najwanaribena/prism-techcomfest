// INAPROC "Realisasi" packages and orders (from CSVs downloaded by hand, or harvested from the
// public Realisasi dashboard HTTP API; both land in the same tables):
//   GET /v1/realization                         search/filter rows (packages, or item lines of E-Katalog 5.0 orders)
//   GET /v1/realization/coverage                which institution/year/source exports are loaded
//   GET /v1/realization/{kode_paket}/detail     captured package detail (E-Katalog 6.0 items, Tender detail + schedule)
//   GET /v1/institutions/{code}/realization     per-institution summary for one year
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { ensureDetailLive } from '../../pipelines/inaproc/live-detail.ts';
import {
  LIVE_REALISASI_MIN_YEAR,
  LiveInaprocError,
  fetchLiveRealisasiFacets,
  fetchLiveRealisasiSummary,
  fetchLiveRealisasiTable,
} from '../../pipelines/inaproc/live-realisasi.ts';
import type { Sql } from '../../db/client.ts';
import { parseLokasi, textOrNull } from '../../pipelines/inaproc/dashboard-parse.ts';
import { inaprocDetailUrl } from '../../pipelines/inaproc/realisasi-parse.ts';
import {
  JENIS_INSTANSI_OPTIONS,
  parseInstitutionCodes,
  parseJenisInstansiKinds,
  parseTahunJamakFilter,
  resolveRealisasiSort,
  splitFilterList,
} from '../../pipelines/inaproc/realization-filters.ts';
import { ErrorSchema, PageMetaSchema, PaginationQuery } from '../schemas.ts';

const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export const REALIZATION_NOTES = [
  'Source: Data INAPROC (LKPP), "Realisasi" table, exported with "Download CSV" per institution and year by the PRISM team or harvested from the public Realisasi dashboard with the same rows. Only the institutions and years listed in /v1/realization/coverage are loaded; absence of a package elsewhere means "not loaded", not "no spending".',
  'total_nilai is the value recorded for the package/order (for multi-line E-Katalog 5.0 orders: the value of one line). It is not a unit price; the export has no quantities.',
  'nilai_pagu is the plan (pagu); it is often 0 on catalogue lines.',
  'supplier_name is the name as written in the export. The export has no supplier id, so suppliers are grouped by exact name only.',
  'inaproc_url links to the package page on data.inaproc.id (item details of E-Katalog 6.0 orders are shown there); it is null for transaction sources whose page format is not verified.',
];

export const REALIZATION_DETAIL_NOTES = [
  'Package details are captured from the public detail view of data.inaproc.id. Only some packages have a detail response; a null kind means it has not been captured yet.',
  'A missing detail of a loaded E-Katalog 6.0 or Tender package is fetched from data.inaproc.id while this request is answered (at most ~4 s, de-duplicated and capped). If it is still missing (slow source or recent failure), retry shortly or queue it with POST /v1/realization/harvest-requests.',
  'ekatalog detail exists for E-Katalog 6.0 orders and lists the ordered items with quantity, unit price and subtotal (transaction values, not catalogue display prices). E-Katalog 5.0 / Non Tender detail responses return detail=null at the source.',
  'tender detail exists for Tender sources: the source detail fields and the tender schedule (jadwal) when present.',
  'Unit prices and quantities here come from the detail response; a Realisasi table row alone only has the recorded package/line value (total_nilai).',
];

const DetailProvenanceSchema = z.object({
  source_id: z.literal('inaproc'),
  source_url: z.string(),
  fetched_at: z.string(),
  ingestion_run_id: z.number().int(),
});

const DetailMetaSchema = z.object({
  has_detail: z.boolean(),
  sumber_transaksi: z.string().nullable(),
  year: z.number().int().nullable(),
  institution_code: z.string().nullable(),
  provenance: DetailProvenanceSchema,
});

const EkatalogOrderSchema = z.object({
  order_id: z.string().nullable(),
  jenis_klpd: z.string().nullable(),
  nama_klpd: z.string().nullable(),
  nama_satker: z.string().nullable(),
  nama_paket: z.string().nullable(),
  jenis_pengadaan: z.string().nullable(),
  metode_pengadaan: z.string().nullable(),
  lokasi: z.array(z.record(z.string(), z.unknown())).nullable(),
  data_rup: z.array(z.record(z.string(), z.unknown())),
});

const EkatalogItemSchema = z.object({
  line_no: z.number().int(),
  order_id: z.string().nullable(),
  kode_produk: z.string().nullable(),
  nama_produk: z.string().nullable(),
  kode_kategori: z.string().nullable(),
  nama_kategori: z.string().nullable(),
  harga_asli: z.number().nullable(),
  harga_satuan: z.number().nullable(),
  kuantitas: z.number().nullable(),
  subtotal: z.number().nullable(),
  is_inovasi: z.boolean().nullable(),
  tahun_anggaran: z.number().int().nullable(),
});

const EkatalogDetailSchema = DetailMetaSchema.extend({
  pesanan: EkatalogOrderSchema.nullable(),
  items: z.array(EkatalogItemSchema),
});

const TenderDetailSchema = DetailMetaSchema.extend({
  detail: z.record(z.string(), z.unknown()).nullable(),
  jadwal: z.array(z.record(z.string(), z.unknown())).nullable(),
});

function recordArray(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v));
}

function normalizeEkatalogPesanan(detail: unknown): z.infer<typeof EkatalogOrderSchema> | null {
  if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return null;
  const raw = (detail as Record<string, unknown>).pesanan;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const p = raw as Record<string, unknown>;
  return {
    order_id: textOrNull(p.order_id),
    jenis_klpd: textOrNull(p.jenis_klpd),
    nama_klpd: textOrNull(p.nama_klpd),
    nama_satker: textOrNull(p.nama_satker),
    nama_paket: textOrNull(p.nama_paket),
    jenis_pengadaan: textOrNull(p.jenis_pengadaan),
    metode_pengadaan: textOrNull(p.metode_pengadaan),
    lokasi: parseLokasi(p.lokasi),
    data_rup: recordArray(p.data_rup),
  };
}

const LineSchema = z
  .object({
    id: z.number().int(),
    institution: z.object({
      code: z.string().nullable().openapi({ description: 'Matched K/L/PD code; null = not linked' }),
      name_in_source: z.string().openapi({ example: 'KAB. TEGAL' }),
    }),
    satker: z.object({ name: z.string(), code: z.string().nullable() }),
    kode_paket: z.string().openapi({ description: 'Package/order id in INAPROC' }),
    kode_rups: z.array(z.string()).openapi({ description: 'Kode RUP (link to SiRUP / OCDS)' }),
    year: z.number().int(),
    sumber_transaksi: z.string().openapi({ example: 'E-Katalog Versi 6.0' }),
    sumber_dana: z.string().nullable(),
    supplier_name: z.string().nullable(),
    metode_pengadaan: z.string().nullable(),
    jenis_pengadaan: z.string().nullable(),
    nama: z.string().openapi({ description: 'Package name, or the item name on a line of a multi-line E-Katalog 5.0 order' }),
    line: z.object({ no: z.number().int(), of: z.number().int() }).openapi({ description: 'Position of this row in its order (1 of 1 = single-row package)' }),
    status_paket: z.string().nullable(),
    tahapan_pengadaan: z.string().nullable(),
    nilai_pagu: z.number().nullable(),
    total_nilai: z.number().nullable(),
    nilai_pdn: z.number().nullable(),
    nilai_umk: z.number().nullable(),
    is_tahun_jamak: z.boolean().nullable(),
    informasi_tahun_jamak: z.string().nullable(),
    inaproc_url: z.string().nullable(),
    provenance: z.object({
      source_id: z.literal('inaproc'),
      file_name: z.string(),
      downloaded_at: z.string().nullable(),
      ingestion_run_id: z.number().int(),
    }),
  })
  .openapi('RealizationLine');

const CoverageRowSchema = z.object({
  institution: z.object({ code: z.string().nullable(), name: z.string().nullable(), name_in_source: z.string() }),
  year: z.number().int(),
  sumber_transaksi: z.string(),
  rows: z.number().int(),
  total_nilai: z.number().nullable(),
  downloaded_at: z.string().nullable(),
});

function toLine(r: Record<string, any>): z.infer<typeof LineSchema> {
  return {
    id: Number(r.id),
    institution: { code: r.institution_code, name_in_source: r.institution_name },
    satker: { name: r.satker_name, code: r.satker_code },
    kode_paket: r.kode_paket,
    kode_rups: r.kode_rups ?? [],
    year: r.year,
    sumber_transaksi: r.sumber_transaksi,
    sumber_dana: r.sumber_dana,
    supplier_name: r.supplier_name,
    metode_pengadaan: r.metode_pengadaan,
    jenis_pengadaan: r.jenis_pengadaan,
    nama: r.nama,
    line: { no: r.line_no, of: r.lines_in_order },
    status_paket: r.status_paket,
    tahapan_pengadaan: r.tahapan_pengadaan,
    nilai_pagu: num(r.nilai_pagu),
    total_nilai: num(r.total_nilai),
    nilai_pdn: num(r.nilai_pdn),
    nilai_umk: num(r.nilai_umk),
    is_tahun_jamak: typeof r.is_tahun_jamak === 'boolean' ? r.is_tahun_jamak : null,
    informasi_tahun_jamak: r.informasi_tahun_jamak ?? null,
    inaproc_url: inaprocDetailUrl(r.sumber_transaksi, r.kode_paket, r.year),
    provenance: {
      source_id: 'inaproc',
      file_name: r.file_name,
      downloaded_at: iso(r.downloaded_at),
      ingestion_run_id: Number(r.ingestion_run_id),
    },
  };
}

async function readCoverage(sql: Sql, code?: string) {
  const rows = await sql`
    select s.institution_code, i.name, s.institution_name, s.year, s.sumber_transaksi, s.rows, s.total_nilai, s.downloaded_at
    from inaproc_realisasi_scopes s left join institutions i on i.code = s.institution_code
    ${code ? sql`where s.institution_code = ${code}` : sql``}
    order by s.institution_name, s.year desc, s.total_nilai desc nulls last`;
  return rows.map((r) => ({
    institution: { code: r.institution_code, name: r.name, name_in_source: r.institution_name },
    year: r.year,
    sumber_transaksi: r.sumber_transaksi,
    rows: r.rows,
    total_nilai: num(r.total_nilai),
    downloaded_at: iso(r.downloaded_at),
  }));
}

const Group = z.object({ value: z.string().nullable(), orders: z.number().int(), lines: z.number().int(), total_nilai: z.number().nullable() });

function realisasiWhere(sql: Sql, p: Record<string, any>) {
  const institutions = parseInstitutionCodes(p.institution);
  const kinds = parseJenisInstansiKinds(p.jenis_instansi);
  const satkers = splitFilterList(p.satker);
  const sources = splitFilterList(p.sumber_transaksi);
  const funds = splitFilterList(p.sumber_dana);
  const methods = splitFilterList(p.metode_pengadaan);
  const statuses = splitFilterList(p.status_paket ?? p.status);
  const jenisPengadaan = splitFilterList(p.jenis_pengadaan);
  const tahapan = splitFilterList(p.tahapan_pengadaan);
  const tahunJamak = parseTahunJamakFilter(p.is_tahun_jamak);
  const paketQuery = (p.search_paket ?? p.q ?? '').trim();
  const penyediaQuery = (p.search_penyedia ?? p.supplier ?? '').trim();
  const rupCodes = splitFilterList(p.search_kode_rup);
  if (p.kode_rup && !rupCodes.includes(p.kode_rup)) rupCodes.push(p.kode_rup);
  const like = (value: string) => `%${value.replace(/[\\%_]/g, '\\$&')}%`;

  return sql`where true
    ${p.year ? sql`and l.year = ${p.year}` : sql``}
    ${institutions.length ? sql`and l.institution_code = any(${institutions}::text[])` : sql``}
    ${kinds.length ? sql`and i.kind = any(${kinds}::text[])` : sql``}
    ${satkers.length ? sql`and l.satker_code = any(${satkers}::text[])` : sql``}
    ${sources.length ? sql`and l.sumber_transaksi = any(${sources}::text[])` : sql``}
    ${
      funds.length
        ? sql`and exists (
            select 1 from unnest(regexp_split_to_array(regexp_replace(coalesce(l.sumber_dana, ''), ';', ',', 'g'), ',')) as _sd(v)
            where btrim(_sd.v) = any(${funds}::text[])
          )`
        : sql``
    }
    ${methods.length ? sql`and l.metode_pengadaan = any(${methods}::text[])` : sql``}
    ${statuses.length ? sql`and l.status_paket = any(${statuses}::text[])` : sql``}
    ${jenisPengadaan.length ? sql`and l.jenis_pengadaan = any(${jenisPengadaan}::text[])` : sql``}
    ${tahapan.length ? sql`and l.tahapan_pengadaan = any(${tahapan}::text[])` : sql``}
    ${tahunJamak !== null ? sql`and l.is_tahun_jamak = ${tahunJamak}` : sql``}
    ${paketQuery ? sql`and l.nama ilike ${like(paketQuery)}` : sql``}
    ${penyediaQuery ? sql`and l.supplier_name ilike ${like(penyediaQuery)}` : sql``}
    ${p.search_kode ? sql`and l.kode_paket = ${String(p.search_kode)}` : sql``}
    ${rupCodes.length ? sql`and l.kode_rups && ${rupCodes}::text[]` : sql``}
    ${p.kode_paket ? sql`and l.kode_paket = ${p.kode_paket}` : sql``}
    ${p.min_nilai !== undefined ? sql`and l.total_nilai >= ${p.min_nilai}` : sql``}
    ${p.max_nilai !== undefined ? sql`and l.total_nilai <= ${p.max_nilai}` : sql``}`;
}

function realisasiOrder(sql: Sql, p: Record<string, any>) {
  const sort = resolveRealisasiSort(p);
  const dir = sort.direction === 'asc' ? sql`asc` : sql`desc`;
  return sql`${sql(sort.column)} ${dir} nulls last, l.id`;
}

const RealizationFilterFields = {
  institution: z.string().trim().max(2000).optional().openapi({ example: 'D142', description: 'Kode K/L/PD; pisahkan dengan koma untuk beberapa nilai' }),
  year: z.coerce.number().int().min(2018).max(2100).optional(),
  jenis_instansi: z.string().trim().max(300).optional().openapi({ description: 'Kode jenis instansi (1=Kementerian, 2=Lembaga, 3=Provinsi, 4=Kabupaten, 5=Kota) atau nama kind; pisahkan koma' }),
  satker: z.string().trim().max(2000).optional().openapi({ description: 'Kode satuan kerja; pisahkan koma' }),
  sumber_transaksi: z.string().trim().max(1000).optional().openapi({ description: 'Nama sumber transaksi; pisahkan koma untuk beberapa nilai' }),
  sumber_dana: z.string().trim().max(500).optional().openapi({ description: 'Sumber dana; pisahkan koma; cocok dengan token dalam nilai multi-sumber (mis. APBD;APBDP)' }),
  metode_pengadaan: z.string().trim().max(500).optional().openapi({ description: 'Metode pengadaan; pisahkan koma' }),
  status: z.string().trim().max(500).optional().openapi({ description: 'Alias lama untuk status_paket' }),
  status_paket: z.string().trim().max(500).optional().openapi({ description: 'Status paket; pisahkan koma' }),
  jenis_pengadaan: z.string().trim().max(500).optional().openapi({ description: 'Jenis pengadaan; pisahkan koma' }),
  tahapan_pengadaan: z.string().trim().max(500).optional().openapi({ description: 'Tahapan pengadaan; pisahkan koma' }),
  is_tahun_jamak: z.enum(['Ya', 'No', 'Tidak', 'true', 'false', '1', '0']).optional().openapi({ description: 'Tahun jamak: Ya/No (dashboard) atau true/false' }),
  q: z.string().trim().min(2).max(100).optional().openapi({ description: 'Cari nama paket/barang (alias search_paket)' }),
  search_paket: z.string().trim().min(2).max(100).optional().openapi({ description: 'Cari nama paket/barang' }),
  search_kode: z.string().trim().min(1).max(80).optional().openapi({ description: 'Cari kode paket persis' }),
  search_kode_rup: z.string().trim().min(1).max(200).optional().openapi({ description: 'Satu atau beberapa kode RUP persis; pisahkan koma' }),
  search_penyedia: z.string().trim().min(2).max(100).optional().openapi({ description: 'Cari bagian nama penyedia (alias supplier)' }),
  supplier: z.string().trim().min(2).max(100).optional().openapi({ description: 'Cari bagian nama penyedia' }),
  kode_paket: z.string().max(80).optional(),
  kode_rup: z.string().regex(/^\d{1,12}$/).optional(),
  min_nilai: z.coerce.number().min(0).optional(),
  max_nilai: z.coerce.number().min(0).optional(),
  sort_by: z.enum(['nama_paket', 'total_nilai', 'nilai_pdn', 'nilai_umk', 'nilai_pagu']).optional().openapi({ description: 'Kolom urutan; default total_nilai' }),
  sort_dir: z.enum(['asc', 'desc']).optional().openapi({ description: 'Arah urutan; default desc' }),
  order: z.enum(['nilai_desc', 'nilai_asc']).optional().openapi({ description: 'Alias lama untuk urutan total_nilai' }),
};

export const REALIZATION_LIVE_NOTES = [
  'Sumber: Data INAPROC (LKPP) — diambil secara langsung (on the fly) dari dashboard publik data.inaproc.id/realisasi dengan cache singkat.',
  'Tahun anggaran default adalah tahun berjalan (WIB). Data mencakup seluruh K/L/PD yang tercatat pada tahun tersebut di INAPROC.',
  'total_nilai adalah nilai tercatat paket/pesanan (bukan harga satuan dan bukan nilai kontrak). nilai_pagu adalah rencana (pagu) dan sering 0 pada baris katalog.',
  'Pagination pada mode langsung memakai cursor (next_cursor) dari INAPROC.',
];

const LiveLineSchema = z
  .object({
    id: z.string(),
    institution: z.object({
      code: z.string().nullable(),
      name_in_source: z.string(),
    }),
    satker: z.object({ name: z.string(), code: z.string().nullable() }),
    kode_paket: z.string(),
    kode_rups: z.array(z.string()),
    year: z.number().int(),
    sumber_transaksi: z.string(),
    sumber_dana: z.string().nullable(),
    supplier_name: z.string().nullable(),
    metode_pengadaan: z.string().nullable(),
    jenis_pengadaan: z.string().nullable(),
    nama: z.string(),
    line: z.object({ no: z.number().int(), of: z.number().int() }),
    status_paket: z.string().nullable(),
    tahapan_pengadaan: z.string().nullable(),
    nilai_pagu: z.number().nullable(),
    total_nilai: z.number().nullable(),
    nilai_pdn: z.number().nullable(),
    nilai_umk: z.number().nullable(),
    is_tahun_jamak: z.boolean().nullable(),
    informasi_tahun_jamak: z.string().nullable(),
    inaproc_url: z.string().nullable(),
  })
  .openapi('LiveRealizationLine');

const LiveProvenanceSchema = z.object({
  source_id: z.literal('inaproc'),
  source_url: z.string(),
  fetched_at: z.string(),
  mode: z.literal('live'),
});

const LiveFilterQueryFields = {
  year: z.coerce.number().int().min(LIVE_REALISASI_MIN_YEAR).max(2100).optional().openapi({ description: 'Tahun anggaran; default tahun berjalan (WIB)' }),
  jenis_instansi: z.string().trim().max(300).optional().openapi({ description: 'Kode jenis instansi (1..5) atau kind; pisahkan koma' }),
  institution: z.string().trim().max(2000).optional().openapi({ description: 'Kode K/L/PD; pisahkan koma' }),
  satker: z.string().trim().max(2000).optional().openapi({ description: 'Kode satuan kerja; pisahkan koma' }),
  sumber_transaksi: z.string().trim().max(1000).optional().openapi({ description: 'Kode atau nama sumber transaksi; pisahkan koma' }),
  sumber_dana: z.string().trim().max(500).optional().openapi({ description: 'Sumber dana; pisahkan koma' }),
  metode_pengadaan: z.string().trim().max(500).optional().openapi({ description: 'Metode pengadaan; pisahkan koma' }),
  status_paket: z.string().trim().max(500).optional().openapi({ description: 'Status paket; pisahkan koma' }),
  status: z.string().trim().max(500).optional().openapi({ description: 'Alias untuk status_paket' }),
  is_tahun_jamak: z.enum(['Ya', 'No', 'Tidak', 'true', 'false', '1', '0']).optional(),
  q: z.string().trim().max(100).optional().openapi({ description: 'Cari nama paket/barang (alias search_paket)' }),
  search_paket: z.string().trim().max(100).optional(),
  search_penyedia: z.string().trim().max(100).optional(),
  supplier: z.string().trim().max(100).optional().openapi({ description: 'Alias search_penyedia' }),
  search_kode: z.string().trim().max(80).optional(),
  kode_paket: z.string().trim().max(80).optional(),
  search_kode_rup: z.string().trim().max(200).optional(),
  kode_rup: z.string().trim().max(200).optional(),
  sort_by: z.enum(['nama_paket', 'total_nilai', 'nilai_pdn', 'nilai_umk', 'nilai_pagu']).optional(),
  sort_dir: z.enum(['asc', 'desc']).optional(),
  order: z.enum(['nilai_desc', 'nilai_asc']).optional(),
};

const ValueCountSchema = z.object({ value: z.string(), count: z.number().int() });
const LabeledCountSchema = z.object({ value: z.string(), label: z.string(), count: z.number().int() });
const OptionSchema = z.object({ value: z.string(), label: z.string() });

export function realizationRoutes(sql: Sql) {
  const app = new OpenAPIHono();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/realization/live',
      tags: ['Realization (INAPROC)'],
      summary: 'Browse & filter INAPROC Realisasi on the fly (default: current year)',
      description: REALIZATION_LIVE_NOTES.map((n) => `- ${n}`).join('\n'),
      request: {
        query: z.object({
          ...LiveFilterQueryFields,
          limit: z.coerce.number().int().min(1).max(100).default(20),
          page: z.coerce.number().int().min(1).default(1),
          cursor: z.string().max(400).optional(),
        }),
      },
      responses: {
        200: {
          description: 'Live page from INAPROC',
          content: {
            'application/json': {
              schema: z.object({
                data: z.array(LiveLineSchema),
                meta: z.object({
                  total: z.number().int(),
                  page: z.number().int(),
                  limit: z.number().int(),
                  has_more: z.boolean(),
                  next_cursor: z.string().nullable(),
                  year: z.number().int(),
                  last_update: z.string().nullable(),
                }),
                provenance: LiveProvenanceSchema,
                notes: z.array(z.string()),
              }),
            },
          },
        },
        502: { description: 'Upstream error', content: { 'application/json': { schema: ErrorSchema } } },
        503: { description: 'Upstream rate limited', content: { 'application/json': { schema: ErrorSchema } } },
        504: { description: 'Upstream timeout', content: { 'application/json': { schema: ErrorSchema } } },
      },
    }),
    async (c) => {
      const p = c.req.valid('query');
      try {
        const result = await fetchLiveRealisasiTable(sql, p);
        return c.json({ ...result, notes: REALIZATION_LIVE_NOTES }, 200);
      } catch (err) {
        if (err instanceof LiveInaprocError) {
          return c.json({ error: { code: err.code, message: err.message } }, err.status);
        }
        throw err;
      }
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/realization/live/summary',
      tags: ['Realization (INAPROC)'],
      summary: 'Live filtered totals (jumlah_paket, total_nilai) from INAPROC',
      request: { query: z.object(LiveFilterQueryFields) },
      responses: {
        200: {
          description: 'Live summary',
          content: {
            'application/json': {
              schema: z.object({
                data: z.object({
                  jumlah_paket: z.number().int(),
                  total_nilai: z.number().nullable(),
                  year: z.number().int(),
                  last_update: z.string().nullable(),
                }),
                provenance: LiveProvenanceSchema,
                notes: z.array(z.string()),
              }),
            },
          },
        },
        502: { description: 'Upstream error', content: { 'application/json': { schema: ErrorSchema } } },
        503: { description: 'Upstream rate limited', content: { 'application/json': { schema: ErrorSchema } } },
        504: { description: 'Upstream timeout', content: { 'application/json': { schema: ErrorSchema } } },
      },
    }),
    async (c) => {
      const p = c.req.valid('query');
      try {
        const result = await fetchLiveRealisasiSummary(p);
        return c.json({ ...result, notes: REALIZATION_LIVE_NOTES }, 200);
      } catch (err) {
        if (err instanceof LiveInaprocError) {
          return c.json({ error: { code: err.code, message: err.message } }, err.status);
        }
        throw err;
      }
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/realization/live/facets',
      tags: ['Realization (INAPROC)'],
      summary: 'Live filter dropdown options from INAPROC',
      request: {
        query: z.object({
          year: z.coerce.number().int().min(LIVE_REALISASI_MIN_YEAR).max(2100).optional(),
          jenis_instansi: z.string().trim().max(300).optional(),
          institution: z.string().trim().max(2000).optional(),
          sumber_transaksi: z.string().trim().max(1000).optional(),
        }),
      },
      responses: {
        200: {
          description: 'Live filter options',
          content: {
            'application/json': {
              schema: z.object({
                data: z.object({
                  default_year: z.number().int(),
                  tahun: z.array(z.number().int()),
                  jenis_instansi: z.array(z.object({ value: z.string(), kind: z.string(), label: z.string() })),
                  instansi: z.array(OptionSchema),
                  satker: z.array(OptionSchema),
                  sumber_transaksi: z.array(OptionSchema),
                  sumber_dana: z.array(OptionSchema),
                  metode_pengadaan: z.array(OptionSchema),
                  status_paket: z.array(OptionSchema),
                  tahun_jamak: z.array(OptionSchema),
                  last_update: z.string().nullable(),
                }),
                notes: z.array(z.string()),
              }),
            },
          },
        },
      },
    }),
    async (c) => {
      const q = c.req.valid('query');
      const result = await fetchLiveRealisasiFacets(sql, q);
      return c.json({ ...result, notes: REALIZATION_LIVE_NOTES }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/realization/coverage',
      tags: ['Realization (INAPROC)'],
      summary: 'Which INAPROC Realisasi exports are loaded',
      responses: {
        200: {
          description: 'Loaded scopes',
          content: {
            'application/json': {
              schema: z.object({
                data: z.array(CoverageRowSchema),
                totals: z.object({ institutions: z.number().int(), rows: z.number().int(), total_nilai: z.number().nullable() }),
                notes: z.array(z.string()),
              }),
            },
          },
        },
      },
    }),
    async (c) => {
      const data = await readCoverage(sql);
      return c.json(
        {
          data,
          totals: {
            institutions: new Set(data.map((d) => d.institution.name_in_source)).size,
            rows: data.reduce((s, d) => s + d.rows, 0),
            total_nilai: data.length ? data.reduce((s, d) => s + (d.total_nilai ?? 0), 0) : null,
          },
          notes: REALIZATION_NOTES,
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/realization/facets',
      tags: ['Realization (INAPROC)'],
      summary: 'Values and counts for the INAPROC Realisasi filters (dropdown options)',
      description:
        'Options are computed from the loaded inaproc_realisasi_lines rows (see /realization/coverage). ' +
        'Counts are row counts. For satker, pass institution; status_paket can be narrowed with sumber_transaksi. ' +
        'eselon is not present in the INAPROC CSV export and is returned empty.',
      request: {
        query: z.object({
          year: z.coerce.number().int().min(2018).max(2100).optional(),
          jenis_instansi: z.string().trim().max(300).optional(),
          institution: z.string().trim().max(2000).optional().openapi({ description: 'Kode K/L/PD (pisahkan koma) — narrows satker options' }),
          sumber_transaksi: z.string().trim().max(1000).optional().openapi({ description: 'Narrows status_paket options (pisahkan koma)' }),
        }),
      },
      responses: {
        200: {
          description: 'Filter options',
          content: {
            'application/json': {
              schema: z.object({
                data: z.object({
                  tahun: z.array(z.object({ value: z.number().int(), count: z.number().int() })),
                  jenis_instansi: z.array(z.object({ value: z.string(), kind: z.string(), label: z.string(), count: z.number().int() })),
                  instansi: z.array(z.object({ value: z.string(), label: z.string(), name_in_source: z.string().nullable(), count: z.number().int() })),
                  satker: z.array(LabeledCountSchema),
                  sumber_transaksi: z.array(ValueCountSchema),
                  sumber_dana: z.array(ValueCountSchema),
                  metode_pengadaan: z.array(ValueCountSchema),
                  jenis_pengadaan: z.array(ValueCountSchema),
                  status_paket: z.array(ValueCountSchema),
                  tahun_jamak: z.array(z.object({ value: z.string(), label: z.string(), count: z.number().int() })),
                  eselon: z.array(LabeledCountSchema),
                }),
                notes: z.array(z.string()),
              }),
            },
          },
        },
      },
    }),
    async (c) => {
      const q = c.req.valid('query');
      const year = q.year;
      const kinds = parseJenisInstansiKinds(q.jenis_instansi);
      const insts = parseInstitutionCodes(q.institution);
      const sources = splitFilterList(q.sumber_transaksi);
      const base = (opts: { inst?: boolean; sumber?: boolean } = {}) => sql`where true
        ${year ? sql`and l.year = ${year}` : sql``}
        ${kinds.length ? sql`and i.kind = any(${kinds}::text[])` : sql``}
        ${opts.inst && insts.length ? sql`and l.institution_code = any(${insts}::text[])` : sql``}
        ${opts.sumber && sources.length ? sql`and l.sumber_transaksi = any(${sources}::text[])` : sql``}`;
      const from = sql`from inaproc_realisasi_lines l left join institutions i on i.code = l.institution_code`;

      const [years, jenisRows, instRows, satkerRows, sumberRows, fundRows, methodRows, jenisPengRows, statusRows, jamakRows] =
        await Promise.all([
          sql`select l.year as value, count(*)::int as count from inaproc_realisasi_lines l group by 1 order by 1 desc`,
          sql`select i.kind as kind, count(*)::int as count from inaproc_realisasi_lines l left join institutions i on i.code = l.institution_code
              where true ${year ? sql`and l.year = ${year}` : sql``} and i.kind is not null group by 1`,
          sql`select l.institution_code as value, coalesce(i.name, l.institution_name) as label, l.institution_name as name_in_source, count(*)::int as count
              ${from} ${base()} and l.institution_code is not null group by 1, 2, 3 order by 2`,
          insts.length
            ? sql`select l.satker_code as value, min(l.satker_name) as label, count(*)::int as count
                  ${from} ${base({ inst: true })} and l.satker_code is not null group by 1 order by 2`
            : Promise.resolve([]),
          sql`select l.sumber_transaksi as value, count(*)::int as count ${from} ${base({ inst: true })}
              and l.sumber_transaksi is not null group by 1 order by 2 desc, 1`,
          sql`select btrim(s.value) as value, count(*)::int as count
              from (select regexp_split_to_table(regexp_replace(coalesce(l.sumber_dana, ''), ';', ',', 'g'), ',') as value
                    ${from} ${base({ inst: true })}) s
              where btrim(s.value) <> '' group by 1 order by 2 desc, 1`,
          sql`select l.metode_pengadaan as value, count(*)::int as count ${from} ${base({ inst: true })}
              and l.metode_pengadaan is not null and l.metode_pengadaan <> '' group by 1 order by 2 desc, 1`,
          sql`select l.jenis_pengadaan as value, count(*)::int as count ${from} ${base({ inst: true })}
              and l.jenis_pengadaan is not null and l.jenis_pengadaan <> '' group by 1 order by 2 desc, 1`,
          sql`select l.status_paket as value, count(*)::int as count ${from} ${base({ inst: true, sumber: true })}
              and l.status_paket is not null and l.status_paket <> '' group by 1 order by 2 desc, 1`,
          sql`select l.is_tahun_jamak as value, count(*)::int as count ${from} ${base({ inst: true })}
              group by 1`,
        ]);

      const jenisCounts = new Map<string, number>();
      for (const row of jenisRows as any[]) jenisCounts.set(String(row.kind), Number(row.count));
      const tahunJamakCounts = new Map<string, number>();
      for (const row of jamakRows as any[]) tahunJamakCounts.set(String(row.value), Number(row.count));
      const pairs = (rows: any[]) => rows.map((r) => ({ value: String(r.value), count: Number(r.count) }));
      const labeled = (rows: any[]) => rows.map((r) => ({ value: String(r.value), label: String(r.label ?? r.value), count: Number(r.count) }));

      return c.json(
        {
          data: {
            tahun: (years as any[]).map((r) => ({ value: Number(r.value), count: Number(r.count) })),
            jenis_instansi: JENIS_INSTANSI_OPTIONS.map((opt) => ({
              value: opt.value,
              kind: opt.kind,
              label: opt.label,
              count: jenisCounts.get(opt.kind) ?? 0,
            })),
            instansi: (instRows as any[]).map((r) => ({
              value: String(r.value),
              label: String(r.label),
              name_in_source: r.name_in_source ?? null,
              count: Number(r.count),
            })),
            satker: labeled(satkerRows as any[]),
            sumber_transaksi: pairs(sumberRows as any[]),
            sumber_dana: pairs(fundRows as any[]),
            metode_pengadaan: pairs(methodRows as any[]),
            jenis_pengadaan: pairs(jenisPengRows as any[]),
            status_paket: pairs(statusRows as any[]),
            tahun_jamak: [
              { value: 'Ya', label: 'Ya', count: tahunJamakCounts.get('true') ?? 0 },
              { value: 'No', label: 'Tidak', count: tahunJamakCounts.get('false') ?? 0 },
            ],
            eselon: [],
          },
          notes: REALIZATION_NOTES,
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/realization/summary',
      tags: ['Realization (INAPROC)'],
      summary: 'Filtered totals for INAPROC Realisasi rows',
      description: 'Totals over the rows matching the same filters as GET /realization.',
      request: { query: z.object(RealizationFilterFields) },
      responses: {
        200: {
          description: 'Summary',
          content: {
            'application/json': {
              schema: z.object({
                data: z.object({
                  rows: z.number().int().openapi({ description: 'Number of matching order lines (registry rows)' }),
                  orders: z.number().int().openapi({ description: 'Distinct (sumber_transaksi, kode_paket) pairs' }),
                  total_nilai: z.number().nullable(),
                  nilai_pdn: z.number().nullable(),
                  nilai_umk: z.number().nullable(),
                  nilai_pagu: z.number().nullable(),
                }),
                notes: z.array(z.string()),
              }),
            },
          },
        },
      },
    }),
    async (c) => {
      const p = c.req.valid('query');
      const where = realisasiWhere(sql, p);
      const [tot] = await sql`
        select count(*)::int as rows, count(distinct (l.sumber_transaksi, l.kode_paket))::int as orders,
               sum(l.total_nilai) as total_nilai, sum(l.nilai_pdn) as nilai_pdn, sum(l.nilai_umk) as nilai_umk,
               sum(l.nilai_pagu) as nilai_pagu
        from inaproc_realisasi_lines l left join institutions i on i.code = l.institution_code ${where}`;
      return c.json(
        {
          data: {
            rows: tot?.rows ?? 0,
            orders: tot?.orders ?? 0,
            total_nilai: num(tot?.total_nilai),
            nilai_pdn: num(tot?.nilai_pdn),
            nilai_umk: num(tot?.nilai_umk),
            nilai_pagu: num(tot?.nilai_pagu),
          },
          notes: REALIZATION_NOTES,
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/realization',
      tags: ['Realization (INAPROC)'],
      summary: 'Search INAPROC Realisasi packages and order lines',
      description: REALIZATION_NOTES.map((n) => `- ${n}`).join('\n'),
      request: {
        query: PaginationQuery.extend(RealizationFilterFields),
      },
      responses: {
        200: {
          description: 'Rows',
          content: {
            'application/json': {
              schema: z.object({ data: z.array(LineSchema), meta: PageMetaSchema, notes: z.array(z.string()) }),
            },
          },
        },
      },
    }),
    async (c) => {
      const p = c.req.valid('query');
      const where = realisasiWhere(sql, p);
      const order = realisasiOrder(sql, p);
      const [rows, [count]] = await Promise.all([
        sql`
          select l.*, f.file_name, f.downloaded_at
          from inaproc_realisasi_lines l
          left join institutions i on i.code = l.institution_code
          join inaproc_realisasi_files f on f.sha256 = l.file_sha256
          ${where} order by ${order} limit ${p.limit} offset ${p.offset}`,
        sql`select count(*)::int as total from inaproc_realisasi_lines l left join institutions i on i.code = l.institution_code ${where}`,
      ]);
      return c.json(
        { data: rows.map(toLine), meta: { total: count!.total, limit: p.limit, offset: p.offset }, notes: REALIZATION_NOTES },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/institutions/{code}/realization',
      tags: ['Realization (INAPROC)'],
      summary: 'INAPROC Realisasi summary of one institution and year',
      description: REALIZATION_NOTES.map((n) => `- ${n}`).join('\n'),
      request: {
        params: z.object({ code: z.string().regex(/^[A-Z]{1,3}\d{1,5}$/).openapi({ example: 'D142' }) }),
        query: z.object({
          year: z.coerce.number().int().min(2018).max(2100).optional().openapi({ description: 'Default: latest loaded year' }),
        }),
      },
      responses: {
        200: {
          description: 'Summary (loaded = false when no export of this institution is loaded)',
          content: {
            'application/json': {
              schema: z.object({
                data: z.object({
                  institution: z.object({ code: z.string(), name: z.string() }),
                  loaded: z.boolean(),
                  year: z.number().int().nullable(),
                  available_years: z.array(z.number().int()),
                  orders: z.number().int(),
                  lines: z.number().int(),
                  total_nilai: z.number().nullable(),
                  nilai_pdn: z.number().nullable(),
                  pdn_share: z.number().nullable(),
                  nilai_umk: z.number().nullable(),
                  by_sumber_transaksi: z.array(Group),
                  by_status: z.array(Group),
                  by_jenis_pengadaan: z.array(Group),
                  top_suppliers: z.array(
                    z.object({ name: z.string(), orders: z.number().int(), total_nilai: z.number().nullable(), share: z.number().nullable() }),
                  ),
                  lkpp_comparison: z
                    .object({
                      year: z.number().int(),
                      lkpp_realization_value: z.number().nullable(),
                      loaded_share: z.number().nullable().openapi({ description: 'total_nilai of the loaded export ÷ LKPP realisation total (same year)' }),
                    })
                    .nullable(),
                }),
                coverage: z.array(CoverageRowSchema),
                notes: z.array(z.string()),
              }),
            },
          },
        },
        404: { description: 'Unknown institution', content: { 'application/json': { schema: ErrorSchema } } },
      },
    }),
    async (c) => {
      const { code } = c.req.valid('param');
      const [inst] = await sql`select code, name from institutions where code = ${code}`;
      if (!inst) return c.json({ error: { code: 'not_found', message: `Institution ${code} not found` } }, 404);

      const coverage = await readCoverage(sql, code);
      const years = [...new Set(coverage.map((r) => r.year))].sort((a, b) => b - a);
      const year = c.req.valid('query').year ?? years[0] ?? null;
      const empty = {
        institution: { code: inst.code, name: inst.name },
        loaded: false,
        year,
        available_years: years,
        orders: 0,
        lines: 0,
        total_nilai: null,
        nilai_pdn: null,
        pdn_share: null,
        nilai_umk: null,
        by_sumber_transaksi: [],
        by_status: [],
        by_jenis_pengadaan: [],
        top_suppliers: [],
        lkpp_comparison: null,
      };
      if (year === null || !years.includes(year)) {
        // Not loaded yet: it may be harvested on request, so this answer must not be cached.
        c.header('Cache-Control', 'no-store');
        return c.json({ data: empty, coverage, notes: REALIZATION_NOTES }, 200);
      }

      const scope = sql`from inaproc_realisasi_lines where institution_code = ${code} and year = ${year}`;
      const group = (col: string) => sql`
        select ${sql(col)} as value, count(distinct (sumber_transaksi, kode_paket))::int as orders,
               count(*)::int as lines, sum(total_nilai) as total_nilai
        ${scope} group by 1 order by total_nilai desc nulls last`;
      const [[tot], bySumber, byStatus, byJenis, suppliers, [lkpp]] = await Promise.all([
        sql`select count(distinct (sumber_transaksi, kode_paket))::int as orders, count(*)::int as lines,
                   sum(total_nilai) as total, sum(nilai_pdn) as pdn, sum(nilai_umk) as umk ${scope}`,
        group('sumber_transaksi'),
        group('status_paket'),
        group('jenis_pengadaan'),
        sql`select supplier_name as name, count(distinct (sumber_transaksi, kode_paket))::int as orders, sum(total_nilai) as total_nilai
            ${scope} and supplier_name is not null group by 1 order by 3 desc nulls last limit 10`,
        sql`select sum(value) as value from lkpp_aggregates
            where institution_code = ${code} and year = ${year} and metric = 'realization_value_idr'`,
      ]);
      const total = num(tot!.total);
      const pdn = num(tot!.pdn);
      const lkppValue = num(lkpp?.value);
      const toGroup = (r: Record<string, any>) => ({ value: r.value, orders: r.orders, lines: r.lines, total_nilai: num(r.total_nilai) });
      return c.json(
        {
          data: {
            ...empty,
            loaded: true,
            orders: tot!.orders,
            lines: tot!.lines,
            total_nilai: total,
            nilai_pdn: pdn,
            pdn_share: total && pdn !== null ? pdn / total : null,
            nilai_umk: num(tot!.umk),
            by_sumber_transaksi: bySumber.map(toGroup),
            by_status: byStatus.map(toGroup),
            by_jenis_pengadaan: byJenis.map(toGroup),
            top_suppliers: suppliers.map((s) => ({
              name: s.name,
              orders: s.orders,
              total_nilai: num(s.total_nilai),
              share: total && s.total_nilai !== null ? Number(s.total_nilai) / total : null,
            })),
            lkpp_comparison:
              lkppValue !== null ? { year, lkpp_realization_value: lkppValue, loaded_share: total !== null && lkppValue ? total / lkppValue : null } : null,
          },
          coverage: coverage.filter((r) => r.year === year),
          notes: REALIZATION_NOTES,
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/realization/{kode_paket}/detail',
      tags: ['Realization (INAPROC)'],
      summary: 'Captured package detail (E-Katalog 6.0 items, Tender detail + schedule)',
      description: REALIZATION_DETAIL_NOTES.map((n) => `- ${n}`).join('\n'),
      request: {
        params: z.object({
          kode_paket: z
            .string()
            .regex(/^[A-Za-z0-9_-]{1,80}$/)
            .openapi({ example: '01K99F2KVQY66E2XY51WYG63S6' }),
        }),
        query: z.object({
          year: z.coerce.number().int().min(2018).max(2100).optional(),
          sumber_transaksi: z.string().trim().max(100).optional(),
        }),
      },
      responses: {
        200: {
          description: 'Captured details; kinds are null when not captured yet',
          content: {
            'application/json': {
              schema: z.object({
                data: z.object({
                  kode_paket: z.string(),
                  ekatalog: EkatalogDetailSchema.nullable(),
                  tender: TenderDetailSchema.nullable(),
                }),
                notes: z.array(z.string()),
              }),
            },
          },
        },
        400: { description: 'Invalid kode_paket', content: { 'application/json': { schema: ErrorSchema } } },
      },
    }),
    async (c) => {
      const { kode_paket } = c.req.valid('param');
      const { year, sumber_transaksi } = c.req.valid('query');
      // A missing detail of an E-Katalog 6.0 / Tender package is fetched now (≤ ~4 s).
      await ensureDetailLive(sql, kode_paket, { year, sumber_transaksi });
      const rows = await sql<Record<string, any>[]>`
        select id, kode_paket, detail_kind, sumber_transaksi, year, institution_code, has_detail,
               detail, jadwal, source_url, fetched_at, ingestion_run_id
        from inaproc_realisasi_details where kode_paket = ${kode_paket}`;

      let ekatalog: z.infer<typeof EkatalogDetailSchema> | null = null;
      let tender: z.infer<typeof TenderDetailSchema> | null = null;
      for (const row of rows) {
        const provenance = {
          source_id: 'inaproc' as const,
          source_url: String(row.source_url),
          fetched_at: new Date(row.fetched_at).toISOString(),
          ingestion_run_id: Number(row.ingestion_run_id),
        };
        const base = {
          has_detail: Boolean(row.has_detail),
          sumber_transaksi: row.sumber_transaksi ?? null,
          year: row.year ?? null,
          institution_code: row.institution_code ?? null,
          provenance,
        };
        if (row.detail_kind === 'ekatalog') {
          const items = row.has_detail
            ? await sql<Record<string, any>[]>`
                select line_no, order_id, kode_produk, nama_produk, kode_kategori, nama_kategori,
                       harga_asli, harga_satuan, kuantitas, subtotal, is_inovasi, tahun_anggaran
                from inaproc_realisasi_ekatalog_items
                where detail_id = ${row.id} order by line_no`
            : [];
          ekatalog = {
            ...base,
            pesanan: row.has_detail ? normalizeEkatalogPesanan(row.detail) : null,
            items: items.map((item) => ({
              line_no: item.line_no,
              order_id: item.order_id ?? null,
              kode_produk: item.kode_produk ?? null,
              nama_produk: item.nama_produk ?? null,
              kode_kategori: item.kode_kategori ?? null,
              nama_kategori: item.nama_kategori ?? null,
              harga_asli: num(item.harga_asli),
              harga_satuan: num(item.harga_satuan),
              kuantitas: num(item.kuantitas),
              subtotal: num(item.subtotal),
              is_inovasi: item.is_inovasi ?? null,
              tahun_anggaran: item.tahun_anggaran ?? null,
            })),
          };
        } else if (row.detail_kind === 'tender') {
          tender = {
            ...base,
            detail:
              row.has_detail && row.detail && typeof row.detail === 'object' && !Array.isArray(row.detail)
                ? (row.detail as Record<string, unknown>)
                : null,
            jadwal: Array.isArray(row.jadwal) ? recordArray(row.jadwal) : null,
          };
        }
      }

      // Missing details may be captured on request (harvest-requests): do not cache the gap.
      if (!ekatalog && !tender) c.header('Cache-Control', 'no-store');
      return c.json(
        {
          data: { kode_paket, ekatalog, tender },
          notes: REALIZATION_DETAIL_NOTES,
        },
        200,
      );
    },
  );

  return app;
}
