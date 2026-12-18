// On-demand INAPROC harvest requests:
//   POST /v1/realization/harvest-requests        ask for an institution/year table or one package detail
//   GET  /v1/realization/harvest-requests/{id}   status of a request
//   GET  /v1/realization/harvest-requests/{id}/rows   rows captured so far by a running table harvest
// The API only records the request. The harvester process (node src/cli.ts harvest-daemon) runs
// queued requests one at a time with signed HTTP fetches; see pipelines/inaproc/harvest-requests.ts.
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Sql } from '../../db/client.ts';
import {
  enqueueDetailRequest,
  enqueueScopeRequest,
  FAILED_COOLDOWN_MINUTES,
  HarvestRequestError,
  readHarvestRequest,
  readHarvestRequestRows,
} from '../../pipelines/inaproc/harvest-requests.ts';
import { ErrorSchema } from '../schemas.ts';

export const HARVEST_REQUEST_NOTES = [
  'A request only queues work. A separate harvester process queries the public data.inaproc.id Realisasi dashboard API (signed HTTP fetch, no browser) and processes requests one at a time, oldest first, with a polite delay between source requests. Poll the request until status is done or failed, then reload the data endpoint.',
  'kind=scope loads the whole Realisasi table of one institution and budget year (same rows as the "Download CSV" export). kind=detail captures one package detail (E-Katalog 6.0 items, or Tender detail + schedule).',
  `status=done with id=null means the data was already loaded and nothing was queued. A failed target is answered with its failure for ${FAILED_COOLDOWN_MINUTES} minutes before it can be queued again.`,
];

const HarvestRequestSchema = z
  .object({
    id: z.number().int().nullable().openapi({ description: 'null when nothing was queued (already loaded)' }),
    kind: z.enum(['scope', 'detail']),
    institution_code: z.string().nullable(),
    year: z.number().int().nullable(),
    kode_paket: z.string().nullable(),
    detail_kind: z.enum(['ekatalog', 'tender']).nullable(),
    status: z.enum(['queued', 'running', 'done', 'failed']),
    queue_position: z.number().int().nullable().openapi({ description: '1 = running or next; null when finished' }),
    progress: z
      .object({ rows_captured: z.number().int(), rows_total: z.number().int().nullable(), pages: z.number().int() })
      .nullable()
      .openapi({ description: 'Running table harvest: rows captured so far of the dashboard total' }),
    preview: z
      .array(z.record(z.string(), z.unknown()))
      .nullable()
      .openapi({
        description:
          'Running table harvest: first dashboard page (≤100 rows: kode_paket, nama_paket, nama_satuan_kerja, nama_penyedia, sumber_transaksi, status_paket, total_nilai) as captured, before validation. Provisional; show it labelled as incomplete.',
      }),
    requested_at: z.string().nullable(),
    started_at: z.string().nullable(),
    finished_at: z.string().nullable(),
    message: z.string().nullable().openapi({ description: 'Job summary or error of the last attempt' }),
  })
  .openapi('HarvestRequest');

const ResponseSchema = z.object({ data: HarvestRequestSchema, notes: z.array(z.string()) });

const PROVISIONAL_ROWS_NOTES = [
  'Rows captured so far by a running table harvest, in dashboard order, before validation. Provisional and incomplete: label them as such. Empty when the request is not a running scope request; once it is done, read the loaded table from /v1/realization instead.',
];

const RowsResponseSchema = z
  .object({
    data: z.array(z.record(z.string(), z.unknown())).openapi({
      description: 'kode_paket, nama_paket, nama_satuan_kerja, nama_penyedia, sumber_transaksi, status_paket, total_nilai',
    }),
    meta: z.object({
      loaded: z.number().int().openapi({ description: 'Rows captured so far (pageable total)' }),
      rows_total: z.number().int().nullable().openapi({ description: 'Dashboard total for the whole table' }),
      offset: z.number().int(),
      limit: z.number().int(),
      status: z.enum(['queued', 'running', 'done', 'failed']),
    }),
    notes: z.array(z.string()),
  })
  .openapi('HarvestProvisionalRows');

const BodySchema = z
  .object({
    institution: z
      .string()
      .regex(/^[A-Za-z]{1,3}\d{1,5}$/)
      .optional()
      .openapi({ example: 'D10', description: 'K/L/PD code: request the Realisasi table of this institution' }),
    year: z.number().int().min(2018).max(2100).optional().openapi({ description: 'With institution. Default: newest loaded year' }),
    kode_paket: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,80}$/)
      .optional()
      .openapi({ example: '01JYEH8M8Y1DT4XS7S3ZMGNKKM', description: 'Request the detail of one loaded package' }),
  })
  .refine((b) => (b.institution ? 1 : 0) + (b.kode_paket ? 1 : 0) === 1, {
    message: 'send either institution (with optional year) or kode_paket',
  })
  .openapi('HarvestRequestBody');

export function harvestRequestRoutes(sql: Sql) {
  const app = new OpenAPIHono({
    defaultHook: (result, c) => {
      if (!result.success) {
        const message = result.error.issues[0]?.message ?? 'invalid request';
        return c.json({ error: { code: 'invalid_request', message } }, 400);
      }
    },
  });

  app.openapi(
    createRoute({
      method: 'post',
      path: '/realization/harvest-requests',
      tags: ['Realization (INAPROC)'],
      summary: 'Queue an on-demand INAPROC harvest (institution table or one package detail)',
      description: HARVEST_REQUEST_NOTES.map((n) => `- ${n}`).join('\n'),
      request: { body: { content: { 'application/json': { schema: BodySchema } }, required: true } },
      responses: {
        200: { description: 'Already loaded, already queued, or recently failed', content: { 'application/json': { schema: ResponseSchema } } },
        202: { description: 'Queued', content: { 'application/json': { schema: ResponseSchema } } },
        400: { description: 'Invalid body', content: { 'application/json': { schema: ErrorSchema } } },
        404: { description: 'Unknown institution, or package not loaded', content: { 'application/json': { schema: ErrorSchema } } },
        422: { description: 'Year out of range, or the package source has no detail view', content: { 'application/json': { schema: ErrorSchema } } },
        503: { description: 'Queue full', content: { 'application/json': { schema: ErrorSchema } } },
      },
    }),
    async (c) => {
      c.header('Cache-Control', 'no-store');
      const body = c.req.valid('json');
      try {
        const { view, created } = body.institution
          ? await enqueueScopeRequest(sql, { institution: body.institution, year: body.year })
          : await enqueueDetailRequest(sql, { kode_paket: body.kode_paket! });
        return c.json({ data: view, notes: HARVEST_REQUEST_NOTES }, created ? 202 : 200);
      } catch (err) {
        if (err instanceof HarvestRequestError) {
          return c.json({ error: { code: err.code, message: err.message } }, err.status);
        }
        throw err;
      }
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/realization/harvest-requests/{id}',
      tags: ['Realization (INAPROC)'],
      summary: 'Status of an on-demand INAPROC harvest request',
      request: { params: z.object({ id: z.coerce.number().int().min(1).openapi({ example: 1 }) }) },
      responses: {
        200: { description: 'Request status', content: { 'application/json': { schema: ResponseSchema } } },
        404: { description: 'Unknown request', content: { 'application/json': { schema: ErrorSchema } } },
      },
    }),
    async (c) => {
      c.header('Cache-Control', 'no-store');
      const { id } = c.req.valid('param');
      const view = await readHarvestRequest(sql, id);
      if (!view) return c.json({ error: { code: 'not_found', message: `harvest request ${id} not found` } }, 404);
      return c.json({ data: view, notes: HARVEST_REQUEST_NOTES }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/realization/harvest-requests/{id}/rows',
      tags: ['Realization (INAPROC)'],
      summary: 'Rows captured so far by a running table harvest (provisional, paged)',
      description: PROVISIONAL_ROWS_NOTES[0],
      request: {
        params: z.object({ id: z.coerce.number().int().min(1).openapi({ example: 1 }) }),
        query: z.object({
          offset: z.coerce.number().int().min(0).default(0),
          limit: z.coerce.number().int().min(1).max(100).default(20),
        }),
      },
      responses: {
        200: { description: 'Provisional rows', content: { 'application/json': { schema: RowsResponseSchema } } },
        404: { description: 'Unknown request', content: { 'application/json': { schema: ErrorSchema } } },
      },
    }),
    async (c) => {
      c.header('Cache-Control', 'no-store');
      const { id } = c.req.valid('param');
      const { offset, limit } = c.req.valid('query');
      const page = await readHarvestRequestRows(sql, id, { offset, limit });
      if (!page) return c.json({ error: { code: 'not_found', message: `harvest request ${id} not found` } }, 404);
      return c.json(
        {
          data: page.rows,
          meta: { loaded: page.loaded, rows_total: page.request.progress?.rows_total ?? null, offset, limit, status: page.request.status },
          notes: PROVISIONAL_ROWS_NOTES,
        },
        200,
      );
    },
  );

  return app;
}
