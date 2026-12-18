import { useCallback, useEffect, useRef, useState } from 'react';
import { API_MODE, ApiClientError, getSources } from '../services/apiClient';
import { formatDateWib } from '../services/formatters';

export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export interface AsyncState<T> {
  data: T | null;
  loading: boolean;
  error: ApiClientError | null;
  reload: () => void;
}

export function useApiQuery<T>(
  fetcher: () => Promise<T>,
  deps: readonly unknown[],
  enabled = true,
  initialData: T | null = null
): AsyncState<T> {
  const [data, setData] = useState<T | null>(() => initialData);
  const [loading, setLoading] = useState<boolean>(() => enabled && initialData === null);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [nonce, setNonce] = useState(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const skipFirstRef = useRef(initialData !== null);

  const reload = useCallback(() => {
    skipFirstRef.current = false;
    setLoading(true);
    setNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    if (skipFirstRef.current) {
      skipFirstRef.current = false;
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetcherRef
      .current()
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiClientError) {
          setError(err);
        } else {
          setError(
            new ApiClientError(
              0,
              'network_error',
              err instanceof Error ? err.message : 'Gagal menghubungi server API.'
            )
          );
        }
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, nonce, ...deps]);

  return { data, loading, error, reload };
}

let latestUpdatePromise: Promise<string | null> | null = null;
let latestUpdateCached: string | null | undefined = undefined;

function loadLatestSourceTimestamp(): Promise<string | null> {
  if (latestUpdateCached !== undefined) return Promise.resolve(latestUpdateCached);
  if (!latestUpdatePromise) {
    latestUpdatePromise = getSources()
      .then((sources) => {
        let latestMs = -1;
        let latestIso: string | null = null;
        for (const s of sources) {
          if (!s.last_success_at) continue;
          const ms = Date.parse(s.last_success_at);
          if (!Number.isNaN(ms) && ms > latestMs) {
            latestMs = ms;
            latestIso = s.last_success_at;
          }
        }
        latestUpdateCached = latestIso;
        return latestIso;
      })
      .catch(() => {
        latestUpdatePromise = null;
        return null;
      });
  }
  return latestUpdatePromise;
}

export function useLatestDataUpdate(): { label: string; loading: boolean } {
  const [iso, setIso] = useState<string | null>(() =>
    latestUpdateCached !== undefined ? latestUpdateCached : null
  );
  const [loading, setLoading] = useState<boolean>(
    () => API_MODE === 'live' && latestUpdateCached === undefined
  );

  useEffect(() => {
    if (API_MODE !== 'live') return;
    let cancelled = false;
    loadLatestSourceTimestamp().then((val) => {
      if (cancelled) return;
      setIso(val);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (API_MODE !== 'live') {
    return { label: 'Data per 17 Des 2026', loading: false };
  }
  if (loading) {
    return { label: 'Memuat waktu pembaruan…', loading: true };
  }
  if (!iso) {
    return { label: 'Waktu pembaruan tidak tersedia', loading: false };
  }
  return { label: `Diperbarui ${formatDateWib(iso, true)}`, loading: false };
}
