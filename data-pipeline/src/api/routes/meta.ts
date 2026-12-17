import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Sql } from '../../db/client.ts';
import { IngestionRunSchema, SourceSchema } from '../schemas.ts';

const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);
const int = (v: unknown) => (v === null || v === undefined ? null : Number(v));

const sourcesRoute = createRoute({
  method: 'get',
  path: '/meta/sources',
  tags: ['Meta'],
  summary: 'Data sources, licences and freshness',
  description: 'Every source the data comes from, its licence/terms, and when it was last ingested successfully.',
  responses: {
    200: { description: 'Sources', content: { 'application/json': { schema: z.object({ data: z.array(SourceSchema) }) } } },
  },
});

const runsRoute = createRoute({
  method: 'get',
  path: '/meta/ingestion-runs',
  tags: ['Meta'],
  summary: 'Recent ingestion runs',
  description: 'Log of pipeline jobs (newest first): what was fetched, from where, how many rows, and any error.',
  request: {
    query: z.object({
      source: z.string().optional().openapi({ example: 'lkpp_portal' }),
      status: z.enum(['running', 'succeeded', 'failed', 'skipped']).optional(),
      limit: z.coerce.number().int().min(1).max(200).default(50),
    }),
  },
  responses: {
    200: { description: 'Runs', content: { 'application/json': { schema: z.object({ data: z.array(IngestionRunSchema) }) } } },
  },
});

export function metaRoutes(sql: Sql) {
  const app = new OpenAPIHono();

  app.openapi(sourcesRoute, async (c) => {
    const rows = await sql`
      select s.*, (select max(finished_at) from ingestion_runs r where r.source_id = s.id and r.status in ('succeeded', 'skipped')) as last_success_at
      from sources s order by s.id`;
    return c.json(
      {
        data: rows.map((s) => ({
          id: s.id,
          name: s.name,
          publisher: s.publisher,
          is_official: s.is_official,
          homepage_url: s.homepage_url,
          license: s.license,
          license_url: s.license_url,
          access_method: s.access_method,
          notes: s.notes,
          last_success_at: iso(s.last_success_at),
        })),
      },
      200,
    );
  });

  app.openapi(runsRoute, async (c) => {
    const { source, status, limit } = c.req.valid('query');
    const rows = await sql`
      select id, source_id, job, status, started_at, finished_at, rows_read, rows_upserted, rows_rejected,
             artifact_url, artifact_sha256, message
      from ingestion_runs
      where (${source ?? null}::text is null or source_id = ${source ?? null})
        and (${status ?? null}::text is null or status = ${status ?? null})
      order by started_at desc limit ${limit}`;
    return c.json(
      {
        data: rows.map((r) => ({
          id: Number(r.id),
          source_id: r.source_id,
          job: r.job,
          status: r.status,
          started_at: iso(r.started_at)!,
          finished_at: iso(r.finished_at),
          rows_read: int(r.rows_read),
          rows_upserted: int(r.rows_upserted),
          rows_rejected: int(r.rows_rejected),
          artifact_url: r.artifact_url,
          artifact_sha256: r.artifact_sha256,
          message: r.message,
        })),
      },
      200,
    );
  });

  return app;
}
