// GET /v1/overview: one call with the headline figures for the home page, each block labelled
// with its source, period and coverage. Figures from different sources are never added together.
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Sql } from '../../db/client.ts';
import { swrCache } from '../../lib/swr-cache.ts';
import { CoverageSchema, readCoverage } from './sirup.ts';

const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/**
 * Years with fewer OCDS tenders than this are not a covered year: covered years hold 75k-145k
 * tenders, while 2024 (2.6k) and the stray 2010-2013/2025 records are fragments.
 */
const MIN_TENDERS_FOR_COVERED_YEAR = 10_000;
/** The overview reads only summaries that change hourly at most; refresh in the background after this. */
const CACHE_MS = 60_000;

export const OVERVIEW_NOTES = [
  'Each block comes from a different source and period. Do not add or compare their rupiah values with each other.',
  'Tenders (OCDS, ICW / opentender.net, ODbL 1.0): award_value is the selection result, not a contract or payment amount. Per-package data effectively ends in 2023.',
  'Plans (SiRUP): only the packages collected so far, see coverage; pagu is a plan, not spending.',
  'Realization (LKPP Satu Data): yearly totals per K/L/PD as published by LKPP; the national figure is the sum over all K/L/PD in the dataset.',
  'Realization packages (Data INAPROC): package/order rows of the institutions and years whose export was downloaded so far (see /v1/realization/coverage); not national.',
];

const YearPoint = z.object({
  year: z.number().int(),
  tenders: z.number().int(),
  award_value: z.number().nullable().openapi({ description: 'Rupiah, sum of award values' }),
});

const OverviewSchema = z
  .object({
    data: z.object({
      tenders: z.object({
        source_id: z.literal('ocds_icw'),
        tenders: z.number().int().openapi({ description: 'Tender processes with a plausible date' }),
        tenders_with_institution: z.number().int().openapi({ description: 'Of which the buyer (K/L/PD) is known' }),
        award_value: z.number().nullable().openapi({ description: 'Rupiah, sum of award values (selection results)' }),
        suppliers: z.number().int(),
        institutions: z.number().int().openapi({ description: 'K/L/PD in our master list with at least one tender' }),
        years: z.object({ from: z.number().int().nullable(), to: z.number().int().nullable() }),
        by_year: z.array(YearPoint).openapi({ description: `Covered years only (≥ ${MIN_TENDERS_FOR_COVERED_YEAR} tenders)` }),
        last_success_at: z.string().nullable(),
      }),
      plans: z.object({
        source_id: z.literal('sirup'),
        packages_stored: z.number().int(),
        coverage: CoverageSchema,
        last_checked_at: z.string().nullable().openapi({ description: 'Last successful hourly check of SiRUP' }),
      }),
      realization: z
        .object({
          source_id: z.literal('lkpp_portal'),
          year: z.number().int(),
          institutions_in_source: z.number().int(),
          institutions_linked: z.number().int().openapi({ description: 'Names linked to a K/L/PD code' }),
          rup_value: z.number().nullable().openapi({ description: 'Rupiah, national sum of planned procurement (RUP)' }),
          realization_value: z.number().nullable().openapi({ description: 'Rupiah, national sum of realization' }),
          realization_ratio: z.number().nullable().openapi({ description: 'realization_value / rup_value' }),
          pdn_realization_value: z.number().nullable().openapi({ description: 'Rupiah, realization on domestic products' }),
          pdn_share: z.number().nullable().openapi({ description: 'pdn_realization_value / realization_value' }),
          fetched_at: z.string().nullable(),
        })
        .nullable(),
      realization_packages: z.object({
        source_id: z.literal('inaproc'),
        institutions: z.number().int().openapi({ description: 'Institutions with at least one loaded export' }),
        years: z.array(z.number().int()),
        orders: z.number().int(),
        lines: z.number().int(),
        total_nilai: z.number().nullable(),
        last_download_at: z.string().nullable(),
      }),
      institutions: z.object({
        total: z.number().int(),
        by_kind: z.array(z.object({ kind: z.string().nullable(), count: z.number().int() })),
      }),
      sources: z.array( // only sources whose data is loaded
        z.object({
          id: z.string(),
          name: z.string(),
          license: z.string().nullable(),
          last_success_at: z.string().nullable(),
        }),
      ),
    }),
    generated_at: z.string(),
    notes: z.array(z.string()),
  })
  .openapi('Overview');

type Overview = z.infer<typeof OverviewSchema>;

async function buildOverview(sql: Sql): Promise<Overview> {
  const [years, [suppliers], [institutionsWithTenders], coverage, [lkpp], kinds, sources, [lastChecked], [lastOcds], [inaproc]] =
    await Promise.all([
      sql`select year, sum(tenders)::bigint as tenders, sum(tenders_with_buyer)::bigint as with_buyer, sum(award_value) as award_value
          from ocds_yearly_stats group by year order by year`,
      sql`select count(*)::int as n from ocds_supplier_summary`,
      // Probes the buyer index once per institution: far cheaper than count(distinct) over 1M rows.
      sql`select count(*)::int as n from institutions i
          where exists (select 1 from ocds_tenders t where t.buyer_id = i.code and t.date_quality = 'ok')`,
      readCoverage(sql),
      sql`
        with latest as (select max(year) as year from lkpp_aggregates where metric = 'realization_value_idr')
        select l.year,
               count(distinct a.institution_name || '|' || a.institution_kind)::int as in_source,
               count(distinct a.institution_name || '|' || a.institution_kind) filter (where a.institution_code is not null)::int as linked,
               sum(a.value) filter (where a.metric = 'rup_value_idr') as rup,
               sum(a.value) filter (where a.metric = 'realization_value_idr') as realization,
               sum(a.value) filter (where a.metric = 'pdn_realization_value_idr') as pdn,
               (select max(r.finished_at) from ingestion_runs r where r.id in (select distinct ingestion_run_id from lkpp_aggregates where year = l.year)) as fetched_at
        from latest l join lkpp_aggregates a on a.year = l.year
        group by l.year`,
      sql`select kind, count(*)::int as count from institutions group by kind order by count desc`,
      sql`select s.id, s.name, s.license,
                 (select max(finished_at) from ingestion_runs r where r.source_id = s.id and r.status in ('succeeded', 'skipped')) as last_success_at
          from sources s order by s.id`, // sources never ingested are dropped below
      sql`select max(finished_at) as at from ingestion_runs where source_id = 'sirup' and job like 'packages:%' and status = 'succeeded'`,
      sql`select max(finished_at) as at from ingestion_runs where source_id = 'ocds_icw' and status in ('succeeded', 'skipped')`,
      sql`select count(distinct institution_name)::int as institutions, array_agg(distinct year order by year) as years,
                 coalesce(sum(rows), 0)::int as lines, sum(total_nilai) as total_nilai, max(downloaded_at) as last_download_at,
                 (select count(distinct (sumber_transaksi, kode_paket))::int from inaproc_realisasi_lines) as orders
          from inaproc_realisasi_scopes`,
    ]);

  const covered = years.filter((y) => Number(y.tenders) >= MIN_TENDERS_FOR_COVERED_YEAR);
  const sum = (key: string) => years.reduce((acc, y) => acc + Number(y[key] ?? 0), 0);
  const rup = num(lkpp?.rup);
  const realization = num(lkpp?.realization);
  const pdn = num(lkpp?.pdn);

  return {
    data: {
      tenders: {
        source_id: 'ocds_icw',
        tenders: sum('tenders'),
        tenders_with_institution: sum('with_buyer'),
        award_value: years.length ? sum('award_value') : null,
        suppliers: suppliers!.n,
        institutions: institutionsWithTenders!.n,
        years: { from: covered[0]?.year ?? null, to: covered.at(-1)?.year ?? null },
        by_year: covered.map((y) => ({ year: y.year, tenders: Number(y.tenders), award_value: num(y.award_value) })),
        last_success_at: iso(lastOcds?.at ?? null),
      },
      plans: {
        source_id: 'sirup',
        packages_stored: coverage.reduce((acc, c) => acc + c.packages_stored, 0),
        coverage,
        last_checked_at: iso(lastChecked?.at ?? null),
      },
      realization: lkpp
        ? {
            source_id: 'lkpp_portal',
            year: lkpp.year,
            institutions_in_source: lkpp.in_source,
            institutions_linked: lkpp.linked,
            rup_value: rup,
            realization_value: realization,
            realization_ratio: rup && realization !== null ? realization / rup : null,
            pdn_realization_value: pdn,
            pdn_share: realization && pdn !== null ? pdn / realization : null,
            fetched_at: iso(lkpp.fetched_at),
          }
        : null,
      realization_packages: {
        source_id: 'inaproc',
        institutions: inaproc!.institutions,
        years: inaproc!.years ?? [],
        orders: inaproc!.orders,
        lines: inaproc!.lines,
        total_nilai: num(inaproc!.total_nilai),
        last_download_at: iso(inaproc!.last_download_at),
      },
      institutions: {
        total: kinds.reduce((acc, k) => acc + k.count, 0),
        by_kind: kinds.map((k) => ({ kind: k.kind, count: k.count })),
      },
      sources: sources.filter((s) => s.last_success_at).map((s) => ({ id: s.id, name: s.name, license: s.license, last_success_at: iso(s.last_success_at) })),
    },
    generated_at: new Date().toISOString(),
    notes: OVERVIEW_NOTES,
  };
}

export function overviewRoutes(sql: Sql, registerWarmup: (warm: () => Promise<void>) => void = () => {}) {
  const app = new OpenAPIHono();
  const overview = swrCache(() => buildOverview(sql), CACHE_MS);
  registerWarmup(overview.warm);

  app.openapi(
    createRoute({
      method: 'get',
      path: '/overview',
      tags: ['Overview'],
      summary: 'Headline figures for the home page',
      description:
        'One call with the main figures per source (tenders, plans, realization, institutions) and their freshness. ' +
        'Precomputed and refreshed in the background about once a minute.\n\n' +
        OVERVIEW_NOTES.map((n) => `- ${n}`).join('\n'),
      responses: { 200: { description: 'Overview', content: { 'application/json': { schema: OverviewSchema } } } },
    }),
    async (c) => {
      return c.json(await overview.get(), 200);
    },
  );

  return app;
}
