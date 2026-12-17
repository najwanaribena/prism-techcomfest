import { type NextRequest } from 'next/server';
import { getSessionUser } from '../../../../../../../lib/auth';
import { getDb } from '../../../../../../../lib/db';
import { handleApiError, jsonError, jsonOk } from '../../../../../../../lib/http';

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string; commentId: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return jsonError(401, 'unauthorized', 'Silakan masuk terlebih dahulu.');
    }
    const { id, commentId } = await context.params;
    const sql = getDb();

    const [comment] = await sql<{ author_id: string }[]>`
      SELECT author_id
      FROM forum_comments
      WHERE id = ${commentId}::uuid AND topic_id = ${id}::uuid
      LIMIT 1
    `;
    if (!comment) {
      return jsonError(404, 'not_found', 'Komentar tidak ditemukan.');
    }
    if (comment.author_id !== user.id) {
      return jsonError(403, 'forbidden', 'Anda hanya dapat menghapus komentar milik sendiri.');
    }

    await sql`DELETE FROM forum_comments WHERE id = ${commentId}::uuid`;
    return jsonOk({ data: { ok: true } });
  } catch (err) {
    return handleApiError(err);
  }
}
