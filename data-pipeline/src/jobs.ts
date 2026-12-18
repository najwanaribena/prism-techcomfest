// Registry of pipeline jobs, shared by the CLI (manual runs) and the worker (scheduled runs).
import type { Sql } from './db/client.ts';
import { harvestInaprocDashboard, harvestInaprocDetails } from './pipelines/inaproc/harvest.ts';
import { processHarvestRequests } from './pipelines/inaproc/harvest-requests.ts';
import { importInaprocRealisasi } from './pipelines/inaproc/realisasi.ts';
import { importLkppAggregates } from './pipelines/lkpp/aggregates.ts';
import { importInstitutions } from './pipelines/lkpp/institutions.ts';
import { applyManualAliases } from './pipelines/lkpp/manual-aliases.ts';
import { importOcds, refreshOcdsSummaries } from './pipelines/ocds/import.ts';
import { importSirupPackages } from './pipelines/sirup/packages.ts';

export interface Job {
  description: string;
  /** Cron expression in Asia/Jakarta time, or null = manual only. */
  schedule: string | null;
  /** `args` are extra CLI arguments (e.g. which years to import); scheduled runs pass none. */
  run: (sql: Sql, args: string[]) => Promise<unknown>;
}

export const jobs: Record<string, Job> = {
  'lkpp:institutions': {
    description: 'Official K/L/PD list from Portal Satu Data LKPP (/api/klpd)',
    schedule: '0 4 * * *', // daily 04:00 WIB
    run: importInstitutions,
  },
  'lkpp:aggregates': {
    description: 'Per-institution aggregate CSVs (RUP vs realisasi, PDN) from Portal Satu Data LKPP, then manual aliases + relink',
    schedule: '15 4 * * *', // daily 04:15 WIB, after institutions
    // Then apply the team's approved manual mappings and relink names that were unmatched before.
    run: async (sql) => ({ datasets: await importLkppAggregates(sql), ...(await applyManualAliases(sql)) }),
  },
  'lkpp:manual-aliases': {
    description: 'Apply team-approved name -> code mappings from src/curation/lkpp-manual-aliases.csv, then relink aggregates',
    schedule: null,
    run: applyManualAliases,
  },
  'ocds:import': {
    description: 'ICW OCDS tenders/awards/plans from the OCP Data Registry (args: file names, e.g. 2023 2022; default all)',
    schedule: '0 3 2 * *', // monthly, 2nd day 03:00 WIB (registry re-collects monthly); unchanged files are skipped
    run: importOcds,
  },
  'sirup:packages': {
    description: 'New SiRUP RUP packages, newest first, until already-stored ones (args: budget years; default current + next)',
    schedule: '7 * * * *', // hourly at :07 WIB
    run: importSirupPackages,
  },
  'inaproc:realisasi': {
    description: 'INAPROC Realisasi CSVs downloaded by hand into RAW_DATA_DIR/inbox/inaproc/realisasi/ (new files only)',
    schedule: '20 * * * *', // hourly at :20 WIB; only reads the local inbox folder
    run: importInaprocRealisasi,
  },
  'inaproc:harvest': {
    description:
      'Headful Chrome/CDP harvest of data.inaproc.id/realisasi tables for a queue of institutions/years. Args: --year=YYYY (--all | --institution=CODE[,CODE]) [--limit=N] [--refresh] [--delay-ms=N]. Needs Chrome on the host (xvfb-run on headless machines).',
    schedule: null,
    run: harvestInaprocDashboard,
  },
  'inaproc:harvest-details': {
    description:
      'Headful Chrome/CDP capture of Realisasi package detail responses (E-Katalog 6.0 items, Tender detail + jadwal). Args: [--year=YYYY] [--institution=CODE] [--kind=ekatalog|tender|all] [--limit=N] [--refresh]. Needs Chrome on the host.',
    schedule: null,
    run: harvestInaprocDetails,
  },
  'inaproc:harvest-requests': {
    description:
      'Process queued on-demand harvest requests (POST /v1/realization/harvest-requests) until the queue is empty. Args: [--max=N]. Needs Chrome; the harvester service runs this continuously (node src/cli.ts harvest-daemon).',
    schedule: null,
    run: processHarvestRequests,
  },
  'ocds:refresh-summaries': {
    description: 'Rebuild OCDS materialized views (runs automatically after ocds:import)',
    schedule: null,
    run: async (sql) => {
      const started = Date.now();
      await refreshOcdsSummaries(sql);
      return { refreshed: true, ms: Date.now() - started };
    },
  },
};
