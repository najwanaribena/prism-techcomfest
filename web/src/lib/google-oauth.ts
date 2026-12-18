// "Masuk dengan Google": OpenID Connect authorization-code flow with PKCE, on top of our own
// sessions (lib/auth.ts). No auth library: two routes (start, callback) and this helper.
import { createHash, randomBytes } from 'node:crypto';
import type { NextRequest } from 'next/server';

export const OAUTH_COOKIE_NAME = 'prism_google_oauth';
export const OAUTH_COOKIE_TTL_SECONDS = 10 * 60;

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

export function googleConfig(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** Public origin of this app, e.g. https://prism.bohonpiner.site (behind the Cloudflare tunnel). */
export function appOrigin(request: NextRequest): string {
  const fixed = process.env.PUBLIC_APP_URL?.trim().replace(/\/+$/, '');
  if (fixed) return fixed;
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? request.nextUrl.host;
  const proto = request.headers.get('x-forwarded-proto') ?? request.nextUrl.protocol.replace(':', '');
  return `${proto.split(',')[0]!.trim()}://${host}`;
}

export function redirectUri(origin: string): string {
  return `${origin}/api/auth/google/callback`;
}

/** Only same-origin in-app paths are allowed as the page to return to (no open redirect). */
export function safeReturnPath(value: string | null | undefined): string {
  if (
    !value ||
    !/^\/(?!\/)[\w\-/?=&%.~+]*$/.test(value) ||
    value.startsWith('/api/') ||
    /^\/(masuk|daftar)(\/|\?|$)/.test(value)
  ) {
    return '/dashboard';
  }
  return value;
}

export interface OAuthState {
  state: string;
  verifier: string;
  nonce: string;
  back: string;
}

export function newOAuthState(back: string): OAuthState {
  return {
    state: randomBytes(24).toString('base64url'),
    verifier: randomBytes(48).toString('base64url'),
    nonce: randomBytes(24).toString('base64url'),
    back,
  };
}

export function authorizationUrl(clientId: string, origin: string, s: OAuthState): string {
  const challenge = createHash('sha256').update(s.verifier).digest('base64url');
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(origin),
    response_type: 'code',
    scope: 'openid email profile',
    state: s.state,
    nonce: s.nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return `${AUTH_URL}?${params}`;
}

export interface GoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  /** Profile photo (https, Google image host only), or null. */
  picture: string | null;
}

/**
 * Exchanges the code for tokens and reads the ID token. The token comes straight from Google's
 * token endpoint over TLS, so (per OpenID Connect Core 3.1.3.7) its claims are checked rather than
 * its signature: issuer, audience, expiry and our nonce.
 */
/** Profile photo URL from the ID token, kept only when it is an https URL on Google's image host. */
function googlePicture(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.endsWith('.googleusercontent.com') ? url.toString() : null;
  } catch {
    return null;
  }
}

export async function exchangeCode(
  cfg: { clientId: string; clientSecret: string },
  origin: string,
  code: string,
  s: OAuthState,
): Promise<GoogleIdentity> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: redirectUri(origin),
      grant_type: 'authorization_code',
      code_verifier: s.verifier,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Google token endpoint answered HTTP ${res.status}`);
  const body = (await res.json()) as { id_token?: string };
  const payloadPart = body.id_token?.split('.')[1];
  if (!payloadPart) throw new Error('Google did not return an ID token');
  const claims = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8')) as Record<string, unknown>;

  if (!ISSUERS.has(String(claims.iss))) throw new Error('ID token issuer mismatch');
  if (claims.aud !== cfg.clientId) throw new Error('ID token audience mismatch');
  if (typeof claims.exp !== 'number' || claims.exp * 1000 < Date.now()) throw new Error('ID token expired');
  if (claims.nonce !== s.nonce) throw new Error('ID token nonce mismatch');
  if (typeof claims.sub !== 'string' || typeof claims.email !== 'string') throw new Error('ID token without sub/email');

  return {
    sub: claims.sub,
    email: claims.email.trim().toLowerCase(),
    emailVerified: claims.email_verified === true || claims.email_verified === 'true',
    name: typeof claims.name === 'string' ? claims.name : null,
    picture: googlePicture(claims.picture),
  };
}
