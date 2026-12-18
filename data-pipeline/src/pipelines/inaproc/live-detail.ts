// On-demand INAPROC package detail, fetched while the API answers GET /v1/realization/{kode}/detail.
//
// A package detail is one or two signed dashboard requests (~0.5 s), so the API fetches a missing
// detail itself instead of queueing it for the harvester (same pattern as the SiRUP detail):
// the caller waits at most LIVE_BUDGET_MS; a slower fetch keeps running and is stored for the
// next request. Fetches are de-duplicated per package and capped in flight, so the API cannot be
// used to hammer the source. Only packages already loaded in inaproc_realisasi_lines whose
// source has a detail view (E-Katalog 6.0, Tender) are fetched; each fetch is recorded as an
// ingestion run for provenance.
import type { Sql } from '../../db/client.ts';
import { detailKindForSource, type DetailKind } from './dashboard-parse.ts';
import { DashboardSession } from './dashboard-session.ts';
import { storeCapturedDetail, type DetailCandidate } from './harvest.ts';

const LIVE_BUDGET_MS = 4000;
const MAX_IN_FLIGHT = 4;
const FETCH_TIMEOUT_MS = 10_000;

const FAILURE_COOLDOWN_MS = 60_000;

const inFlight = new Map<string, Promise<void>>();
/** Packages whose last live fetch failed, so a broken target is not re-fetched on every view. */
const recentFailures = new Map<string, number>();

/** The loaded package line a detail can be fetched for, with its detail kind; null if none. */
async function findCandidate(
  sql: Sql,
  kode: string,
  hint?: { year?: number; sumber_transaksi?: string; institution_code?: string | null },
): Promise<(DetailCandidate & { kind: DetailKind }) | null> {
  const lines = await sql<DetailCandidate[]>`
    select kode_paket, year, institution_code, sumber_transaksi
    from inaproc_realisasi_lines where kode_paket = ${kode}
    order by year desc limit 5`;
  for (const line of lines) {
    const kind = detailKindForSource(line.sumber_transaksi);
    if (kind) return { ...line, kind };
  }
  if (hint?.sumber_transaksi && hint.year) {
    const kind = detailKindForSource(hint.sumber_transaksi);
    if (kind) {
      return {
        kode_paket: kode,
        year: hint.year,
        institution_code: hint.institution_code ?? null,
        sumber_transaksi: hint.sumber_transaksi,
        kind,
      };
    }
  }
  return null;
}

async function fetchAndStore(sql: Sql, candidate: DetailCandidate & { kind: DetailKind }): Promise<void> {
  const [run] = await sql<{ id: number }[]>`
    insert into ingestion_runs (source_id, job, status, params)
    values ('inaproc', 'realisasi:live-detail', 'running', ${sql.json({ kode: candidate.kode_paket, kind: candidate.kind } as never)})
    returning id`;
  const runId = Number(run!.id);
  try {
    const session = await DashboardSession.start({ delayMs: 0, timeoutMs: FETCH_TIMEOUT_MS, retries: 1 });
    const captured = await session.captureDetailByUrl(candidate.kode_paket, candidate.kind, candidate.year);
    await session.close();
    const hasDetail = await storeCapturedDetail(sql, runId, candidate, captured);
    await sql`
      update ingestion_runs set status = 'succeeded', finished_at = now(), rows_read = 1, rows_upserted = 1,
        message = ${`${candidate.kode_paket} (${candidate.kind}): ${hasDetail ? 'detail stored' : 'source returned detail=null'}`}
      where id = ${runId}`;
  } catch (err) {
    const e = err instanceof Error ? err : new Error(String(err));
    await sql`
      update ingestion_runs set status = 'failed', finished_at = now(), message = ${e.message}, error_detail = ${e.stack ?? null}
      where id = ${runId}`;
    throw e;
  }
}

/**
 * Make sure the detail of `kode` is stored, fetching it from INAPROC if it is missing. Resolves
 * when it is stored or after LIVE_BUDGET_MS, whichever comes first; never throws.
 * Returns 'stored' (already there or fetched now), 'pending' (still fetching / capped), or
 * 'none' (the package is not loaded or its source has no detail view).
 */
export async function ensureDetailLive(
  sql: Sql,
  kode: string,
  hint?: { year?: number; sumber_transaksi?: string; institution_code?: string | null },
): Promise<'stored' | 'pending' | 'none'> {
  const candidate = await findCandidate(sql, kode, hint);
  if (!candidate) return 'none';
  const [have] = await sql`
    select 1 from inaproc_realisasi_details where kode_paket = ${kode} and detail_kind = ${candidate.kind}`;
  if (have) return 'stored';

  let p = inFlight.get(kode);
  if (!p) {
    const failedAt = recentFailures.get(kode);
    if (failedAt !== undefined && Date.now() - failedAt < FAILURE_COOLDOWN_MS) return 'pending';
    if (inFlight.size >= MAX_IN_FLIGHT) return 'pending';
    p = fetchAndStore(sql, candidate)
      .then(() => void recentFailures.delete(kode))
      .catch((err) => {
        recentFailures.set(kode, Date.now());
        console.warn(`inaproc live detail ${kode}: ${err instanceof Error ? err.message : err}`);
      })
      .finally(() => inFlight.delete(kode));
    inFlight.set(kode, p);
  }
  const done = await Promise.race([p.then(() => true), new Promise<false>((r) => setTimeout(() => r(false), LIVE_BUDGET_MS))]);
  if (!done) return 'pending';
  const [stored] = await sql`
    select 1 from inaproc_realisasi_details where kode_paket = ${kode} and detail_kind = ${candidate.kind}`;
  return stored ? 'stored' : 'pending';
}
