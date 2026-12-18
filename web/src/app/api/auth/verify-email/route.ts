import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { attachSessionCookie, createSession } from '../../../../lib/auth';
import { VerificationError, verifyEmailOtp } from '../../../../lib/email-verification';
import { handleApiError, jsonError, jsonOk } from '../../../../lib/http';

const verifySchema = z.object({
  email: z.string().trim().toLowerCase().email('Format email tidak valid.').max(160),
  code: z.string().trim().min(6, 'Kode verifikasi terdiri dari 6 digit.').max(12),
});

export async function POST(request: NextRequest) {
  try {
    const raw = await request.json();
    const input = verifySchema.parse(raw);

    const user = await verifyEmailOtp(input.email, input.code);

    const { rawToken, expiresAt } = await createSession(user.id);
    const res = jsonOk({ data: user }, 200);
    const proto = request.headers.get('x-forwarded-proto');
    attachSessionCookie(res, rawToken, expiresAt, proto ? `${proto}://host` : request.url);
    return res;
  } catch (err) {
    if (err instanceof VerificationError) {
      return jsonError(err.status, err.code, err.message);
    }
    return handleApiError(err);
  }
}
