// INAPROC "Realisasi" packages and orders (from CSVs downloaded by hand, or harvested from the
// public Realisasi dashboard HTTP API; both land in the same tables):
//   GET /v1/realization                         search/filter rows (packages, or item lines of E-Katalog 5.0 orders)
//   GET /v1/realization/coverage                which institution/year/source exports are loaded
//   GET /v1/realization/{kode_paket}/detail     captured package detail (E-Katalog 6.0 items, Tender detail + schedule)
//   GET /v1/institutions/{code}/realization     per-institution summary for one year
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { ensureDetailLive } from '../../pipelines/inaproc/live-detail.ts';
import type { Sql } from '../../db/client.ts';
import { parseLokasi, textOrNull } from '../../pipelines/inaproc/dashboard-parse.ts';
import { inaprocDetailUrl } from '../../pipelines/inaproc/realisasi-parse.ts';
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

export function realizationRoutes(sql: Sql) {
  const app = new OpenAPIHono();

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
      path: '/realization',
      tags: ['Realization (INAPROC)'],
      summary: 'Search INAPROC Realisasi packages and order lines',
      description: REALIZATION_NOTES.map((n) => `- ${n}`).join('\n'),
      request: {
        query: PaginationQuery.extend({
          institution: z.string().regex(/^[A-Z]{1,3}\d{1,5}$/).optional().openapi({ example: 'D142' }),
          year: z.coerce.number().int().min(2018).max(2100).optional(),
          sumber_transaksi: z.string().max(80).optional().openapi({ example: 'E-Katalog Versi 5.0' }),
          q: z.string().trim().min(2).max(100).optional().openapi({ description: 'Words in the package or item name' }),
          supplier: z.string().trim().min(2).max(100).optional().openapi({ description: 'Part of the supplier name' }),
          status: z.string().max(80).optional(),
          kode_paket: z.string().max(60).optional(),
          kode_rup: z.string().regex(/^\d{1,12}$/).optional(),
          min_nilai: z.coerce.number().min(0).optional(),
          max_nilai: z.coerce.number().min(0).optional(),
          order: z.enum(['nilai_desc', 'nilai_asc']).default('nilai_desc'),
        }),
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
      const where = sql`
        where true
        ${p.institution ? sql`and l.institution_code = ${p.institution}` : sql``}
        ${p.year ? sql`and l.year = ${p.year}` : sql``}
        ${p.sumber_transaksi ? sql`and l.sumber_transaksi = ${p.sumber_transaksi}` : sql``}
        ${p.q ? sql`and l.nama ilike ${'%' + p.q.replace(/[\\%_]/g, '\\$&') + '%'}` : sql``}
        ${p.supplier ? sql`and l.supplier_name ilike ${'%' + p.supplier.replace(/[\\%_]/g, '\\$&') + '%'}` : sql``}
        ${p.status ? sql`and l.status_paket = ${p.status}` : sql``}
        ${p.kode_paket ? sql`and l.kode_paket = ${p.kode_paket}` : sql``}
        ${p.kode_rup ? sql`and l.kode_rups @> ${[p.kode_rup]}::text[]` : sql``}
        ${p.min_nilai !== undefined ? sql`and l.total_nilai >= ${p.min_nilai}` : sql``}
        ${p.max_nilai !== undefined ? sql`and l.total_nilai <= ${p.max_nilai}` : sql``}`;
      const order = p.order === 'nilai_asc' ? sql`l.total_nilai asc nulls last, l.id` : sql`l.total_nilai desc nulls last, l.id`;
      const [rows, [count]] = await Promise.all([
        sql`
          select l.*, f.file_name, f.downloaded_at
          from inaproc_realisasi_lines l join inaproc_realisasi_files f on f.sha256 = l.file_sha256
          ${where} order by ${order} limit ${p.limit} offset ${p.offset}`,
        sql`select count(*)::int as total from inaproc_realisasi_lines l ${where}`,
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
      // A missing detail of a loaded E-Katalog 6.0 / Tender package is fetched now (≤ ~4 s).
      await ensureDetailLive(sql, kode_paket);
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
