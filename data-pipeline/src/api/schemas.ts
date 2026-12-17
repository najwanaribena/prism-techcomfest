// Shared response schemas. They validate nothing at runtime on the way out; they exist so the
// OpenAPI document (and /docs) describes exactly what the API returns.
import { z } from '@hono/zod-openapi';

export const ErrorSchema = z
  .object({ error: z.object({ code: z.string(), message: z.string() }) })
  .openapi('Error');

export const PageMetaSchema = z
  .object({
    total: z.number().int().openapi({ description: 'Total rows matching the filters' }),
    limit: z.number().int(),
    offset: z.number().int(),
  })
  .openapi('PageMeta');

export const PaginationQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50).openapi({ description: 'Max 200' }),
  offset: z.coerce.number().int().min(0).default(0),
});

export const SourceRefSchema = z
  .object({
    source_id: z.string().openapi({ example: 'lkpp_portal' }),
    ingestion_run_id: z.number().int().nullable(),
    fetched_at: z.string().nullable().openapi({ description: 'When our pipeline fetched the data (ISO 8601)' }),
  })
  .openapi('SourceRef');

export const InstitutionKind = z
  .enum(['kementerian', 'lembaga', 'provinsi', 'kabupaten', 'kota', 'lainnya'])
  .openapi('InstitutionKind');

export const InstitutionSchema = z
  .object({
    code: z.string().openapi({ example: 'D142', description: 'LKPP K/L/PD code (same as SiRUP idKldi and OCDS buyer.id)' }),
    name: z.string().openapi({ example: 'Pemerintah Daerah Kabupaten Tegal' }),
    kind: InstitutionKind.nullable(),
    code_prefix: z.string().openapi({ example: 'D' }),
    provenance: SourceRefSchema,
  })
  .openapi('Institution');

export const AggregateSchema = z
  .object({
    dataset: z.string().openapi({ example: 'nilai-perencanaan-dan-realisasi-pbj-tahun-2025' }),
    year: z.number().int(),
    metric: z.string().openapi({ example: 'rup_value_idr' }),
    value: z.number().nullable().openapi({ description: 'Rupiah. null = not available in the source' }),
    name_in_source: z.string(),
    provenance: SourceRefSchema,
  })
  .openapi('InstitutionAggregate');

export const AliasSchema = z
  .object({
    source_id: z.string(),
    alias: z.string(),
    method: z.enum(['exact', 'rule', 'manual', 'unmatched']),
    evidence: z.string().nullable(),
  })
  .openapi('InstitutionAlias');

export const InstitutionDetailSchema = InstitutionSchema.extend({
  aliases: z.array(AliasSchema),
  aggregates: z.array(AggregateSchema),
}).openapi('InstitutionDetail');

export const SourceSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    publisher: z.string(),
    is_official: z.boolean(),
    homepage_url: z.string(),
    license: z.string().nullable(),
    license_url: z.string().nullable(),
    access_method: z.string(),
    notes: z.string().nullable(),
    last_success_at: z.string().nullable().openapi({ description: 'Last successful ingestion run for this source' }),
  })
  .openapi('Source');

export const IngestionRunSchema = z
  .object({
    id: z.number().int(),
    source_id: z.string(),
    job: z.string(),
    status: z.enum(['running', 'succeeded', 'failed', 'skipped']),
    started_at: z.string(),
    finished_at: z.string().nullable(),
    rows_read: z.number().int().nullable(),
    rows_upserted: z.number().int().nullable(),
    rows_rejected: z.number().int().nullable(),
    artifact_url: z.string().nullable(),
    artifact_sha256: z.string().nullable(),
    message: z.string().nullable(),
  })
  .openapi('IngestionRun');
