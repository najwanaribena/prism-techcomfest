import { describe, expect, it } from 'vitest';
import { cacheControlFor, clientKey, isLiveRoute, isPrivateIp, isValidApiKey, parseApiKeys, RateLimiter } from '../src/api/http-policy.ts';

const headers = (h: Record<string, string>) => ({ get: (n: string) => h[n.toLowerCase()] ?? null });

describe('isPrivateIp', () => {
  it('treats loopback, Docker and LAN ranges as private', () => {
    for (const ip of ['127.0.0.1', '::1', '::ffff:172.18.0.5', '10.1.2.3', '192.168.1.10', '172.31.255.1', 'fd12:3456::1']) {
      expect(isPrivateIp(ip)).toBe(true);
    }
  });
  it('treats public addresses as public', () => {
    for (const ip of ['8.8.8.8', '172.32.0.1', '103.10.20.30', '2001:4860::8888']) expect(isPrivateIp(ip)).toBe(false);
  });
});

describe('clientKey', () => {
  it('ignores forwarded headers unless the proxy is trusted', () => {
    expect(clientKey(headers({ 'x-forwarded-for': '1.2.3.4' }), '172.18.0.5', false)).toBe('172.18.0.5');
  });
  it('prefers CF-Connecting-IP, then the first X-Forwarded-For hop, when trusted', () => {
    expect(clientKey(headers({ 'cf-connecting-ip': '5.6.7.8', 'x-forwarded-for': '1.2.3.4' }), '172.18.0.5', true)).toBe('5.6.7.8');
    expect(clientKey(headers({ 'x-forwarded-for': '1.2.3.4, 10.0.0.1' }), '172.18.0.5', true)).toBe('1.2.3.4');
    expect(clientKey(headers({}), '172.18.0.5', true)).toBe('172.18.0.5');
  });
});

describe('RateLimiter', () => {
  it('allows `limit` requests per window and resets after it', () => {
    const rl = new RateLimiter(2, 1000);
    expect(rl.hit('a', 0).allowed).toBe(true);
    expect(rl.hit('a', 10).allowed).toBe(true);
    const third = rl.hit('a', 20);
    expect(third.allowed).toBe(false);
    expect(third.resetMs).toBe(980);
    expect(rl.hit('b', 20).allowed).toBe(true); // other clients unaffected
    expect(rl.hit('a', 1000).allowed).toBe(true); // new window
  });
});

describe('routes', () => {
  it('marks only the SiRUP detail as a live route', () => {
    expect(isLiveRoute('/v1/rup/69436151')).toBe(true);
    expect(isLiveRoute('/v1/rup/facets')).toBe(false);
    expect(isLiveRoute('/v1/rup')).toBe(false);
  });
  it('caches by how often the data changes', () => {
    expect(cacheControlFor('/v1/tenders')).toContain('max-age=300');
    expect(cacheControlFor('/v1/rup')).toContain('max-age=60');
    expect(cacheControlFor('/v1/overview')).toContain('max-age=60');
    expect(cacheControlFor('/v1/institutions/D142/rup-summary')).toContain('max-age=60');
    expect(cacheControlFor('/v1/meta/sources')).toContain('max-age=30');
    expect(cacheControlFor('/health')).toBe('no-store');
  });
});

describe('API keys', () => {
  it('parses a comma-separated list and ignores blanks', () => {
    expect(parseApiKeys(' a1 , ,b2,')).toEqual(['a1', 'b2']);
    expect(parseApiKeys(undefined)).toEqual([]);
    expect(parseApiKeys('')).toEqual([]);
  });
  it('accepts only a configured key', () => {
    const keys = ['secret-one', 'secret-two'];
    expect(isValidApiKey('secret-two', keys)).toBe(true);
    expect(isValidApiKey('secret-tw', keys)).toBe(false);
    expect(isValidApiKey('', keys)).toBe(false);
    expect(isValidApiKey(null, keys)).toBe(false);
  });
});
