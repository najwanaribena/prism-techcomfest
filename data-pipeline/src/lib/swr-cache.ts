// A single cached value that is served stale while it refreshes in the background
// (stale-while-revalidate). Only the very first call waits for the computation; afterwards a
// request never pays for a recomputation, and a failed refresh keeps serving the last good value.

export interface SwrCache<T> {
  get(): Promise<T>;
  /** Start computing now (e.g. when the server starts) so the first visitor does not wait. */
  warm(): Promise<void>;
}

export function swrCache<T>(compute: () => Promise<T>, maxAgeMs: number, now = () => Date.now()): SwrCache<T> {
  let value: { data: T; at: number } | null = null;
  let inFlight: Promise<T> | null = null;

  const refresh = () => {
    if (!inFlight) {
      inFlight = compute()
        .then((data) => {
          value = { data, at: now() };
          return data;
        })
        .finally(() => {
          inFlight = null;
        });
    }
    return inFlight;
  };

  return {
    get() {
      if (!value) return refresh();
      if (now() - value.at > maxAgeMs) refresh().catch(() => {}); // keep serving the last good value
      return Promise.resolve(value.data);
    },
    async warm() {
      await refresh().catch((err) => console.error('cache warm-up failed:', err));
    },
  };
}
