import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { attachSessionCookie, createSession, hashPassword } from '../../../../lib/auth';
import { getDb } from '../../../../lib/db';
import { handleApiError, jsonError, jsonOk } from '../../../../lib/http';
import type { AuthUser } from '../../../../types/forum';

const signupSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Nama minimal 2 karakter.')
    .max(80, 'Nama maksimal 80 karakter.'),
  email: z.string().trim().toLowerCase().email('Format email tidak valid.').max(160),
  password: z
    .string()
    .min(8, 'Kata sandi minimal 8 karakter.')
    .max(128, 'Kata sandi maksimal 128 karakter.'),
});

export async function POST(request: NextRequest) {
  try {
    const raw = await request.json();
    const input = signupSchema.parse(raw);

    const sql = getDb();
    const existing = await sql`SELECT id FROM users WHERE email = ${input.email} LIMIT 1`;
    if (existing.length > 0) {
      return jsonError(409, 'email_taken', 'Email ini sudah terdaftar. Silakan masuk.');
    }

    const passwordHash = await hashPassword(input.password);
    const rows = await sql<AuthUser[]>`
      INSERT INTO users (name, email, password_hash)
      VALUES (${input.name}, ${input.email}, ${passwordHash})
      RETURNING id, name, email, created_at
    `;
    const user = rows[0];

    const { rawToken, expiresAt } = await createSession(user.id);
    const res = jsonOk({ data: user }, 201);
    const proto = request.headers.get('x-forwarded-proto');
    attachSessionCookie(res, rawToken, expiresAt, proto ? `${proto}://host` : request.url);
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
