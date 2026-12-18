// GET /v1/search?q= : one search box over institutions, suppliers, tenders, RUP packages and
// INAPROC realisasi rows.
// Text matches use the trigram indexes (ilike); identifiers (K/L/PD code, kode RUP, OCID, supplier
// id) are matched exactly. Each group returns its top `limit` hits plus whether there are more,
// so the UI can link "lihat semua" to the group's own list endpoint.
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Sql } from '../../db/client.ts';

const like = (q: string) => `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

const InstitutionHit = z.object({ code: z.string(), name: z.string(), kind: z.string().nullable() });
const SupplierHit = z.object({
  id: z.string(),
  name: z.string().nullable(),
  awards: z.number().int(),
  award_value: z.number().nullable().openapi({ description: 'Rupiah, OCDS award values' }),
});
const TenderHit = z.object({
  ocid: z.string(),
  title: z.string().nullable(),
  year: z.number().int().nullable(),
  institution: z.object({ code: z.string().nullable(), name: z.string().nullable() }),
  award_value: z.number().nullable(),
});
const RupHit = z.object({
  kode_rup: z.string(),
  nama_paket: z.string().nullable(),
  tahun_anggaran: z.number().int(),
  pagu: z.number().nullable(),
  institution: z.object({ code: z.string().nullable(), name: z.string().nullable() }),
});

const RealizationHit = z.object({
  id: z.number().int(),
  kode_paket: z.string(),
  nama: z.string().openapi({ description: 'Package name, or item name on a line of a multi-line E-Katalog 5.0 order' }),
  year: z.number().int(),
  sumber_transaksi: z.string(),
  supplier_name: z.string().nullable(),
  total_nilai: z.number().nullable().openapi({ description: 'Rupiah, recorded value (not a unit price)' }),
  institution: z.object({ code: z.string().nullable(), name: z.string().nullable() }),
});

const group = <T extends z.ZodTypeAny>(item: T) =>
  z.object({
    items: z.array(item),
    has_more: z.boolean().openapi({ description: 'More matches exist than returned; use the group list endpoint' }),
    list_endpoint: z.string().openapi({ description: 'List endpoint with the same q, for "lihat semua"' }),
  });

export function searchRoutes(sql: Sql) {
  const app = new OpenAPIHono();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/search',
      tags: ['Search'],
      summary: 'Search institutions, suppliers, tenders, RUP packages and realisasi rows at once',
      description:
        'Words are matched anywhere in names/titles (case-insensitive). A K/L/PD code (D142), kode RUP (digits), ' +
        'OCID (ocds-20h3g7-…) or supplier id (298064-1) is matched exactly and ranked first.',
      request: {
        query: z.object({
          q: z.string().trim().min(2).max(100),
          limit: z.coerce.number().int().min(1).max(20).default(5).openapi({ description: 'Hits per group' }),
        }),
      },
      responses: {
        200: {
          description: 'Hits per group',
          content: {
            'application/json': {
              schema: z.object({
                data: z.object({
                  institutions: group(InstitutionHit),
                  suppliers: group(SupplierHit),
                  tenders: group(TenderHit),
                  rup: group(RupHit),
                  realization: group(RealizationHit).openapi({
                    description: 'INAPROC Realisasi rows (only the institutions/years loaded, see /v1/realization/coverage)',
                  }),
                }),
                q: z.string(),
              }),
            },
          },
        },
      },
    }),
    async (c) => {
      const { q, limit } = c.req.valid('query');
      const pattern = like(q);
      const take = limit + 1; // one extra row tells whether there are more
      const code = q.toUpperCase();
      const isInstitutionCode = /^[A-Z]{1,3}\d{1,5}$/.test(code);
      const isDigits = /^\d{1,12}$/.test(q);
      const isOcid = /^ocds-[a-z0-9]+-\S+$/i.test(q);
      const isSupplierId = /^\d+-\d+$/.test(q);

      const tenderSelect = sql`
        select t.ocid, t.title, extract(year from t.release_date)::int as year, t.buyer_id, t.buyer_name, a.value_amount
        from ocds_tenders t left join ocds_awards a on a.ocid = t.ocid`;

      const [institutions, suppliers, tenderExact, tenderText, rup, realization] = await Promise.all([
        sql`
          select code, name, kind from institutions
          where name ilike ${pattern} ${isInstitutionCode ? sql`or code = ${code}` : sql``}
          order by ${isInstitutionCode ? sql`(code = ${code}) desc,` : sql``} length(name), name
          limit ${take}`,
        sql`
          select supplier_id, name, awards, award_value from ocds_supplier_summary
          where name ilike ${pattern} ${isSupplierId ? sql`or supplier_id = ${q}` : sql``}
          order by ${isSupplierId ? sql`(supplier_id = ${q}) desc,` : sql``} award_value desc nulls last, supplier_id
          limit ${take}`,
        // Identifiers: exact, index-backed lookups (an OR with the title search would defeat the indexes).
        isOcid
          ? sql`${tenderSelect} where t.ocid = ${q}`
          : isDigits
            ? sql`${tenderSelect} where t.kode_rup = ${q} or t.ocid = ${'ocds-20h3g7-' + q} limit ${take}`
            : Promise.resolve([]),
        isOcid
          ? Promise.resolve([])
          : // Newest first, matching ocds_tenders_date_desc_idx: common words stop early on the index,
            // rare words go through the trigram index. Records with implausible dates are left out.
            sql`${tenderSelect} where t.date_quality = 'ok' and t.title ilike ${pattern}
                order by t.release_date desc nulls last, t.ocid desc
                limit ${take}`,
        sql`
          select p.kode_rup, p.nama_paket, p.tahun_anggaran, p.pagu, p.kldi_id, coalesce(i.name, p.kldi_name) as kldi_name
          from sirup_packages p left join institutions i on i.code = p.kldi_id
          where p.nama_paket ilike ${pattern} ${isDigits ? sql`or p.kode_rup = ${q}` : sql``}
          order by ${isDigits ? sql`(p.kode_rup = ${q}) desc,` : sql``} p.kode_rup::bigint desc
          limit ${take}`,
        sql`
          select l.id, l.kode_paket, l.nama, l.year, l.sumber_transaksi, l.supplier_name, l.total_nilai,
                 l.institution_code, coalesce(i.name, l.institution_name) as institution_name
          from inaproc_realisasi_lines l left join institutions i on i.code = l.institution_code
          where l.nama ilike ${pattern} ${isDigits ? sql`or ${q} = any (l.kode_rups) or l.kode_paket = ${q}` : sql`or l.kode_paket = ${q}`}
          order by ${isDigits ? sql`(l.kode_paket = ${q} or ${q} = any (l.kode_rups)) desc,` : sql`(l.kode_paket = ${q}) desc,`} l.total_nilai desc nulls last, l.id
          limit ${take}`,
      ]);

      const seen = new Set<string>();
      const tenders = [...tenderExact, ...tenderText].filter((r) => !seen.has(r.ocid) && seen.add(r.ocid));

      const pack = <R, T>(rows: readonly R[], map: (r: R) => T, endpoint: string) => ({
        items: rows.slice(0, limit).map(map),
        has_more: rows.length > limit,
        list_endpoint: `${endpoint}?q=${encodeURIComponent(q)}`,
      });

      return c.json(
        {
          data: {
            institutions: pack(institutions, (r) => ({ code: r.code, name: r.name, kind: r.kind }), '/v1/institutions'),
            suppliers: pack(
              suppliers,
              (r) => ({ id: r.supplier_id, name: r.name, awards: Number(r.awards), award_value: num(r.award_value) }),
              '/v1/suppliers',
            ),
            tenders: pack(
              tenders,
              (r) => ({
                ocid: r.ocid,
                title: r.title,
                year: r.year,
                institution: { code: r.buyer_id, name: r.buyer_name },
                award_value: num(r.value_amount),
              }),
              '/v1/tenders',
            ),
            rup: pack(
              rup,
              (r) => ({
                kode_rup: r.kode_rup,
                nama_paket: r.nama_paket,
                tahun_anggaran: r.tahun_anggaran,
                pagu: num(r.pagu),
                institution: { code: r.kldi_id, name: r.kldi_name },
              }),
              '/v1/rup',
            ),
            realization: pack(
              realization,
              (r) => ({
                id: Number(r.id),
                kode_paket: r.kode_paket,
                nama: r.nama,
                year: r.year,
                sumber_transaksi: r.sumber_transaksi,
                supplier_name: r.supplier_name,
                total_nilai: num(r.total_nilai),
                institution: { code: r.institution_code, name: r.institution_name },
              }),
              '/v1/realization',
            ),
          },
          q,
        },
        200,
      );
    },
  );

  return app;
}
