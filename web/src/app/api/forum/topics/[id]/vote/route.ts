import { type NextRequest } from 'next/server';
import { getSessionUser } from '../../../../../../lib/auth';
import { getDb } from '../../../../../../lib/db';
import { handleApiError, jsonError, jsonOk } from '../../../../../../lib/http';

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return jsonError(401, 'unauthorized', 'Silakan masuk terlebih dahulu untuk memberi dukungan.');
    }
    const { id } = await context.params;
    const sql = getDb();

    const [exists] = await sql<{ id: string }[]>`
      SELECT id FROM forum_topics WHERE id = ${id}::uuid LIMIT 1
    `;
    if (!exists) {
      return jsonError(404, 'not_found', 'Topik tidak ditemukan.');
    }

    // Toggle vote: delete if already voted, otherwise insert.
    const removed = await sql<{ topic_id: string }[]>`
      DELETE FROM forum_topic_votes
      WHERE topic_id = ${id}::uuid AND user_id = ${user.id}::uuid
      RETURNING topic_id
    `;
    let voted = false;
    if (removed.length === 0) {
      await sql`
        INSERT INTO forum_topic_votes (topic_id, user_id)
        VALUES (${id}::uuid, ${user.id}::uuid)
        ON CONFLICT DO NOTHING
      `;
      voted = true;
    }

    const [countRow] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM forum_topic_votes WHERE topic_id = ${id}::uuid
    `;

    return jsonOk({
      data: {
        voted,
        vote_count: countRow?.n ?? 0,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
