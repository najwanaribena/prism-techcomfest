// Command line entry point.
//   node src/cli.ts migrate              apply pending SQL migrations
//   node src/cli.ts jobs                 list pipeline jobs
//   node src/cli.ts bootstrap            fill empty tables (the worker also does this on start)
//   node src/cli.ts run <job> [args…] [<job> [args…]]…
//        run jobs now; words that are not job names are arguments for the job before them,
//        e.g. run lkpp:institutions lkpp:aggregates   or   run ocds:import 2023 2022
//   node src/cli.ts harvest-daemon       process on-demand INAPROC harvest requests until stopped
import { sql } from './db/client.ts';
import { migrate } from './db/migrate.ts';
import { bootstrap } from './bootstrap.ts';
import { jobs } from './jobs.ts';
import { runHarvestDaemon } from './pipelines/inaproc/harvest-requests.ts';

const [command, ...args] = process.argv.slice(2);

async function main(): Promise<number> {
  switch (command) {
    case 'migrate':
      await migrate(sql);
      return 0;
    case 'bootstrap':
      await bootstrap(sql);
      return 0;
    case 'jobs':
      for (const [name, job] of Object.entries(jobs)) {
        console.log(`${name.padEnd(22)} ${(job.schedule ?? 'manual').padEnd(12)} ${job.description}`);
      }
      return 0;
    case 'run': {
      if (args.length === 0 || !jobs[args[0]!]) {
        throw new Error(`Usage: run <job> [args...]. Jobs: ${Object.keys(jobs).join(', ')}`);
      }
      const plan: { name: string; args: string[] }[] = [];
      for (const word of args) {
        if (jobs[word]) plan.push({ name: word, args: [] });
        else plan.at(-1)!.args.push(word);
      }
      for (const step of plan) {
        console.log(`> ${step.name} ${step.args.join(' ')}`);
        console.log(JSON.stringify(await jobs[step.name]!.run(sql, step.args), null, 2));
      }
      return 0;
    }
    case 'harvest-daemon':
      await runHarvestDaemon(sql, { pollMs: Number(process.env.HARVEST_POLL_MS ?? 5000) });
      return 0;
    default:
      console.log('Commands: migrate | jobs | bootstrap | run <job> [<job> ...] | harvest-daemon');
      return command ? 1 : 0;
  }
}

main()
  .then((code) => (process.exitCode = code))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => sql.end({ timeout: 5 }));
