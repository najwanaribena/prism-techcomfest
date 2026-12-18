// Headful Chrome/CDP jobs for data.inaproc.id/realisasi:
//   inaproc:harvest          -> harvest full (institution, year) Realisasi tables into the normal
//                               inaproc_realisasi_* tables via an archived JSONL artifact.
//   inaproc:harvest-details  -> capture package detail responses (E-Katalog 6.0 item lines, Tender
//                               detail + schedule) for packages already in the tables.
//
// Both jobs reuse ONE Chrome instance and ONE page (DashboardSession) and process their queue
// sequentially with a polite delay between actions; scope progress is stored in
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
import { DashboardSession, HarvestBlockedError, HarvestHttpError } from './dashboard-session.ts';
import { HARVEST_REL, loadInstitutionLookup, storeParsedRealisasiFile } from './realisasi.ts';
import { parseRealisasiHarvestJsonl, serializeRealisasiHarvest, type HarvestMeta } from './realisasi-parse.ts';

function resolveDelayMs(argDelay: number | null | undefined): number {
  const raw = argDelay ?? Number(process.env.INAPROC_HARVEST_DELAY_MS ?? config.sourceDelayMs);
  if (!Number.isFinite(raw) || raw < 0) throw new Error(`invalid INAPROC harvest delay "${raw}"`);
  return raw;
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
  await recordScopeProgress(sql, target, { totalRows, captured: rows.length, pages, previewRows: table.rows });
  const neededPages = Math.ceil(totalRows / HARVEST_PAGE_LIMIT);
  if (neededPages > maxPages) {
    // Stop after one page instead of paging through a table that cannot finish within the cap.
    throw new Error(`table too large: ${totalRows} rows need ${neededPages} pages (max-pages=${maxPages})`);
  }

  while (table.hasMore) {
    if (!cursor) throw new Error('pagination says hasMore but nextCursor is empty');
    if (pages >= maxPages) throw new Error(`pagination exceeded max-pages=${maxPages}`);
    const nextPage = pages + 1;
    const fallbackUrl = realisasiListUrl({
      year: target.year,
      institutionCode: target.code,
      limit: HARVEST_PAGE_LIMIT,
      page: nextPage,
      cursor,
    });
    const next = await session.clickNextPage(scope, { page: nextPage, cursor }, fallbackUrl);
    table = next.table;
    pages = nextPage;
    if (table.totalRows !== totalRows) {
      throw new Error(`dashboard total changed during harvest (${totalRows} → ${table.totalRows}); retry later`);
    }
    rows.push(...table.rows);
    await recordScopeProgress(sql, target, { totalRows, captured: rows.length, pages });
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

/** Per-page progress (and, on the first page, a provisional preview) for on-demand requests. */
async function recordScopeProgress(
  sql: Sql,
  target: HarvestTarget,
  p: { totalRows: number; captured: number; pages: number; previewRows?: Record<string, unknown>[] },
): Promise<void> {
  const preview = p.previewRows
    ? p.previewRows.slice(0, PREVIEW_MAX_ROWS).map((r) => Object.fromEntries(PREVIEW_FIELDS.map((f) => [f, r[f] ?? null])))
    : null;
  await sql`
    update inaproc_harvest_scopes set
      table_total_rows = ${p.totalRows}, rows_captured = ${p.captured}, pages = ${p.pages},
      preview = coalesce(${preview ? sql.json(preview as never) : null}, preview), updated_at = now()
    where institution_code = ${target.code} and year = ${target.year}`;
}

async function markScopeRunning(sql: Sql, target: HarvestTarget, sourceUrl: string, runId: number): Promise<void> {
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
  await sql`
    update inaproc_harvest_scopes set
      institution_name = coalesce(${result.institutionName || null}, institution_name),
      status = 'done', table_total_rows = ${result.rows}, rows_captured = ${result.rows}, pages = ${result.pages},
      file_sha256 = ${result.sha256}, preview = null, finished_at = now(), updated_at = now(), last_error = null
    where institution_code = ${target.code} and year = ${target.year}`;
}

async function markScopeFailed(sql: Sql, target: HarvestTarget, message: string): Promise<void> {
  await sql`
    update inaproc_harvest_scopes set
      status = 'failed', last_error = ${message.slice(0, 2000)}, finished_at = now(), updated_at = now()
    where institution_code = ${target.code} and year = ${target.year}`;
}

/** Harvest full Realisasi tables for a queue of (institution, year) scopes via one headful Chrome. */
export async function harvestInaprocDashboard(sql: Sql, args: string[]) {
  const opts: HarvestArgs = parseHarvestArgs(args);
  const delayMs = resolveDelayMs(opts.delayMs);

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
    { year: opts.year, institutions: opts.institutions, all: opts.all, limit: opts.limit, refresh: opts.refresh },
    async (run) => {
      const lookup = await loadInstitutionLookup(sql);
      let session: DashboardSession | null = null;
      try {
        session = await DashboardSession.start({ delayMs });

        let targets: HarvestTarget[] = [];
        if (opts.all) {
          const byCode = new Map<string, string>();
          for (const jenis of ['1', '2', '3', '4', '5']) {
            const items = await session.fetchKlpdList(opts.year, jenis);
            for (const item of items) if (!byCode.has(item.code)) byCode.set(item.code, item.name);
          }
          targets = [...byCode.entries()].map(([code, name]) => ({ code, name, year: opts.year }));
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

        let harvested = 0;
        let failed = 0;
        let rowsRead = 0;
        let rowsUpserted = 0;
        let pagesTotal = 0;
        let lastCheckpoint = '';
        const notes: string[] = [];
        let fatal: Error | null = null;

        for (const target of queue) {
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
            const browserDead = !session.isAlive();
            if (browserDead || err instanceof HarvestBlockedError || (err instanceof HarvestHttpError && err.status === 403)) {
              const fatalError = browserDead ? new Error(`browser session closed during harvest: ${err instanceof Error ? err.message : String(err)}`) : err;
              await markScopeFailed(sql, target, fatalError instanceof Error ? fatalError.message : String(fatalError));
              fatal = fatalError instanceof Error ? fatalError : new Error(String(fatalError));
              break;
            }
            failed++;
            const message = err instanceof Error ? err.message : String(err);
            await markScopeFailed(sql, target, message);
            notes.push(`${target.code} ${target.year}: failed: ${message}`);
            await run.update({ message: notes.slice(-15).join('\n').slice(0, 4000) });
          }
        }

        if (fatal) throw fatal;
        if (harvested === 0 && failed > 0) {
          throw new Error(`all ${failed} scope(s) failed: ${notes.at(-1) ?? 'unknown error'}`);
        }
        const summary = [
          `harvested ${harvested} scope(s), skipped ${skippedDone} already done${failed ? `, ${failed} failed` : ''}`,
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
        await session?.close();
      }
    },
  );
}

interface DetailCandidate {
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

async function storeCapturedDetail(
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
  const candidates = await findDetailCandidates(sql, opts);
  if (candidates.length === 0) {
    return { skipped: true, message: 'no pending INAPROC details for the requested filters' };
  }

  return withIngestionRun(
    sql,
    'inaproc',
    'realisasi:harvest-details',
    { year: opts.year, institutions: opts.institutions, kodes: opts.kodes, kinds: opts.kinds, limit: opts.limit, refresh: opts.refresh },
    async (run) => {
      const counters: DetailJobCounters = { stored: 0, withDetail: 0, emptyDetail: 0, errors: 0, notes: [] };
      const remaining = new Set(candidates.map((c) => c.kode_paket));
      const byKey = new Map(candidates.map((c) => [c.kode_paket, c]));
      const groups = new Map<string, { year: number; institutionCode: string | null; kodes: string[] }>();
      for (const candidate of candidates) {
        const kind = detailKindForSource(candidate.sumber_transaksi);
        if (!kind) continue;
        // Named packages (--kode) open their detail URL directly: scanning the list for a few
        // packages would page through the whole institution table.
        const code = opts.kodes.length > 0 ? null : candidate.institution_code;
        const key = code ? `list:${code}:${candidate.year}` : `direct:${candidate.year}`;
        const group = groups.get(key) ?? { year: candidate.year, institutionCode: code, kodes: [] };
        if (!group.kodes.includes(candidate.kode_paket)) group.kodes.push(candidate.kode_paket);
        groups.set(key, group);
      }

      const record = async (candidate: DetailCandidate, captured: Awaited<ReturnType<DashboardSession['captureDetailByUrl']>>) => {
        const hasDetail = await storeCapturedDetail(sql, run.id, candidate, captured);
        counters.stored++;
        if (hasDetail) counters.withDetail++;
        else counters.emptyDetail++;
        remaining.delete(candidate.kode_paket);
        if (!hasDetail) counters.notes.push(`${describeDetailCandidate(candidate)}: source returned detail=null (marked attempted)`);
      };

      const recordError = (candidate: DetailCandidate, err: unknown) => {
        counters.errors++;
        const message = err instanceof Error ? err.message : String(err);
        counters.notes.push(`${describeDetailCandidate(candidate)}: failed: ${message}`);
      };

      const isFatal = (err: unknown) =>
        err instanceof HarvestBlockedError ||
        (err instanceof HarvestHttpError && (err.status === 403 || err.status === 401)) ||
        !session?.isAlive();

      let session: DashboardSession | null = null;
      try {
        session = await DashboardSession.start({ delayMs });

        for (const group of groups.values()) {
          const pending = new Map<string, DetailCandidate>();
          for (const kode of group.kodes) {
            const candidate = byKey.get(kode);
            if (candidate && remaining.has(kode)) pending.set(kode, candidate);
          }
          if (pending.size === 0) continue;

          if (group.institutionCode) {
            const scope = { year: group.year, institutionCode: group.institutionCode };
            let table: Awaited<ReturnType<DashboardSession['openListPage']>>['table'];
            try {
              table = (await session.openListPage(scope, { page: 1 })).table;
            } catch (err) {
              if (isFatal(err)) throw err;
              const message = err instanceof Error ? err.message : String(err);
              counters.errors++;
              counters.notes.push(`list ${group.institutionCode} ${group.year}: failed: ${message}`);
              continue; // leave these candidates pending for the next run
            }
            let page = 1;
            let cursor = table.nextCursor;
            let pageAborted = false;
            while (!pageAborted) {
              for (const row of table.rows) {
                const kode = String(row.kode_paket ?? '').trim();
                const candidate = pending.get(kode);
                if (!candidate) continue;
                const kind = detailKindForSource(candidate.sumber_transaksi);
                if (!kind) {
                  pending.delete(kode);
                  continue;
                }
                try {
                  const captured = await session.captureDetailFromCurrentPage(scope, kode, kind);
                  if (captured) {
                    await record(candidate, captured);
                    pending.delete(kode);
                  }
                } catch (err) {
                  if (isFatal(err)) throw err;
                  recordError(candidate, err);
                  pageAborted = true; // list DOM may be in an unknown state; resume next run
                  break;
                }
              }
              if (pageAborted || pending.size === 0 || !table.hasMore || !cursor) break;
              const nextPage = page + 1;
              try {
                const fallbackUrl = realisasiListUrl({
                  year: group.year,
                  institutionCode: group.institutionCode,
                  limit: HARVEST_PAGE_LIMIT,
                  page: nextPage,
                  cursor,
                });
                const next = await session.clickNextPage(scope, { page: nextPage, cursor }, fallbackUrl);
                table = next.table;
                page = nextPage;
                cursor = table.nextCursor;
              } catch (err) {
                if (isFatal(err)) throw err;
                const message = err instanceof Error ? err.message : String(err);
                counters.errors++;
                counters.notes.push(`list ${group.institutionCode} ${group.year} page ${nextPage}: failed: ${message}`);
                pageAborted = true;
              }
            }
          }

          // Direct detail-page fallback for candidates not matched on the list DOM or without a code.
          for (const candidate of pending.values()) {
            const kind = detailKindForSource(candidate.sumber_transaksi);
            if (!kind) continue;
            try {
              const captured = await session.captureDetailByUrl(candidate.kode_paket, kind, candidate.year);
              await record(candidate, captured);
              pending.delete(candidate.kode_paket);
            } catch (err) {
              if (isFatal(err)) throw err;
              recordError(candidate, err);
            }
          }

          await run.update({
            rowsRead: candidates.length - remaining.size,
            rowsUpserted: counters.stored,
            rowsRejected: counters.errors || undefined,
            message: [
              `stored ${counters.stored} detail(s): ${counters.withDetail} with detail, ${counters.emptyDetail} returned null`,
              ...counters.notes.slice(-15),
            ]
              .join('\n')
              .slice(0, 4000),
          });
        }

        if (counters.stored === 0 && counters.errors > 0) {
          throw new Error(`all detail requests failed: ${counters.notes.at(-1) ?? 'unknown error'}`);
        }
        const message = [
          `stored ${counters.stored} detail(s) from ${candidates.length} candidate(s): ${counters.withDetail} with detail, ${counters.emptyDetail} returned null${counters.errors ? `, ${counters.errors} error(s)` : ''}`,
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
        await session?.close();
      }
    },
  );
}
