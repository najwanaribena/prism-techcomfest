import { NextResponse, type NextRequest } from 'next/server';
import {
  OAUTH_COOKIE_NAME,
  OAUTH_COOKIE_TTL_SECONDS,
  appOrigin,
  authorizationUrl,
  googleConfig,
  newOAuthState,
  safeReturnHash,
} from '../../../../../lib/google-oauth';

// GET /api/auth/google/start?kembali=#/forum → redirect to Google's account chooser.
export async function GET(request: NextRequest) {
  const origin = appOrigin(request);
  const back = safeReturnHash(request.nextUrl.searchParams.get('kembali'));
  const cfg = googleConfig();
  if (!cfg) {
    return NextResponse.redirect(`${origin}/#/masuk?galat=google_off&kembali=${encodeURIComponent(back)}`);
  }
  const state = newOAuthState(back);
  const res = NextResponse.redirect(authorizationUrl(cfg.clientId, origin, state));
  res.cookies.set(OAUTH_COOKIE_NAME, Buffer.from(JSON.stringify(state)).toString('base64url'), {
    httpOnly: true,
    sameSite: 'lax', // sent on Google's top-level redirect back to the callback
    secure: origin.startsWith('https://'),
    path: '/api/auth/google',
    maxAge: OAUTH_COOKIE_TTL_SECONDS,
  });
  return res;
}
