// Endpoints over the ICW OCDS data (tenders with awards, 2014-2024; ODbL).
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Sql } from '../../db/client.ts';
import { ErrorSchema, PageMetaSchema, PaginationQuery, SourceRefSchema } from '../schemas.ts';

const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const like = (q: string) => `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

/** Caveats every OCDS-based figure must travel with. */
export const OCDS_NOTES = [
  'Source: OCDS Indonesia by Indonesia Corruption Watch / opentender.net, licensed ODbL 1.0.',
  'Only tenders that reached an award are included; per-package data effectively ends in 2023 (2024 is very sparse).',
  'The buyer (institution) is missing for many 2014-2016 records (up to ~75% per year); institution-level figures before 2017 are incomplete.',
  'award_value is the selection result (awards.value), not a contract or payment amount.',
  'tender_min_value (tender.minValue) is probably the HPS (owner estimate); this is not confirmed by the publisher.',
  'Category (main_category) is unreliable for 2020: 69,300 of 75,768 tenders carry the placeholder classification "kgr_nama" and are all labelled services by the source.',
];

const CategoryEnum = z.enum(['goods', 'works', 'services']);
const SupplierRef = z.object({ id: z.string().openapi({ example: '298064-1' }), name: z.string().nullable() });

const TenderSummary = z
  .object({
    ocid: z.string().openapi({ example: 'ocds-20h3g7-10000065' }),
    tender_id: z.string(),
    title: z.string().nullable(),
    release_date: z.string().nullable(),
    date_quality: z.enum(['ok', 'implausible', 'missing']),
    main_category: CategoryEnum.nullable(),
    item_classification: z.string().nullable().openapi({ description: 'Jenis pengadaan as written by the source' }),
    buyer: z.object({
      id: z.string().nullable().openapi({ description: 'Raw buyer.id (LKPP K/L/PD code); null when the source left it empty' }),
      name: z.string().nullable(),
      unit_name: z.string().nullable().openapi({ description: 'Satuan kerja (raw)' }),
      institution_code: z.string().nullable().openapi({ description: 'Set when buyer.id exists in our institution master' }),
    }),
    procuring_entity_name: z.string().nullable().openapi({ description: 'LPSE that ran the tender (not the buyer)' }),
    tender_min_value: z.number().nullable().openapi({ description: 'tender.minValue, probably HPS (unconfirmed)' }),
    award_value: z.number().nullable().openapi({ description: 'awards.value: selection result, not contract value' }),
    award_date: z.string().nullable(),
    suppliers: z.array(SupplierRef),
    kode_rup: z.string().nullable(),
    provenance: SourceRefSchema,
  })
  .openapi('OcdsTender');

const TenderDetail = TenderSummary.extend({
  status: z.string().nullable(),
  status_details: z.string().nullable(),
  date_published: z.string().nullable(),
  buyer_classification: z.string().nullable(),
  plan: z
    .object({
      ocid: z.string(),
      budget_amount: z.number().nullable().openapi({ description: 'Pagu from the planning record (plan, not spending)' }),
      budget_source: z.string().nullable(),
      budget_year: z.number().int().nullable(),
    })
    .nullable()
    .openapi({ description: 'Matching OCDS planning record, linked by kode RUP' }),
  links: z.object({
    sirup: z.string().nullable().openapi({ description: 'SiRUP package page for the kode RUP' }),
  }),
  notes: z.array(z.string()),
}).openapi('OcdsTenderDetail');

const YearQuery = z.object({
  from: z.coerce.number().int().min(2008).max(2100).optional(),
  to: z.coerce.number().int().min(2008).max(2100).optional(),
});

const TENDER_SELECT = (sql: Sql, awardJoin: 'left' | 'inner' = 'left') => sql`
  select t.ocid, t.tender_id, t.title, t.release_date, t.date_quality, t.main_category, t.item_classification,
         t.buyer_id, t.buyer_name, t.buyer_unit_name, i.code as institution_code, t.procuring_entity_name,
         t.tender_min_value, t.kode_rup, a.award_id, a.award_date, a.value_amount,
         coalesce((select json_agg(json_build_object('id', s.supplier_id, 'name', s.supplier_name) order by s.supplier_id)
                   from ocds_award_suppliers s where s.ocid = t.ocid), '[]'::json) as suppliers,
         t.ingestion_run_id, r.started_at as fetched_at,
         t.status, t.status_details, t.date_published, t.buyer_classification
  from ocds_tenders t
  -- ICW publishes at most one award per process (verified on the 2026-12 import: 0 processes with >1),
  -- so a plain join keeps one row per tender and lets Postgres use the sort indexes.
  ${awardJoin === 'inner' ? sql`join` : sql`left join`} ocds_awards a on a.ocid = t.ocid
  left join institutions i on i.code = t.buyer_id
  join ingestion_runs r on r.id = t.ingestion_run_id`;

function toTender(r: Record<string, any>) {
  return {
    ocid: r.ocid,
    tender_id: r.tender_id,
    title: r.title,
    release_date: iso(r.release_date),
    date_quality: r.date_quality,
    main_category: r.main_category,
    item_classification: r.item_classification,
    buyer: { id: r.buyer_id, name: r.buyer_name, unit_name: r.buyer_unit_name, institution_code: r.institution_code },
    procuring_entity_name: r.procuring_entity_name,
    tender_min_value: num(r.tender_min_value),
    award_value: num(r.value_amount),
    award_date: iso(r.award_date),
    suppliers: r.suppliers,
    kode_rup: r.kode_rup,
    provenance: { source_id: 'ocds_icw', ingestion_run_id: Number(r.ingestion_run_id), fetched_at: iso(r.fetched_at) },
  };
}

export function ocdsRoutes(sql: Sql) {
  const app = new OpenAPIHono();

  // ---- tenders -------------------------------------------------------------------------------
  app.openapi(
    createRoute({
      method: 'get',
      path: '/tenders',
      tags: ['Tenders & awards (OCDS)'],
      summary: 'Search tenders with their award',
      description: `Server-side filtered, paginated list. Batch data, refreshed monthly.\n\n${OCDS_NOTES.map((n) => `- ${n}`).join('\n')}`,
      request: {
        query: PaginationQuery.extend({
          institution: z.string().optional().openapi({ example: 'K38', description: 'Buyer K/L/PD code' }),
          year: z.coerce.number().int().min(2008).max(2100).optional().openapi({ description: 'Year of the release date' }),
          category: CategoryEnum.optional(),
          supplier: z.string().optional().openapi({ example: '298064-1', description: 'Supplier id' }),
          kode_rup: z.string().regex(/^\d+$/).optional(),
          q: z.string().trim().min(2).max(100).optional().openapi({ description: 'Words in the tender title' }),
          min_award: z.coerce.number().min(0).optional(),
          max_award: z.coerce.number().min(0).optional(),
          sort: z.enum(['date_desc', 'date_asc', 'award_desc']).default('date_desc').openapi({
            description: 'award_desc lists only tenders that have an award (all of them in the current ICW data)',
          }),
        }),
      },
      responses: {
        200: { description: 'Tenders', content: { 'application/json': { schema: z.object({ data: z.array(TenderSummary), meta: PageMetaSchema }) } } },
      },
    }),
    async (c) => {
      const f = c.req.valid('query');
      const where = sql`
        where true
        ${f.institution ? sql`and t.buyer_id = ${f.institution}` : sql``}
        ${f.year ? sql`and t.release_date >= make_date(${f.year}, 1, 1) and t.release_date < make_date(${f.year + 1}, 1, 1)` : sql``}
        ${f.category ? sql`and t.main_category = ${f.category}` : sql``}
        ${f.kode_rup ? sql`and t.kode_rup = ${f.kode_rup}` : sql``}
        ${f.q ? sql`and t.title ilike ${like(f.q)}` : sql``}
        ${f.supplier ? sql`and exists (select 1 from ocds_award_suppliers s where s.ocid = t.ocid and s.supplier_id = ${f.supplier})` : sql``}
        ${f.min_award !== undefined ? sql`and a.value_amount >= ${f.min_award}` : sql``}
        ${f.max_award !== undefined ? sql`and a.value_amount <= ${f.max_award}` : sql``}`;
      const order =
        f.sort === 'award_desc'
          ? sql`a.value_amount desc nulls last, a.ocid`
          : f.sort === 'date_asc'
            ? sql`t.release_date asc nulls last, t.ocid asc`
            : sql`t.release_date desc nulls last, t.ocid desc`;
      // Sorting by award value drives the query from the award index, which needs an inner join.
      const awardJoin = f.sort === 'award_desc' ? 'inner' : 'left';
      const needsAward = awardJoin === 'inner' || f.min_award !== undefined || f.max_award !== undefined;
      const [{ total }] = (await sql`
        select count(*)::int as total from ocds_tenders t
        ${needsAward ? sql`join ocds_awards a on a.ocid = t.ocid` : sql``}
        ${where}`) as unknown as [{ total: number }];
      const rows = await sql`${TENDER_SELECT(sql, awardJoin)} ${where} order by ${order} limit ${f.limit} offset ${f.offset}`;
      return c.json({ data: rows.map(toTender), meta: { total, limit: f.limit, offset: f.offset } }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/tenders/{ocid}',
      tags: ['Tenders & awards (OCDS)'],
      summary: 'One tender with award, suppliers and linked plan',
      request: { params: z.object({ ocid: z.string().regex(/^ocds-[\w-]+$/).openapi({ example: 'ocds-20h3g7-10000065' }) }) },
      responses: {
        200: { description: 'Tender', content: { 'application/json': { schema: z.object({ data: TenderDetail }) } } },
        404: { description: 'Unknown ocid', content: { 'application/json': { schema: ErrorSchema } } },
      },
    }),
    async (c) => {
      const { ocid } = c.req.valid('param');
      const [r] = await sql`${TENDER_SELECT(sql)} where t.ocid = ${ocid}`;
      if (!r) return c.json({ error: { code: 'not_found', message: `No tender ${ocid}` } }, 404);
      const [plan] = r.kode_rup
        ? await sql`select ocid, budget_amount, budget_source, budget_year from ocds_plans where kode_rup = ${r.kode_rup} limit 1`
        : [];
      return c.json(
        {
          data: {
            ...toTender(r),
            status: r.status,
            status_details: r.status_details,
            date_published: iso(r.date_published),
            buyer_classification: r.buyer_classification,
            plan: plan
              ? { ocid: plan.ocid, budget_amount: num(plan.budget_amount), budget_source: plan.budget_source, budget_year: plan.budget_year }
              : null,
            links: { sirup: r.kode_rup ? `https://sirup.inaproc.id/sirup/rup/detailPaketPenyedia2020?idPaket=${r.kode_rup}` : null },
            notes: OCDS_NOTES,
          },
        },
        200,
      );
    },
  );

  // ---- per institution ------------------------------------------------------------------------
  app.openapi(
    createRoute({
      method: 'get',
      path: '/institutions/{code}/tender-stats',
      tags: ['Tenders & awards (OCDS)'],
      summary: 'Yearly tender counts and award values of one institution',
      request: { params: z.object({ code: z.string().regex(/^[A-Z]{1,3}\d{1,5}$/).openapi({ example: 'D142' }) }), query: YearQuery },
      responses: {
        200: {
          description: 'Per year and category',
          content: {
            'application/json': {
              schema: z.object({
                data: z.array(
                  z.object({
                    year: z.number().int(),
                    main_category: CategoryEnum.nullable(),
                    tenders: z.number().int(),
                    award_value: z.number().nullable(),
                    tender_min_value: z.number().nullable(),
                  }),
                ),
                notes: z.array(z.string()),
              }),
            },
          },
        },
      },
    }),
    async (c) => {
      const { code } = c.req.valid('param');
      const { from, to } = c.req.valid('query');
      const rows = await sql`
        select extract(year from t.release_date)::int as year, t.main_category, count(*)::int as tenders,
               sum(a.value_amount) as award_value, sum(t.tender_min_value) as tender_min_value
        from ocds_tenders t left join ocds_awards a on a.ocid = t.ocid
        where t.buyer_id = ${code} and t.date_quality = 'ok'
          ${from ? sql`and t.release_date >= make_date(${from}, 1, 1)` : sql``}
          ${to ? sql`and t.release_date < make_date(${to + 1}, 1, 1)` : sql``}
        group by 1, 2 order by 1, 2`;
      return c.json(
        {
          data: rows.map((r) => ({
            year: r.year,
            main_category: r.main_category,
            tenders: r.tenders,
            award_value: num(r.award_value),
            tender_min_value: num(r.tender_min_value),
          })),
          notes: OCDS_NOTES,
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/institutions/{code}/top-suppliers',
      tags: ['Tenders & awards (OCDS)'],
      summary: 'Suppliers of one institution ranked by award value, with concentration',
      description:
        'Concentration is descriptive (a pattern worth reviewing), never evidence of wrongdoing. ' +
        'Method: shares of the total award value in the period; HHI = sum of squared shares (0-1). ' +
        'Joint awards are split equally between their suppliers. Suppliers are grouped by the publisher\'s ' +
        'supplier id; the same company can appear under several ids.',
      request: {
        params: z.object({ code: z.string().regex(/^[A-Z]{1,3}\d{1,5}$/).openapi({ example: 'D142' }) }),
        query: YearQuery.extend({ limit: z.coerce.number().int().min(1).max(100).default(10) }),
      },
      responses: {
        200: {
          description: 'Ranking and concentration',
          content: {
            'application/json': {
              schema: z.object({
                data: z.array(
                  z.object({
                    supplier_id: z.string(),
                    name: z.string().nullable(),
                    awards: z.number().int(),
                    award_value: z.number(),
                    share: z.number().openapi({ description: 'Share of the institution award value in the period (0-1)' }),
                  }),
                ),
                concentration: z.object({
                  total_award_value: z.number(),
                  suppliers: z.number().int(),
                  top1_share: z.number().nullable(),
                  top5_share: z.number().nullable(),
                  hhi: z.number().nullable(),
                }),
                notes: z.array(z.string()),
              }),
            },
          },
        },
      },
    }),
    async (c) => {
      const { code } = c.req.valid('param');
      const { from, to, limit } = c.req.valid('query');
      const rows = await sql`
        with f as (
          select supplier_id, count(*)::int as awards, sum(attributed_value) as award_value
          from ocds_award_facts
          where buyer_id = ${code} and attributed_value is not null
            ${from ? sql`and year >= ${from}` : sql``} ${to ? sql`and year <= ${to}` : sql``}
          group by supplier_id
        ), tot as (select sum(award_value) as total, count(*)::int as n from f)
        select f.supplier_id, s.name, f.awards, f.award_value, f.award_value / nullif(tot.total, 0) as share,
               tot.total, tot.n, sum(power(f.award_value / nullif(tot.total, 0), 2)) over () as hhi,
               row_number() over (order by f.award_value desc, f.supplier_id) as rank
        from f cross join tot left join ocds_supplier_summary s on s.supplier_id = f.supplier_id
        order by f.award_value desc, f.supplier_id`;
      const total = num(rows[0]?.total) ?? 0;
      const topShare = (k: number) => (rows.length ? rows.slice(0, k).reduce((acc, r) => acc + Number(r.share ?? 0), 0) : null);
      return c.json(
        {
          data: rows.slice(0, limit).map((r) => ({
            supplier_id: r.supplier_id,
            name: r.name,
            awards: r.awards,
            award_value: Number(r.award_value),
            share: Number(r.share ?? 0),
          })),
          concentration: {
            total_award_value: total,
            suppliers: rows.length,
            top1_share: topShare(1),
            top5_share: topShare(5),
            hhi: rows.length ? Number(rows[0]!.hhi) : null,
          },
          notes: OCDS_NOTES,
        },
        200,
      );
    },
  );

  // ---- suppliers ------------------------------------------------------------------------------
  const SupplierSummary = z
    .object({
      supplier_id: z.string(),
      name: z.string().nullable().openapi({ description: 'Most frequent spelling in the source' }),
      name_variants: z.number().int(),
      awards: z.number().int(),
      award_value: z.number().nullable(),
      buyers: z.number().int(),
      first_year: z.number().int().nullable(),
      last_year: z.number().int().nullable(),
    })
    .openapi('OcdsSupplier');
  const toSupplier = (r: Record<string, any>) => ({
    supplier_id: r.supplier_id,
    name: r.name,
    name_variants: Number(r.name_variants),
    awards: Number(r.awards),
    award_value: num(r.award_value),
    buyers: Number(r.buyers),
    first_year: r.first_year,
    last_year: r.last_year,
  });

  app.openapi(
    createRoute({
      method: 'get',
      path: '/suppliers',
      tags: ['Tenders & awards (OCDS)'],
      summary: 'Search award-winning suppliers',
      description:
        'Grouped by the publisher\'s supplier id (not by name, not by NPWP). Ordered by total award value.',
      request: { query: PaginationQuery.extend({ q: z.string().trim().min(2).max(100).optional().openapi({ example: 'andalan' }) }) },
      responses: {
        200: { description: 'Suppliers', content: { 'application/json': { schema: z.object({ data: z.array(SupplierSummary), meta: PageMetaSchema }) } } },
      },
    }),
    async (c) => {
      const { q, limit, offset } = c.req.valid('query');
      const where = q ? sql`where name ilike ${like(q)}` : sql``;
      const [{ total }] = (await sql`select count(*)::int as total from ocds_supplier_summary ${where}`) as unknown as [{ total: number }];
      const rows = await sql`select * from ocds_supplier_summary ${where} order by award_value desc nulls last, supplier_id limit ${limit} offset ${offset}`;
      return c.json({ data: rows.map(toSupplier), meta: { total, limit, offset } }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/suppliers/{id}',
      tags: ['Tenders & awards (OCDS)'],
      summary: 'Supplier profile: names, yearly awards, main buyers',
      request: { params: z.object({ id: z.string().regex(/^[\w.-]{1,40}$/).openapi({ example: '298064-1' }) }) },
      responses: {
        200: {
          description: 'Supplier',
          content: {
            'application/json': {
              schema: z.object({
                data: SupplierSummary.extend({
                  names: z.array(z.object({ name: z.string().nullable(), awards: z.number().int() })),
                  by_year: z.array(z.object({ year: z.number().int(), awards: z.number().int(), award_value: z.number().nullable() })),
                  top_buyers: z.array(
                    z.object({ buyer_id: z.string().nullable(), institution_name: z.string().nullable(), awards: z.number().int(), award_value: z.number().nullable() }),
                  ),
                  notes: z.array(z.string()),
                }),
              }),
            },
          },
        },
        404: { description: 'Unknown supplier', content: { 'application/json': { schema: ErrorSchema } } },
      },
    }),
    async (c) => {
      const { id } = c.req.valid('param');
      const [s] = await sql`select * from ocds_supplier_summary where supplier_id = ${id}`;
      if (!s) return c.json({ error: { code: 'not_found', message: `No supplier ${id}` } }, 404);
      const [names, byYear, buyers] = await Promise.all([
        sql`select supplier_name as name, count(*)::int as awards from ocds_award_suppliers where supplier_id = ${id} group by 1 order by 2 desc`,
        sql`select year, count(*)::int as awards, sum(attributed_value) as award_value from ocds_award_facts where supplier_id = ${id} group by 1 order by 1`,
        sql`select f.buyer_id, i.name as institution_name, count(*)::int as awards, sum(f.attributed_value) as award_value
            from ocds_award_facts f left join institutions i on i.code = f.buyer_id
            where f.supplier_id = ${id} group by 1, 2 order by 4 desc nulls last limit 10`,
      ]);
      return c.json(
        {
          data: {
            ...toSupplier(s),
            names: names.map((n) => ({ name: n.name, awards: n.awards })),
            by_year: byYear.map((y) => ({ year: y.year, awards: y.awards, award_value: num(y.award_value) })),
            top_buyers: buyers.map((b) => ({ buyer_id: b.buyer_id, institution_name: b.institution_name, awards: b.awards, award_value: num(b.award_value) })),
            notes: OCDS_NOTES,
          },
        },
        200,
      );
    },
  );

  // ---- national ------------------------------------------------------------------------------
  app.openapi(
    createRoute({
      method: 'get',
      path: '/stats/tenders-yearly',
      tags: ['Tenders & awards (OCDS)'],
      summary: 'National yearly tender counts and award values by category',
      responses: {
        200: {
          description: 'Per year and category',
          content: {
            'application/json': {
              schema: z.object({
                data: z.array(
                  z.object({
                    year: z.number().int(),
                    main_category: CategoryEnum.nullable(),
                    tenders: z.number().int(),
                    tenders_with_buyer: z.number().int(),
                    award_value: z.number().nullable(),
                    tender_min_value: z.number().nullable(),
                  }),
                ),
                notes: z.array(z.string()),
              }),
            },
          },
        },
      },
    }),
    async (c) => {
      const rows = await sql`select * from ocds_yearly_stats order by year, main_category`;
      return c.json(
        {
          data: rows.map((r) => ({
            year: r.year,
            main_category: r.main_category,
            tenders: Number(r.tenders),
            tenders_with_buyer: Number(r.tenders_with_buyer),
            award_value: num(r.award_value),
            tender_min_value: num(r.tender_min_value),
          })),
          notes: OCDS_NOTES,
        },
        200,
      );
    },
  );

  return app;
}
