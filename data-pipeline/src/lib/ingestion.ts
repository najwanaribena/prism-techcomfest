// Records each pipeline job in `ingestion_runs` so every row can be traced to when/where it came from.
import type { Sql } from '../db/client.ts';

export interface RunStats {
  rowsRead?: number;
  rowsUpserted?: number;
  rowsRejected?: number;
  checkpoint?: string;
  message?: string;
  artifactUrl?: string;
  artifactPath?: string;
  artifactSha256?: string;
}

export interface RunContext {
  id: number;
  /** Merge artifact/stat fields into the run row while it is still running. */
  update(stats: RunStats): Promise<void>;
}

/**
 * Runs `job` inside an ingestion_runs record. A Postgres advisory lock keyed on source+job
 * makes sure the same job never runs twice at the same time (e.g. hourly cron overlapping).
 * The job returns its final stats, or `{ skipped: true }` when there was nothing to do.
 */
export async function withIngestionRun(
  sql: Sql,
  sourceId: string,
  job: string,
  params: Record<string, unknown>,
  fn: (run: RunContext) => Promise<RunStats & { skipped?: boolean }>,
): Promise<{ runId: number; status: string; stats: RunStats }> {
  const lockKey = `${sourceId}:${job}`;
  const reserved = await sql.reserve(); // dedicated connection: session advisory locks belong to it
  try {
    const [{ locked }] = (await reserved`select pg_try_advisory_lock(hashtext(${lockKey})) as locked`) as unknown as [
      { locked: boolean },
    ];
    if (!locked) throw new Error(`Job ${lockKey} is already running`);

    const [row] = await sql<{ id: number }[]>`
      insert into ingestion_runs (source_id, job, status, params)
      values (${sourceId}, ${job}, 'running', ${sql.json(params as never)})
      returning id`;
    const runId = Number(row!.id);

    const update = async (s: RunStats) => {
      await sql`
        update ingestion_runs set
          rows_read       = coalesce(${s.rowsRead ?? null}, rows_read),
          rows_upserted   = coalesce(${s.rowsUpserted ?? null}, rows_upserted),
          rows_rejected   = coalesce(${s.rowsRejected ?? null}, rows_rejected),
          checkpoint      = coalesce(${s.checkpoint ?? null}, checkpoint),
          message         = coalesce(${s.message ?? null}, message),
          artifact_url    = coalesce(${s.artifactUrl ?? null}, artifact_url),
          artifact_path   = coalesce(${s.artifactPath ?? null}, artifact_path),
          artifact_sha256 = coalesce(${s.artifactSha256 ?? null}, artifact_sha256)
        where id = ${runId}`;
    };

    try {
      const { skipped, ...stats } = await fn({ id: runId, update });
      await update(stats);
      const status = skipped ? 'skipped' : 'succeeded';
      await sql`update ingestion_runs set status = ${status}, finished_at = now() where id = ${runId}`;
      return { runId, status, stats };
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      await sql`
        update ingestion_runs
        set status = 'failed', finished_at = now(), message = ${e.message}, error_detail = ${e.stack ?? null}
        where id = ${runId}`;
      throw e;
    }
  } finally {
    await reserved`select pg_advisory_unlock(hashtext(${lockKey}))`.catch(() => {});
    reserved.release();
  }
}
