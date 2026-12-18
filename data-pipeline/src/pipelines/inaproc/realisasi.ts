// Imports INAPROC "Realisasi" CSVs that the team downloaded by hand from data.inaproc.id
// (Realisasi → choose year, institution → Download CSV) and dropped into
// RAW_DATA_DIR/inbox/inaproc/realisasi/. This job never contacts data.inaproc.id.
//
// Each file is imported once (by sha256). For every (institution, year, sumber_transaksi) scope in
// a file, the stored rows of that scope are replaced, unless an already imported file of that scope
// was downloaded later (then the older file's scope is skipped).
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../../config.ts';
import type { Sql } from '../../db/client.ts';
import { withIngestionRun } from '../../lib/ingestion.ts';
import { matchInstitution, normalizeName } from '../../lib/institution-names.ts';
import { downloadedAtFromName, parseRealisasiCsv, type RealisasiLine } from './realisasi-parse.ts';

export const INBOX_REL = 'inbox/inaproc/realisasi';

interface InboxFile {
  name: string;
  relPath: string;
  bytes: Buffer;
  sha256: string;
  downloadedAt: Date;
}

async function readInbox(): Promise<InboxFile[]> {
  const dir = join(config.rawDataDir, INBOX_REL);
  await mkdir(dir, { recursive: true });
  const names = (await readdir(dir)).filter((n) => n.toLowerCase().endsWith('.csv')).sort();
  const files: InboxFile[] = [];
  for (const name of names) {
    const full = join(dir, name);
    const bytes = await readFile(full);
    files.push({
      name,
      relPath: `${INBOX_REL}/${name}`,
      bytes,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      downloadedAt: downloadedAtFromName(name) ?? (await stat(full)).mtime,
    });
  }
  return files;
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export async function importInaprocRealisasi(sql: Sql) {
  const inbox = await readInbox();
  const known = new Set(
    (await sql<{ sha256: string }[]>`select sha256 from inaproc_realisasi_files`).map((r) => r.sha256),
  );
  // Oldest download first, so that within one run the newest download of a scope wins.
  const pending = inbox.filter((f) => !known.has(f.sha256)).sort((a, b) => +a.downloadedAt - +b.downloadedAt);

  // Nothing new: no run row, so the hourly check does not fill ingestion_runs with skips.
  if (pending.length === 0) return { skipped: true, message: `no new files in ${INBOX_REL} (${inbox.length} already imported)` };

  return withIngestionRun(sql, 'inaproc', 'realisasi:import', { files: pending.map((f) => f.name) }, async (run) => {

    const officials = await sql<{ code: string; name: string }[]>`select code, name from institutions`;
    if (officials.length === 0) throw new Error('institutions table is empty: run lkpp:institutions first');
    const officialByKey = new Map(officials.map((o) => [normalizeName(o.name), o.code]));
    const manual = await sql<{ alias_norm: string; institution_code: string | null }[]>`
      select alias_norm, institution_code from institution_aliases where source_id = 'inaproc' and method = 'manual'`;
    const manualByKey = new Map(manual.map((m) => [m.alias_norm, m.institution_code]));

    let rowsRead = 0;
    let rowsUpserted = 0;
    const notes: string[] = [];
    const rejected: string[] = [];

    for (const file of pending) {
      let parsed: ReturnType<typeof parseRealisasiCsv>;
      try {
        parsed = parseRealisasiCsv(file.bytes);
      } catch (err) {
        // A file that is not a Realisasi export (or is damaged) is reported and left for the team.
        rejected.push(`${file.name}: ${(err as Error).message}`);
        continue;
      }
      rowsRead += parsed.lines.length;

      // Institution names: manual mapping first, then exact name, then the pemda rule ("KAB. X").
      const codeByName = new Map<string, string | null>();
      const aliasRows: Record<string, unknown>[] = [];
      for (const name of new Set(parsed.lines.map((l) => l.institution_name))) {
        const rawKey = normalizeName(name);
        if (manualByKey.has(rawKey)) {
          codeByName.set(name, manualByKey.get(rawKey) ?? null);
          continue;
        }
        const m = matchInstitution(name, undefined, officialByKey);
        codeByName.set(name, m.code);
        aliasRows.push({
          source_id: 'inaproc',
          alias: name,
          alias_kind: null,
          alias_norm: m.key,
          institution_code: m.code,
          method: m.method,
          evidence: m.code ? `${file.name}: ${m.method} match on "${m.key}"` : null,
        });
      }

      await sql.begin(async (tx) => {
        await tx`
          insert into inaproc_realisasi_files ${tx({
            sha256: file.sha256,
            file_name: file.name,
            artifact_path: file.relPath,
            downloaded_at: file.downloadedAt,
            rows: parsed.lines.length,
            ingestion_run_id: run.id,
          })}`;
        if (aliasRows.length > 0) await tx`
          insert into institution_aliases ${tx(aliasRows as never[])}
          on conflict (source_id, alias_norm) do update set
            alias = excluded.alias, institution_code = excluded.institution_code,
            method = excluded.method, evidence = excluded.evidence, updated_at = now()
          where institution_aliases.method <> 'manual'`;

        for (const scope of parsed.scopes) {
          const [current] = await tx<{ downloaded_at: Date | null }[]>`
            select downloaded_at from inaproc_realisasi_scopes
            where institution_name = ${scope.institution_name} and year = ${scope.year}
              and sumber_transaksi = ${scope.sumber_transaksi}`;
          const label = `${scope.institution_name} ${scope.year} ${scope.sumber_transaksi}`;
          if (current?.downloaded_at && current.downloaded_at > file.downloadedAt) {
            notes.push(`${label}: kept a newer download`);
            continue;
          }
          const code = codeByName.get(scope.institution_name) ?? null;
          await tx`
            delete from inaproc_realisasi_lines
            where institution_name = ${scope.institution_name} and year = ${scope.year}
              and sumber_transaksi = ${scope.sumber_transaksi}`;
          const rows = parsed.lines
            .filter(
              (l) =>
                l.institution_name === scope.institution_name &&
                l.year === scope.year &&
                l.sumber_transaksi === scope.sumber_transaksi,
            )
            .map((l: RealisasiLine) => ({
              ...l,
              institution_code: code,
              file_sha256: file.sha256,
              ingestion_run_id: run.id,
            }));
          for (const chunk of chunks(rows, 1000)) {
            await tx`insert into inaproc_realisasi_lines ${tx(chunk as never[])}`;
          }
          await tx`
            insert into inaproc_realisasi_scopes ${tx({
              institution_name: scope.institution_name,
              year: scope.year,
              sumber_transaksi: scope.sumber_transaksi,
              institution_code: code,
              file_sha256: file.sha256,
              downloaded_at: file.downloadedAt,
              rows: scope.rows,
              total_nilai: scope.total_nilai,
            })}
            on conflict (institution_name, year, sumber_transaksi) do update set
              institution_code = excluded.institution_code, file_sha256 = excluded.file_sha256,
              downloaded_at = excluded.downloaded_at, rows = excluded.rows, total_nilai = excluded.total_nilai`;
          rowsUpserted += rows.length;
          notes.push(`${label}: ${rows.length} rows${code ? ` (${code})` : ' (institution not linked)'}`);
        }
      });
    }

    // Rejected files stay in the inbox and are reported again on the next run until the team
    // removes or replaces them.
    return {
      rowsRead,
      rowsUpserted,
      rowsRejected: rejected.length,
      artifactPath: INBOX_REL,
      message: [...notes, ...rejected.map((r) => `rejected ${r}`)].join('\n').slice(0, 4000),
    };
  });
}
