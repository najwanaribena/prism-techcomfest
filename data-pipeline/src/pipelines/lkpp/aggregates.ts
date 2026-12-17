// Imports per-institution aggregate CSVs ("Data Prioritas") from Portal Satu Data LKPP.
// The CSVs only carry institution *names*, so each row is matched to a K/L/PD code with the
// deterministic rules in lib/institution-names.ts; unmatched names are kept and flagged.
import { parse } from 'csv-parse/sync';
import { z } from 'zod';
import type { Sql } from '../../db/client.ts';
import { fetchAndArchive, politeFetch, stamp } from '../../lib/http.ts';
import { withIngestionRun } from '../../lib/ingestion.ts';
import { matchInstitution, normalizeName } from '../../lib/institution-names.ts';

export const DATASETS_URL = 'https://data.lkpp.go.id/api/search-datasets?offset=0&limit=100';

/** Which LKPP datasets we import, and which CSV columns become which metric. */
const DATASET_RULES: { pattern: RegExp; metrics: Record<string, string> }[] = [
  {
    pattern: /^nilai-perencanaan-dan-realisasi-pbj-tahun-(\d{4})$/,
    metrics: { nilai_rup_rupiah: 'rup_value_idr', nilai_realisasi_rupiah: 'realization_value_idr' },
  },
  {
    pattern: /^nilai-realisasi-penggunaan-pdn-dalam-pbj-tahun-(\d{4})$/,
    metrics: { nilai_realisasi_pdn_rupiah: 'pdn_realization_value_idr' },
  },
];

const DatasetList = z.object({
  datasets: z.array(
    z.object({
      name: z.string(),
      title: z.string(),
      metadata_modified: z.string().nullable().optional(),
      resources: z.array(z.object({ url: z.string(), format: z.string().nullable().optional() })),
    }),
  ),
});

const CsvRow = z.object({ nama_klpd: z.string().min(1), jenis_klpd: z.string(), tahun_folder: z.string() }).loose();

/** "80006467130.00" -> "80006467130.00"; "" / "-" -> null. Kept as string so numeric precision survives. */
function parseAmount(raw: unknown): string | null {
  const s = String(raw ?? '').trim();
  if (s === '' || s === '-') return null;
  if (!/^-?\d+(\.\d+)?$/.test(s)) throw new Error(`Unexpected amount format: ${s}`);
  return s;
}

export async function importLkppAggregates(sql: Sql) {
  const list = DatasetList.parse(await (await politeFetch(DATASETS_URL)).json());
  const results = [];

  for (const ds of list.datasets) {
    const rule = DATASET_RULES.find((r) => r.pattern.test(ds.name));
    const csvUrl = ds.resources.find((r) => (r.format ?? '').toUpperCase() === 'CSV')?.url;
    if (!rule || !csvUrl) continue;
    const year = Number(ds.name.match(rule.pattern)![1]);

    const result = await withIngestionRun(
      sql,
      'lkpp_portal',
      `aggregates:${ds.name}`,
      { dataset: ds.name, title: ds.title, metadata_modified: ds.metadata_modified ?? null },
      async (run) => {
        const file = await fetchAndArchive(csvUrl, `lkpp/aggregates/${ds.name}_${stamp()}.csv`);
        await run.update({ artifactUrl: csvUrl, artifactPath: file.path, artifactSha256: file.sha256 });

        const [previous] = await sql<{ artifact_sha256: string }[]>`
          select artifact_sha256 from ingestion_runs
          where source_id = 'lkpp_portal' and job = ${`aggregates:${ds.name}`} and status = 'succeeded'
          order by started_at desc limit 1`;
        if (previous?.artifact_sha256 === file.sha256) {
          return { skipped: true, message: 'unchanged since last successful run' };
        }

        const { officialByKey, manualByKey } = await loadMatchers(sql);

        const records = parse(file.bytes, { columns: true, skip_empty_lines: true, bom: true, trim: true }) as unknown[];
        const aggregateRows: Record<string, string | number | null>[] = [];
        const aliasRows = new Map<string, object>();
        let rejected = 0;
        let linkedManually = 0;

        for (const rec of records) {
          const parsed = CsvRow.safeParse(rec);
          if (!parsed.success) {
            rejected++;
            continue;
          }
          const row = parsed.data;
          const rawKey = normalizeName(row.nama_klpd);
          const match = manualByKey.has(rawKey)
            ? { code: manualByKey.get(rawKey) ?? null, method: 'manual' as const, key: rawKey }
            : matchInstitution(row.nama_klpd, row.jenis_klpd, officialByKey);
          if (match.method !== 'manual') aliasRows.set(match.key, {
            source_id: 'lkpp_portal',
            alias: row.nama_klpd,
            alias_kind: row.jenis_klpd,
            alias_norm: match.key,
            institution_code: match.code,
            method: match.method,
            evidence: match.method === 'unmatched' ? null : `${ds.name}: ${match.method} match on "${match.key}"`,
          });
          else linkedManually++;
          for (const [column, metric] of Object.entries(rule.metrics)) {
            aggregateRows.push({
              dataset: ds.name,
              year: Number(row.tahun_folder) || year,
              institution_name: row.nama_klpd,
              institution_kind: row.jenis_klpd,
              metric,
              value: parseAmount((row as Record<string, unknown>)[column]),
              institution_code: match.code,
              ingestion_run_id: run.id,
            });
          }
        }

        await sql.begin(async (tx) => {
          // Manual mappings made by the team are never overwritten by the automatic rules.
          if (aliasRows.size > 0) await tx`
            insert into institution_aliases ${tx([...aliasRows.values()] as never[])}
            on conflict (source_id, alias_norm) do update set
              alias = excluded.alias, alias_kind = excluded.alias_kind,
              institution_code = excluded.institution_code, method = excluded.method,
              evidence = excluded.evidence, updated_at = now()
            where institution_aliases.method <> 'manual'`;
          for (const chunk of chunks(aggregateRows, 1000)) {
            await tx`
              insert into lkpp_aggregates ${tx(chunk as never[])}
              on conflict (dataset, year, institution_name, institution_kind, metric) do update set
                value = excluded.value, institution_code = excluded.institution_code,
                ingestion_run_id = excluded.ingestion_run_id`;
          }
        });

        const unmatched = [...aliasRows.values()].filter((a) => (a as { method: string }).method === 'unmatched').length;
        return {
          rowsRead: records.length,
          rowsUpserted: aggregateRows.length,
          rowsRejected: rejected,
          message:
            `${aliasRows.size - unmatched} names linked automatically, ${linkedManually} rows via manual mapping, ` +
            `${unmatched} names unmatched`,
        };
      },
    );
    results.push({ dataset: ds.name, ...result });
  }
  // Unchanged CSVs are skipped above; the lkpp:aggregates job then runs applyManualAliases, which
  // relinks still-unlinked names against the current institution list (see jobs.ts).
  return results;
}

async function loadMatchers(sql: Sql) {
  const officials = await sql<{ code: string; name: string }[]>`select code, name from institutions`;
  if (officials.length === 0) throw new Error('institutions table is empty: run the institutions job first');
  const officialByKey = new Map(officials.map((o) => [normalizeName(o.name), o.code]));
  // Mappings entered by the team (method = 'manual') take precedence over the automatic rules.
  const manual = await sql<{ alias_norm: string; institution_code: string | null }[]>`
    select alias_norm, institution_code from institution_aliases
    where source_id = 'lkpp_portal' and method = 'manual'`;
  const manualByKey = new Map(manual.map((m) => [m.alias_norm, m.institution_code]));
  return { officialByKey, manualByKey };
}

/**
 * Retries the deterministic match (manual alias, exact name, pemda rule; never fuzzy) for aggregate
 * rows that have no institution code yet, and records the new links in institution_aliases.
 */
export async function relinkLkppAggregates(sql: Sql) {
  return withIngestionRun(sql, 'lkpp_portal', 'aggregates:relink', {}, async () => {
    const names = await sql<{ institution_name: string; institution_kind: string }[]>`
      select distinct institution_name, institution_kind from lkpp_aggregates where institution_code is null`;
    if (names.length === 0) return { skipped: true, message: 'no unlinked names' };
    const { officialByKey, manualByKey } = await loadMatchers(sql);

    let linked = 0;
    await sql.begin(async (tx) => {
      for (const n of names) {
        const rawKey = normalizeName(n.institution_name);
        const match = manualByKey.has(rawKey)
          ? { code: manualByKey.get(rawKey) ?? null, method: 'manual' as const, key: rawKey }
          : matchInstitution(n.institution_name, n.institution_kind, officialByKey);
        if (!match.code) continue;
        linked++;
        await tx`
          update lkpp_aggregates set institution_code = ${match.code}
          where institution_name = ${n.institution_name} and institution_kind = ${n.institution_kind}
            and institution_code is null`;
        if (match.method === 'manual') continue;
        // The old "unmatched" alias row is keyed on the raw name; a rule match is keyed differently.
        await tx`
          delete from institution_aliases
          where source_id = 'lkpp_portal' and alias_norm = ${rawKey} and method = 'unmatched' and ${rawKey} <> ${match.key}`;
        await tx`
          insert into institution_aliases ${tx({
            source_id: 'lkpp_portal',
            alias: n.institution_name,
            alias_kind: n.institution_kind,
            alias_norm: match.key,
            institution_code: match.code,
            method: match.method,
            evidence: `relink: ${match.method} match on "${match.key}"`,
          } as never)}
          on conflict (source_id, alias_norm) do update set
            institution_code = excluded.institution_code, method = excluded.method,
            evidence = excluded.evidence, updated_at = now()
          where institution_aliases.method <> 'manual'`;
      }
    });
    return {
      rowsRead: names.length,
      rowsUpserted: linked,
      message: `${linked} of ${names.length} unlinked names linked; ${names.length - linked} still unmatched`,
    };
  });
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
