import { NextResponse, type NextRequest } from 'next/server';
import { getDb } from '../../../../../lib/db';
import { handleApiError, jsonError } from '../../../../../lib/http';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!UUID_RE.test(id)) {
      return jsonError(404, 'not_found', 'Gambar tidak ditemukan.');
    }

    const sql = getDb();
    const [row] = await sql<{ mime_type: string; data: Buffer }[]>`
      SELECT mime_type, data
      FROM forum_images
      WHERE id = ${id}::uuid
      LIMIT 1
    `;
    if (!row) {
      return jsonError(404, 'not_found', 'Gambar tidak ditemukan.');
    }

    const bytes = new Uint8Array(row.data);
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        'Content-Type': row.mime_type,
        'Content-Length': String(bytes.byteLength),
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
