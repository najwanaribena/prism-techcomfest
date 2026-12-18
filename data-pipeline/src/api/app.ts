// Assembles the PRISM Data API: versioned routes under /v1, OpenAPI spec at /openapi.json, docs at /docs.
import { OpenAPIHono } from '@hono/zod-openapi';
import { Scalar } from '@scalar/hono-api-reference';
import { getConnInfo } from '@hono/node-server/conninfo';
import { compress } from 'hono/compress';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import type { Sql } from '../db/client.ts';
import { cacheControlFor, clientKey, isLiveRoute, isPrivateIp, isValidApiKey, parseApiKeys, RateLimiter } from './http-policy.ts';
import { indicatorRoutes } from './routes/indicators.ts';
import { institutionRoutes } from './routes/institutions.ts';
import { metaRoutes } from './routes/meta.ts';
import { ocdsRoutes } from './routes/ocds.ts';
import { overviewRoutes } from './routes/overview.ts';
import { harvestRequestRoutes } from './routes/harvest-requests.ts';
import { realizationRoutes } from './routes/realization.ts';
import { regionRoutes } from './routes/regions.ts';
import { searchRoutes } from './routes/search.ts';
import { sirupRoutes } from './routes/sirup.ts';

export function createApp(sql: Sql) {
  // Precomputed responses (overview, indicator table) register here; the server warms them at start.
  const warmups: (() => Promise<void>)[] = [];
  const registerWarmup = (warm: () => Promise<void>) => warmups.push(warm);
  const app = new OpenAPIHono({
    // Invalid query/path parameters -> 400 with a readable message.
    defaultHook: (result, c) => {
      if (!result.success) {
        const message = result.error.issues.map((i) => `${i.path.join('.') || 'request'}: ${i.message}`).join('; ');
        return c.json({ error: { code: 'invalid_request', message } }, 400);
      }
    },
  });

  if (process.env.NODE_ENV !== 'test') app.use(logger());
  app.use(compress()); // gzip JSON responses above 1 KB
  // Read-only public data API: any web origin may read it.
  app.use(
    '/v1/*',
    cors({ origin: '*', allowMethods: ['GET'], allowHeaders: ['X-API-Key'], exposeHeaders: ['RateLimit-Remaining', 'Retry-After'] }),
  );

  // Optional API key. When API_KEYS is set, every /v1 request needs a valid X-API-Key header,
  // whatever its address: tunnels and the Docker port both arrive from private addresses, so
  // exempting those would let anyone through. /health, /docs and /openapi.json stay open.
  const apiKeys = parseApiKeys(process.env.API_KEYS);
  if (apiKeys.length > 0) {
    app.use('/v1/*', async (c, next) => {
      if (c.req.method === 'OPTIONS' || isValidApiKey(c.req.header('X-API-Key'), apiKeys)) return next();
      return c.json({ error: { code: 'unauthorized', message: 'Missing or invalid X-API-Key header' } }, 401);
    });
  }

  // Per-client rate limit. Requests from private addresses (the Next.js server or other containers
  // on the same Docker network, the host) are not limited unless they forward a client address.
  const trustProxy = process.env.TRUST_PROXY === '1';
  const general = new RateLimiter(Number(process.env.RATE_LIMIT_PER_MIN ?? 240));
  const live = new RateLimiter(Number(process.env.RATE_LIMIT_LIVE_PER_MIN ?? 30));
  app.use('/v1/*', async (c, next) => {
    let socketIp: string | undefined;
    try {
      socketIp = getConnInfo(c).remote.address;
    } catch {
      socketIp = undefined; // not running behind @hono/node-server (tests)
    }
    const key = clientKey(c.req.raw.headers, socketIp, trustProxy);
    if (key === 'unknown' || isPrivateIp(key)) return next();
    const limiter = isLiveRoute(c.req.path) ? live : general;
    const r = limiter.hit(`${limiter === live ? 'live' : 'all'}:${key}`);
    c.header('RateLimit-Remaining', String(r.remaining));
    if (!r.allowed) {
      c.header('Retry-After', String(Math.ceil(r.resetMs / 1000)));
      return c.json({ error: { code: 'rate_limited', message: 'Too many requests; try again shortly' } }, 429);
    }
    return next();
  });

  // Caching: successful responses get a Cache-Control matching how often their data changes.
  app.use('*', async (c, next) => {
    await next();
    if (c.res.headers.has('Cache-Control')) return;
    c.header('Cache-Control', c.res.status === 200 ? cacheControlFor(c.req.path) : 'no-store');
  });

  app.get('/health', async (c) => {
    await sql`select 1`;
    return c.json({ status: 'ok' });
  });

  app.route('/v1', indicatorRoutes(sql, registerWarmup));
  app.route('/v1', institutionRoutes(sql));
  app.route('/v1', metaRoutes(sql));
  app.route('/v1', ocdsRoutes(sql));
  app.route('/v1', overviewRoutes(sql, registerWarmup));
  app.route('/v1', searchRoutes(sql));
  app.route('/v1', regionRoutes(sql));
  app.route('/v1', harvestRequestRoutes(sql)); // before realizationRoutes: static /realization/harvest-requests path
  app.route('/v1', realizationRoutes(sql));
  app.route('/v1', sirupRoutes(sql));

  app.openAPIRegistry.registerComponent('securitySchemes', 'ApiKey', {
    type: 'apiKey',
    in: 'header',
    name: 'X-API-Key',
    description: 'Required only when the server is started with API_KEYS.',
  });
  app.doc31('/openapi.json', {
    openapi: '3.1.0',
    ...(apiKeys.length > 0 ? { security: [{ ApiKey: [] }] } : {}),
    info: {
      title: 'PRISM Data API — Public Resource Intelligence & Spending Monitor',
      version: '0.1.0',
      description:
        'Read-only API over Indonesian public procurement data (LKPP, SiRUP, OCDS/ICW, INAPROC). ' +
        'Every record carries provenance (source, ingestion run, fetch time). Planning values (pagu), ' +
        'award values, realisation values and catalogue prices are different things and are labelled as such.',
    },
  });
  app.get('/docs', Scalar({ url: '/openapi.json', pageTitle: 'PRISM Data API' }));

  app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Unknown endpoint' } }, 404));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: { code: 'internal_error', message: 'Internal server error' } }, 500);
  });

  return Object.assign(app, {
    /** Compute the precomputed responses now; safe to call repeatedly (keeps them and the DB cache warm). */
    warm: async () => {
      await Promise.all(warmups.map((w) => w()));
    },
  });
}
