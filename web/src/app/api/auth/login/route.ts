import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { attachSessionCookie, createSession, verifyPassword } from '../../../../lib/auth';
import { getDb } from '../../../../lib/db';
import { handleApiError, jsonError, jsonOk } from '../../../../lib/http';

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Format email tidak valid.'),
  password: z.string().min(1, 'Kata sandi wajib diisi.'),
});

interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string | null;
  google_sub: string | null;
  email_verified_at: string | null;
  created_at: string;
  avatar_url: string | null;
}

export async function POST(request: NextRequest) {
  try {
    const raw = await request.json();
    const input = loginSchema.parse(raw);

    const sql = getDb();
    const rows = await sql<UserRow[]>`
      SELECT id, name, email, password_hash, google_sub, email_verified_at, created_at, avatar_url
      FROM users
      WHERE email = ${input.email}
      LIMIT 1
    `;
    const user = rows[0];
    if (!user) {
      return jsonError(401, 'invalid_credentials', 'Email atau kata sandi salah.');
    }

    if (!user.password_hash) {
      return jsonError(401, 'google_account', 'Akun ini dibuat dengan Google. Pilih "Masuk dengan Google".');
    }

    const ok = await verifyPassword(input.password, user.password_hash);
    if (!ok) {
      return jsonError(401, 'invalid_credentials', 'Email atau kata sandi salah.');
    }

    if (!user.email_verified_at) {
      return NextResponse.json(
        {
          error: {
            code: 'email_unverified',
            message: 'Email belum diverifikasi. Masukkan kode 6 digit dari email Anda atau kirim ulang kode.',
          },
          email: user.email,
        },
        { status: 403 }
      );
    }

    const { rawToken, expiresAt } = await createSession(user.id);
    const res = jsonOk({
      data: {
        id: user.id,
        name: user.name,
        email: user.email,
        created_at: user.created_at,
        has_password: Boolean(user.password_hash),
        has_google: Boolean(user.google_sub),
        avatar_url: user.avatar_url ?? null,
      },
    });
    const proto = request.headers.get('x-forwarded-proto');
    attachSessionCookie(res, rawToken, expiresAt, proto ? `${proto}://host` : request.url);
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
