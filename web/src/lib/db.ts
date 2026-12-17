import postgres, { type Sql } from 'postgres';

export class DatabaseUnavailableError extends Error {
  constructor(
    message = 'Database web belum dikonfigurasi. Atur DATABASE_URL untuk mengaktifkan fitur akun dan forum.'
  ) {
    super(message);
    this.name = 'DatabaseUnavailableError';
  }
}

declare global {
  var __prismWebSql: Sql | undefined;
}

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

export function getDb(): Sql {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new DatabaseUnavailableError();
  }
  if (!globalThis.__prismWebSql) {
    globalThis.__prismWebSql = postgres(url, {
      max: 10,
      idle_timeout: 20,
      connect_timeout: 10,
    });
  }
  return globalThis.__prismWebSql;
}
