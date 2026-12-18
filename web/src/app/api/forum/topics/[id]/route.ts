import { type NextRequest } from 'next/server';
import { getSessionUser } from '../../../../../lib/auth';
import { getDb } from '../../../../../lib/db';
import { handleApiError, jsonError, jsonOk } from '../../../../../lib/http';
import type { ForumComment, ForumTopic } from '../../../../../types/forum';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const viewer = await getSessionUser().catch(() => null);
    const viewerId = viewer?.id ?? null;
    const sql = getDb();

    const [topic] = await sql<ForumTopic[]>`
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
        (SELECT count(*)::int FROM forum_comments c WHERE c.topic_id = t.id) AS comment_count,
        (SELECT count(*)::int FROM forum_topic_votes v WHERE v.topic_id = t.id) AS vote_count,
        (${viewerId}::uuid IS NOT NULL AND EXISTS (
          SELECT 1 FROM forum_topic_votes mv
          WHERE mv.topic_id = t.id AND mv.user_id = ${viewerId}::uuid
        )) AS voted_by_me,
        t.created_at,
        t.updated_at
      FROM forum_topics t
      JOIN users u ON u.id = t.author_id
      WHERE t.id = ${id}::uuid
      LIMIT 1
    `;

    if (!topic) {
      return jsonError(404, 'not_found', 'Topik diskusi tidak ditemukan.');
    }

    const comments = await sql<ForumComment[]>`
      SELECT
        c.id,
        c.topic_id,
        c.parent_id,
        c.author_id,
        u.name AS author_name,
        u.avatar_url AS author_avatar_url,
        (u.email LIKE '%@demo.prism.local') AS author_is_demo,
        c.body,
        coalesce(v.vote_count, 0)::int AS vote_count,
        (${viewerId}::uuid IS NOT NULL AND EXISTS (
          SELECT 1 FROM forum_comment_votes mv
          WHERE mv.comment_id = c.id AND mv.user_id = ${viewerId}::uuid
        )) AS voted_by_me,
        c.created_at
      FROM forum_comments c
      JOIN users u ON u.id = c.author_id
      LEFT JOIN (
        SELECT comment_id, count(*)::int AS vote_count
        FROM forum_comment_votes
        GROUP BY comment_id
      ) v ON v.comment_id = c.id
      WHERE c.topic_id = ${id}::uuid
      ORDER BY c.created_at ASC
    `;

    return jsonOk({ data: { ...topic, comments } });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return jsonError(401, 'unauthorized', 'Silakan masuk terlebih dahulu.');
    }
    const { id } = await context.params;
    const sql = getDb();

    const [topic] = await sql<{ author_id: string }[]>`
      SELECT author_id FROM forum_topics WHERE id = ${id}::uuid LIMIT 1
    `;
    if (!topic) {
      return jsonError(404, 'not_found', 'Topik tidak ditemukan.');
    }
    if (topic.author_id !== user.id) {
      return jsonError(403, 'forbidden', 'Anda hanya dapat menghapus topik milik sendiri.');
    }

    await sql`DELETE FROM forum_topics WHERE id = ${id}::uuid`;
    return jsonOk({ data: { ok: true } });
  } catch (err) {
    return handleApiError(err);
  }
}
