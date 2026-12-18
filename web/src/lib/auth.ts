import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import { getDb, isDatabaseConfigured } from './db';
import type { AuthUser } from '../types/forum';

const scryptAsync = promisify(scrypt);

export const SESSION_COOKIE_NAME = 'prism_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 hari
const KEY_LEN = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, KEY_LEN)) as Buffer;
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  if (expected.length !== KEY_LEN) return false;
  const actual = (await scryptAsync(password, salt, KEY_LEN)) as Buffer;
  return timingSafeEqual(expected, actual);
}

function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export async function createSession(userId: string): Promise<{ rawToken: string; expiresAt: Date }> {
  const sql = getDb();
  const rawToken = randomBytes(32).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);

  await sql`
    INSERT INTO sessions (user_id, token_hash, expires_at)
    VALUES (${userId}, ${tokenHash}, ${expiresAt.toISOString()})
  `;

  return { rawToken, expiresAt };
}

export function attachSessionCookie(
  res: NextResponse,
  rawToken: string,
  expiresAt: Date,
  requestUrl?: string
): void {
  const isHttps = requestUrl ? requestUrl.startsWith('https://') : false;
  res.cookies.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && isHttps,
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

export async function getSessionUser(): Promise<AuthUser | null> {
  if (!isDatabaseConfigured()) return null;
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) return null;

  const sql = getDb();
  const tokenHash = hashToken(rawToken);
  const rows = await sql<AuthUser[]>`
    SELECT u.id, u.name, u.email, u.created_at,
           (u.password_hash IS NOT NULL) AS has_password,
           (u.google_sub IS NOT NULL) AS has_google,
           u.avatar_url
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${tokenHash}
      AND s.expires_at > now()
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function deleteCurrentSession(): Promise<void> {
  if (!isDatabaseConfigured()) return;
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) return;

  const sql = getDb();
  const tokenHash = hashToken(rawToken);
  await sql`DELETE FROM sessions WHERE token_hash = ${tokenHash}`;
}
