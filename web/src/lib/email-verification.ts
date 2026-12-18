import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { getDb } from './db';
import { EmailDeliveryError, sendVerificationOtpEmail } from './email';
import type { AuthUser } from '../types/forum';

export const OTP_TTL_MINUTES = 15;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
const OTP_MAX_ATTEMPTS = 5;
const OTP_MAX_PER_HOUR = 5;

export class VerificationError extends Error {
  status: number;
  code: string;
  retryAfterSeconds?: number;
  constructor(status: number, code: string, message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = 'VerificationError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function generateOtpCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

function hashOtp(userId: string, code: string): string {
  return createHash('sha256').update(`evc:${userId}:${code}`).digest('hex');
}

function otpMatches(userId: string, code: string, storedHash: string): boolean {
  const actual = Buffer.from(hashOtp(userId, code), 'hex');
  const expected = Buffer.from(storedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

/**
 * Generates a fresh 6-digit OTP, stores its hash in `email_verification_codes`,
 * and sends it via Cloudflare Email Service. Enforces a 60s resend cooldown and
 * an hourly cap of 5 codes per account.
 */
export async function issueVerificationCode(user: {
  id: string;
  name: string;
  email: string;
}): Promise<{ resendAfterSeconds: number; devMode: boolean }> {
  const sql = getDb();

  const recent = await sql<{ created_at: string }[]>`
    SELECT created_at
    FROM email_verification_codes
    WHERE user_id = ${user.id}
      AND created_at > now() - interval '1 hour'
    ORDER BY created_at DESC
  `;

  if (recent.length > 0) {
    const latestMs = new Date(recent[0]!.created_at).getTime();
    const elapsedSec = Math.floor((Date.now() - latestMs) / 1000);
    if (elapsedSec < OTP_RESEND_COOLDOWN_SECONDS) {
      const wait = Math.max(1, OTP_RESEND_COOLDOWN_SECONDS - elapsedSec);
      throw new VerificationError(
        429,
        'resend_cooldown',
        `Tunggu ${wait} detik sebelum mengirim ulang kode.`,
        wait
      );
    }
  }

  if (recent.length >= OTP_MAX_PER_HOUR) {
    throw new VerificationError(
      429,
      'rate_limited',
      'Terlalu banyak permintaan kode verifikasi. Coba lagi satu jam lagi.'
    );
  }

  const code = generateOtpCode();
  const codeHash = hashOtp(user.id, code);
  const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);

  // Invalidate older unused codes and record the new one.
  const [inserted] = await sql<{ id: string }[]>`
    WITH invalidated AS (
      UPDATE email_verification_codes
      SET used_at = now()
      WHERE user_id = ${user.id} AND used_at IS NULL
    )
    INSERT INTO email_verification_codes (user_id, email, code_hash, expires_at)
    VALUES (${user.id}, ${user.email}, ${codeHash}, ${expiresAt.toISOString()})
    RETURNING id
  `;

  try {
    const { devMode } = await sendVerificationOtpEmail({
      to: user.email,
      name: user.name,
      code,
      expiresMinutes: OTP_TTL_MINUTES,
    });
    return { resendAfterSeconds: OTP_RESEND_COOLDOWN_SECONDS, devMode };
  } catch (err) {
    // Roll back the stored row so the user isn't penalized by cooldown if sending failed.
    if (inserted?.id) {
      await sql`DELETE FROM email_verification_codes WHERE id = ${inserted.id}`.catch(() => undefined);
    }
    if (err instanceof EmailDeliveryError) {
      throw new VerificationError(err.status, err.code, err.message);
    }
    throw err;
  }
}

interface UserVerificationRow extends AuthUser {
  email_verified_at: string | null;
}

interface CodeRow {
  id: string;
  code_hash: string;
  attempts: number;
  expires_at: string;
}

/**
 * Verifies a 6-digit OTP for `email`, marks the user's email as verified, and returns the user.
 */
export async function verifyEmailOtp(email: string, rawCode: string): Promise<AuthUser> {
  const normalizedEmail = email.trim().toLowerCase();
  const code = rawCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(code)) {
    throw new VerificationError(400, 'invalid_code', 'Kode verifikasi harus terdiri dari 6 digit angka.');
  }

  const sql = getDb();
  const [user] = await sql<UserVerificationRow[]>`
    SELECT id, name, email, created_at, email_verified_at,
           (password_hash IS NOT NULL) AS has_password,
           (google_sub IS NOT NULL) AS has_google,
           avatar_url
    FROM users
    WHERE email = ${normalizedEmail}
    LIMIT 1
  `;

  if (!user) {
    throw new VerificationError(400, 'invalid_code', 'Kode verifikasi tidak valid atau sudah kedaluwarsa.');
  }

  if (user.email_verified_at) {
    throw new VerificationError(409, 'already_verified', 'Email ini sudah terverifikasi. Silakan masuk.');
  }

  const [latest] = await sql<CodeRow[]>`
    SELECT id, code_hash, attempts, expires_at
    FROM email_verification_codes
    WHERE user_id = ${user.id}
      AND used_at IS NULL
    ORDER BY created_at DESC
    LIMIT 1
  `;

  if (!latest) {
    throw new VerificationError(400, 'invalid_code', 'Tidak ada kode aktif. Tekan "Kirim ulang kode".');
  }

  if (new Date(latest.expires_at).getTime() <= Date.now()) {
    await sql`UPDATE email_verification_codes SET used_at = now() WHERE id = ${latest.id}`;
    throw new VerificationError(400, 'code_expired', 'Kode sudah kedaluwarsa. Tekan "Kirim ulang kode".');
  }

  if (latest.attempts >= OTP_MAX_ATTEMPTS) {
    await sql`UPDATE email_verification_codes SET used_at = now() WHERE id = ${latest.id}`;
    throw new VerificationError(
      400,
      'too_many_attempts',
      'Terlalu banyak percobaan salah. Tekan "Kirim ulang kode" untuk kode baru.'
    );
  }

  if (!otpMatches(user.id, code, latest.code_hash)) {
    const nextAttempts = latest.attempts + 1;
    const exhausted = nextAttempts >= OTP_MAX_ATTEMPTS;
    await sql`
      UPDATE email_verification_codes
      SET attempts = ${nextAttempts},
          used_at = ${exhausted ? new Date().toISOString() : null}
      WHERE id = ${latest.id}
    `;
    const remaining = OTP_MAX_ATTEMPTS - nextAttempts;
    throw new VerificationError(
      400,
      exhausted ? 'too_many_attempts' : 'invalid_code',
      exhausted
        ? 'Terlalu banyak percobaan salah. Tekan "Kirim ulang kode" untuk kode baru.'
        : `Kode verifikasi salah. Sisa percobaan: ${remaining}.`
    );
  }

  await sql.begin(async (tx) => {
    await tx`
      UPDATE email_verification_codes
      SET used_at = now()
      WHERE user_id = ${user.id} AND used_at IS NULL
    `;
    await tx`
      UPDATE users
      SET email_verified_at = now()
      WHERE id = ${user.id}
    `;
  });

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    created_at: user.created_at,
    has_password: user.has_password,
    has_google: user.has_google,
    avatar_url: user.avatar_url ?? null,
  };
}
