// Imports INAPROC "Realisasi" datasets into the shared tables:
//   - CSV exports downloaded by hand from data.inaproc.id (Realisasi → Download CSV), read by
//     importInaprocRealisasi from RAW_DATA_DIR/inbox/inaproc/realisasi/.
//   - Dashboard harvests produced by the headful Chrome/CDP harvester (harvest.ts), which archive
//     an equivalent JSONL artifact and call the same storeParsedRealisasiFile().
//
// Each file/artifact is imported once (by sha256). For every (institution, year, sumber_transaksi)
// scope, the stored rows of that scope are replaced, unless an already imported file of that scope
// was newer (then the older file's scope is skipped).
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { TransactionSql } from 'postgres';
import { config } from '../../config.ts';
import type { Sql } from '../../db/client.ts';
import { withIngestionRun } from '../../lib/ingestion.ts';
import { matchInstitution, normalizeName } from '../../lib/institution-names.ts';
import { downloadedAtFromName, parseRealisasiCsv, type RealisasiLine, type Scope } from './realisasi-parse.ts';

export const INBOX_REL = 'inbox/inaproc/realisasi';
export const HARVEST_REL = 'harvest/inaproc/realisasi';

interface InboxFile {
  name: string;
  relPath: string;
  bytes: Buffer;
  sha256: string;
  downloadedAt: Date;
}

interface InstitutionLookup {
  officialByKey: Map<string, string>;
  manualByKey: Map<string, string | null>;
}

export interface ParsedFileMeta {
  sha256: string;
  file_name: string;
  artifact_path: string;
  downloaded_at: Date;
  rows: number;
}

export interface ImportRealisasiOptions {
  /** Exact code per raw institution name (used by dashboard harvest, where the filter code is authoritative). */
  forcedCodes?: Map<string, string>;
  /**
   * A dashboard harvest covers every sumber_transaksi of one (institution, year). After importing,
   * drop older scopes of that institution/year that no longer appear in the source.
   */
  completeInstitutionYear?: { institutionCode: string; year: number };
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

export async function loadInstitutionLookup(sql: Sql | TransactionSql): Promise<InstitutionLookup> {
  const officials = await sql<{ code: string; name: string }[]>`select code, name from institutions`;
  if (officials.length === 0) throw new Error('institutions table is empty: run lkpp:institutions first');
  const officialByKey = new Map(officials.map((o) => [normalizeName(o.name), o.code]));
  const manual = await sql<{ alias_norm: string; institution_code: string | null }[]>`
    select alias_norm, institution_code from institution_aliases where source_id = 'inaproc' and method = 'manual'`;
  const manualByKey = new Map(manual.map((m) => [m.alias_norm, m.institution_code]));
  return { officialByKey, manualByKey };
}

function resolveInstitutions(
  names: Iterable<string>,
  lookup: InstitutionLookup,
  fileName: string,
  forcedCodes?: Map<string, string>,
): { codeByName: Map<string, string | null>; aliasRows: Record<string, unknown>[] } {
  const codeByName = new Map<string, string | null>();
  const aliasRows: Record<string, unknown>[] = [];
  for (const name of names) {
    const rawKey = normalizeName(name);
    const forced = forcedCodes?.get(name);
    if (forced) {
      codeByName.set(name, forced);
      const manualCode = lookup.manualByKey.get(rawKey);
      // Never rewrite a team-curated manual alias that points elsewhere; rows still use the
      // authoritative dashboard filter code.
      if (manualCode !== undefined && manualCode !== forced) continue;
      const m = matchInstitution(name, undefined, lookup.officialByKey);
      if (m.code === forced) {
        aliasRows.push({
          source_id: 'inaproc',
          alias: name,
          alias_kind: null,
          alias_norm: m.key,
          institution_code: m.code,
          method: m.method,
          evidence: `${fileName}: ${m.method} match on "${m.key}"`,
        });
      } else {
        aliasRows.push({
          source_id: 'inaproc',
          alias: name,
          alias_kind: null,
          alias_norm: rawKey,
          institution_code: forced,
          method: 'rule',
          evidence: `${fileName}: dashboard instansi filter ${forced}`,
        });
      }
      continue;
    }
    // Institution names: manual mapping first, then exact name, then the pemda rule ("KAB. X").
    if (lookup.manualByKey.has(rawKey)) {
      codeByName.set(name, lookup.manualByKey.get(rawKey) ?? null);
      continue;
    }
    const m = matchInstitution(name, undefined, lookup.officialByKey);
    codeByName.set(name, m.code);
    aliasRows.push({
      source_id: 'inaproc',
      alias: name,
      alias_kind: null,
      alias_norm: m.key,
      institution_code: m.code,
      method: m.method,
      evidence: m.code ? `${fileName}: ${m.method} match on "${m.key}"` : null,
    });
  }
  return { codeByName, aliasRows };
}

/**
 * Store one parsed Realisasi dataset (CSV file or dashboard artifact) inside an open transaction.
 * Shared by the CSV inbox importer and the dashboard harvester.
 */
export async function storeParsedRealisasiFile(
  tx: TransactionSql,
  runId: number,
  meta: ParsedFileMeta,
  parsed: { lines: RealisasiLine[]; scopes: Scope[] },
  lookup: InstitutionLookup,
  opts: ImportRealisasiOptions = {},
): Promise<{ rowsUpserted: number; notes: string[] }> {
  const notes: string[] = [];
  const { codeByName, aliasRows } = resolveInstitutions(
    new Set(parsed.lines.map((l) => l.institution_name)),
    lookup,
    meta.file_name,
    opts.forcedCodes,
  );

  await tx`
    insert into inaproc_realisasi_files ${tx({
      sha256: meta.sha256,
      file_name: meta.file_name,
      artifact_path: meta.artifact_path,
      downloaded_at: meta.downloaded_at,
      rows: meta.rows,
      ingestion_run_id: runId,
    })}`;
  if (aliasRows.length > 0) {
    await tx`
      insert into institution_aliases ${tx(aliasRows as never[])}
      on conflict (source_id, alias_norm) do update set
        alias = excluded.alias, institution_code = excluded.institution_code,
        method = excluded.method, evidence = excluded.evidence, updated_at = now()
      where institution_aliases.method <> 'manual'`;
  }

  let rowsUpserted = 0;
  const keptScopes = new Set<string>();
  for (const scope of parsed.scopes) {
    keptScopes.add(`${scope.institution_name}\u0000${scope.year}\u0000${scope.sumber_transaksi}`);
    const [current] = await tx<{ downloaded_at: Date | null }[]>`
      select downloaded_at from inaproc_realisasi_scopes
      where institution_name = ${scope.institution_name} and year = ${scope.year}
        and sumber_transaksi = ${scope.sumber_transaksi}`;
    const label = `${scope.institution_name} ${scope.year} ${scope.sumber_transaksi}`;
    if (current?.downloaded_at && new Date(current.downloaded_at) > meta.downloaded_at) {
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
        file_sha256: meta.sha256,
        ingestion_run_id: runId,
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
        file_sha256: meta.sha256,
        downloaded_at: meta.downloaded_at,
        rows: scope.rows,
        total_nilai: scope.total_nilai,
      })}
      on conflict (institution_name, year, sumber_transaksi) do update set
        institution_code = excluded.institution_code, file_sha256 = excluded.file_sha256,
        downloaded_at = excluded.downloaded_at, rows = excluded.rows, total_nilai = excluded.total_nilai`;
    rowsUpserted += rows.length;
    notes.push(`${label}: ${rows.length} rows${code ? ` (${code})` : ' (institution not linked)'}`);
  }

  if (opts.completeInstitutionYear) {
    const { institutionCode, year } = opts.completeInstitutionYear;
    const parsedNames = [...new Set(parsed.scopes.map((s) => s.institution_name))];
    const existing = await tx<{ institution_name: string; year: number; sumber_transaksi: string; downloaded_at: Date | null }[]>`
      select institution_name, year, sumber_transaksi, downloaded_at
      from inaproc_realisasi_scopes
      where year = ${year}
        and (institution_code = ${institutionCode} or institution_name = any(${parsedNames}::text[]))`;
    for (const scope of existing) {
      const key = `${scope.institution_name}\u0000${scope.year}\u0000${scope.sumber_transaksi}`;
      if (keptScopes.has(key)) continue;
      if (scope.downloaded_at && new Date(scope.downloaded_at) > meta.downloaded_at) continue;
      await tx`
        delete from inaproc_realisasi_lines
        where institution_name = ${scope.institution_name} and year = ${scope.year}
          and sumber_transaksi = ${scope.sumber_transaksi}`;
      await tx`
        delete from inaproc_realisasi_scopes
        where institution_name = ${scope.institution_name} and year = ${scope.year}
          and sumber_transaksi = ${scope.sumber_transaksi}`;
      notes.push(`${scope.institution_name} ${scope.year} ${scope.sumber_transaksi}: removed (no longer in source)`);
    }
  }

  return { rowsUpserted, notes };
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
    const lookup = await loadInstitutionLookup(sql);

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
      await sql.begin(async (tx) => {
        const result = await storeParsedRealisasiFile(
          tx,
          run.id,
          {
            sha256: file.sha256,
            file_name: file.name,
            artifact_path: file.relPath,
            downloaded_at: file.downloadedAt,
            rows: parsed.lines.length,
          },
          parsed,
          lookup,
        );
        rowsUpserted += result.rowsUpserted;
        notes.push(...result.notes);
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
