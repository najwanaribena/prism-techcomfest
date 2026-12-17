// GET /v1/regions/provinces: one row per province for a map, with two clearly separate blocks:
//   * provincial_government: LKPP yearly aggregates of the provincial government (Pemprov) only,
//     not of the whole region (kabupaten/kota have no verified province key in our data);
//   * rup_by_location: SiRUP packages located in the province (any buyer), over the packages collected.
// Province names are joined with a fixed, documented normalisation (no similarity matching).
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Sql } from '../../db/client.ts';
import { provinceKey } from '../../lib/province-key.ts';
import { CoverageSchema, readCoverage } from './sirup.ts';

const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export const REGION_NOTES = [
  'provincial_government: LKPP Satu Data yearly figures of the provincial government (Pemprov) itself, not of all K/L/PD in the region.',
  'rup_by_location: SiRUP packages whose single location is in the province, from any buyer (central or local), over the packages collected so far (see coverage). Packages with several locations are not counted.',
  'Province names from LKPP and SiRUP are joined by a fixed normalisation (prefix "Pemerintah Daerah Provinsi", "Kep." = "Kepulauan", dots and spaces ignored).',
];

const ProvinceSchema = z.object({
  province: z.string().openapi({ description: 'Province name as written in SiRUP locations (or derived from the LKPP name)' }),
  province_key: z.string().openapi({ description: 'Normalised key, stable for joining with map boundaries' }),
  institution: z
    .object({ code: z.string(), name: z.string() })
    .nullable()
    .openapi({ description: 'The provincial government (Pemprov) as K/L/PD' }),
  provincial_government: z
    .object({
      year: z.number().int(),
      rup_value: z.number().nullable(),
      realization_value: z.number().nullable(),
      realization_ratio: z.number().nullable(),
      pdn_realization_value: z.number().nullable(),
      pdn_share: z.number().nullable(),
    })
    .nullable(),
  rup_by_location: z.object({
    packages: z.number().int(),
    pagu: z.number().nullable().openapi({ description: 'Rupiah, sum of pagu (plan)' }),
  }),
});

export function regionRoutes(sql: Sql) {
  const app = new OpenAPIHono();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/regions/provinces',
      tags: ['Regions'],
      summary: 'Per-province figures for a map',
      description: REGION_NOTES.map((n) => `- ${n}`).join('\n'),
      request: {
        query: z.object({
          rup_year: z.coerce.number().int().min(2018).max(2100).optional().openapi({ description: 'Tahun anggaran for rup_by_location; all collected years if omitted' }),
        }),
      },
      responses: {
        200: {
          description: 'Provinces',
          content: {
            'application/json': {
              schema: z.object({
                data: z.array(ProvinceSchema),
                lkpp: z.object({ year: z.number().int().nullable(), fetched_at: z.string().nullable() }),
                coverage: CoverageSchema,
                notes: z.array(z.string()),
              }),
            },
          },
        },
      },
    }),
    async (c) => {
      const { rup_year } = c.req.valid('query');
      const [govs, aggregates, packages, coverage] = await Promise.all([
        sql`select code, name from institutions where kind = 'provinsi'`,
        sql`
          with latest as (select max(year) as year from lkpp_aggregates where metric = 'realization_value_idr')
          select a.institution_code as code, a.year,
                 sum(a.value) filter (where a.metric = 'rup_value_idr') as rup,
                 sum(a.value) filter (where a.metric = 'realization_value_idr') as realization,
                 sum(a.value) filter (where a.metric = 'pdn_realization_value_idr') as pdn,
                 max(r.finished_at) as fetched_at
          from lkpp_aggregates a join latest l on a.year = l.year
          join ingestion_runs r on r.id = a.ingestion_run_id
          where a.institution_code in (select code from institutions where kind = 'provinsi')
          group by a.institution_code, a.year`,
        sql`
          select lokasi_provinsi as province, count(*)::int as packages, sum(pagu) as pagu
          from sirup_packages
          where lokasi_provinsi is not null ${rup_year ? sql`and tahun_anggaran = ${rup_year}` : sql``}
          group by lokasi_provinsi`,
        readCoverage(sql),
      ]);

      const aggByCode = new Map(aggregates.map((a) => [a.code, a]));
      const rows = new Map<string, z.infer<typeof ProvinceSchema>>();
      for (const g of govs) {
        const key = provinceKey(g.name);
        const a = aggByCode.get(g.code);
        const rup = num(a?.rup);
        const realization = num(a?.realization);
        const pdn = num(a?.pdn);
        rows.set(key, {
          province: g.name.replace(/^Pemerintah Daerah\s+/i, '').replace(/^Provinsi\s+/i, ''),
          province_key: key,
          institution: { code: g.code, name: g.name },
          provincial_government: a
            ? {
                year: a.year,
                rup_value: rup,
                realization_value: realization,
                realization_ratio: rup && realization !== null ? realization / rup : null,
                pdn_realization_value: pdn,
                pdn_share: realization && pdn !== null ? pdn / realization : null,
              }
            : null,
          rup_by_location: { packages: 0, pagu: null },
        });
      }
      for (const p of packages) {
        const key = provinceKey(p.province);
        const row = rows.get(key) ?? {
          province: p.province,
          province_key: key,
          institution: null,
          provincial_government: null,
          rup_by_location: { packages: 0, pagu: null },
        };
        row.province = p.province; // SiRUP's spelling is the one shown on location labels
        row.rup_by_location = { packages: p.packages, pagu: num(p.pagu) };
        rows.set(key, row);
      }

      const lkppYear = aggregates[0]?.year ?? null;
      const fetched = aggregates.map((a) => a.fetched_at).filter(Boolean).sort().at(-1) ?? null;
      return c.json(
        {
          data: [...rows.values()].sort((a, b) => a.province.localeCompare(b.province, 'id')),
          lkpp: { year: lkppYear, fetched_at: iso(fetched) },
          coverage,
          notes: REGION_NOTES,
        },
        200,
      );
    },
  );

  return app;
}
