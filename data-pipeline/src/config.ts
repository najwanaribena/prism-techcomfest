import { fileURLToPath } from 'node:url';
// Central configuration, read once from environment variables.
// In Docker these come from compose.yml; locally from the repo-root .env file.

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

export const config = {
  databaseUrl: required('DATABASE_URL'),
  port: Number(process.env.PORT ?? 8000),
  // Folder where raw downloads (OCDS files, CSVs) are archived for provenance.
  rawDataDir: process.env.RAW_DATA_DIR ?? fileURLToPath(new URL('../data/raw', import.meta.url)),
  // Identifies our requests to source servers. Never put personal info here.
  userAgent: process.env.SOURCE_USER_AGENT ?? 'PRISM-DataPipeline/0.1 (public-data research)',
  // Minimum pause between requests to the same source, to stay polite.
  sourceDelayMs: Number(process.env.SOURCE_DELAY_MS ?? 1000),
  timezone: 'Asia/Jakarta',
} as const;
