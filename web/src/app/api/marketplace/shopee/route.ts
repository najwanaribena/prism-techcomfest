import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { handleApiError, jsonError } from '@/lib/http';
import type { MarketplaceListing, MarketplaceSearchResponse } from '@/types/marketplace';

// On-demand Shopee price lookup for the "bandingkan harga" panel.
// Calls the team's marketplace-scraper service (async job API) from the server only, so the
// API key never reaches the browser. A page never waits on this: the client starts a search
// on a button click and polls this route until the job is ready.

export const dynamic = 'force-dynamic';

const RESULT_TTL_MS = 6 * 60 * 60 * 1000; // reuse a finished search for 6 hours
const FAILED_RETRY_MS = 60 * 1000; // a failed search can be retried after 1 minute
const JOB_MAX_AGE_MS = 4 * 60 * 1000; // give up on a job that has not finished in 4 minutes
const POLL_MIN_INTERVAL_MS = 2000; // poll the scraper at most every 2 s per keyword
const MAX_PENDING_JOBS = 5; // global cap on concurrent searches started by this server
const NEW_SEARCHES_PER_IP = 8; // per client, per window
const NEW_SEARCH_WINDOW_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 300;
const MAX_LISTINGS = 60;
const SHOPEE_PRICE_SCALE = 100000; // Shopee search API prices are rupiah × 100000

type Entry =
  | {
      state: 'pending';
      jobId: string;
      keyword: string;
      createdAt: number;
      polledAt: number;
      jobStatus: string;
    }
  | { state: 'ready'; payload: MarketplaceSearchResponse; readyAt: number }
  | { state: 'failed'; code: string; message: string; failedAt: number };

const entries = new Map<string, Entry>();
const searchesByClient = new Map<string, number[]>();

const bodySchema = z.object({
  keyword: z
    .string({ required_error: 'keyword wajib diisi' })
    .trim()
    .min(3, 'Kata kunci minimal 3 karakter.')
    .max(120, 'Kata kunci maksimal 120 karakter.'),
});

function normalizeKeyword(keyword: string): string {
  return keyword.replace(/\s+/g, ' ').trim();
}

function scraperConfig(): { base: string; key: string } | null {
  const base = (process.env.MARKETPLACE_API_URL ?? '').trim().replace(/\/+$/, '');
  const key = (process.env.MARKETPLACE_API_KEY ?? '').trim();
  if (!base || !key) return null;
  return { base, key };
}

function clientId(request: NextRequest): string {
  return (
    request.headers.get('cf-connecting-ip') ??
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    'local'
  );
}

function allowNewSearch(client: string, now: number): boolean {
  const recent = (searchesByClient.get(client) ?? []).filter((t) => now - t < NEW_SEARCH_WINDOW_MS);
  if (recent.length >= NEW_SEARCHES_PER_IP) {
    searchesByClient.set(client, recent);
    return false;
  }
  recent.push(now);
  searchesByClient.set(client, recent);
  return true;
}

function pruneEntries(now: number): void {
  for (const [k, e] of entries) {
    if (e.state === 'ready' && now - e.readyAt > RESULT_TTL_MS) entries.delete(k);
    else if (e.state === 'failed' && now - e.failedAt > FAILED_RETRY_MS) entries.delete(k);
  }
  while (entries.size > MAX_CACHE_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
}

async function scraperFetch(
  cfg: { base: string; key: string },
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<{ status: number; json: unknown }> {
  const res = await fetch(`${cfg.base}${path}`, {
    method: init?.method ?? 'GET',
    headers: {
      'X-API-Key': cfg.key,
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function toRupiah(v: unknown): number | null {
  const n = num(v);
  return n !== null && n > 0 ? n / SHOPEE_PRICE_SCALE : null;
}

/** Keep only the fields the panel shows; drop tracking/ads payloads from the raw search result. */
function toListings(raw: unknown): {
  totalCount: number | null;
  listings: MarketplaceListing[];
} {
  const obj = (raw ?? {}) as Record<string, unknown>;
  const items = Array.isArray(obj.items) ? obj.items : [];
  const listings: MarketplaceListing[] = [];
  for (const it of items) {
    const row = (it ?? {}) as Record<string, unknown>;
    const b = (row.item_basic ?? null) as Record<string, unknown> | null;
    if (!b) continue;
    const itemId = num(b.itemid);
    const shopId = num(b.shopid);
    const name = str(b.name);
    const price = toRupiah(b.price);
    if (itemId === null || shopId === null || !name || price === null) continue;
    if (str(b.currency) && b.currency !== 'IDR') continue;
    const rating = (b.item_rating ?? null) as Record<string, unknown> | null;
    const ratingStar = num(rating?.rating_star);
    listings.push({
      item_id: String(itemId),
      shop_id: String(shopId),
      name,
      price,
      price_min: toRupiah(b.price_min),
      price_max: toRupiah(b.price_max),
      price_before_discount: toRupiah(b.price_before_discount),
      shop_name: str(b.shop_name),
      shop_location: str(b.shop_location),
      is_official_shop: b.is_official_shop === true,
      historical_sold: num(b.historical_sold),
      rating: ratingStar !== null && ratingStar > 0 ? Math.round(ratingStar * 10) / 10 : null,
      is_ad: row.adsid !== null && row.adsid !== undefined,
      url: `https://shopee.co.id/product/${shopId}/${itemId}`,
    });
    if (listings.length >= MAX_LISTINGS) break;
  }
  return { totalCount: num(obj.total_count), listings };
}

function respond(entry: Entry): NextResponse {
  if (entry.state === 'ready') return NextResponse.json(entry.payload);
  if (entry.state === 'failed') {
    return NextResponse.json({
      status: 'failed',
      error: { code: entry.code, message: entry.message },
    });
  }
  return NextResponse.json({
    status: entry.jobStatus === 'running' ? 'running' : 'queued',
  });
}

async function advancePending(
  cfg: { base: string; key: string },
  key: string,
  entry: Extract<Entry, { state: 'pending' }>,
  now: number,
): Promise<Entry> {
  if (now - entry.createdAt > JOB_MAX_AGE_MS) {
    const failed: Entry = {
      state: 'failed',
      code: 'timeout',
      message: 'Pencarian marketplace terlalu lama. Coba lagi beberapa saat lagi.',
      failedAt: now,
    };
    entries.set(key, failed);
    return failed;
  }
  if (now - entry.polledAt < POLL_MIN_INTERVAL_MS) return entry;
  entry.polledAt = now;

  const status = await scraperFetch(cfg, `/v1/rich-results/${encodeURIComponent(entry.jobId)}`);
  const job = (status.json ?? {}) as {
    status?: string;
    error?: { message?: string } | null;
  };
  if (status.status === 404) {
    entries.delete(key);
    return {
      state: 'failed',
      code: 'job_lost',
      message: 'Pencarian hilang di server marketplace. Coba lagi.',
      failedAt: now,
    };
  }
  if (job.status === 'failed') {
    const failed: Entry = {
      state: 'failed',
      code: 'search_failed',
      message: 'Pencarian marketplace gagal. Coba lagi beberapa saat lagi.',
      failedAt: now,
    };
    entries.set(key, failed);
    return failed;
  }
  if (job.status !== 'succeeded') {
    entry.jobStatus = job.status ?? entry.jobStatus;
    return entry;
  }

  const result = await scraperFetch(
    cfg,
    `/v1/rich-results/${encodeURIComponent(entry.jobId)}/result`,
  );
  if (result.status !== 200) {
    const failed: Entry = {
      state: 'failed',
      code: 'result_unavailable',
      message: 'Hasil pencarian marketplace tidak dapat dibaca.',
      failedAt: now,
    };
    entries.set(key, failed);
    return failed;
  }
  const { totalCount, listings } = toListings(result.json);
  const ready: Entry = {
    state: 'ready',
    readyAt: now,
    payload: {
      status: 'ready',
      keyword: entry.keyword,
      fetched_at: new Date(now).toISOString(),
      total_count: totalCount,
      listings,
      source: {
        name: 'Shopee',
        url: `https://shopee.co.id/search?keyword=${encodeURIComponent(entry.keyword)}`,
        note: 'Hasil pencarian publik Shopee Indonesia (urutan relevansi, halaman pertama).',
      },
    },
  };
  entries.set(key, ready);
  return ready;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const cfg = scraperConfig();
    if (!cfg) {
      return jsonError(
        503,
        'marketplace_unconfigured',
        'Layanan perbandingan marketplace belum dikonfigurasi.',
      );
    }
    const { keyword: rawKeyword } = bodySchema.parse(await request.json());
    const keyword = normalizeKeyword(rawKeyword);
    const key = keyword.toLowerCase();
    const now = Date.now();
    pruneEntries(now);

    const existing = entries.get(key);
    if (existing?.state === 'ready' || existing?.state === 'failed') return respond(existing);
    if (existing?.state === 'pending')
      return respond(await advancePending(cfg, key, existing, now));

    const pending = [...entries.values()].filter((e) => e.state === 'pending').length;
    if (pending >= MAX_PENDING_JOBS) {
      return jsonError(
        503,
        'marketplace_busy',
        'Antrean perbandingan sedang penuh. Coba lagi sebentar lagi.',
      );
    }
    if (!allowNewSearch(clientId(request), now)) {
      return jsonError(
        429,
        'rate_limited',
        'Terlalu banyak pencarian baru. Tunggu beberapa menit lalu coba lagi.',
      );
    }

    const created = await scraperFetch(cfg, '/v1/shopee/rich-results', {
      method: 'POST',
      body: { keyword },
    });
    const job = (created.json ?? {}) as { id?: string; status?: string };
    if (created.status === 503) {
      return jsonError(
        503,
        'marketplace_busy',
        'Server marketplace sedang sibuk. Coba lagi sebentar lagi.',
      );
    }
    if (created.status !== 202 || !job.id) {
      console.error('[marketplace] create job failed', created.status);
      return jsonError(502, 'marketplace_error', 'Server marketplace tidak dapat dihubungi.');
    }
    const entry: Entry = {
      state: 'pending',
      jobId: job.id,
      keyword,
      createdAt: now,
      polledAt: now,
      jobStatus: job.status ?? 'queued',
    };
    entries.set(key, entry);
    return respond(entry);
  } catch (err) {
    if (err instanceof TypeError || (err as { name?: string })?.name === 'TimeoutError') {
      console.error('[marketplace] upstream error', err);
      return jsonError(502, 'marketplace_unreachable', 'Server marketplace tidak dapat dihubungi.');
    }
    return handleApiError(err);
  }
}
