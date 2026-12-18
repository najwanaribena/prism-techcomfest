import { type NextRequest } from 'next/server';
import { getSessionUser } from '../../../../lib/auth';
import { getDb } from '../../../../lib/db';
import { handleApiError, jsonError, jsonOk } from '../../../../lib/http';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

/** Detect image MIME type from magic bytes rather than trusting the client header alone. */
function detectImageMime(buf: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // GIF: GIF87a or GIF89a
  if (buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a') {
    return 'image/gif';
  }
  // WebP: RIFF....WEBP
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return jsonError(401, 'unauthorized', 'Silakan masuk terlebih dahulu untuk mengunggah gambar.');
    }

    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      return jsonError(400, 'invalid_request', 'Berkas gambar tidak ditemukan.');
    }
    if (file.size <= 0) {
      return jsonError(400, 'invalid_request', 'Berkas gambar kosong.');
    }
    if (file.size > MAX_IMAGE_BYTES) {
      return jsonError(400, 'file_too_large', 'Ukuran gambar maksimal 5 MB.');
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const mime = detectImageMime(buffer);
    if (!mime) {
      return jsonError(400, 'unsupported_type', 'Format gambar harus PNG, JPG, WebP, atau GIF.');
    }

    const sql = getDb();
    const [row] = await sql<{ id: string }[]>`
      INSERT INTO forum_images (uploader_id, mime_type, size_bytes, data)
      VALUES (${user.id}, ${mime}, ${buffer.length}, ${buffer})
      RETURNING id
    `;

    return jsonOk(
      {
        data: {
          id: row!.id,
          url: `/api/forum/images/${row!.id}`,
          mime_type: mime,
          size_bytes: buffer.length,
        },
      },
      201
    );
  } catch (err) {
    return handleApiError(err);
  }
}
