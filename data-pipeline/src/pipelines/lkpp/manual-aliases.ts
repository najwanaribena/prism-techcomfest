// Applies the team-curated name -> code mappings in src/curation/lkpp-manual-aliases.csv.
// Only rows marked approved=ya are applied. Each becomes an institution_aliases row with
// method = 'manual' (never overwritten by the automatic rules), then unlinked aggregate rows are
// re-linked. Codes the LKPP list does not have yet (new provinces, new ministries) are added to
// `institutions` with source_id 'sirup', because the code evidence comes from SiRUP.
import { readFile } from 'node:fs/promises';
import type { Sql } from '../../db/client.ts';
import { withIngestionRun } from '../../lib/ingestion.ts';
import { codePrefix, kindFromOfficial, normalizeName } from '../../lib/institution-names.ts';
import { relinkLkppAggregates } from './aggregates.ts';
import { isApproved, MANUAL_ALIASES_FILE, parseManualAliases } from './manual-aliases-file.ts';

const KINDS = new Set(['kementerian', 'lembaga', 'provinsi', 'kabupaten', 'kota']);

export async function applyManualAliases(sql: Sql) {
  const rows = parseManualAliases(await readFile(MANUAL_ALIASES_FILE, 'utf8'));
  const approved = rows.filter(isApproved);

  const result = await withIngestionRun(sql, 'lkpp_portal', 'manual-aliases', { file: 'src/curation/lkpp-manual-aliases.csv' }, async (run) => {
    if (approved.length === 0) return { skipped: true, rowsRead: rows.length, message: 'no rows with approved=ya' };
    let addedInstitutions = 0;
    await sql.begin(async (tx) => {
      for (const r of approved) {
        const kindHint = r.alias_kind.toLowerCase();
        const added = await tx`
          insert into institutions ${tx({
            code: r.institution_code,
            name: r.institution_name,
            code_prefix: codePrefix(r.institution_code),
            kind: KINDS.has(kindHint) ? kindHint : kindFromOfficial(r.institution_code, r.institution_name),
            source_id: 'sirup',
            first_seen_run_id: run.id,
            last_seen_run_id: run.id,
          } as never)}
          on conflict (code) do nothing returning code`;
        addedInstitutions += added.length;
        await tx`
          insert into institution_aliases ${tx({
            source_id: 'lkpp_portal',
            alias: r.alias,
            alias_kind: r.alias_kind,
            alias_norm: normalizeName(r.alias),
            institution_code: r.institution_code,
            method: 'manual',
            evidence: `${r.evidence}${r.note ? ` | ${r.note}` : ''}`,
          } as never)}
          on conflict (source_id, alias_norm) do update set
            alias = excluded.alias, alias_kind = excluded.alias_kind, institution_code = excluded.institution_code,
            method = 'manual', evidence = excluded.evidence, updated_at = now()`;
      }
    });
    return {
      rowsRead: rows.length,
      rowsUpserted: approved.length,
      message: `${approved.length} of ${rows.length} rows approved and applied; ${addedInstitutions} institutions added from SiRUP evidence`,
    };
  });
  // Aggregate rows pick up the new manual mappings here.
  const relink = await relinkLkppAggregates(sql);
  return { manual: result, relink };
}
