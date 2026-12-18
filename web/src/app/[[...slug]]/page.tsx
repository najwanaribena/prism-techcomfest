import { ClientApp } from '../../components/ClientApp';

async function prefetchUpstream(paths: Array<{ proxyKey: string; upstreamPath: string }>): Promise<Record<string, unknown>> {
  const base = (process.env.API_BASE_URL ?? '').trim().replace(/\/+$/, '');
  if (!base) return {};
  const headers: Record<string, string> = { Accept: 'application/json' };
  const apiKey = (process.env.PRISM_API_KEY ?? '').trim();
  if (apiKey) headers['X-API-Key'] = apiKey;

  const settled = await Promise.all(
    paths.map(async ({ proxyKey, upstreamPath }) => {
      try {
        const res = await fetch(`${base}${upstreamPath}`, {
          headers,
          next: { revalidate: 60 },
          signal: AbortSignal.timeout(1500),
        });
        if (!res.ok) return null;
        return [proxyKey, await res.json()] as const;
      } catch {
        return null;
      }
    })
  );

  const out: Record<string, unknown> = {};
  for (const item of settled) {
    if (item) out[item[0]] = item[1];
  }
  return out;
}

export default async function CatchAllPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const first = (slug?.[0] ?? '').toLowerCase();
  const pathname = slug && slug.length > 0 ? `/${slug.join('/')}` : '/';
  const qs = new URLSearchParams();
  for (const [k, val] of Object.entries(sp)) {
    if (Array.isArray(val)) {
      for (const item of val) qs.append(k, item);
    } else if (typeof val === 'string') {
      qs.set(k, val);
    }
  }
  const search = qs.toString() ? `?${qs.toString()}` : '';

  let initialCache: Record<string, unknown> | undefined;
  if (!first) {
    initialCache = await prefetchUpstream([
      { proxyKey: '/api/prism/stats/tenders-yearly', upstreamPath: '/stats/tenders-yearly' },
      { proxyKey: '/api/prism/rup?sort=newest&limit=1&offset=0', upstreamPath: '/rup?sort=newest&limit=1&offset=0' },
    ]);
  } else if (first === 'ringkasan' || first === 'dashboard') {
    initialCache = await prefetchUpstream([
      { proxyKey: '/api/prism/stats/tenders-yearly', upstreamPath: '/stats/tenders-yearly' },
      { proxyKey: '/api/prism/rup?sort=newest&limit=5&offset=0', upstreamPath: '/rup?sort=newest&limit=5&offset=0' },
      { proxyKey: '/api/prism/realization/coverage', upstreamPath: '/realization/coverage' },
    ]);
  }

  return <ClientApp initialPathname={pathname} initialSearch={search} initialCache={initialCache} />;
}
