import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { hashPassword } from '../../../../lib/auth';
import { getDb } from '../../../../lib/db';
import {
  issueVerificationCode,
  OTP_RESEND_COOLDOWN_SECONDS,
  VerificationError,
} from '../../../../lib/email-verification';
import { handleApiError, jsonError, jsonOk } from '../../../../lib/http';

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

interface ExistingUserRow {
  id: string;
  email_verified_at: string | null;
  google_sub: string | null;
}

export async function POST(request: NextRequest) {
  try {
    const raw = await request.json();
    const input = signupSchema.parse(raw);

    const sql = getDb();
    const [existing] = await sql<ExistingUserRow[]>`
      SELECT id, email_verified_at, google_sub
      FROM users
      WHERE email = ${input.email}
      LIMIT 1
    `;

    if (existing && (existing.email_verified_at || existing.google_sub)) {
      return jsonError(409, 'email_taken', 'Email ini sudah terdaftar. Silakan masuk.');
    }

    const passwordHash = await hashPassword(input.password);
    let user: { id: string; name: string; email: string };

    if (existing) {
      // Unverified account re-registering: refresh name & password and issue a verification code.
      const [updated] = await sql<{ id: string; name: string; email: string }[]>`
        UPDATE users
        SET name = ${input.name}, password_hash = ${passwordHash}
        WHERE id = ${existing.id}
        RETURNING id, name, email
      `;
      user = updated!;
    } else {
      const [created] = await sql<{ id: string; name: string; email: string }[]>`
        INSERT INTO users (name, email, password_hash, email_verified_at)
        VALUES (${input.name}, ${input.email}, ${passwordHash}, NULL)
        RETURNING id, name, email
      `;
      user = created!;
    }

    let resendAfterSeconds = OTP_RESEND_COOLDOWN_SECONDS;
    try {
      const issued = await issueVerificationCode(user);
      resendAfterSeconds = issued.resendAfterSeconds;
    } catch (err) {
      if (err instanceof VerificationError && err.code === 'resend_cooldown') {
        resendAfterSeconds = err.retryAfterSeconds ?? OTP_RESEND_COOLDOWN_SECONDS;
      } else if (err instanceof VerificationError) {
        return jsonError(err.status, err.code, err.message);
      } else {
        throw err;
      }
    }

    return jsonOk(
      {
        data: {
          email: user.email,
          verification_required: true,
          resend_after_seconds: resendAfterSeconds,
        },
      },
      existing ? 200 : 201
    );
  } catch (err) {
    return handleApiError(err);
  }
}
