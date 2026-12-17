import { getSessionUser } from '../../../../lib/auth';
import { isDatabaseConfigured } from '../../../../lib/db';
import { jsonOk } from '../../../../lib/http';

export async function GET() {
  if (!isDatabaseConfigured()) {
    return jsonOk({ data: null, db_configured: false });
  }
  try {
    const user = await getSessionUser();
    return jsonOk({ data: user, db_configured: true });
  } catch (err) {
    console.error('[auth/me error]', err);
    return jsonOk({ data: null, db_configured: false });
  }
}
