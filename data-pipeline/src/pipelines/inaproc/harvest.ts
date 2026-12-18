// Direct HTTP fetch jobs for data.inaproc.id/realisasi (signed /dashboard-api requests):
//   inaproc:harvest          -> harvest full (institution, year) Realisasi tables into the normal
//                               inaproc_realisasi_* tables via an archived JSONL artifact.
//   inaproc:harvest-details  -> capture package detail responses (E-Katalog 6.0 item lines, Tender
//                               detail + schedule) for packages already in the tables.
//
// Both jobs use a worker pool (INAPROC_HARVEST_CONCURRENCY / --concurrency, default 20; max 50),
// each worker owning one DashboardSession with a polite delay and a shared RequestGate so a 429
// pauses every worker. Table pagination within one (institution, year) scope stays sequential
// because the next page depends on the previous page's cursor. Scope progress is stored in
// inaproc_harvest_scopes so an interrupted run resumes where it left off.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { config } from '../../config.ts';
import type { Sql } from '../../db/client.ts';
import { withIngestionRun } from '../../lib/ingestion.ts';
import {
  DEFAULT_MAX_PAGES,
  EKATALOG_DETAIL_SOURCES,
  HARVEST_PAGE_LIMIT,
  TENDER_DETAIL_SOURCES,
  detailKindForSource,
  normalizeEkatalogDetail,
  parseDetailHarvestArgs,
  parseHarvestArgs,
  realisasiListUrl,
  type DetailKind,
  type HarvestArgs,
} from './dashboard-parse.ts';
import { DashboardSession, HarvestBlockedError, HarvestHttpError, RequestGate } from './dashboard-session.ts';
import { HARVEST_REL, loadInstitutionLookup, storeParsedRealisasiFile } from './realisasi.ts';
import { parseRealisasiHarvestJsonl, serializeRealisasiHarvest, type HarvestMeta } from './realisasi-parse.ts';

function resolveDelayMs(argDelay: number | null | undefined): number {
  const raw = argDelay ?? Number(process.env.INAPROC_HARVEST_DELAY_MS ?? config.sourceDelayMs);
  if (!Number.isFinite(raw) || raw < 0) throw new Error(`invalid INAPROC harvest delay "${raw}"`);
  return raw;
}

function resolveConcurrency(arg: number | null | undefined): number {
  const raw = arg ?? Number(process.env.INAPROC_HARVEST_CONCURRENCY ?? 20);
  if (!Number.isFinite(raw) || raw < 1) throw new Error(`invalid INAPROC harvest concurrency "${raw}"`);
  return Math.min(Math.trunc(raw), 50);
}

function fileStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

interface HarvestTarget {
  code: string;
  name: string | null;
  year: number;
}

interface HarvestOneResult {
  rows: number;
  pages: number;
  institutionName: string;
  sha256: string | null;
  rowsUpserted: number;
  notes: string[];
}

async function harvestOneScope(
  sql: Sql,
  session: DashboardSession,
  runId: number,
  lookup: Awaited<ReturnType<typeof loadInstitutionLookup>>,
  target: HarvestTarget,
  maxPages: number,
): Promise<HarvestOneResult> {
  const scope = { year: target.year, institutionCode: target.code };
  const sourceUrl = realisasiListUrl({ year: target.year, institutionCode: target.code, limit: HARVEST_PAGE_LIMIT });
  const first = await session.openListPage(scope, { page: 1 });
  let table = first.table;
  const totalRows = table.totalRows;
  const rows: Record<string, unknown>[] = [...table.rows];
  let pages = 1;
  let cursor = table.nextCursor;
  await recordScopeProgress(sql, target, { totalRows, captured: rows.length, pages, previewRows: table.rows, pageRows: table.rows });
  const neededPages = Math.ceil(totalRows / HARVEST_PAGE_LIMIT);
  if (neededPages > maxPages) {
    // Stop after one page instead of paging through a table that cannot finish within the cap.
    throw new Error(`table too large: ${totalRows} rows need ${neededPages} pages (max-pages=${maxPages})`);
  }

  while (table.hasMore) {
    if (!cursor) throw new Error('pagination says hasMore but nextCursor is empty');
    if (pages >= maxPages) throw new Error(`pagination exceeded max-pages=${maxPages}`);
    const nextPage = pages + 1;
    const next = await session.clickNextPage(scope, { page: nextPage, cursor });
    table = next.table;
    pages = nextPage;
    if (table.totalRows !== totalRows) {
      throw new Error(`dashboard total changed during harvest (${totalRows} → ${table.totalRows}); retry later`);
    }
    rows.push(...table.rows);
    await recordScopeProgress(sql, target, { totalRows, captured: rows.length, pages, pageRows: table.rows });
    if (table.hasMore) {
      if (!table.nextCursor) throw new Error('pagination says hasMore but nextCursor is empty');
      if (table.nextCursor === cursor) throw new Error('pagination cursor did not advance');
    }
    cursor = table.nextCursor;
  }

  if (rows.length !== totalRows) {
    throw new Error(`incomplete harvest: captured ${rows.length} rows, dashboard reported ${totalRows}`);
  }

  if (totalRows === 0) {
    const existing = await sql<{ count: number }[]>`
      select count(*)::int as count from inaproc_realisasi_lines where institution_code = ${target.code} and year = ${target.year}`;
    const count = Number(existing[0]?.count ?? 0);
    if (count > 0) {
      throw new Error(`dashboard returned 0 rows for ${target.code} ${target.year} but ${count} stored rows exist; refusing to clear data`);
    }
    return {
      rows: 0,
      pages,
      institutionName: target.name ?? '',
      sha256: null,
      rowsUpserted: 0,
      notes: [`${target.code} ${target.year}: 0 rows in dashboard (nothing to import)`],
    };
  }

  const distinctNames = [...new Set(rows.map((r) => String(r.nama_instansi ?? '').trim()).filter(Boolean))];
  if (distinctNames.length === 0) throw new Error('harvested rows have no nama_instansi');
  if (distinctNames.length > 1) {
    throw new Error(`harvest returned rows for multiple institution names: ${distinctNames.slice(0, 5).join(', ')}`);
  }
  const institutionName = distinctNames[0]!;

  const capturedAt = new Date();
  const meta: HarvestMeta = {
    institution_code: target.code,
    year: target.year,
    source_url: sourceUrl,
    captured_at: capturedAt.toISOString(),
    table_total_rows: totalRows,
    pages,
  };
  const artifact = serializeRealisasiHarvest(meta, rows);
  const sha256 = createHash('sha256').update(artifact).digest('hex');
  const fileName = `harvest_${target.code}_${target.year}_${fileStamp(capturedAt)}.jsonl`;
  const relPath = `${HARVEST_REL}/${target.year}/${fileName}`;
  const fullPath = join(config.rawDataDir, relPath);
  await mkdir(dirname(fullPath), { recursive: true });
  await writeFile(fullPath, artifact);

  const parsed = parseRealisasiHarvestJsonl(artifact);
  let rowsUpserted = 0;
  let notes: string[] = [];
  await sql.begin(async (tx) => {
    const result = await storeParsedRealisasiFile(
      tx,
      runId,
      {
        sha256,
        file_name: fileName,
        artifact_path: relPath,
        downloaded_at: capturedAt,
        rows: parsed.rows,
      },
      parsed,
      lookup,
      {
        forcedCodes: new Map([[institutionName, target.code]]),
        completeInstitutionYear: { institutionCode: target.code, year: target.year },
      },
    );
    rowsUpserted = result.rowsUpserted;
    notes = result.notes;
  });

  return { rows: parsed.rows, pages, institutionName, sha256, rowsUpserted, notes };
}

/** Fields of a dashboard row kept in the provisional preview shown while a harvest runs. */
const PREVIEW_FIELDS = ['kode_paket', 'nama_paket', 'nama_satuan_kerja', 'nama_penyedia', 'sumber_transaksi', 'status_paket', 'total_nilai'] as const;
const PREVIEW_MAX_ROWS = 100;

const previewRow = (r: Record<string, unknown>) => Object.fromEntries(PREVIEW_FIELDS.map((f) => [f, r[f] ?? null]));

/**
 * Per-page progress for on-demand requests: counts, a provisional preview of the first page, and
 * the page's rows in inaproc_harvest_provisional_rows (so the web can page through rows loaded
 * so far). `pageRows` are the rows just captured; they end at position `captured`.
 */
async function recordScopeProgress(
  sql: Sql,
  target: HarvestTarget,
  p: { totalRows: number; captured: number; pages: number; previewRows?: Record<string, unknown>[]; pageRows?: Record<string, unknown>[] },
): Promise<void> {
  const preview = p.previewRows ? p.previewRows.slice(0, PREVIEW_MAX_ROWS).map(previewRow) : null;
  const firstRowNo = p.captured - (p.pageRows?.length ?? 0) + 1;
  const provisional = (p.pageRows ?? []).map((r, i) => ({
    institution_code: target.code,
    year: target.year,
    row_no: firstRowNo + i,
    row: previewRow(r),
  }));
  await sql.begin(async (tx) => {
    if (provisional.length > 0) {
      await tx`
        insert into inaproc_harvest_provisional_rows ${tx(provisional as never[])}
        on conflict (institution_code, year, row_no) do update set row = excluded.row`;
    }
    await tx`
      update inaproc_harvest_scopes set
        table_total_rows = ${p.totalRows}, rows_captured = ${p.captured}, pages = ${p.pages},
        preview = coalesce(${preview ? tx.json(preview as never) : null}, preview), updated_at = now()
      where institution_code = ${target.code} and year = ${target.year}`;
  });
}

async function clearProvisionalRows(sql: Sql, target: HarvestTarget): Promise<void> {
  await sql`delete from inaproc_harvest_provisional_rows where institution_code = ${target.code} and year = ${target.year}`;
}

async function markScopeRunning(sql: Sql, target: HarvestTarget, sourceUrl: string, runId: number): Promise<void> {
  await clearProvisionalRows(sql, target);
  await sql`
    insert into inaproc_harvest_scopes
      (institution_code, year, institution_name, status, source_url, last_run_id, started_at, finished_at, last_error, updated_at)
    values (${target.code}, ${target.year}, ${target.name}, 'running', ${sourceUrl}, ${runId}, now(), null, null, now())
    on conflict (institution_code, year) do update set
      institution_name = coalesce(excluded.institution_name, inaproc_harvest_scopes.institution_name),
      status = 'running', source_url = excluded.source_url, last_run_id = excluded.last_run_id,
      rows_captured = 0, pages = 0, preview = null,
      started_at = now(), finished_at = null, last_error = null, updated_at = now()`;
}

async function markScopeDone(sql: Sql, target: HarvestTarget, result: HarvestOneResult): Promise<void> {
  await clearProvisionalRows(sql, target);
  await sql`
    update inaproc_harvest_scopes set
      institution_name = coalesce(${result.institutionName || null}, institution_name),
      status = 'done', table_total_rows = ${result.rows}, rows_captured = ${result.rows}, pages = ${result.pages},
      file_sha256 = ${result.sha256}, preview = null, finished_at = now(), updated_at = now(), last_error = null
    where institution_code = ${target.code} and year = ${target.year}`;
}

async function markScopeFailed(sql: Sql, target: HarvestTarget, message: string): Promise<void> {
  await clearProvisionalRows(sql, target);
  await sql`
    update inaproc_harvest_scopes set
      status = 'failed', last_error = ${message.slice(0, 2000)}, finished_at = now(), updated_at = now()
    where institution_code = ${target.code} and year = ${target.year}`;
}

/** Harvest full Realisasi tables for a queue of (institution, year) scopes via direct HTTP fetch. */
export async function harvestInaprocDashboard(sql: Sql, args: string[]) {
  const opts: HarvestArgs = parseHarvestArgs(args);
  const delayMs = resolveDelayMs(opts.delayMs);
  const concurrency = resolveConcurrency(opts.concurrency);

  if (!opts.all && !opts.refresh) {
    const done = new Set(
      (
        await sql<{ institution_code: string }[]>`
          select institution_code from inaproc_harvest_scopes
          where year = ${opts.year} and status = 'done' and institution_code = any(${opts.institutions}::text[])`
      ).map((r) => r.institution_code),
    );
    if (opts.institutions.every((code) => done.has(code))) {
      return {
        skipped: true,
        message: `all requested scope(s) for ${opts.year} were already harvested; pass --refresh to recapture`,
      };
    }
  }

  return withIngestionRun(
    sql,
    'inaproc',
    'realisasi:harvest',
    { year: opts.year, institutions: opts.institutions, all: opts.all, limit: opts.limit, refresh: opts.refresh, concurrency },
    async (run) => {
      const lookup = await loadInstitutionLookup(sql);

      let targets: HarvestTarget[] = [];
      if (opts.all) {
        const filterSession = await DashboardSession.start({ delayMs });
        try {
          const byCode = new Map<string, string>();
          for (const jenis of ['1', '2', '3', '4', '5']) {
            const items = await filterSession.fetchKlpdList(opts.year, jenis);
            for (const item of items) if (!byCode.has(item.code)) byCode.set(item.code, item.name);
          }
          targets = [...byCode.entries()].map(([code, name]) => ({ code, name, year: opts.year }));
        } finally {
          await filterSession.close();
        }
      } else {
        targets = opts.institutions.map((code) => ({ code, name: null, year: opts.year }));
      }

      let queue = targets;
      if (!opts.refresh) {
        const done = new Set(
          (
            await sql<{ institution_code: string }[]>`
              select institution_code from inaproc_harvest_scopes where year = ${opts.year} and status = 'done'`
          ).map((r) => r.institution_code),
        );
        queue = queue.filter((t) => !done.has(t.code));
      }
      const skippedDone = targets.length - queue.length;
      if (opts.limit !== null) queue = queue.slice(0, opts.limit);
      if (queue.length === 0) {
        return {
          skipped: true,
          message: `no pending scopes for ${opts.year} (${skippedDone} already done); pass --refresh to recapture`,
        };
      }

      const gate = new RequestGate();
      const sessions: DashboardSession[] = [];
      let harvested = 0;
      let failed = 0;
      let rowsRead = 0;
      let rowsUpserted = 0;
      let pagesTotal = 0;
      let lastCheckpoint = '';
      const notes: string[] = [];
      const fatalRef: { error: Error | null } = { error: null };
      let nextTarget = 0;

      try {
        const workerCount = Math.max(1, Math.min(concurrency, queue.length));
        for (let i = 0; i < workerCount; i++) sessions.push(await DashboardSession.start({ delayMs, gate }));

        await Promise.all(
          sessions.map(async (session) => {
            for (;;) {
              if (fatalRef.error) return;
              const index = nextTarget++;
              const target = queue[index];
              if (!target) return;
              const sourceUrl = realisasiListUrl({ year: target.year, institutionCode: target.code, limit: HARVEST_PAGE_LIMIT });
              await markScopeRunning(sql, target, sourceUrl, run.id);
              try {
                const result = await harvestOneScope(sql, session, run.id, lookup, target, opts.maxPages ?? DEFAULT_MAX_PAGES);
                await markScopeDone(sql, target, result);
                harvested++;
                rowsRead += result.rows;
                rowsUpserted += result.rowsUpserted;
                pagesTotal += result.pages;
                lastCheckpoint = `${target.code} ${target.year}: ${result.rows} rows, ${result.pages} pages`;
                notes.push(`${target.code} ${target.year}: ${result.rows} rows (${result.pages} pages)`);
                await run.update({
                  rowsRead,
                  rowsUpserted,
                  checkpoint: lastCheckpoint,
                  artifactPath: HARVEST_REL,
                  message: notes.slice(-15).join('\n').slice(0, 4000),
                });
              } catch (err) {
                const sessionDead = !session.isAlive();
                if (sessionDead || err instanceof HarvestBlockedError || (err instanceof HarvestHttpError && (err.status === 403 || err.status === 401))) {
                  const fatalError = sessionDead ? new Error(`harvest session closed: ${err instanceof Error ? err.message : String(err)}`) : err;
                  await markScopeFailed(sql, target, fatalError instanceof Error ? fatalError.message : String(fatalError));
                  if (!fatalRef.error) fatalRef.error = fatalError instanceof Error ? fatalError : new Error(String(fatalError));
                  return;
                }
                failed++;
                const message = err instanceof Error ? err.message : String(err);
                await markScopeFailed(sql, target, message);
                notes.push(`${target.code} ${target.year}: failed: ${message}`);
                await run.update({ message: notes.slice(-15).join('\n').slice(0, 4000) });
              }
            }
          }),
        );

        if (fatalRef.error) throw fatalRef.error;
        if (harvested === 0 && failed > 0) {
          throw new Error(`all ${failed} scope(s) failed: ${notes.at(-1) ?? 'unknown error'}`);
        }
        const summary = [
          `harvested ${harvested} scope(s), skipped ${skippedDone} already done${failed ? `, ${failed} failed` : ''} (concurrency=${Math.min(concurrency, queue.length)})`,
          ...notes.slice(-15),
        ]
          .filter(Boolean)
          .join('\n')
          .slice(0, 4000);
        return {
          rowsRead,
          rowsUpserted,
          rowsRejected: failed || undefined,
          checkpoint: lastCheckpoint || undefined,
          artifactPath: HARVEST_REL,
          artifactUrl: `https://data.inaproc.id/realisasi?tahun=${opts.year}`,
          message: summary,
        };
      } finally {
        await Promise.all(sessions.map((session) => session.close()));
      }
    },
  );
}

export interface DetailCandidate {
  kode_paket: string;
  year: number;
  institution_code: string | null;
  sumber_transaksi: string;
}

interface DetailJobCounters {
  stored: number;
  withDetail: number;
  emptyDetail: number;
  errors: number;
  notes: string[];
}

export async function storeCapturedDetail(
  sql: Sql,
  runId: number,
  candidate: DetailCandidate,
  captured: {
    kode: string;
    kind: DetailKind;
    sourceUrl: string;
    detail: unknown;
    jadwal: unknown | null;
    fetchedAt: Date;
  },
): Promise<boolean> {
  const hasDetail = captured.detail !== null && captured.detail !== undefined && typeof captured.detail === 'object' && !Array.isArray(captured.detail);
  if (captured.detail !== null && captured.detail !== undefined && !hasDetail) {
    throw new Error(`unexpected ${captured.kind} detail shape (not an object)`);
  }
  const items = captured.kind === 'ekatalog' && hasDetail ? normalizeEkatalogDetail(captured.detail).items : [];
  await sql.begin(async (tx) => {
    const [row] = await tx<{ id: number }[]>`
      insert into inaproc_realisasi_details
        (kode_paket, detail_kind, sumber_transaksi, year, institution_code, has_detail, detail, jadwal, source_url, fetched_at, ingestion_run_id)
      values (
        ${candidate.kode_paket}, ${captured.kind}, ${candidate.sumber_transaksi}, ${candidate.year}, ${candidate.institution_code},
        ${hasDetail},
        ${hasDetail ? tx.json(captured.detail as never) : null},
        ${captured.jadwal === null || captured.jadwal === undefined ? null : tx.json(captured.jadwal as never)},
        ${captured.sourceUrl}, ${captured.fetchedAt}, ${runId}
      )
      on conflict (kode_paket, detail_kind) do update set
        sumber_transaksi = excluded.sumber_transaksi, year = excluded.year,
        institution_code = excluded.institution_code, has_detail = excluded.has_detail,
        detail = excluded.detail, jadwal = excluded.jadwal, source_url = excluded.source_url,
        fetched_at = excluded.fetched_at, ingestion_run_id = excluded.ingestion_run_id
      returning id`;
    const detailId = Number(row!.id);
    if (captured.kind === 'ekatalog') {
      await tx`delete from inaproc_realisasi_ekatalog_items where detail_id = ${detailId}`;
      const itemRows = items.map((item) => ({ detail_id: detailId, ...item }));
      for (const chunk of chunks(itemRows, 1000)) {
        await tx`insert into inaproc_realisasi_ekatalog_items ${tx(chunk as never[])}`;
      }
    }
  });
  return hasDetail;
}

function describeDetailCandidate(candidate: DetailCandidate): string {
  return `${candidate.kode_paket} (${candidate.sumber_transaksi} ${candidate.year}${candidate.institution_code ? `, ${candidate.institution_code}` : ''})`;
}

async function findDetailCandidates(sql: Sql, opts: ReturnType<typeof parseDetailHarvestArgs>): Promise<DetailCandidate[]> {
  const sources = [
    ...(opts.kinds.includes('ekatalog') ? EKATALOG_DETAIL_SOURCES : []),
    ...(opts.kinds.includes('tender') ? TENDER_DETAIL_SOURCES : []),
  ];
  if (sources.length === 0) return [];
  const ekatalogLabels = opts.kinds.includes('ekatalog') ? EKATALOG_DETAIL_SOURCES : [];
  const yearFilter = opts.year === null ? sql`` : sql`and l.year = ${opts.year}`;
  const instFilter = opts.institutions.length === 0 ? sql`` : sql`and l.institution_code = any(${opts.institutions}::text[])`;
  const kodeFilter = opts.kodes.length === 0 ? sql`` : sql`and l.kode_paket = any(${opts.kodes}::text[])`;
  const missingFilter = opts.refresh
    ? sql``
    : sql`and not exists (
        select 1 from inaproc_realisasi_details d
        where d.kode_paket = l.kode_paket
          and d.detail_kind = case when l.sumber_transaksi = any(${ekatalogLabels}::text[]) then 'ekatalog' else 'tender' end
      )`;
  const limitClause = opts.limit > 0 ? sql`limit ${opts.limit}` : sql``;
  return sql<DetailCandidate[]>`
    select * from (
      select distinct on (l.kode_paket)
        l.kode_paket, l.year, l.institution_code, l.sumber_transaksi
      from inaproc_realisasi_lines l
      where l.sumber_transaksi = any(${sources}::text[])
        ${yearFilter} ${instFilter} ${kodeFilter} ${missingFilter}
      order by l.kode_paket, l.year desc
    ) c
    order by c.institution_code nulls last, c.year desc, c.kode_paket
    ${limitClause}`;
}

/** Capture package detail responses for packages already loaded in inaproc_realisasi_lines. */
export async function harvestInaprocDetails(sql: Sql, args: string[]) {
  const opts = parseDetailHarvestArgs(args);
  const delayMs = resolveDelayMs(opts.delayMs);
  const concurrency = resolveConcurrency(opts.concurrency);
  const candidates = await findDetailCandidates(sql, opts);
  if (candidates.length === 0) {
    return { skipped: true, message: 'no pending INAPROC details for the requested filters' };
  }

  return withIngestionRun(
    sql,
    'inaproc',
    'realisasi:harvest-details',
    { year: opts.year, institutions: opts.institutions, kodes: opts.kodes, kinds: opts.kinds, limit: opts.limit, refresh: opts.refresh, concurrency },
    async (run) => {
      const counters: DetailJobCounters = { stored: 0, withDetail: 0, emptyDetail: 0, errors: 0, notes: [] };

      const record = async (
        candidate: DetailCandidate,
        captured: Awaited<ReturnType<DashboardSession['captureDetailByUrl']>>,
      ) => {
        const hasDetail = await storeCapturedDetail(sql, run.id, candidate, captured);
        counters.stored++;
        if (hasDetail) counters.withDetail++;
        else counters.emptyDetail++;
        if (!hasDetail) counters.notes.push(`${describeDetailCandidate(candidate)}: source returned detail=null (marked attempted)`);
      };

      const recordError = (candidate: DetailCandidate, err: unknown) => {
        counters.errors++;
        const message = err instanceof Error ? err.message : String(err);
        counters.notes.push(`${describeDetailCandidate(candidate)}: failed: ${message}`);
      };

      const gate = new RequestGate();
      const sessions: DashboardSession[] = [];
      const fatalRef: { error: Error | null } = { error: null };
      let nextIndex = 0;
      let processed = 0;

      try {
        const workerCount = Math.max(1, Math.min(concurrency, candidates.length));
        for (let i = 0; i < workerCount; i++) sessions.push(await DashboardSession.start({ delayMs, gate }));

        await Promise.all(
          sessions.map(async (session) => {
            const isFatal = (err: unknown) =>
              err instanceof HarvestBlockedError ||
              (err instanceof HarvestHttpError && (err.status === 403 || err.status === 401)) ||
              !session.isAlive();

            for (;;) {
              if (fatalRef.error) return;
              const index = nextIndex++;
              const candidate = candidates[index];
              if (!candidate) return;
              const kind = detailKindForSource(candidate.sumber_transaksi);
              if (!kind) {
                processed++;
                continue;
              }
              try {
                const captured = await session.captureDetailByUrl(candidate.kode_paket, kind, candidate.year);
                await record(candidate, captured);
              } catch (err) {
                if (isFatal(err)) {
                  if (!fatalRef.error) fatalRef.error = err instanceof Error ? err : new Error(String(err));
                  return;
                }
                recordError(candidate, err);
              }
              processed++;
              if (processed % 25 === 0 || processed === candidates.length) {
                await run.update({
                  rowsRead: processed,
                  rowsUpserted: counters.stored,
                  rowsRejected: counters.errors || undefined,
                  message: [
                    `stored ${counters.stored} detail(s): ${counters.withDetail} with detail, ${counters.emptyDetail} returned null (concurrency=${Math.min(concurrency, candidates.length)})`,
                    ...counters.notes.slice(-15),
                  ]
                    .join('\n')
                    .slice(0, 4000),
                });
              }
            }
          }),
        );

        if (fatalRef.error) throw fatalRef.error;
        if (counters.stored === 0 && counters.errors > 0) {
          throw new Error(`all detail requests failed: ${counters.notes.at(-1) ?? 'unknown error'}`);
        }
        const message = [
          `stored ${counters.stored} detail(s) from ${candidates.length} candidate(s): ${counters.withDetail} with detail, ${counters.emptyDetail} returned null${counters.errors ? `, ${counters.errors} error(s)` : ''} (concurrency=${Math.min(concurrency, candidates.length)})`,
          ...counters.notes.slice(-15),
        ]
          .filter(Boolean)
          .join('\n')
          .slice(0, 4000);
        return {
          rowsRead: candidates.length,
          rowsUpserted: counters.stored,
          rowsRejected: counters.errors || undefined,
          artifactUrl: 'https://data.inaproc.id/realisasi',
          message,
        };
      } finally {
        await Promise.all(sessions.map((session) => session.close()));
      }
    },
  );
}
