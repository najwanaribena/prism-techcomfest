import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { getSessionUser } from '../../../../../../lib/auth';
import { getDb } from '../../../../../../lib/db';
import { handleApiError, jsonError, jsonOk } from '../../../../../../lib/http';
import type { ForumComment } from '../../../../../../types/forum';

const commentSchema = z.object({
  body: z
    .string()
    .trim()
    .min(2, 'Komentar minimal 2 karakter.')
    .max(2000, 'Komentar maksimal 2000 karakter.'),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return jsonError(401, 'unauthorized', 'Silakan masuk terlebih dahulu untuk berkomentar.');
    }
    const { id } = await context.params;
    const raw = await request.json();
    const input = commentSchema.parse(raw);

    const sql = getDb();
    const [exists] = await sql<{ id: string }[]>`
      SELECT id FROM forum_topics WHERE id = ${id}::uuid LIMIT 1
    `;
    if (!exists) {
      return jsonError(404, 'not_found', 'Topik tidak ditemukan.');
    }

    const [comment] = await sql<ForumComment[]>`
      INSERT INTO forum_comments (topic_id, author_id, body)
      VALUES (${id}::uuid, ${user.id}, ${input.body})
      RETURNING
        id,
        topic_id,
        author_id,
        ${user.name}::text AS author_name,
        body,
        created_at
    `;

    await sql`UPDATE forum_topics SET updated_at = now() WHERE id = ${id}::uuid`;

    return jsonOk({ data: comment }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
