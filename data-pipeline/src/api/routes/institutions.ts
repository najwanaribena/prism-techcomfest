import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Sql } from '../../db/client.ts';
import {
  ErrorSchema,
  InstitutionDetailSchema,
  InstitutionKind,
  InstitutionSchema,
  PageMetaSchema,
  PaginationQuery,
} from '../schemas.ts';

const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);

const listRoute = createRoute({
  method: 'get',
  path: '/institutions',
  tags: ['Institutions'],
  summary: 'Search K/L/PD institutions',
  description:
    'Official list of ministries, agencies and local governments from Portal Satu Data LKPP (`/api/klpd`). ' +
    'Refreshed daily by the worker. `q` matches anywhere in the name, case-insensitive.',
  request: {
    query: PaginationQuery.extend({
      q: z.string().trim().min(1).max(100).optional().openapi({ example: 'tegal' }),
      kind: InstitutionKind.optional(),
    }),
  },
  responses: {
    200: {
      description: 'Matching institutions',
      content: { 'application/json': { schema: z.object({ data: z.array(InstitutionSchema), meta: PageMetaSchema }) } },
    },
  },
});

const detailRoute = createRoute({
  method: 'get',
  path: '/institutions/{code}',
  tags: ['Institutions'],
  summary: 'Institution profile',
  description:
    'One institution with the names other sources use for it (and how they were linked) and LKPP aggregate ' +
    'figures per year. Rupiah values are planning (RUP/pagu) or realisation figures as labelled by `metric`; ' +
    'they are not interchangeable.',
  request: { params: z.object({ code: z.string().regex(/^[A-Z]{1,3}\d{1,5}$/).openapi({ example: 'D142' }) }) },
  responses: {
    200: { description: 'Institution found', content: { 'application/json': { schema: z.object({ data: InstitutionDetailSchema }) } } },
    404: { description: 'Unknown code', content: { 'application/json': { schema: ErrorSchema } } },
  },
});

const RANKING_METRICS = ['realization_ratio', 'rup_value', 'realization_value', 'pdn_value', 'pdn_share'] as const;

export const RANKING_NOTES = [
  'Source: Portal Satu Data LKPP, datasets "Nilai Perencanaan dan Realisasi PBJ" and "Nilai Realisasi Penggunaan PDN dalam PBJ", as of the fetch date in coverage.fetched_at.',
  'rup_value = total planned procurement (RUP) of the institution; realization_value = total procurement realisation; pdn_value = realisation spent on domestic products (PDN).',
  'realization_ratio = realization_value / rup_value; pdn_share = pdn_value / realization_value. Both are null when the denominator is 0 or missing.',
  'realization_value can exceed rup_value (e.g. K73 Kementerian Pekerjaan Umum in 2025: ratio 1.57); the source does not explain why, so such values are shown as published.',
  'This is a descriptive comparison, not a performance score: institutions differ in size, mandate and timing of their spending, and the source may still update the figures.',
  'Only institutions whose name in the LKPP dataset could be linked to an official K/L/PD code are ranked; see coverage.not_linked.',
  'rank is the position within the current filters (kind, min_rup_value); institutions without a value for the chosen metric are listed last without a rank.',
];

const rankingRoute = createRoute({
  method: 'get',
  path: '/institutions/rankings',
  tags: ['Institutions'],
  summary: 'Compare institutions on LKPP plan vs realisation figures',
  description: RANKING_NOTES.map((n) => `- ${n}`).join('\n'),
  request: {
    query: PaginationQuery.extend({
      year: z.coerce.number().int().min(2018).max(2100).optional().openapi({ description: 'Default: latest year with data' }),
      metric: z.enum(RANKING_METRICS).default('realization_ratio'),
      order: z.enum(['desc', 'asc']).default('desc'),
      kind: InstitutionKind.optional(),
      min_rup_value: z.coerce.number().min(0).optional().openapi({
        description: 'Leave out institutions with a smaller RUP value (rupiah); useful so tiny budgets do not dominate ratio rankings',
      }),
    }),
  },
  responses: {
    200: {
      description: 'Ranked institutions',
      content: {
        'application/json': {
          schema: z.object({
            data: z.array(
              z
                .object({
                  rank: z.number().int().nullable(),
                  code: z.string(),
                  name: z.string(),
                  kind: InstitutionKind.nullable(),
                  rup_value: z.number().nullable(),
                  realization_value: z.number().nullable(),
                  realization_ratio: z.number().nullable(),
                  pdn_value: z.number().nullable(),
                  pdn_share: z.number().nullable(),
                })
                .openapi('InstitutionRankingRow'),
            ),
            meta: PageMetaSchema,
            coverage: z.object({
              year: z.number().int().nullable(),
              available_years: z.array(z.number().int()),
              institutions_in_source: z.number().int(),
              linked: z.number().int().openapi({ description: 'Names in the LKPP dataset linked to a code (several names can share one code)' }),
              not_linked: z.number().int().openapi({ description: 'Names in the LKPP dataset without a verified code (left out)' }),
              fetched_at: z.string().nullable(),
            }),
            notes: z.array(z.string()),
          }),
        },
      },
    },
  },
});

export function institutionRoutes(sql: Sql) {
  const app = new OpenAPIHono();

  app.openapi(listRoute, async (c) => {
    const { q, kind, limit, offset } = c.req.valid('query');
    const pattern = q ? `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : null;
    const where = sql`
      where (${pattern}::text is null or i.name ilike ${pattern})
        and (${kind ?? null}::text is null or i.kind = ${kind ?? null})`;
    const [{ total }] = (await sql`select count(*)::int as total from institutions i ${where}`) as unknown as [
      { total: number },
    ];
    const rows = await sql`
      select i.code, i.name, i.kind, i.code_prefix, i.source_id, i.last_seen_run_id, r.started_at as fetched_at
      from institutions i
      left join ingestion_runs r on r.id = i.last_seen_run_id
      ${where}
      order by ${q ? sql`length(i.name),` : sql``} i.name
      limit ${limit} offset ${offset}`;
    return c.json(
      {
        data: rows.map((r) => ({
          code: r.code,
          name: r.name,
          kind: r.kind,
          code_prefix: r.code_prefix,
          provenance: { source_id: r.source_id, ingestion_run_id: r.last_seen_run_id ? Number(r.last_seen_run_id) : null, fetched_at: iso(r.fetched_at) },
        })),
        meta: { total, limit, offset },
      },
      200,
    );
  });

  // Registered before /institutions/{code} so "rankings" is not taken for a code.
  app.openapi(rankingRoute, async (c) => {
    const f = c.req.valid('query');
    const years = (await sql`select distinct year from lkpp_aggregates order by year desc`).map((r) => Number(r.year));
    const year = f.year ?? years[0] ?? null;
    const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

    // One row per linked code. If the team mapped several source names to one code (manual alias),
    // their figures are added up; unlinked names are only counted in coverage.
    const pivot = sql`
      select institution_code,
             sum(value) filter (where metric = 'rup_value_idr') as rup_value,
             sum(value) filter (where metric = 'realization_value_idr') as realization_value,
             sum(value) filter (where metric = 'pdn_realization_value_idr') as pdn_value
      from lkpp_aggregates where year = ${year} and institution_code is not null
      group by institution_code`;
    const metricExpr = {
      realization_ratio: sql`realization_value / nullif(rup_value, 0)`,
      rup_value: sql`rup_value`,
      realization_value: sql`realization_value`,
      pdn_value: sql`pdn_value`,
      pdn_share: sql`pdn_value / nullif(realization_value, 0)`,
    }[f.metric];
    const dir = f.order === 'asc' ? sql`asc` : sql`desc`;

    const filters = sql`
      ${f.kind ? sql`and i.kind = ${f.kind}` : sql``}
      ${f.min_rup_value !== undefined ? sql`and p.rup_value >= ${f.min_rup_value}` : sql``}`;
    const [rows, [cov], [{ total }]] = await Promise.all([
      sql`
        with p as (${pivot}),
        filtered as (
          select i.code, i.name, i.kind, p.rup_value, p.realization_value, p.pdn_value,
                 p.realization_value / nullif(p.rup_value, 0) as realization_ratio,
                 p.pdn_value / nullif(p.realization_value, 0) as pdn_share,
                 ${metricExpr} as m
          from p join institutions i on i.code = p.institution_code
          where true ${filters}
        ),
        ranked as (
          select *, case when m is null then null else row_number() over (order by m ${dir} nulls last, code) end as rank
          from filtered
        )
        select * from ranked order by m ${dir} nulls last, code limit ${f.limit} offset ${f.offset}`,
      sql`
        select count(distinct institution_name)::int as in_source,
               count(distinct institution_name) filter (where institution_code is not null)::int as linked,
               (select max(r.started_at) from ingestion_runs r
                 where r.id in (select distinct ingestion_run_id from lkpp_aggregates where year = ${year})) as fetched_at
        from lkpp_aggregates where year = ${year}`,
      sql`
        with p as (${pivot})
        select count(*)::int as total from p join institutions i on i.code = p.institution_code where true ${filters}` as unknown as Promise<
        [{ total: number }]
      >,
    ]);
    return c.json(
      {
        data: rows.map((r) => ({
          rank: r.rank === null ? null : Number(r.rank),
          code: r.code,
          name: r.name,
          kind: r.kind,
          rup_value: num(r.rup_value),
          realization_value: num(r.realization_value),
          realization_ratio: num(r.realization_ratio),
          pdn_value: num(r.pdn_value),
          pdn_share: num(r.pdn_share),
        })),
        meta: { total, limit: f.limit, offset: f.offset },
        coverage: {
          year,
          available_years: years,
          institutions_in_source: cov?.in_source ?? 0,
          linked: cov?.linked ?? 0,
          not_linked: (cov?.in_source ?? 0) - (cov?.linked ?? 0),
          fetched_at: iso(cov?.fetched_at ?? null),
        },
        notes: RANKING_NOTES,
      },
      200,
    );
  });

  app.openapi(detailRoute, async (c) => {
    const { code } = c.req.valid('param');
    const [inst] = await sql`
      select i.code, i.name, i.kind, i.code_prefix, i.source_id, i.last_seen_run_id, r.started_at as fetched_at
      from institutions i left join ingestion_runs r on r.id = i.last_seen_run_id
      where i.code = ${code}`;
    if (!inst) return c.json({ error: { code: 'not_found', message: `No institution with code ${code}` } }, 404);

    const aliases = await sql`
      select source_id, alias, method, evidence from institution_aliases
      where institution_code = ${code} order by source_id, alias`;
    const aggregates = await sql`
      select a.dataset, a.year, a.metric, a.value, a.institution_name, a.ingestion_run_id, r.started_at as fetched_at
      from lkpp_aggregates a join ingestion_runs r on r.id = a.ingestion_run_id
      where a.institution_code = ${code}
      order by a.year desc, a.dataset, a.metric`;

    return c.json(
      {
        data: {
          code: inst.code,
          name: inst.name,
          kind: inst.kind,
          code_prefix: inst.code_prefix,
          provenance: { source_id: inst.source_id, ingestion_run_id: inst.last_seen_run_id ? Number(inst.last_seen_run_id) : null, fetched_at: iso(inst.fetched_at) },
          aliases: aliases.map((a) => ({ source_id: a.source_id, alias: a.alias, method: a.method, evidence: a.evidence })),
          aggregates: aggregates.map((a) => ({
            dataset: a.dataset,
            year: a.year,
            metric: a.metric,
            value: a.value === null ? null : Number(a.value),
            name_in_source: a.institution_name,
            provenance: { source_id: 'lkpp_portal', ingestion_run_id: Number(a.ingestion_run_id), fetched_at: iso(a.fetched_at) },
          })),
        },
      },
      200,
    );
  });

  return app;
}
