import { NextResponse, type NextRequest } from 'next/server';

const ALLOWED_PREFIXES = new Set([
  'institutions',
  'tenders',
  'suppliers',
  'rup',
  'stats',
  'meta',
  'health',
  'realization',
  'regions',
  'indicators',
  'overview',
  'search',
]);

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
): Promise<NextResponse> {
  const base = (process.env.API_BASE_URL ?? '').trim().replace(/\/+$/, '');
  if (!base) {
    return NextResponse.json(
      {
        error: {
          code: 'api_unconfigured',
          message: 'API_BASE_URL belum dikonfigurasi pada server web.',
        },
      },
      { status: 503 }
    );
  }

  const { path: segments } = await context.params;
  if (!segments || segments.length === 0 || !ALLOWED_PREFIXES.has(segments[0])) {
    return NextResponse.json(
      { error: { code: 'not_found', message: 'Endpoint tidak dikenali.' } },
      { status: 404 }
    );
  }

  const safePath = segments.map((s) => encodeURIComponent(s)).join('/');
  const qs = request.nextUrl.searchParams.toString();
  const upstreamUrl = `${base}/${safePath}${qs ? `?${qs}` : ''}`;

  const headers: Record<string, string> = { Accept: 'application/json' };
  const apiKey = (process.env.PRISM_API_KEY ?? '').trim();
  if (apiKey) {
    headers['X-API-Key'] = apiKey;
  }

  try {
    const upstream = await fetch(upstreamUrl, {
      method: 'GET',
      headers,
      cache: 'no-store',
    });

    const bodyText = await upstream.text();
    const res = new NextResponse(bodyText, {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('content-type') ?? 'application/json; charset=utf-8',
      },
    });
    const cacheControl = upstream.headers.get('cache-control');
    if (cacheControl && upstream.ok) {
      res.headers.set('Cache-Control', cacheControl);
    }
    return res;
  } catch (err) {
    console.error('[prism-proxy error]', err);
    return NextResponse.json(
      {
        error: {
          code: 'upstream_unreachable',
          message: 'Tidak dapat menghubungi server PRISM Data API.',
        },
      },
      { status: 502 }
    );
  }
}
