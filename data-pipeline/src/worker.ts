// Long-running scheduler: runs each job on its cron schedule (Asia/Jakarta).
// Overlap is prevented twice: croner's `protect` within this process, and a Postgres advisory
// lock inside withIngestionRun across processes.
import { Cron } from 'croner';
import { config } from './config.ts';
import { sql } from './db/client.ts';
import { migrate } from './db/migrate.ts';
import { bootstrap } from './bootstrap.ts';
import { jobs } from './jobs.ts';

await migrate(sql);

const crons: Cron[] = [];
for (const [name, job] of Object.entries(jobs)) {
  if (!job.schedule) continue;
  const cron = new Cron(job.schedule, { timezone: config.timezone, protect: true, name }, async () => {
    const started = Date.now();
    try {
      const result = await job.run(sql, []);
      console.log(`[${name}] done in ${Date.now() - started} ms`, JSON.stringify(result));
    } catch (err) {
      console.error(`[${name}] failed:`, err instanceof Error ? err.message : err);
    }
  });
  crons.push(cron);
  console.log(`scheduled ${name} (${job.schedule}) next: ${cron.nextRun()?.toISOString()}`);
}

// First start on an empty database: fill it now instead of waiting for the schedules.
void bootstrap(sql, (m) => console.log(m));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    crons.forEach((c) => c.stop());
    void sql.end({ timeout: 5 }).then(() => process.exit(0));
  });
}
