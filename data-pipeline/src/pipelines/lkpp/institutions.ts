// Imports the official K/L/PD list from Portal Satu Data LKPP into `institutions`.
// Source: GET https://data.lkpp.go.id/api/klpd  ->  { items: [{ id: "D142", name: "Pemerintah Daerah Kabupaten Tegal" }, ...] }
import { z } from 'zod';
import type { Sql } from '../../db/client.ts';
import { fetchAndArchive, stamp } from '../../lib/http.ts';
import { withIngestionRun } from '../../lib/ingestion.ts';
import { codePrefix, kindFromOfficial } from '../../lib/institution-names.ts';

export const KLPD_URL = 'https://data.lkpp.go.id/api/klpd';

const KlpdResponse = z.object({
  items: z.array(z.object({ id: z.string().min(1), name: z.string().min(1) })),
});

export async function importInstitutions(sql: Sql) {
  return withIngestionRun(sql, 'lkpp_portal', 'institutions', { url: KLPD_URL }, async (run) => {
    const file = await fetchAndArchive(KLPD_URL, `lkpp/klpd/klpd_${stamp()}.json`);
    await run.update({ artifactUrl: KLPD_URL, artifactPath: file.path, artifactSha256: file.sha256 });

    const [previous] = await sql<{ artifact_sha256: string }[]>`
      select artifact_sha256 from ingestion_runs
      where source_id = 'lkpp_portal' and job = 'institutions' and status = 'succeeded'
      order by started_at desc limit 1`;
    const items = KlpdResponse.parse(JSON.parse(file.bytes.toString('utf8'))).items;
    if (previous?.artifact_sha256 === file.sha256) {
      return { skipped: true, rowsRead: items.length, message: 'unchanged since last successful run' };
    }

    const rows = items.map((i) => ({
      code: i.id.trim(),
      name: i.name.trim(),
      code_prefix: codePrefix(i.id.trim()),
      kind: kindFromOfficial(i.id.trim(), i.name),
      source_id: 'lkpp_portal',
      first_seen_run_id: run.id,
      last_seen_run_id: run.id,
    }));

    await sql`
      insert into institutions ${sql(rows)}
      on conflict (code) do update set
        name = excluded.name,
        source_id = excluded.source_id, -- the LKPP list takes over rows first seen in SiRUP
        code_prefix = excluded.code_prefix,
        kind = excluded.kind,
        last_seen_run_id = excluded.last_seen_run_id,
        updated_at = now()`;

    return { rowsRead: items.length, rowsUpserted: rows.length };
  });
}
