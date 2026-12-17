// Fills an empty database on first start, so a fresh deployment does not wait for the cron
// schedules (institutions run at 04:00, OCDS only monthly). A step runs only while its table is
// empty, so restarting the worker later does nothing here.
import type { Sql } from './db/client.ts';
import { jobs } from './jobs.ts';

const STEPS: { job: string; table: string }[] = [
  { job: 'lkpp:institutions', table: 'institutions' },
  // SiRUP before the aggregates: it adds K/L/PD codes the LKPP list lacks, which the aggregates link to.
  { job: 'sirup:packages', table: 'sirup_packages' },
  { job: 'lkpp:aggregates', table: 'lkpp_aggregates' },
  { job: 'ocds:import', table: 'ocds_tenders' }, // ~180 MB download, ~6 minutes
];

export async function bootstrap(sql: Sql, log: (msg: string) => void = console.log) {
  for (const step of STEPS) {
    const [{ empty }] = (await sql`select not exists (select 1 from ${sql(step.table)}) as empty`) as unknown as [{ empty: boolean }];
    if (!empty) continue;
    log(`bootstrap: ${step.table} is empty, running ${step.job}`);
    const started = Date.now();
    try {
      await jobs[step.job]!.run(sql, []);
      log(`bootstrap: ${step.job} done in ${Math.round((Date.now() - started) / 1000)} s`);
    } catch (err) {
      // Keep going: later steps (e.g. OCDS) do not depend on a failed SiRUP fetch.
      log(`bootstrap: ${step.job} failed: ${err instanceof Error ? err.message : err}`);
    }
  }
}
