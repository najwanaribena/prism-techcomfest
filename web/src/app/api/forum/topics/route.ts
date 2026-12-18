import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { getSessionUser } from '../../../../lib/auth';
import { getDb } from '../../../../lib/db';
import { handleApiError, jsonError, jsonOk } from '../../../../lib/http';
import type { ForumCategory, ForumEntityType, ForumTopic } from '../../../../types/forum';

const CATEGORIES = ['umum', 'instansi', 'tender', 'rup', 'realisasi', 'penyedia'] as const;
const ENTITY_TYPES = ['instansi', 'tender', 'rup', 'realisasi', 'penyedia'] as const;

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
    .max(12000, 'Isi diskusi maksimal 12000 karakter.'),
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
    const sort = sp.get('sort')?.trim() || 'newest';
    const mine = sp.get('mine') === '1';
    const voted = sp.get('voted') === '1';
    const limit = Math.min(Math.max(Number(sp.get('limit') ?? 20) || 20, 1), 100);
    const offset = Math.max(Number(sp.get('offset') ?? 0) || 0, 0);

    const validCategory =
      category && (CATEGORIES as readonly string[]).includes(category) ? category : null;
    const validEntityType =
      entityType && (ENTITY_TYPES as readonly string[]).includes(entityType) ? entityType : null;
    const pattern = q && q.length >= 2 ? `%${q}%` : null;

    const viewer = await getSessionUser().catch(() => null);
    const viewerId = viewer?.id ?? null;

    if ((mine || voted) && !viewerId) {
      return jsonOk({ data: [], meta: { total: 0, limit, offset } });
    }

    const sql = getDb();

    const [countRow] = await sql<{ total: string }[]>`
      SELECT count(*)::text AS total
      FROM forum_topics t
      WHERE (${validCategory}::text IS NULL OR t.category = ${validCategory})
        AND (${validEntityType}::text IS NULL OR t.entity_type = ${validEntityType})
        AND (${entityId ?? null}::text IS NULL OR t.entity_id = ${entityId ?? null})
        AND (${pattern}::text IS NULL OR t.title ILIKE ${pattern} OR t.body ILIKE ${pattern} OR coalesce(t.entity_label, '') ILIKE ${pattern})
        AND (${!mine} OR t.author_id = ${viewerId}::uuid)
        AND (${!voted} OR EXISTS (
          SELECT 1 FROM forum_topic_votes fv
          WHERE fv.topic_id = t.id AND fv.user_id = ${viewerId}::uuid
        ))
    `;

    const orderBy =
      sort === 'popular'
        ? sql`(coalesce(v.vote_count, 0) * 2 + coalesce(c.comment_count, 0)) DESC, t.created_at DESC`
        : sort === 'active'
          ? sql`t.updated_at DESC`
          : sql`t.created_at DESC`;

    const rows = await sql<ForumTopic[]>`
      SELECT
        t.id,
        t.author_id,
        u.name AS author_name,
        u.avatar_url AS author_avatar_url,
        (u.email LIKE '%@demo.prism.local') AS author_is_demo,
        t.title,
        t.body,
        t.category,
        t.entity_type,
        t.entity_id,
        t.entity_label,
        coalesce(c.comment_count, 0)::int AS comment_count,
        coalesce(v.vote_count, 0)::int AS vote_count,
        (${viewerId}::uuid IS NOT NULL AND EXISTS (
          SELECT 1 FROM forum_topic_votes mv
          WHERE mv.topic_id = t.id AND mv.user_id = ${viewerId}::uuid
        )) AS voted_by_me,
        t.created_at,
        t.updated_at
      FROM forum_topics t
      JOIN users u ON u.id = t.author_id
      LEFT JOIN (
        SELECT topic_id, count(*)::int AS comment_count
        FROM forum_comments
        GROUP BY topic_id
      ) c ON c.topic_id = t.id
      LEFT JOIN (
        SELECT topic_id, count(*)::int AS vote_count
        FROM forum_topic_votes
        GROUP BY topic_id
      ) v ON v.topic_id = t.id
      WHERE (${validCategory}::text IS NULL OR t.category = ${validCategory})
        AND (${validEntityType}::text IS NULL OR t.entity_type = ${validEntityType})
        AND (${entityId ?? null}::text IS NULL OR t.entity_id = ${entityId ?? null})
        AND (${pattern}::text IS NULL OR t.title ILIKE ${pattern} OR t.body ILIKE ${pattern} OR coalesce(t.entity_label, '') ILIKE ${pattern})
        AND (${!mine} OR t.author_id = ${viewerId}::uuid)
        AND (${!voted} OR EXISTS (
          SELECT 1 FROM forum_topic_votes fv
          WHERE fv.topic_id = t.id AND fv.user_id = ${viewerId}::uuid
        ))
      ORDER BY ${orderBy}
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
        ${user.avatar_url ?? null}::text AS author_avatar_url,
        false AS author_is_demo,
        title,
        body,
        category,
        entity_type,
        entity_id,
        entity_label,
        0::int AS comment_count,
        0::int AS vote_count,
        false AS voted_by_me,
        created_at,
        updated_at
    `;

    return jsonOk({ data: created }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
