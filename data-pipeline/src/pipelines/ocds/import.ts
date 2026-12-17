// Imports the ICW OCDS publication from the Open Contracting Data Registry, one file per year.
// Each year file is its own ingestion run (job "import:<name>") and is skipped when its sha256
// equals the last successful import of that file.
import { createReadStream } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import type { Sql } from '../../db/client.ts';
import { downloadToFile, politeFetch, stamp } from '../../lib/http.ts';
import { withIngestionRun } from '../../lib/ingestion.ts';
import { type AwardRow, mapRelease, type PlanRow, type SupplierRow, type TenderRow } from './map.ts';

export const PUBLICATION_URL = 'https://data.open-contracting.org/en/publication/101';
const BATCH_SIZE = 1000;

/** File names offered as JSONL on the publication page (years, "undated", ...), excluding "full". */
export async function listPublicationFiles(): Promise<string[]> {
  const html = await (await politeFetch(PUBLICATION_URL)).text();
  const names = new Set([...html.matchAll(/download\?name=([\w-]+)\.jsonl\.gz/g)].map((m) => m[1]!));
  names.delete('full');
  return [...names].sort();
}

export async function importOcds(sql: Sql, args: string[] = []) {
  const available = await listPublicationFiles();
  const wanted = args.length > 0 ? args : available;
  const unknown = wanted.filter((n) => !available.includes(n));
  if (unknown.length) throw new Error(`Not on the publication page: ${unknown.join(', ')}. Available: ${available.join(', ')}`);

  const results = [];
  for (const name of wanted) {
    results.push({ file: name, ...(await importFile(sql, name)) });
  }
  if (results.some((r) => r.status === 'succeeded')) await refreshOcdsSummaries(sql);
  return results;
}

/** Rebuild the pre-computed summaries (migrations 0003, 0007). CONCURRENTLY keeps them readable meanwhile. */
export async function refreshOcdsSummaries(sql: Sql) {
  for (const view of ['ocds_award_facts', 'ocds_supplier_summary', 'ocds_yearly_stats', 'ocds_buyer_indicators']) {
    await sql.unsafe(`refresh materialized view concurrently ${view}`);
  }
}

async function importFile(sql: Sql, name: string) {
  const url = `${PUBLICATION_URL}/download?name=${name}.jsonl.gz`;
  return withIngestionRun(sql, 'ocds_icw', `import:${name}`, { file: name }, async (run) => {
    const file = await downloadToFile(url, `ocds-icw/${name}_${stamp()}.jsonl.gz`);
    const [previous] = await sql<{ artifact_sha256: string; artifact_path: string }[]>`
      select artifact_sha256, artifact_path from ingestion_runs
      where source_id = 'ocds_icw' and job = ${`import:${name}`} and status = 'succeeded'
      order by started_at desc limit 1`;
    if (previous?.artifact_sha256 === file.sha256) {
      await unlink(file.fullPath); // identical to an archived copy already on disk
      return { skipped: true, artifactUrl: url, artifactPath: previous.artifact_path, artifactSha256: file.sha256, message: 'unchanged since last successful import' };
    }
    await run.update({ artifactUrl: url, artifactPath: file.path, artifactSha256: file.sha256 });

    let read = 0;
    let rejected = 0;
    let tenders = 0;
    let plans = 0;
    let batch: ReturnType<typeof mapRelease>[] = [];
    const flush = async () => {
      const r = await writeBatch(sql, batch, run.id);
      tenders += r.tenders;
      plans += r.plans;
      batch = [];
    };

    const lines = createInterface({ input: createReadStream(file.fullPath).pipe(createGunzip()), crlfDelay: Infinity });
    for await (const line of lines) {
      if (!line.trim()) continue;
      read++;
      try {
        batch.push(mapRelease(JSON.parse(line), name));
      } catch {
        rejected++;
        continue;
      }
      if (batch.length >= BATCH_SIZE) await flush();
    }
    if (batch.length) await flush();

    return {
      rowsRead: read,
      rowsUpserted: tenders + plans,
      rowsRejected: rejected,
      message: `${tenders} tender processes, ${plans} planning records`,
    };
  });
}

/** Upserts one batch in a single transaction. Awards/suppliers of a re-imported tender are replaced. */
async function writeBatch(sql: Sql, batch: ReturnType<typeof mapRelease>[], runId: number) {
  // Last occurrence wins when the same ocid appears twice in a batch (the registry notes a few duplicates).
  const tenders = new Map<string, TenderRow & { ingestion_run_id: number }>();
  const plans = new Map<string, PlanRow & { ingestion_run_id: number }>();
  const awards = new Map<string, AwardRow[]>();
  const suppliers = new Map<string, SupplierRow[]>();
  for (const m of batch) {
    if (m.kind === 'tender') {
      tenders.set(m.tender.ocid, { ...m.tender, ingestion_run_id: runId });
      awards.set(m.tender.ocid, m.awards);
      suppliers.set(m.tender.ocid, m.suppliers);
    } else {
      plans.set(m.plan.ocid, { ...m.plan, ingestion_run_id: runId });
    }
  }

  await sql.begin(async (tx) => {
    if (tenders.size) {
      const rows = [...tenders.values()];
      await tx`
        insert into ocds_tenders ${tx(rows as never[])}
        on conflict (ocid) do update set
          release_id = excluded.release_id, release_date = excluded.release_date, date_quality = excluded.date_quality,
          source_file = excluded.source_file, tender_id = excluded.tender_id, title = excluded.title,
          status = excluded.status, status_details = excluded.status_details, main_category = excluded.main_category,
          additional_categories = excluded.additional_categories, item_classification = excluded.item_classification,
          date_published = excluded.date_published, tender_start_date = excluded.tender_start_date,
          tender_min_value = excluded.tender_min_value, currency = excluded.currency, buyer_id = excluded.buyer_id,
          buyer_name = excluded.buyer_name, buyer_classification = excluded.buyer_classification,
          buyer_unit_name = excluded.buyer_unit_name, procuring_entity_id = excluded.procuring_entity_id,
          procuring_entity_name = excluded.procuring_entity_name, kode_rup = excluded.kode_rup,
          ingestion_run_id = excluded.ingestion_run_id`;
      await tx`delete from ocds_awards where ocid in ${tx([...tenders.keys()])}`;
      const awardRows = [...awards.values()].flat();
      if (awardRows.length) await tx`insert into ocds_awards ${tx(awardRows as never[])}`;
      const supplierRows = [...suppliers.values()].flat();
      if (supplierRows.length) await tx`insert into ocds_award_suppliers ${tx(supplierRows as never[])}`;
    }
    if (plans.size) {
      await tx`
        insert into ocds_plans ${tx([...plans.values()] as never[])}
        on conflict (ocid) do update set
          release_id = excluded.release_id, release_date = excluded.release_date, date_quality = excluded.date_quality,
          source_file = excluded.source_file, kode_rup = excluded.kode_rup, tender_id = excluded.tender_id,
          title = excluded.title, budget_id = excluded.budget_id, budget_amount = excluded.budget_amount,
          currency = excluded.currency, budget_source = excluded.budget_source, budget_year = excluded.budget_year,
          buyer_id = excluded.buyer_id, buyer_name = excluded.buyer_name, buyer_unit_name = excluded.buyer_unit_name,
          procuring_entity_id = excluded.procuring_entity_id, procuring_entity_name = excluded.procuring_entity_name,
          ingestion_run_id = excluded.ingestion_run_id`;
    }
  });
  return { tenders: tenders.size, plans: plans.size };
}
