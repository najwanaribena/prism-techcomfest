import { serve } from '@hono/node-server';
import { createApp } from './api/app.ts';
import { config } from './config.ts';
import { sql } from './db/client.ts';

const app = createApp(sql);
const server = serve({ fetch: app.fetch, port: config.port, hostname: '0.0.0.0' }, (info) => {
  console.log(`PRISM Data API listening on http://localhost:${info.port} (docs: /docs)`);
});

// Warm the precomputed responses so the first visitor after a (re)start does not wait for a cold
// database, then keep them fresh. Also keeps the pages they read in the database's memory.
const WARM_EVERY_MS = 60_000;
void app.warm();
const warmTimer = setInterval(() => void app.warm(), WARM_EVERY_MS);
warmTimer.unref();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    clearInterval(warmTimer);
    server.close();
    void sql.end({ timeout: 5 }).then(() => process.exit(0));
  });
}
