import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getDb } from '../../../../lib/db';
import {
  issueVerificationCode,
  OTP_RESEND_COOLDOWN_SECONDS,
  VerificationError,
} from '../../../../lib/email-verification';
import { handleApiError, jsonError, jsonOk } from '../../../../lib/http';

const resendSchema = z.object({
  email: z.string().trim().toLowerCase().email('Format email tidak valid.').max(160),
});

interface UserRow {
  id: string;
  name: string;
  email: string;
  email_verified_at: string | null;
}

export async function POST(request: NextRequest) {
  try {
    const raw = await request.json();
    const input = resendSchema.parse(raw);

    const sql = getDb();
    const [user] = await sql<UserRow[]>`
      SELECT id, name, email, email_verified_at
      FROM users
      WHERE email = ${input.email}
      LIMIT 1
    `;

    if (user?.email_verified_at) {
      return jsonError(409, 'already_verified', 'Email ini sudah terverifikasi. Silakan masuk.');
    }

    if (!user) {
      // Do not reveal whether an unregistered email exists.
      return jsonOk({
        data: { sent: true, resend_after_seconds: OTP_RESEND_COOLDOWN_SECONDS },
      });
    }

    const { resendAfterSeconds } = await issueVerificationCode(user);
    return jsonOk({
      data: { sent: true, resend_after_seconds: resendAfterSeconds },
    });
  } catch (err) {
    if (err instanceof VerificationError) {
      const res = NextResponse.json(
        {
          error: { code: err.code, message: err.message },
          ...(err.retryAfterSeconds ? { retry_after_seconds: err.retryAfterSeconds } : {}),
        },
        { status: err.status }
      );
      if (err.retryAfterSeconds) res.headers.set('Retry-After', String(err.retryAfterSeconds));
      return res;
    }
    return handleApiError(err);
  }
}
