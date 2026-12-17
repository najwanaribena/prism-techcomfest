import { describe, expect, it } from 'vitest';
import { swrCache } from '../src/lib/swr-cache.ts';

describe('swrCache', () => {
  it('computes once, serves stale while refreshing, and keeps the last good value on failure', async () => {
    let t = 0;
    let calls = 0;
    let fail = false;
    const cache = swrCache(
      async () => {
        calls++;
        if (fail) throw new Error('db down');
        return calls;
      },
      100,
      () => t,
    );
    expect(await cache.get()).toBe(1);
    expect(await cache.get()).toBe(1);
    expect(calls).toBe(1);

    t = 200; // stale: answer immediately with the old value, refresh in the background
    expect(await cache.get()).toBe(1);
    await new Promise((r) => setTimeout(r, 0));
    expect(await cache.get()).toBe(2);

    fail = true;
    t = 400;
    expect(await cache.get()).toBe(2);
    await new Promise((r) => setTimeout(r, 0));
    expect(await cache.get()).toBe(2); // failure did not replace the good value
  });

  it('warm() computes ahead of the first request', async () => {
    let calls = 0;
    const cache = swrCache(async () => ++calls, 1000);
    await cache.warm();
    expect(calls).toBe(1);
    expect(await cache.get()).toBe(1);
    expect(calls).toBe(1);
  });
});
