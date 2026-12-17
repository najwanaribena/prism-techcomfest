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
    const sql = getDb();

    const [topic] = await sql<ForumTopic[]>`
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
      WHERE t.id = ${id}::uuid
      GROUP BY t.id, u.name
      LIMIT 1
    `;

    if (!topic) {
      return jsonError(404, 'not_found', 'Topik diskusi tidak ditemukan.');
    }

    const comments = await sql<ForumComment[]>`
      SELECT
        c.id,
        c.topic_id,
        c.author_id,
        u.name AS author_name,
        c.body,
        c.created_at
      FROM forum_comments c
      JOIN users u ON u.id = c.author_id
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
