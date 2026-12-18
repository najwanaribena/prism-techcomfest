// HTTP policies for the public API: who a client is, how many requests it may make, and how long
// responses may be cached. Pure functions plus a small in-memory limiter (no Redis: one API process).
import { createHash, timingSafeEqual } from 'node:crypto';

/** Loopback and private ranges: other containers (e.g. the Next.js server) and the host itself. */
export function isPrivateIp(ip: string): boolean {
  const v4 = ip.replace(/^::ffff:/, '');
  if (v4 === '::1' || v4 === 'localhost') return true;
  const m = v4.match(/^(\d+)\.(\d+)\.\d+\.\d+$/);
  if (!m) return /^f[cd][0-9a-f]{2}:/i.test(v4) || /^fe80:/i.test(v4); // IPv6 ULA / link-local
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/**
 * The client a request belongs to. With TRUST_PROXY=1 (API behind Cloudflare Tunnel or a reverse
 * proxy, or called by the web server that forwards X-Forwarded-For) the forwarded address is used;
 * otherwise those headers could be forged, so only the socket address counts.
 */
export function clientKey(headers: { get(name: string): string | null | undefined }, socketIp: string | undefined, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = headers.get('cf-connecting-ip') ?? headers.get('x-forwarded-for')?.split(',')[0];
    if (forwarded?.trim()) return forwarded.trim();
  }
  return socketIp ?? 'unknown';
}

/** Fixed-window counter per key. Old windows are dropped as time moves on. */
export class RateLimiter {
  private readonly windows = new Map<string, { start: number; count: number }>();
  private readonly limit: number;
  private readonly windowMs: number;

  constructor(limit: number, windowMs = 60_000) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  /** Counts one request; returns whether it is allowed and when the window resets. */
  hit(key: string, now = Date.now()): { allowed: boolean; remaining: number; resetMs: number } {
    let w = this.windows.get(key);
    if (!w || now - w.start >= this.windowMs) {
      w = { start: now, count: 0 };
      this.windows.set(key, w);
      if (this.windows.size > 10_000) this.sweep(now);
    }
    w.count++;
    return { allowed: w.count <= this.limit, remaining: Math.max(0, this.limit - w.count), resetMs: w.start + this.windowMs - now };
  }

  private sweep(now: number) {
    for (const [k, w] of this.windows) if (now - w.start >= this.windowMs) this.windows.delete(k);
  }
}

/**
 * Routes that can trigger work against an external source get the stricter per-client limit:
 * the on-demand SiRUP detail, and harvest requests (which queue INAPROC harvests).
 */
export const isLiveRoute = (path: string) =>
  /^\/v1\/rup\/\d+$/.test(path) ||
  /^\/v1\/realization\/live(\/|$)/.test(path) ||
  /^\/v1\/realization\/[A-Za-z0-9_-]+\/detail$/.test(path) ||
  path === '/v1/realization/harvest-requests';

/**
 * Cache-Control for a successful response, by how often the data behind it changes. Routes may set
 * their own header first (the SiRUP detail does, depending on freshness); this is the default.
 */
export function cacheControlFor(path: string): string {
  if (path === '/health') return 'no-store';
  if (path.startsWith('/v1/meta/')) return 'public, max-age=30';
  if (path.startsWith('/v1/realization/live')) {
    return 'public, max-age=60, stale-while-revalidate=120';
  }
  // SiRUP packages: checked hourly.
  if (path === '/v1/overview' || path === '/v1/regions/provinces' || path === '/v1/rup' || path === '/v1/rup/facets' || /^\/v1\/institutions\/[^/]+\/rup-summary$/.test(path)) {
    return 'public, max-age=60, stale-while-revalidate=300';
  }
  // OCDS (monthly), LKPP (daily), the OpenAPI document.
  return 'public, max-age=300, stale-while-revalidate=3600';
}

/** API_KEYS env: comma-separated keys (one per person/app, so each can be revoked). Empty = API open. */
export function parseApiKeys(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter((k) => k.length > 0);
}

/** Constant-time check of a presented key against the configured ones. */
export function isValidApiKey(presented: string | null | undefined, keys: readonly string[]): boolean {
  if (!presented) return false;
  const digest = (v: string) => createHash('sha256').update(v).digest();
  const p = digest(presented);
  let ok = false;
  for (const k of keys) ok = timingSafeEqual(p, digest(k)) || ok;
  return ok;
}
