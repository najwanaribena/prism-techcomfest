// On-demand INAPROC harvest requests (table inaproc_harvest_requests, migration 0010).
//
// The API only records what a visitor asked for (enqueueScopeRequest / enqueueDetailRequest).
// The harvester process (runHarvestDaemon, `node src/cli.ts harvest-daemon`) takes requests one at
// a time, oldest first, and runs the existing harvest jobs: inaproc:harvest for an
// (institution, year) scope and inaproc:harvest-details for one package. One sequential HTTP
// session, with the jobs' own polite delay, so visitor traffic never turns into parallel source requests.
import type { Sql } from '../../db/client.ts';
import { currentJakartaYear, detailKindForSource, type DetailKind } from './dashboard-parse.ts';
import { harvestInaprocDashboard, harvestInaprocDetails } from './harvest.ts';

export type HarvestRequestStatus = 'queued' | 'running' | 'done' | 'failed';

export interface HarvestRequestView {
  id: number | null;
  kind: 'scope' | 'detail';
  institution_code: string | null;
  year: number | null;
  kode_paket: string | null;
  detail_kind: DetailKind | null;
  status: HarvestRequestStatus;
  /** 1 = next to run (or running). Null unless queued/running. */
  queue_position: number | null;
  /** Running table harvest: rows captured so far of the dashboard total. */
  progress: { rows_captured: number; rows_total: number | null; pages: number } | null;
  /**
   * Running table harvest: the first dashboard page as captured, before validation. Provisional:
   * the loaded table replaces it when the whole table has been captured.
   */
  preview: Record<string, unknown>[] | null;
  requested_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  message: string | null;
}

/** Max requests waiting at once; beyond this the API answers 503 queue_full. */
export const MAX_QUEUED_REQUESTS = Number(process.env.INAPROC_REQUEST_QUEUE_MAX ?? 30);
/** A failed request is answered as failed (not re-queued) for this long, so a broken target is not retried on every page view. */
export const FAILED_COOLDOWN_MINUTES = 15;
/** Page cap for on-demand table harvests (100 rows/page), so one huge table cannot hold the queue for long. */
export const REQUEST_MAX_PAGES = Number(process.env.HARVEST_REQUEST_MAX_PAGES ?? 400);
/** Oldest budget year a visitor may request. */
export const MIN_REQUEST_YEAR = 2022;

export class HarvestRequestError extends Error {
  readonly status: 404 | 422 | 503;
  readonly code: string;
  constructor(status: 404 | 422 | 503, code: string, message: string) {
    super(message);
    this.name = 'HarvestRequestError';
    this.status = status;
    this.code = code;
  }
}

type Row = Record<string, any>;
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

async function toView(sql: Sql, row: Row): Promise<HarvestRequestView> {
  let position: number | null = null;
  if (row.status === 'running') position = 1;
  if (row.status === 'queued') {
    const [ahead] = await sql<{ n: number }[]>`
      select count(*)::int as n from inaproc_harvest_requests
      where status = 'running' or (status = 'queued' and (requested_at, id) < (${row.requested_at}, ${row.id}))`;
    position = (ahead?.n ?? 0) + 1;
  }
  let progress: HarvestRequestView['progress'] = null;
  let preview: HarvestRequestView['preview'] = null;
  if (row.kind === 'scope' && row.status === 'running') {
    const [scope] = await sql<Row[]>`
      select status, table_total_rows, rows_captured, pages, preview from inaproc_harvest_scopes
      where institution_code = ${row.institution_code} and year = ${row.year}`;
    if (scope?.status === 'running') {
      progress = { rows_captured: scope.rows_captured ?? 0, rows_total: scope.table_total_rows ?? null, pages: scope.pages ?? 0 };
      preview = Array.isArray(scope.preview) ? scope.preview : null;
    }
  }
  return {
    id: Number(row.id),
    kind: row.kind,
    institution_code: row.institution_code ?? null,
    year: row.year ?? null,
    kode_paket: row.kode_paket ?? null,
    detail_kind: row.detail_kind ?? null,
    status: row.status,
    queue_position: position,
    progress,
    preview,
    requested_at: iso(row.requested_at),
    started_at: iso(row.started_at),
    finished_at: iso(row.finished_at),
    message: row.message ?? null,
  };
}

type Target = Pick<HarvestRequestView, 'kind' | 'institution_code' | 'year' | 'kode_paket' | 'detail_kind'>;

function alreadyLoaded(target: Target, message: string): HarvestRequestView {
  return {
    ...target,
    id: null,
    status: 'done',
    queue_position: null,
    progress: null,
    preview: null,
    requested_at: null,
    started_at: null,
    finished_at: null,
    message,
  };
}

export async function readHarvestRequest(sql: Sql, id: number): Promise<HarvestRequestView | null> {
  const [row] = await sql<Row[]>`select * from inaproc_harvest_requests where id = ${id}`;
  return row ? toView(sql, row) : null;
}

export interface ProvisionalRowsPage {
  request: HarvestRequestView;
  /** Rows loaded so far, in dashboard order; empty unless a scope request is running. */
  rows: Record<string, unknown>[];
  /** Rows loaded so far (the pageable total). */
  loaded: number;
}

/**
 * Page through the provisional rows of a running table harvest (rows captured so far, not yet
 * validated). Null for an unknown request.
 */
export async function readHarvestRequestRows(
  sql: Sql,
  id: number,
  { offset, limit }: { offset: number; limit: number },
): Promise<ProvisionalRowsPage | null> {
  const [row] = await sql<Row[]>`select * from inaproc_harvest_requests where id = ${id}`;
  if (!row) return null;
  const request = await toView(sql, row);
  if (row.kind !== 'scope' || row.status !== 'running') return { request, rows: [], loaded: 0 };
  const [count] = await sql<{ n: number }[]>`
    select count(*)::int as n from inaproc_harvest_provisional_rows
    where institution_code = ${row.institution_code} and year = ${row.year}`;
  const rows = await sql<{ row: Record<string, unknown> }[]>`
    select row from inaproc_harvest_provisional_rows
    where institution_code = ${row.institution_code} and year = ${row.year}
    order by row_no offset ${offset} limit ${limit}`;
  return { request, rows: rows.map((r) => r.row), loaded: count?.n ?? 0 };
}

/** Default year for a scope request: the newest year already harvested/imported, else last year. */
export async function defaultRequestYear(sql: Sql): Promise<number> {
  const [row] = await sql<{ y: number | null }[]>`
    select greatest(
      (select max(year) from inaproc_harvest_scopes where status = 'done'),
      (select max(year) from inaproc_realisasi_lines where institution_code is not null)
    ) as y`;
  return row?.y ?? currentJakartaYear() - 1;
}

/**
 * Insert a new open request, or bump the open one for the same target. A recently failed target
 * is answered with that failure instead of being queued again.
 */
async function enqueue(
  sql: Sql,
  target: { kind: 'scope' | 'detail'; institution_code: string | null; year: number | null; kode_paket: string | null; detail_kind: DetailKind | null },
): Promise<{ view: HarvestRequestView; created: boolean }> {
  const sameTarget =
    target.kind === 'scope'
      ? sql`kind = 'scope' and institution_code = ${target.institution_code!} and year = ${target.year!}`
      : sql`kind = 'detail' and kode_paket = ${target.kode_paket!}`;

  const [open] = await sql<Row[]>`
    update inaproc_harvest_requests
    set times_requested = times_requested + 1, last_requested_at = now()
    where status in ('queued', 'running') and ${sameTarget}
    returning *`;
  if (open) return { view: await toView(sql, open), created: false };

  const [recentFailure] = await sql<Row[]>`
    select * from inaproc_harvest_requests
    where status = 'failed' and ${sameTarget}
      and finished_at > now() - make_interval(mins => ${FAILED_COOLDOWN_MINUTES})
    order by finished_at desc limit 1`;
  if (recentFailure) return { view: await toView(sql, recentFailure), created: false };

  const [queued] = await sql<{ n: number }[]>`
    select count(*)::int as n from inaproc_harvest_requests where status = 'queued'`;
  if ((queued?.n ?? 0) >= MAX_QUEUED_REQUESTS) {
    throw new HarvestRequestError(503, 'queue_full', 'The harvest queue is full; try again later.');
  }

  const [inserted] = await sql<Row[]>`
    insert into inaproc_harvest_requests (kind, institution_code, year, kode_paket, detail_kind)
    values (${target.kind}, ${target.institution_code}, ${target.year}, ${target.kode_paket}, ${target.detail_kind})
    on conflict (kind, coalesce(institution_code, ''), coalesce(year, 0), coalesce(kode_paket, ''))
      where status in ('queued', 'running')
      do nothing
    returning *`;
  if (inserted) return { view: await toView(sql, inserted), created: true };

  // Lost a race with a concurrent request for the same target: report that one.
  const [winner] = await sql<Row[]>`
    select * from inaproc_harvest_requests where status in ('queued', 'running') and ${sameTarget} limit 1`;
  if (!winner) throw new Error('harvest request vanished after a conflicting insert');
  return { view: await toView(sql, winner), created: false };
}

/** Queue the Realisasi table of one institution and year, unless it is already loaded. */
export async function enqueueScopeRequest(
  sql: Sql,
  input: { institution: string; year?: number },
): Promise<{ view: HarvestRequestView; created: boolean }> {
  const code = input.institution.trim().toUpperCase();
  const year = input.year ?? (await defaultRequestYear(sql));
  const maxYear = currentJakartaYear();
  if (year < MIN_REQUEST_YEAR || year > maxYear) {
    throw new HarvestRequestError(422, 'year_out_of_range', `year must be between ${MIN_REQUEST_YEAR} and ${maxYear}`);
  }
  const [inst] = await sql<{ code: string }[]>`select code from institutions where code = ${code}`;
  if (!inst) throw new HarvestRequestError(404, 'not_found', `institution ${code} not found`);

  const target = { kind: 'scope' as const, institution_code: code, year, kode_paket: null, detail_kind: null };
  // Loaded by a finished harvest or by an imported CSV export (both fill inaproc_realisasi_lines).
  const [loaded] = await sql<{ one: number }[]>`
    select 1 as one from inaproc_harvest_scopes where institution_code = ${code} and year = ${year} and status = 'done'
    union all
    select 1 from inaproc_realisasi_lines where institution_code = ${code} and year = ${year}
    limit 1`;
  if (loaded) return { view: alreadyLoaded(target, 'already loaded'), created: false };
  return enqueue(sql, target);
}

/** Queue the detail capture of one package (E-Katalog 6.0 items or Tender detail), unless captured. */
export async function enqueueDetailRequest(
  sql: Sql,
  input: { kode_paket: string },
): Promise<{ view: HarvestRequestView; created: boolean }> {
  const kode = input.kode_paket.trim();
  const [line] = await sql<{ sumber_transaksi: string; year: number; institution_code: string | null }[]>`
    select sumber_transaksi, year, institution_code from inaproc_realisasi_lines
    where kode_paket = ${kode} order by year desc limit 1`;
  if (!line) throw new HarvestRequestError(404, 'not_found', `package ${kode} is not loaded`);
  const kind = detailKindForSource(line.sumber_transaksi);
  if (!kind) {
    throw new HarvestRequestError(
      422,
      'detail_not_available',
      `the source has no detail view for "${line.sumber_transaksi}" packages`,
    );
  }
  const target = { kind: 'detail' as const, institution_code: line.institution_code, year: line.year, kode_paket: kode, detail_kind: kind };
  const [captured] = await sql<{ id: number }[]>`
    select id from inaproc_realisasi_details where kode_paket = ${kode} and detail_kind = ${kind}`;
  if (captured) return { view: alreadyLoaded(target, 'already captured'), created: false };
  return enqueue(sql, target);
}

// --- Harvester side ------------------------------------------------------------------------

async function claimNext(sql: Sql): Promise<Row | null> {
  const [row] = await sql<Row[]>`
    update inaproc_harvest_requests set status = 'running', started_at = now(), attempts = attempts + 1, message = null
    where id = (
      select id from inaproc_harvest_requests where status = 'queued'
      order by requested_at, id limit 1
      for update skip locked
    )
    returning *`;
  return row ?? null;
}

function summarize(result: unknown): { runId: number | null; message: string | null } {
  const r = (result ?? {}) as { runId?: number; message?: string; stats?: { message?: string } };
  return { runId: typeof r.runId === 'number' ? r.runId : null, message: r.message ?? r.stats?.message ?? null };
}

/** Run one claimed request through the existing harvest job and record the outcome. */
export async function processHarvestRequest(sql: Sql, row: Row): Promise<HarvestRequestStatus> {
  const label = row.kind === 'scope' ? `${row.institution_code} ${row.year}` : `${row.kode_paket} (${row.detail_kind})`;
  console.log(`[harvest-request #${row.id}] start ${row.kind} ${label}`);
  let runId: number | null = null;
  let message: string | null = null;
  let ok = false;
  try {
    if (row.kind === 'scope') {
      const result = await harvestInaprocDashboard(sql, [
        `--year=${row.year}`,
        `--institution=${row.institution_code}`,
        `--max-pages=${REQUEST_MAX_PAGES}`,
      ]);
      ({ runId, message } = summarize(result));
      const [scope] = await sql<{ status: string; last_error: string | null }[]>`
        select status, last_error from inaproc_harvest_scopes
        where institution_code = ${row.institution_code} and year = ${row.year}`;
      ok = scope?.status === 'done';
      if (!ok && scope?.last_error) message = scope.last_error;
    } else {
      const result = await harvestInaprocDetails(sql, [`--kode=${row.kode_paket}`, `--kind=${row.detail_kind}`]);
      ({ runId, message } = summarize(result));
      const [detail] = await sql<{ id: number }[]>`
        select id from inaproc_realisasi_details where kode_paket = ${row.kode_paket} and detail_kind = ${row.detail_kind}`;
      ok = Boolean(detail);
    }
  } catch (err) {
    message = err instanceof Error ? err.message : String(err);
    ok = false;
  }
  const status: HarvestRequestStatus = ok ? 'done' : 'failed';
  await sql`
    update inaproc_harvest_requests set
      status = ${status}, finished_at = now(), ingestion_run_id = ${runId},
      message = ${message ? message.slice(0, 2000) : null}
    where id = ${row.id}`;
  console.log(`[harvest-request #${row.id}] ${status}${message ? `: ${message.split('\n')[0]}` : ''}`);
  return status;
}

/** Job form: process queued requests until the queue is empty (or --max=N). */
export async function processHarvestRequests(sql: Sql, args: string[]) {
  const maxArg = args.find((a) => a.startsWith('--max='));
  const max = maxArg ? Number(maxArg.slice('--max='.length)) : Infinity;
  let done = 0;
  let failed = 0;
  while (done + failed < max) {
    const row = await claimNext(sql);
    if (!row) break;
    if ((await processHarvestRequest(sql, row)) === 'done') done++;
    else failed++;
  }
  return { processed: done + failed, done, failed };
}

/** Long-running harvester: poll the queue, process one request at a time, stop on SIGTERM/SIGINT. */
export async function runHarvestDaemon(sql: Sql, { pollMs = 5000 }: { pollMs?: number } = {}): Promise<void> {
  // Requests left 'running' by a previous process that died are retried.
  const reset = await sql`update inaproc_harvest_requests set status = 'queued', started_at = null where status = 'running'`;
  if (reset.count) console.log(`[harvest-daemon] re-queued ${reset.count} interrupted request(s)`);

  let stopping = false;
  let wake: (() => void) | null = null;
  const stop = () => {
    stopping = true;
    wake?.();
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  console.log(`[harvest-daemon] waiting for requests (poll ${pollMs} ms)`);

  while (!stopping) {
    let row: Row | null = null;
    try {
      row = await claimNext(sql);
    } catch (err) {
      console.error('[harvest-daemon] queue read failed:', err instanceof Error ? err.message : err);
    }
    if (row) {
      await processHarvestRequest(sql, row);
      continue;
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, pollMs);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
    wake = null;
  }
  console.log('[harvest-daemon] stopped');
}
