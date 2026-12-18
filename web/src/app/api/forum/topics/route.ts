import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { getSessionUser } from '../../../../lib/auth';
import { getDb } from '../../../../lib/db';
import { handleApiError, jsonError, jsonOk } from '../../../../lib/http';
import type { ForumCategory, ForumEntityType, ForumTopic } from '../../../../types/forum';

const CATEGORIES = ['umum', 'instansi', 'tender', 'rup', 'penyedia'] as const;
const ENTITY_TYPES = ['instansi', 'tender', 'rup', 'penyedia'] as const;

const createTopicSchema = z.object({
  title: z
    .string()
    .trim()
    .min(5, 'Judul topik minimal 5 karakter.')
    .max(160, 'Judul topik maksimal 160 karakter.'),
  body: z
    .string()
    .trim()
    .min(10, 'Isi diskusi minimal 10 karakter.')
    .max(4000, 'Isi diskusi maksimal 4000 karakter.'),
  category: z.enum(CATEGORIES).default('umum'),
  entity_type: z.enum(ENTITY_TYPES).nullable().optional(),
  entity_id: z.string().trim().max(120).nullable().optional(),
  entity_label: z.string().trim().max(200).nullable().optional(),
});

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const category = sp.get('category')?.trim() as ForumCategory | undefined;
    const entityType = sp.get('entity_type')?.trim() as ForumEntityType | undefined;
    const entityId = sp.get('entity_id')?.trim() || undefined;
    const q = sp.get('q')?.trim() || undefined;
    const limit = Math.min(Math.max(Number(sp.get('limit') ?? 20) || 20, 1), 100);
    const offset = Math.max(Number(sp.get('offset') ?? 0) || 0, 0);

    const validCategory =
      category && (CATEGORIES as readonly string[]).includes(category) ? category : null;
    const validEntityType =
      entityType && (ENTITY_TYPES as readonly string[]).includes(entityType) ? entityType : null;
    const pattern = q && q.length >= 2 ? `%${q}%` : null;

    const sql = getDb();

    const [countRow] = await sql<{ total: string }[]>`
      SELECT count(*)::text AS total
      FROM forum_topics t
      WHERE (${validCategory}::text IS NULL OR t.category = ${validCategory})
        AND (${validEntityType}::text IS NULL OR t.entity_type = ${validEntityType})
        AND (${entityId ?? null}::text IS NULL OR t.entity_id = ${entityId ?? null})
        AND (${pattern}::text IS NULL OR t.title ILIKE ${pattern} OR t.body ILIKE ${pattern} OR coalesce(t.entity_label, '') ILIKE ${pattern})
    `;

    const rows = await sql<ForumTopic[]>`
      SELECT
        t.id,
        t.author_id,
        u.name AS author_name,
        t.title,
        t.body,
        t.category,
        t.entity_type,
        t.entity_id,
        t.entity_label,
        count(c.id)::int AS comment_count,
        t.created_at,
        t.updated_at
      FROM forum_topics t
      JOIN users u ON u.id = t.author_id
      LEFT JOIN forum_comments c ON c.topic_id = t.id
      WHERE (${validCategory}::text IS NULL OR t.category = ${validCategory})
        AND (${validEntityType}::text IS NULL OR t.entity_type = ${validEntityType})
        AND (${entityId ?? null}::text IS NULL OR t.entity_id = ${entityId ?? null})
        AND (${pattern}::text IS NULL OR t.title ILIKE ${pattern} OR t.body ILIKE ${pattern} OR coalesce(t.entity_label, '') ILIKE ${pattern})
      GROUP BY t.id, u.name
      ORDER BY t.updated_at DESC
      LIMIT ${limit}
      OFFSET ${offset}
    `;

    return jsonOk({
      data: rows,
      meta: { total: Number(countRow?.total ?? 0), limit, offset },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return jsonError(401, 'unauthorized', 'Silakan masuk terlebih dahulu untuk membuat topik.');
    }

    const raw = await request.json();
    const input = createTopicSchema.parse(raw);

    const hasEntity = Boolean(input.entity_type && input.entity_id);
    const entityType = hasEntity ? input.entity_type! : null;
    const entityId = hasEntity ? input.entity_id! : null;
    const entityLabel = hasEntity ? (input.entity_label || null) : null;
    const category = hasEntity && input.category === 'umum' ? input.entity_type! : input.category;

    const sql = getDb();
    const [created] = await sql<ForumTopic[]>`
      INSERT INTO forum_topics (author_id, title, body, category, entity_type, entity_id, entity_label)
      VALUES (${user.id}, ${input.title}, ${input.body}, ${category}, ${entityType}, ${entityId}, ${entityLabel})
      RETURNING
        id,
        author_id,
        ${user.name}::text AS author_name,
        title,
        body,
        category,
        entity_type,
        entity_id,
        entity_label,
        0::int AS comment_count,
        created_at,
        updated_at
    `;

    return jsonOk({ data: created }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
