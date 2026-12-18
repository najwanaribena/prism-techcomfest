import { NextResponse, type NextRequest } from 'next/server';
import { attachSessionCookie, createSession } from '../../../../../lib/auth';
import { getDb } from '../../../../../lib/db';
import {
  OAUTH_COOKIE_NAME,
  appOrigin,
  exchangeCode,
  googleConfig,
  safeReturnPath,
  type OAuthState,
} from '../../../../../lib/google-oauth';

function readState(raw: string | undefined): OAuthState | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as OAuthState;
    return s && typeof s.state === 'string' && typeof s.verifier === 'string' && typeof s.nonce === 'string' ? s : null;
  } catch {
    return null;
  }
}

/** Name for a new account: Google's display name, or the part of the email before "@". */
function accountName(name: string | null, email: string): string {
  const n = (name ?? '').trim() || email.split('@')[0]!;
  return (n.length >= 2 ? n : `${n}__`).slice(0, 80);
}

// GET /api/auth/google/callback?code&state → find or create the account, start a session.
export async function GET(request: NextRequest) {
  const origin = appOrigin(request);
  const saved = readState(request.cookies.get(OAUTH_COOKIE_NAME)?.value);
  const back = safeReturnPath(saved?.back);
  const fail = (code: string) => {
    const res = NextResponse.redirect(`${origin}/masuk?galat=${code}&kembali=${encodeURIComponent(back)}`);
    res.cookies.set(OAUTH_COOKIE_NAME, '', { path: '/api/auth/google', maxAge: 0 });
    return res;
  };

  const params = request.nextUrl.searchParams;
  if (params.get('error')) return fail('google_batal'); // e.g. access_denied: the visitor cancelled
  const cfg = googleConfig();
  const code = params.get('code');
  if (!cfg) return fail('google_off');
  if (!saved || !code || params.get('state') !== saved.state) return fail('google_sesi');

  try {
    const id = await exchangeCode(cfg, origin, code, saved);
    if (!id.emailVerified) return fail('google_email');

    const sql = getDb();
    // 1) known Google account; 2) same email registered with a password: link it; 3) new account.
    const [user] = await sql<{ id: string }[]>`
      WITH by_sub AS (
        SELECT id FROM users WHERE google_sub = ${id.sub}
      ), linked AS (
        UPDATE users SET google_sub = ${id.sub}, email_verified_at = COALESCE(email_verified_at, now())
        WHERE email = ${id.email} AND google_sub IS NULL AND NOT EXISTS (SELECT 1 FROM by_sub)
        RETURNING id
      ), created AS (
        INSERT INTO users (name, email, google_sub, email_verified_at)
        SELECT ${accountName(id.name, id.email)}, ${id.email}, ${id.sub}, now()
        WHERE NOT EXISTS (SELECT 1 FROM by_sub)
          AND NOT EXISTS (SELECT 1 FROM users WHERE email = ${id.email})
        RETURNING id
      )
      SELECT id FROM by_sub UNION ALL SELECT id FROM linked UNION ALL SELECT id FROM created
      LIMIT 1`;
    if (!user) return fail('google_akun'); // email already tied to another Google account
    if (id.picture) await sql`UPDATE users SET avatar_url = ${id.picture} WHERE id = ${user.id}`;

    const { rawToken, expiresAt } = await createSession(user.id);
    const res = NextResponse.redirect(`${origin}${back}`);
    res.cookies.set(OAUTH_COOKIE_NAME, '', { path: '/api/auth/google', maxAge: 0 });
    attachSessionCookie(res, rawToken, expiresAt, origin);
    return res;
  } catch (err) {
    console.error('[auth/google callback]', err instanceof Error ? err.message : err);
    return fail('google_gagal');
  }
}
