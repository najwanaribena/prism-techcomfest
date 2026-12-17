// "Perlu ditinjau" indicators per institution, over OCDS tenders 2017-2023 (view ocds_buyer_indicators).
// Each institution is compared with its peers (same kind of K/L/PD). An indicator is marked "review"
// only when the institution is in the top 10% of its peers AND above the peer median, with enough
// data behind it. These are prompts for a closer look, never findings of wrongdoing.
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Sql } from '../../db/client.ts';
import { swrCache } from '../../lib/swr-cache.ts';
import { InstitutionKind, PageMetaSchema, PaginationQuery } from '../schemas.ts';

const PERIOD = { from: 2017, to: 2023 } as const;
/** Fewer observations than this: the share is too noisy to compare. */
const MIN_DENOMINATOR = 20;
/** Peer groups smaller than this are compared with all institutions instead. */
const MIN_PEERS = 20;
/** Percentile (0-1) from which an indicator is marked "review". */
const REVIEW_PERCENTILE = 0.9;
/** The view changes only after the monthly OCDS import. */
const CACHE_MS = 10 * 60_000;

// Not an indicator: "award above pagu". In 6,170 of 6,181 such OCDS cases the HPS is above the pagu too,
// typically "Konsolidasi" tenders that bundle several RUP packages while the planning record holds the
// pagu of one package only, so the ratio measures consolidation, not inflated awards (checked 2026-12-17).
export const INDICATOR_IDS = ['award_near_hps', 'top_supplier_share'] as const;
type IndicatorId = (typeof INDICATOR_IDS)[number];

const DEFINITIONS: Record<
  IndicatorId,
  { label: string; description: string; method: string; inputs: string[]; limitations: string[] }
> = {
  award_near_hps: {
    label: 'Nilai pemenang sangat dekat dengan HPS',
    description: 'Porsi tender yang nilai penetapan pemenangnya ≥ 99% dari perkiraan HPS.',
    method:
      'Pembilang: tender berpemenang dengan nilai award ≥ 0,99 × tender.minValue. Penyebut: tender berpemenang dengan tender.minValue > 0.',
    inputs: ['OCDS awards[].value.amount', 'OCDS tender.minValue.amount (diduga HPS)'],
    limitations: [
      'tender.minValue diduga HPS; penerbit data (ICW) tidak mengonfirmasinya.',
      'Penawaran yang dekat HPS bisa wajar, misalnya karena harga pasar stabil atau peserta sedikit. Indikator ini bukan bukti pelanggaran.',
      'Hanya tender yang sampai pada penetapan pemenang.',
    ],
  },
  top_supplier_share: {
    label: 'Porsi pemenang terbesar',
    description: 'Bagian nilai award instansi yang dimenangkan oleh satu penyedia teratas.',
    method:
      'Nilai award per penyedia (award KSO dibagi rata antar-anggota) dibagi total nilai award instansi. HHI (jumlah kuadrat porsi semua penyedia) disertakan sebagai ukuran konsentrasi.',
    inputs: ['OCDS awards[].value.amount', 'OCDS awards[].suppliers[].id'],
    limitations: [
      'Instansi dengan sedikit tender, atau dengan satu proyek yang sangat besar, wajar memiliki konsentrasi tinggi.',
      'ID penyedia berasal dari penerbit data, bukan NPWP; satu badan usaha bisa tercatat dengan lebih dari satu ID.',
    ],
  },
};

export const INDICATOR_NOTES = [
  `Sumber: OCDS Indonesia (ICW / opentender.net, ODbL 1.0), tender berpemenang ${PERIOD.from}–${PERIOD.to} dengan instansi pembeli diketahui.`,
  'Setiap instansi dibandingkan dengan instansi sejenis (kementerian, lembaga, provinsi, kabupaten, kota); kelompok yang terlalu kecil dibandingkan dengan semua instansi.',
  `Status "review" (perlu ditinjau) berarti nilai instansi berada di ${Math.round(REVIEW_PERCENTILE * 100)}% teratas kelompoknya dan di atas median, dengan minimal ${MIN_DENOMINATOR} data. Ini penanda untuk ditelaah lebih lanjut, bukan temuan pelanggaran.`,
];

type Status = 'review' | 'typical' | 'insufficient_data';

interface IndicatorValue {
  id: IndicatorId;
  value: number | null;
  numerator: number | null;
  denominator: number;
  peer_median: number | null;
  peer_p90: number | null;
  percentile: number | null;
  status: Status;
}

interface InstitutionIndicators {
  code: string;
  name: string;
  kind: string | null;
  peer_group: string;
  peer_count: number;
  tenders: number;
  award_value: number | null;
  suppliers: number | null;
  hhi: number | null;
  indicators: Record<IndicatorId, IndicatorValue>;
}

interface Table {
  byCode: Map<string, InstitutionIndicators>;
  computedAt: string;
}

const quantile = (sorted: number[], q: number) => {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
};

/** Reads the view once and computes every institution's values, peer percentiles and status. */
async function computeTable(sql: Sql): Promise<Table> {
  const rows = await sql`
    select b.buyer_id as code, i.name, i.kind, b.tenders::int, b.award_value, b.with_hps::int, b.near_hps::int,
           b.suppliers::int, b.top1_share, b.hhi
    from ocds_buyer_indicators b
    join institutions i on i.code = b.buyer_id`;

  // Peer groups: the institution kind, or "all" when that kind has too few institutions.
  const kindCounts = new Map<string, number>();
  for (const r of rows) kindCounts.set(r.kind ?? 'lainnya', (kindCounts.get(r.kind ?? 'lainnya') ?? 0) + 1);
  const peerGroupOf = (kind: string | null) => ((kindCounts.get(kind ?? 'lainnya') ?? 0) >= MIN_PEERS ? (kind ?? 'lainnya') : 'all');

  const raw = (r: (typeof rows)[number], id: IndicatorId) => {
    switch (id) {
      case 'award_near_hps':
        return { numerator: r.near_hps, denominator: r.with_hps, value: r.with_hps ? r.near_hps / r.with_hps : null };
      case 'top_supplier_share':
        return { numerator: null, denominator: r.tenders, value: r.top1_share === null ? null : Number(r.top1_share) };
    }
  };

  // Sorted values of the comparable institutions, per indicator and peer group.
  const distributions = new Map<string, number[]>();
  for (const r of rows) {
    for (const id of INDICATOR_IDS) {
      const { value, denominator } = raw(r, id);
      if (value === null || denominator < MIN_DENOMINATOR) continue;
      for (const group of new Set([peerGroupOf(r.kind), 'all'])) {
        const key = `${id}|${group}`;
        if (!distributions.has(key)) distributions.set(key, []);
        distributions.get(key)!.push(value);
      }
    }
  }
  for (const list of distributions.values()) list.sort((a, b) => a - b);

  const byCode = new Map<string, InstitutionIndicators>();
  for (const r of rows) {
    const group = peerGroupOf(r.kind);
    const indicators = {} as Record<IndicatorId, IndicatorValue>;
    for (const id of INDICATOR_IDS) {
      const { value, numerator, denominator } = raw(r, id);
      const peers = distributions.get(`${id}|${group}`) ?? [];
      const enough = value !== null && denominator >= MIN_DENOMINATOR;
      const median = quantile(peers, 0.5);
      const p90 = quantile(peers, REVIEW_PERCENTILE);
      // Share of peers strictly below this value (0 = lowest, 1 = highest).
      const percentile = enough && peers.length > 1 ? peers.filter((v) => v < value).length / (peers.length - 1) : null;
      const status: Status = !enough
        ? 'insufficient_data'
        : percentile !== null && percentile >= REVIEW_PERCENTILE && median !== null && value > median
          ? 'review'
          : 'typical';
      indicators[id] = { id, value, numerator, denominator, peer_median: median, peer_p90: p90, percentile, status };
    }
    byCode.set(r.code, {
      code: r.code,
      name: r.name,
      kind: r.kind,
      peer_group: group,
      peer_count: distributions.get(`top_supplier_share|${group}`)?.length ?? 0,
      tenders: r.tenders,
      award_value: r.award_value === null ? null : Number(r.award_value),
      suppliers: r.suppliers,
      hhi: r.hhi === null ? null : Number(r.hhi),
      indicators,
    });
  }
  return { byCode, computedAt: new Date().toISOString() };
}

// ---------- schemas

const IndicatorIdEnum = z.enum(INDICATOR_IDS);
const StatusEnum = z.enum(['review', 'typical', 'insufficient_data']).openapi({
  description: 'review = perlu ditinjau (top 10% of peers and above their median); typical = within the usual range; insufficient_data = too few observations',
});

const IndicatorValueSchema = z
  .object({
    id: IndicatorIdEnum,
    label: z.string(),
    value: z.number().nullable().openapi({ description: 'Ratio 0-1' }),
    numerator: z.number().int().nullable(),
    denominator: z.number().int().openapi({ description: 'Observations behind the value' }),
    peer_median: z.number().nullable(),
    peer_p90: z.number().nullable(),
    percentile: z.number().nullable().openapi({ description: 'Share of peers with a lower value (0-1)' }),
    status: StatusEnum,
  })
  .openapi('IndicatorValue');

const DefinitionSchema = z
  .object({
    id: IndicatorIdEnum,
    label: z.string(),
    description: z.string(),
    method: z.string(),
    inputs: z.array(z.string()),
    limitations: z.array(z.string()),
  })
  .openapi('IndicatorDefinition');

const PeriodSchema = z.object({ from: z.number().int(), to: z.number().int() });
const RulesSchema = z.object({
  min_observations: z.number().int(),
  review_percentile: z.number(),
  min_peer_group: z.number().int(),
});

const institutionRef = (t: InstitutionIndicators) => ({ code: t.code, name: t.name, kind: t.kind });
const withLabel = (v: IndicatorValue) => ({ ...v, label: DEFINITIONS[v.id].label });
const rules = { min_observations: MIN_DENOMINATOR, review_percentile: REVIEW_PERCENTILE, min_peer_group: MIN_PEERS };

export function indicatorRoutes(sql: Sql, registerWarmup: (warm: () => Promise<void>) => void = () => {}) {
  const app = new OpenAPIHono();
  const cache = swrCache(() => computeTable(sql), CACHE_MS);
  registerWarmup(cache.warm);
  const table = () => cache.get();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/indicators/definitions',
      tags: ['Indicators'],
      summary: 'What each indicator measures, how, and its limitations',
      responses: {
        200: {
          description: 'Definitions',
          content: {
            'application/json': {
              schema: z.object({ data: z.array(DefinitionSchema), period: PeriodSchema, rules: RulesSchema, notes: z.array(z.string()) }),
            },
          },
        },
      },
    }),
    (c) =>
      c.json(
        { data: INDICATOR_IDS.map((id) => ({ id, ...DEFINITIONS[id] })), period: PERIOD, rules, notes: INDICATOR_NOTES },
        200,
      ),
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/indicators',
      tags: ['Indicators'],
      summary: 'Institutions ranked by one indicator',
      description: `Ranks institutions by an indicator, with their peer percentile and status.\n\n${INDICATOR_NOTES.map((n) => `- ${n}`).join('\n')}`,
      request: {
        query: PaginationQuery.extend({
          indicator: IndicatorIdEnum.default('award_near_hps'),
          kind: InstitutionKind.optional(),
          status: StatusEnum.optional().openapi({ description: 'e.g. review = only institutions marked "perlu ditinjau"' }),
          order: z.enum(['desc', 'asc']).default('desc'),
        }),
      },
      responses: {
        200: {
          description: 'Ranking',
          content: {
            'application/json': {
              schema: z.object({
                data: z.array(
                  z.object({
                    institution: z.object({ code: z.string(), name: z.string(), kind: z.string().nullable() }),
                    peer_group: z.string(),
                    tenders: z.number().int(),
                    indicator: IndicatorValueSchema,
                  }),
                ),
                meta: PageMetaSchema,
                definition: DefinitionSchema,
                period: PeriodSchema,
                notes: z.array(z.string()),
              }),
            },
          },
        },
      },
    }),
    async (c) => {
      const { indicator, kind, status, order, limit, offset } = c.req.valid('query');
      const { byCode } = await table();
      const rows = [...byCode.values()]
        .filter((t) => (!kind || t.kind === kind) && (!status || t.indicators[indicator].status === status))
        .filter((t) => t.indicators[indicator].value !== null)
        .sort((a, b) => {
          // Rows without enough data go last in either order.
          const ea = a.indicators[indicator].status === 'insufficient_data' ? 1 : 0;
          const eb = b.indicators[indicator].status === 'insufficient_data' ? 1 : 0;
          if (ea !== eb) return ea - eb;
          const d = a.indicators[indicator].value! - b.indicators[indicator].value!;
          return (order === 'desc' ? -d : d) || a.code.localeCompare(b.code);
        });
      return c.json(
        {
          data: rows.slice(offset, offset + limit).map((t) => ({
            institution: institutionRef(t),
            peer_group: t.peer_group,
            tenders: t.tenders,
            indicator: withLabel(t.indicators[indicator]),
          })),
          meta: { total: rows.length, limit, offset },
          definition: { id: indicator, ...DEFINITIONS[indicator] },
          period: PERIOD,
          notes: INDICATOR_NOTES,
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/institutions/{code}/indicators',
      tags: ['Indicators'],
      summary: 'Indicator card of one institution, compared with its peers',
      description: INDICATOR_NOTES.map((n) => `- ${n}`).join('\n'),
      request: { params: z.object({ code: z.string().regex(/^[A-Z]{1,3}\d{1,5}$/).openapi({ example: 'D142' }) }) },
      responses: {
        200: {
          description: 'Indicators',
          content: {
            'application/json': {
              schema: z.object({
                data: z.object({
                  institution: z.object({ code: z.string(), name: z.string(), kind: z.string().nullable() }),
                  peer_group: z.string().openapi({ description: 'Kind of K/L/PD compared with, or "all"' }),
                  peer_count: z.number().int(),
                  tenders: z.number().int().openapi({ description: `Awarded tenders ${PERIOD.from}-${PERIOD.to}` }),
                  award_value: z.number().nullable().openapi({ description: 'Rupiah, sum of award values' }),
                  suppliers: z.number().int().nullable(),
                  hhi: z.number().nullable().openapi({ description: 'Herfindahl-Hirschman index of award value (0-1)' }),
                  indicators: z.array(IndicatorValueSchema),
                  review_count: z.number().int().openapi({ description: 'How many indicators are marked review' }),
                }),
                period: PeriodSchema,
                rules: RulesSchema,
                notes: z.array(z.string()),
              }),
            },
          },
        },
        404: { description: 'Unknown institution', content: { 'application/json': { schema: z.object({ error: z.object({ code: z.string(), message: z.string() }) }) } } },
      },
    }),
    async (c) => {
      const { code } = c.req.valid('param');
      const { byCode } = await table();
      let t = byCode.get(code);
      if (!t) {
        // Known institution without OCDS tenders in the period: an empty card, not an error.
        const [inst] = await sql`select code, name, kind from institutions where code = ${code}`;
        if (!inst) return c.json({ error: { code: 'not_found', message: `Unknown institution ${code}` } }, 404);
        const empty = (id: IndicatorId): IndicatorValue => ({
          id, value: null, numerator: null, denominator: 0, peer_median: null, peer_p90: null, percentile: null, status: 'insufficient_data',
        });
        t = {
          code: inst.code, name: inst.name, kind: inst.kind, peer_group: inst.kind ?? 'all', peer_count: 0,
          tenders: 0, award_value: null, suppliers: null, hhi: null,
          indicators: { award_near_hps: empty('award_near_hps'), top_supplier_share: empty('top_supplier_share') },
        };
      }
      const indicators = INDICATOR_IDS.map((id) => withLabel(t.indicators[id]));
      return c.json(
        {
          data: {
            institution: institutionRef(t),
            peer_group: t.peer_group,
            peer_count: t.peer_count,
            tenders: t.tenders,
            award_value: t.award_value,
            suppliers: t.suppliers,
            hhi: t.hhi,
            indicators,
            review_count: indicators.filter((i) => i.status === 'review').length,
          },
          period: PERIOD,
          rules,
          notes: INDICATOR_NOTES,
        },
        200,
      );
    },
  );

  return app;
}
