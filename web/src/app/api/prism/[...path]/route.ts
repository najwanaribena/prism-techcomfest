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

// --- POST: only on-demand INAPROC harvest requests ------------------------------------------
// The Data API exempts this server's private address from its rate limit, so visitors are
// limited here, per client address, before a request is forwarded.
const HARVEST_POST_PATH = 'realization/harvest-requests';
const HARVEST_POSTS_PER_WINDOW = 20;
const HARVEST_WINDOW_MS = 10 * 60 * 1000;
const harvestPostsByClient = new Map<string, number[]>();

function harvestClientKey(request: NextRequest): string {
  return (
    request.headers.get('cf-connecting-ip') ??
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    'local'
  );
}

function allowHarvestPost(client: string, now: number): boolean {
  const recent = (harvestPostsByClient.get(client) ?? []).filter((t) => now - t < HARVEST_WINDOW_MS);
  const allowed = recent.length < HARVEST_POSTS_PER_WINDOW;
  if (allowed) recent.push(now);
  harvestPostsByClient.set(client, recent);
  if (harvestPostsByClient.size > 5000) harvestPostsByClient.clear();
  return allowed;
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
): Promise<NextResponse> {
  const { path: segments } = await context.params;
  if ((segments ?? []).join('/') !== HARVEST_POST_PATH) {
    return NextResponse.json(
      { error: { code: 'not_found', message: 'Endpoint tidak dikenali.' } },
      { status: 404 }
    );
  }
  const base = (process.env.API_BASE_URL ?? '').trim().replace(/\/+$/, '');
  if (!base) {
    return NextResponse.json(
      { error: { code: 'api_unconfigured', message: 'API_BASE_URL belum dikonfigurasi pada server web.' } },
      { status: 503 }
    );
  }
  if (!allowHarvestPost(harvestClientKey(request), Date.now())) {
    return NextResponse.json(
      {
        error: {
          code: 'rate_limited',
          message: 'Terlalu banyak permintaan pengambilan data. Coba lagi beberapa menit lagi.',
        },
      },
      { status: 429 }
    );
  }

  const bodyText = await request.text();
  if (bodyText.length > 2048) {
    return NextResponse.json(
      { error: { code: 'invalid_request', message: 'Body terlalu besar.' } },
      { status: 400 }
    );
  }
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  const apiKey = (process.env.PRISM_API_KEY ?? '').trim();
  if (apiKey) headers['X-API-Key'] = apiKey;

  try {
    const upstream = await fetch(`${base}/${HARVEST_POST_PATH}`, {
      method: 'POST',
      headers,
      body: bodyText,
      cache: 'no-store',
    });
    return new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('content-type') ?? 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('[prism-proxy error]', err);
    return NextResponse.json(
      { error: { code: 'upstream_unreachable', message: 'Tidak dapat menghubungi server PRISM Data API.' } },
      { status: 502 }
    );
  }
}
