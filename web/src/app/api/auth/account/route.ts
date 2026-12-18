import { type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  clearSessionCookie,
  getSessionUser,
  hashPassword,
  verifyPassword,
} from '../../../../lib/auth';
import { getDb } from '../../../../lib/db';
import { handleApiError, jsonError, jsonOk } from '../../../../lib/http';
import type { AuthUser } from '../../../../types/forum';

const patchAccountSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Nama minimal 2 karakter.')
      .max(80, 'Nama maksimal 80 karakter.')
      .optional(),
    current_password: z.string().max(128).optional(),
    new_password: z
      .string()
      .min(8, 'Kata sandi baru minimal 8 karakter.')
      .max(128, 'Kata sandi maksimal 128 karakter.')
      .optional(),
  })
  .refine((d) => d.name !== undefined || d.new_password !== undefined, {
    message: 'Tidak ada perubahan yang dikirim.',
  });

const deleteAccountSchema = z.object({
  confirm_email: z.string().trim().toLowerCase().email('Masukkan alamat email Anda untuk konfirmasi.'),
});

export async function PATCH(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return jsonError(401, 'unauthorized', 'Silakan masuk terlebih dahulu.');
    }

    const raw = await request.json();
    const input = patchAccountSchema.parse(raw);
    const sql = getDb();

    if (input.new_password !== undefined) {
      const [row] = await sql<{ password_hash: string | null }[]>`
        SELECT password_hash FROM users WHERE id = ${sessionUser.id} LIMIT 1
      `;
      if (!row) {
        return jsonError(404, 'not_found', 'Akun tidak ditemukan.');
      }
      if (row.password_hash) {
        if (!input.current_password) {
          return jsonError(400, 'current_password_required', 'Masukkan kata sandi saat ini.');
        }
        const ok = await verifyPassword(input.current_password, row.password_hash);
        if (!ok) {
          return jsonError(400, 'invalid_password', 'Kata sandi saat ini salah.');
        }
      }
      const nextHash = await hashPassword(input.new_password);
      await sql`UPDATE users SET password_hash = ${nextHash} WHERE id = ${sessionUser.id}`;
    }

    if (input.name !== undefined) {
      await sql`UPDATE users SET name = ${input.name} WHERE id = ${sessionUser.id}`;
    }

    const [updated] = await sql<AuthUser[]>`
      SELECT id, name, email, created_at,
             (password_hash IS NOT NULL) AS has_password,
             (google_sub IS NOT NULL) AS has_google,
             avatar_url
      FROM users
      WHERE id = ${sessionUser.id}
      LIMIT 1
    `;

    return jsonOk({ data: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return jsonError(401, 'unauthorized', 'Silakan masuk terlebih dahulu.');
    }

    const raw = await request.json();
    const input = deleteAccountSchema.parse(raw);
    if (input.confirm_email !== sessionUser.email.toLowerCase()) {
      return jsonError(400, 'email_mismatch', 'Email konfirmasi tidak sesuai.');
    }

    const sql = getDb();
    await sql`DELETE FROM users WHERE id = ${sessionUser.id}`;

    const res = jsonOk({ data: { deleted: true } });
    clearSessionCookie(res);
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
