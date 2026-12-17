// SiRUP planning packages (RUP): the incrementally collected list and the on-demand package detail.
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Sql } from '../../db/client.ts';
import { detailUrl } from '../../pipelines/sirup/client.ts';
import { getPackageDetail } from '../../pipelines/sirup/detail.ts';
import { PageMetaSchema, PaginationQuery, SourceRefSchema } from '../schemas.ts';

const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const like = (q: string) => `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

export const SIRUP_NOTES = [
  'Source: SiRUP (sirup.inaproc.id, LKPP), public "Cari Paket" data. Only paket penyedia, not swakelola.',
  'Pagu is a plan (budget ceiling), not spending, HPS or contract value.',
  'Collected incrementally since our collection started (new packages checked hourly); older packages of a year are not all present. See coverage.',
  'Changes to a package after we first saw it are only visible in the on-demand detail.',
];

const KodeRup = z.string().regex(/^\d{1,12}$/).openapi({ example: '43480353' });

const PackageSchema = z
  .object({
    kode_rup: z.string(),
    tahun_anggaran: z.number().int(),
    nama_paket: z.string().nullable(),
    pagu: z.number().nullable().openapi({ description: 'Rupiah, plan' }),
    institution: z.object({
      code: z.string().nullable().openapi({ description: 'idKldi = LKPP K/L/PD code' }),
      name: z.string().nullable(),
      known: z.boolean().openapi({ description: 'Code exists in our institution master' }),
    }),
    satker: z.object({ id: z.string().nullable(), name: z.string().nullable() }),
    lokasi: z.string().nullable().openapi({ description: 'Raw location text' }),
    lokasi_provinsi: z.string().nullable(),
    lokasi_kabkota: z.string().nullable(),
    jenis_pengadaan: z.string().nullable(),
    metode: z.string().nullable(),
    sumber_dana: z.string().nullable(),
    pemilihan_month: z.string().nullable().openapi({ description: 'Planned selection month (YYYY-MM-01)' }),
    is_pdn: z.boolean().nullable(),
    is_umk: z.boolean().nullable(),
    provenance: SourceRefSchema,
  })
  .openapi('RupPackage');

const toPackage = (r: Record<string, any>) => ({
  kode_rup: r.kode_rup,
  tahun_anggaran: r.tahun_anggaran,
  nama_paket: r.nama_paket,
  pagu: num(r.pagu),
  institution: { code: r.kldi_id, name: r.kldi_name, known: r.institution_known ?? false },
  satker: { id: r.satker_id, name: r.satker_name },
  lokasi: r.lokasi,
  lokasi_provinsi: r.lokasi_provinsi,
  lokasi_kabkota: r.lokasi_kabkota,
  jenis_pengadaan: r.jenis_pengadaan,
  metode: r.metode,
  sumber_dana: r.sumber_dana,
  pemilihan_month: r.pemilihan_month ? iso(r.pemilihan_month)!.slice(0, 10) : null,
  is_pdn: r.is_pdn,
  is_umk: r.is_umk,
  provenance: { source_id: 'sirup', ingestion_run_id: num(r.last_seen_run_id), fetched_at: iso(r.fetched_at) },
});

const Range = z.object({ mulai: z.string().nullable(), akhir: z.string().nullable() }).nullable();
const DetailSchema = z
  .object({
    nama_paket: z.string().nullable(),
    kldi_name: z.string().nullable(),
    satker_name: z.string().nullable(),
    tahun_anggaran: z.number().int().nullable(),
    lokasi: z.array(z.object({ provinsi: z.string().nullable(), kabupaten_kota: z.string().nullable(), detail: z.string().nullable() })),
    volume: z.string().nullable(),
    uraian: z.string().nullable(),
    spesifikasi: z.string().nullable(),
    is_pdn: z.boolean().nullable(),
    is_umk: z.boolean().nullable(),
    pra_dipa: z.boolean().nullable(),
    sumber_dana: z.array(
      z.object({ sumber_dana: z.string().nullable(), tahun_anggaran: z.string().nullable(), klpd: z.string().nullable(), mak: z.string().nullable(), pagu: z.number().nullable() }),
    ),
    jenis_pengadaan: z.array(z.object({ jenis: z.string().nullable(), pagu: z.number().nullable() })),
    total_pagu: z.number().nullable(),
    metode_pemilihan: z.string().nullable(),
    pemanfaatan: Range,
    jadwal_kontrak: Range,
    jadwal_pemilihan: Range,
    tanggal_umumkan: z.string().nullable().openapi({ description: 'Raw text, e.g. "02 Mei 2023 08:17" (WIB)' }),
    fetched_at: z.string(),
    source_url: z.string(),
  })
  .openapi('RupDetail');

const toDetail = (r: Record<string, any>) => ({
  nama_paket: r.nama_paket,
  kldi_name: r.kldi_name,
  satker_name: r.satker_name,
  tahun_anggaran: r.tahun_anggaran,
  lokasi: r.lokasi ?? [],
  volume: r.volume,
  uraian: r.uraian,
  spesifikasi: r.spesifikasi,
  is_pdn: r.is_pdn,
  is_umk: r.is_umk,
  pra_dipa: r.pra_dipa,
  sumber_dana: (r.sumber_dana ?? []).map((s: Record<string, any>) => ({ ...s, pagu: num(s.pagu) })),
  jenis_pengadaan: (r.jenis_pengadaan ?? []).map((s: Record<string, any>) => ({ ...s, pagu: num(s.pagu) })),
  total_pagu: num(r.total_pagu),
  metode_pemilihan: r.metode_pemilihan,
  pemanfaatan: r.pemanfaatan,
  jadwal_kontrak: r.jadwal_kontrak,
  jadwal_pemilihan: r.jadwal_pemilihan,
  tanggal_umumkan: r.tanggal_umumkan,
  fetched_at: iso(r.fetched_at)!,
  source_url: r.source_url,
});

export const CoverageSchema = z.array(
  z.object({
    tahun_anggaran: z.number().int(),
    packages_stored: z.number().int(),
    collecting_since: z.string().nullable(),
    last_success_at: z.string().nullable(),
    source_total: z.number().int().nullable().openapi({ description: 'Packages SiRUP reported for the year at the last run' }),
  }),
);

/** Per budget year: how many packages we hold vs. what SiRUP reports, and since when. */
export async function readCoverage(sql: Sql) {
  const rows = await sql`
    select p.tahun_anggaran, count(*)::int as packages_stored, min(p.fetched_at) as collecting_since,
           (select max(r.finished_at) from ingestion_runs r
             where r.source_id = 'sirup' and r.job = 'packages:' || p.tahun_anggaran and r.status = 'succeeded') as last_success_at,
           (select substring(r.message from '(?:of|total) ([0-9]+)') from ingestion_runs r
             where r.source_id = 'sirup' and r.job = 'packages:' || p.tahun_anggaran and r.status = 'succeeded'
             order by r.id desc limit 1) as source_total_text
    from sirup_packages p group by 1 order by 1`;
  return rows.map((r) => ({
    tahun_anggaran: r.tahun_anggaran,
    packages_stored: r.packages_stored,
    collecting_since: iso(r.collecting_since),
    last_success_at: iso(r.last_success_at),
    source_total: r.source_total_text ? Number(r.source_total_text) : null,
  }));
}

const PACKAGE_SELECT = (sql: Sql) => sql`
  select p.*, (i.code is not null) as institution_known
  from sirup_packages p left join institutions i on i.code = p.kldi_id`;

export function sirupRoutes(sql: Sql) {
  const app = new OpenAPIHono();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/rup',
      tags: ['Plans (SiRUP)'],
      summary: 'Search collected RUP packages',
      description: SIRUP_NOTES.map((n) => `- ${n}`).join('\n'),
      request: {
        query: PaginationQuery.extend({
          institution: z.string().optional().openapi({ example: 'D142' }),
          year: z.coerce.number().int().min(2018).max(2100).optional().openapi({ description: 'Tahun anggaran' }),
          q: z.string().trim().min(2).max(100).optional().openapi({ description: 'Words in the package name' }),
          jenis_pengadaan: z.string().max(60).optional().openapi({ example: 'Pekerjaan Konstruksi' }),
          metode: z.string().max(60).optional().openapi({ example: 'E-Purchasing' }),
          provinsi: z.string().max(60).optional().openapi({
            example: 'Jawa Tengah',
            description: 'Exact value from /rup/facets. Only packages with a single location carry a province.',
          }),
          kabkota: z.string().max(80).optional().openapi({ example: 'Tegal (Kab.)', description: 'Exact value from /rup/facets?provinsi=' }),
          min_pagu: z.coerce.number().min(0).optional(),
          max_pagu: z.coerce.number().min(0).optional(),
          sort: z.enum(['newest', 'pagu_desc']).default('newest').openapi({ description: 'newest = highest kode RUP first' }),
        }),
      },
      responses: {
        200: {
          description: 'Packages',
          content: {
            'application/json': {
              schema: z.object({
                data: z.array(PackageSchema),
                meta: PageMetaSchema,
                coverage: CoverageSchema,
                notes: z.array(z.string()),
              }),
            },
          },
        },
      },
    }),
    async (c) => {
      const f = c.req.valid('query');
      const where = sql`
        where true
        ${f.institution ? sql`and p.kldi_id = ${f.institution}` : sql``}
        ${f.year ? sql`and p.tahun_anggaran = ${f.year}` : sql``}
        ${f.q ? sql`and p.nama_paket ilike ${like(f.q)}` : sql``}
        ${f.jenis_pengadaan ? sql`and p.jenis_pengadaan = ${f.jenis_pengadaan}` : sql``}
        ${f.metode ? sql`and p.metode = ${f.metode}` : sql``}
        ${f.provinsi ? sql`and p.lokasi_provinsi = ${f.provinsi}` : sql``}
        ${f.kabkota ? sql`and p.lokasi_kabkota = ${f.kabkota}` : sql``}
        ${f.min_pagu !== undefined ? sql`and p.pagu >= ${f.min_pagu}` : sql``}
        ${f.max_pagu !== undefined ? sql`and p.pagu <= ${f.max_pagu}` : sql``}`;
      const order = f.sort === 'pagu_desc' ? sql`p.pagu desc nulls last, p.kode_rup` : sql`p.kode_rup::bigint desc`;
      const [[{ total }], rows, coverage] = await Promise.all([
        sql`select count(*)::int as total from sirup_packages p ${where}` as unknown as Promise<[{ total: number }]>,
        sql`${PACKAGE_SELECT(sql)} ${where} order by ${order} limit ${f.limit} offset ${f.offset}`,
        readCoverage(sql),
      ]);
      return c.json(
        {
          data: rows.map(toPackage),
          meta: { total, limit: f.limit, offset: f.offset },
          coverage,
          notes: SIRUP_NOTES,
        },
        200,
      );
    },
  );

  // Registered before /rup/{kode_rup} so 'facets' is not read as a kode RUP.
  app.openapi(
    createRoute({
      method: 'get',
      path: '/rup/facets',
      tags: ['Plans (SiRUP)'],
      summary: 'Values and counts for the RUP filters (dropdowns)',
      description:
        'Counts over the collected packages (see coverage), optionally for one budget year or institution. ' +
        'sumber_dana is a comma-separated list in the source; it is split and each package counted once per value.',
      request: {
        query: z.object({
          year: z.coerce.number().int().min(2018).max(2100).optional(),
          institution: z.string().optional().openapi({ example: 'D142' }),
          provinsi: z.string().max(60).optional().openapi({ description: 'Narrow the counts to one province; also fills kabkota' }),
        }),
      },
      responses: {
        200: {
          description: 'Facets',
          content: {
            'application/json': {
              schema: z.object({
                data: z.object({
                  tahun_anggaran: z.array(z.object({ value: z.number().int(), count: z.number().int() })),
                  jenis_pengadaan: z.array(z.object({ value: z.string(), count: z.number().int() })),
                  metode: z.array(z.object({ value: z.string(), count: z.number().int() })),
                  sumber_dana: z.array(z.object({ value: z.string(), count: z.number().int() })),
                  provinsi: z.array(z.object({ value: z.string(), count: z.number().int() })),
                  kabkota: z.array(z.object({ value: z.string(), count: z.number().int() })).openapi({
                    description: 'Only when ?provinsi= is given, otherwise empty',
                  }),
                }),
                coverage: CoverageSchema,
              }),
            },
          },
        },
      },
    }),
    async (c) => {
      const { year, institution, provinsi } = c.req.valid('query');
      const where = sql`where true
        ${year ? sql`and tahun_anggaran = ${year}` : sql``}
        ${institution ? sql`and kldi_id = ${institution}` : sql``}
        ${provinsi ? sql`and lokasi_provinsi = ${provinsi}` : sql``}`;
      // The province list itself ignores ?provinsi, so the dropdown keeps every option.
      const whereNoProv = sql`where true
        ${year ? sql`and tahun_anggaran = ${year}` : sql``}
        ${institution ? sql`and kldi_id = ${institution}` : sql``}`;
      const facet = (col: string) => sql`
        select ${sql(col)} as value, count(*)::int as count from sirup_packages ${where}
        and ${sql(col)} is not null group by 1 order by 2 desc, 1`;
      const [years, jenis, metode, dana, provs, kabs, coverage] = await Promise.all([
        sql`select tahun_anggaran as value, count(*)::int as count from sirup_packages
            ${institution ? sql`where kldi_id = ${institution}` : sql``} group by 1 order by 1 desc`,
        facet('jenis_pengadaan'),
        facet('metode'),
        sql`
          select v as value, count(distinct kode_rup)::int as count
          from sirup_packages, unnest(string_to_array(sumber_dana, ',')) as u(raw), trim(u.raw) as v
          ${where} and v <> '' group by 1 order by 2 desc, 1`,
        sql`select lokasi_provinsi as value, count(*)::int as count from sirup_packages ${whereNoProv}
            and lokasi_provinsi is not null group by 1 order by 2 desc, 1`,
        provinsi ? facet('lokasi_kabkota') : Promise.resolve([]),
        readCoverage(sql),
      ]);
      const pairs = (rows: readonly Record<string, any>[]) => rows.map((r) => ({ value: r.value, count: r.count }));
      return c.json(
        {
          data: {
            tahun_anggaran: pairs(years),
            jenis_pengadaan: pairs(jenis),
            metode: pairs(metode),
            sumber_dana: pairs(dana),
            provinsi: pairs(provs),
            kabkota: pairs(kabs),
          },
          coverage,
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/institutions/{code}/rup-summary',
      tags: ['Plans (SiRUP)'],
      summary: 'Collected RUP packages of one institution, by jenis pengadaan and metode',
      description:
        'Totals over the packages we have collected (partial, see coverage), NOT the institution total RUP. ' +
        'For the official yearly totals use the LKPP aggregates on /institutions/{code}.',
      request: {
        params: z.object({ code: z.string().regex(/^[A-Z]{1,3}\d{1,5}$/).openapi({ example: 'D142' }) }),
        query: z.object({ year: z.coerce.number().int().min(2018).max(2100).optional() }),
      },
      responses: {
        200: {
          description: 'Summary',
          content: {
            'application/json': {
              schema: z.object({
                data: z.object({
                  packages: z.number().int(),
                  pagu: z.number().nullable(),
                  by_jenis_metode: z.array(
                    z.object({ jenis_pengadaan: z.string().nullable(), metode: z.string().nullable(), packages: z.number().int(), pagu: z.number().nullable() }),
                  ),
                }),
                coverage: CoverageSchema,
                notes: z.array(z.string()),
              }),
            },
          },
        },
      },
    }),
    async (c) => {
      const { code } = c.req.valid('param');
      const { year } = c.req.valid('query');
      const [rows, coverage] = await Promise.all([
        sql`
          select jenis_pengadaan, metode, count(*)::int as packages, sum(pagu) as pagu
          from sirup_packages where kldi_id = ${code} ${year ? sql`and tahun_anggaran = ${year}` : sql``}
          group by 1, 2 order by 4 desc nulls last, 1, 2`,
        readCoverage(sql),
      ]);
      const totalPagu = rows.reduce((acc, r) => acc + Number(r.pagu ?? 0), 0);
      return c.json(
        {
          data: {
            packages: rows.reduce((acc, r) => acc + r.packages, 0),
            pagu: rows.length ? totalPagu : null,
            by_jenis_metode: rows.map((r) => ({ jenis_pengadaan: r.jenis_pengadaan, metode: r.metode, packages: r.packages, pagu: num(r.pagu) })),
          },
          coverage,
          notes: SIRUP_NOTES,
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/rup/{kode_rup}',
      tags: ['Plans (SiRUP)'],
      summary: 'One RUP package: list row, SiRUP detail (cached, fetched on demand), linked OCDS records',
      description:
        'Answers within ~3 s. `detail_status`: `cached` (< 24 h old), `fresh` (just fetched), `stale` (refresh failed or ' +
        'slow; older copy shown), `not_found` (SiRUP has no such package), `unavailable` (no copy and SiRUP did not answer ' +
        'in time; try again shortly). Works for any kode RUP, also ones the hourly collection has not stored.',
      request: { params: z.object({ kode_rup: KodeRup }) },
      responses: {
        200: {
          description: 'Package',
          content: {
            'application/json': {
              schema: z.object({
                data: z.object({
                  kode_rup: z.string(),
                  package: PackageSchema.nullable().openapi({ description: 'Row from the collected list, if collected' }),
                  detail_status: z.enum(['fresh', 'cached', 'stale', 'not_found', 'unavailable']),
                  detail: DetailSchema.nullable(),
                  ocds: z.object({
                    plan: z
                      .object({ ocid: z.string(), budget_amount: z.number().nullable(), budget_year: z.number().int().nullable() })
                      .nullable(),
                    tenders: z.array(z.object({ ocid: z.string(), title: z.string().nullable(), award_value: z.number().nullable() })),
                  }),
                  links: z.object({ sirup: z.string() }),
                  notes: z.array(z.string()),
                }),
              }),
            },
          },
        },
      },
    }),
    async (c) => {
      const { kode_rup } = c.req.valid('param');
      const [[pkg], detail, [plan], tenders] = await Promise.all([
        sql`${PACKAGE_SELECT(sql)} where p.kode_rup = ${kode_rup}`,
        getPackageDetail(sql, kode_rup),
        sql`select ocid, budget_amount, budget_year from ocds_plans where kode_rup = ${kode_rup} limit 1`,
        sql`select t.ocid, t.title, a.value_amount from ocds_tenders t left join ocds_awards a on a.ocid = t.ocid
            where t.kode_rup = ${kode_rup} order by t.release_date limit 20`,
      ]);
      // A good copy may be cached briefly; a stale or missing one must be asked for again soon.
      c.header('Cache-Control', ['cached', 'fresh', 'not_found'].includes(detail.status) ? 'public, max-age=300' : 'no-store');
      return c.json(
        {
          data: {
            kode_rup,
            package: pkg ? toPackage(pkg) : null,
            detail_status: detail.status,
            detail: detail.row && detail.row.status === 'ok' ? toDetail(detail.row) : null,
            ocds: {
              plan: plan ? { ocid: plan.ocid, budget_amount: num(plan.budget_amount), budget_year: plan.budget_year } : null,
              tenders: tenders.map((t) => ({ ocid: t.ocid, title: t.title, award_value: num(t.value_amount) })),
            },
            links: { sirup: detailUrl(kode_rup) },
            notes: SIRUP_NOTES,
          },
        },
        200,
      );
    },
  );

  return app;
}
