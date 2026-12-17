import { clearSessionCookie, deleteCurrentSession } from '../../../../lib/auth';
import { handleApiError, jsonOk } from '../../../../lib/http';

export async function POST() {
  try {
    await deleteCurrentSession();
    const res = jsonOk({ data: { ok: true } });
    clearSessionCookie(res);
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
