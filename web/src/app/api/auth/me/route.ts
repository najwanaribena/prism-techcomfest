import { getSessionUser } from '../../../../lib/auth';
import { isDatabaseConfigured } from '../../../../lib/db';
import { googleConfig } from '../../../../lib/google-oauth';
import { jsonOk } from '../../../../lib/http';

export async function GET() {
  if (!isDatabaseConfigured()) {
    return jsonOk({ data: null, db_configured: false, google_enabled: false });
  }
  const google = googleConfig() !== null;
  try {
    const user = await getSessionUser();
    return jsonOk({ data: user, db_configured: true, google_enabled: google });
  } catch (err) {
    console.error('[auth/me error]', err);
    return jsonOk({ data: null, db_configured: false, google_enabled: false });
  }
}
