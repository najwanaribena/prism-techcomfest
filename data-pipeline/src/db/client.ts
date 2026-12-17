import postgres from 'postgres';
import { config } from '../config.ts';

// One shared connection pool for the whole process.
// `postgres` uses tagged templates: values are always sent as parameters (no SQL injection).
export const sql = postgres(config.databaseUrl, {
  max: Number(process.env.DB_POOL_MAX ?? 10),
  // numeric/bigint come back as strings by default; money values can exceed 2^53, so keep them as strings.
  onnotice: () => {},
  // Set for the API only (compose.yml): no single request can hold the database for long.
  // The worker has no limit because imports and view refreshes legitimately take minutes.
  ...(process.env.DB_STATEMENT_TIMEOUT_MS
    ? { connection: { statement_timeout: Number(process.env.DB_STATEMENT_TIMEOUT_MS) } }
    : {}),
});

export type Sql = typeof sql;
