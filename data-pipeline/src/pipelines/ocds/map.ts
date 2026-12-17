// Pure mapping from one ICW OCDS compiled release (one JSONL line) to our table rows.
// Only reads fields that the 2026-12-17 audit found populated; everything is kept raw.

const PLAN_OCID = /^ocds-20h3g7-RUP-(.+)-(\d+)$/;
const RUP_IDENTIFIER = /-RUP-.+-(\d+)$/;
export const EARLIEST_PLAUSIBLE_YEAR = 2008;

type Json = Record<string, any>;

export type DateQuality = 'ok' | 'implausible' | 'missing';

export interface TenderRow {
  ocid: string;
  release_id: string;
  release_date: string | null;
  date_quality: DateQuality;
  source_file: string;
  tender_id: string;
  title: string | null;
  status: string | null;
  status_details: string | null;
  main_category: string | null;
  additional_categories: string[] | null;
  item_classification: string | null;
  date_published: string | null;
  tender_start_date: string | null;
  tender_min_value: string | null;
  currency: string | null;
  buyer_id: string | null;
  buyer_name: string | null;
  buyer_classification: string | null;
  buyer_unit_name: string | null;
  procuring_entity_id: string | null;
  procuring_entity_name: string | null;
  kode_rup: string | null;
}

export interface AwardRow {
  ocid: string;
  award_id: string;
  award_date: string | null;
  title: string | null;
  value_amount: string | null;
  currency: string | null;
}

export interface SupplierRow {
  ocid: string;
  award_id: string;
  supplier_id: string;
  supplier_name: string | null;
}

export interface PlanRow {
  ocid: string;
  release_id: string;
  release_date: string | null;
  date_quality: DateQuality;
  source_file: string;
  kode_rup: string | null;
  tender_id: string | null;
  title: string | null;
  budget_id: string | null;
  budget_amount: string | null;
  currency: string | null;
  budget_source: string | null;
  budget_year: number | null;
  buyer_id: string | null;
  buyer_name: string | null;
  buyer_unit_name: string | null;
  procuring_entity_id: string | null;
  procuring_entity_name: string | null;
}

export type Mapped =
  | { kind: 'tender'; tender: TenderRow; awards: AwardRow[]; suppliers: SupplierRow[] }
  | { kind: 'plan'; plan: PlanRow };

/** Empty strings and whitespace become null; everything else is trimmed text. */
function text(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

/** Numeric JSON value -> decimal string for a numeric column (keeps precision decisions in Postgres). */
function amount(v: unknown): string | null {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return v.trim();
  return null;
}

function isoDate(v: unknown): string | null {
  const s = text(v);
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function dateQuality(iso: string | null, now = new Date()): DateQuality {
  if (!iso) return 'missing';
  const year = new Date(iso).getUTCFullYear();
  return year >= EARLIEST_PLAUSIBLE_YEAR && year <= now.getUTCFullYear() + 1 ? 'ok' : 'implausible';
}

function buyerParty(r: Json): Json | undefined {
  return (r.parties ?? []).find((p: Json) => (p.roles ?? []).includes('buyer'));
}

export function mapRelease(r: Json, sourceFile: string, now = new Date()): Mapped {
  if (typeof r.ocid !== 'string' || typeof r.id !== 'string') throw new Error('release without ocid/id');
  const releaseDate = isoDate(r.date);
  const buyer = buyerParty(r);
  const common = {
    ocid: r.ocid,
    release_id: r.id,
    release_date: releaseDate,
    date_quality: dateQuality(releaseDate, now),
    source_file: sourceFile,
    buyer_id: text(r.buyer?.id),
    buyer_name: text(r.buyer?.name),
    buyer_unit_name: text(buyer?.additionalIdentifiers?.[0]?.legalName),
    procuring_entity_id: text(r.tender?.procuringEntity?.id),
    procuring_entity_name: text(r.tender?.procuringEntity?.name),
  };

  const plan = r.ocid.match(PLAN_OCID);
  if (plan) {
    const budget = r.planning?.budget ?? {};
    const year = Number(budget.budgetBreakdown?.[0]?.classifications?.Year);
    return {
      kind: 'plan',
      plan: {
        ...common,
        kode_rup: plan[2]!,
        tender_id: plan[1]!,
        title: text(r.tender?.title) ?? text(budget.project),
        budget_id: text(budget.id),
        budget_amount: amount(budget.amount?.amount),
        currency: text(budget.amount?.currency),
        budget_source: text(budget.description),
        budget_year: Number.isInteger(year) ? year : null,
      },
    };
  }

  const t = r.tender ?? {};
  const rupLink = (r.relatedProcesses ?? [])
    .map((p: Json) => String(p.identifier ?? '').match(RUP_IDENTIFIER)?.[1])
    .find(Boolean);
  const statusDetails = text(t.statusDetails);

  const tender: TenderRow = {
    ...common,
    tender_id: text(t.id) ?? r.ocid,
    title: text(t.title),
    status: text(t.status),
    // ICW fills empty details with " | "; keep only real text.
    status_details: statusDetails && statusDetails.replace(/[\s|]/g, '') !== '' ? statusDetails : null,
    main_category: text(t.mainProcurementCategory),
    additional_categories: Array.isArray(t.additionalProcurementCategories) ? t.additionalProcurementCategories : null,
    item_classification: text(t.items?.[0]?.classification?.description),
    date_published: isoDate(t.datePublished),
    tender_start_date: isoDate(t.tenderPeriod?.startDate),
    tender_min_value: amount(t.minValue?.amount),
    currency: text(t.minValue?.currency ?? t.value?.currency),
    buyer_classification: text(buyer?.details?.classifications?.[0]?.description),
    kode_rup: rupLink ?? null,
  };

  const awards = new Map<string, AwardRow>();
  const suppliers = new Map<string, SupplierRow>();
  for (const a of r.awards ?? []) {
    const awardId = text(a.id);
    if (!awardId) continue;
    awards.set(awardId, {
      ocid: r.ocid,
      award_id: awardId,
      award_date: isoDate(a.date),
      title: text(a.title),
      value_amount: amount(a.value?.amount),
      currency: text(a.value?.currency),
    });
    for (const s of a.suppliers ?? []) {
      const supplierId = text(s.id);
      if (!supplierId) continue;
      suppliers.set(`${awardId}\u0000${supplierId}`, {
        ocid: r.ocid,
        award_id: awardId,
        supplier_id: supplierId,
        supplier_name: text(s.name),
      });
    }
  }

  return { kind: 'tender', tender, awards: [...awards.values()], suppliers: [...suppliers.values()] };
}
