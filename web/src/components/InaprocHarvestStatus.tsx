import { useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import {
  ApiClientError,
  getHarvestRequest,
  requestHarvest,
  type HarvestRequestBody,
} from '../services/apiClient';
import { formatNumber, formatRupiah, sumberTransaksiTone } from '../services/formatters';
import type { HarvestRequest } from '../types/api';
import { Button, SkeletonRows, Tag } from './ui';
import { Progress } from './ui/progress';

/** Poll quickly at first (most requests finish within a second or two), then back off. */
const POLL_STEPS_MS = [300, 400, 500, 750, 1000, 1500];
const pollDelay = (n: number) => POLL_STEPS_MS[Math.min(n, POLL_STEPS_MS.length - 1)];
const POLL_ERROR_MS = 3000;

export type HarvestState =
  | { kind: 'idle' }
  | { kind: 'starting' }
  | { kind: 'waiting'; request: HarvestRequest }
  | { kind: 'done' }
  | { kind: 'too_large'; rows: number; year: number | null }
  | { kind: 'failed'; message: string }
  /** The source has nothing to fetch for this target (e.g. no detail view for this source type). */
  | { kind: 'unavailable' };

/**
 * Ask the Data API to fetch missing INAPROC data as soon as `body` is set, then poll the request
 * until it is done (calls onDone, so the caller reloads its data) or failed.
 */
export function useHarvestRequest(
  body: HarvestRequestBody | null,
  onDone: () => void
): { state: HarvestState; retry: () => void } {
  const [state, setState] = useState<HarvestState>({ kind: 'idle' });
  const [attempt, setAttempt] = useState(0);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const key = body ? JSON.stringify(body) : null;

  useEffect(() => {
    if (!key) {
      setState({ kind: 'idle' });
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setState({ kind: 'starting' });

    const settle = (request: HarvestRequest): boolean => {
      if (request.status === 'done') {
        setState({ kind: 'done' });
        onDoneRef.current();
        return true;
      }
      if (request.status === 'failed') {
        const tooLarge = /table too large: (\d+) rows/.exec(request.message ?? '');
        if (tooLarge) {
          setState({
            kind: 'too_large',
            rows: Number(tooLarge[1]),
            year: request.year ?? null,
          });
          return true;
        }
        setState({
          kind: 'failed',
          message: 'Pengambilan data dari INAPROC belum berhasil. Coba lagi beberapa saat lagi.',
        });
        return true;
      }
      setState({ kind: 'waiting', request });
      return false;
    };

    const poll = async (id: number, n: number) => {
      try {
        const res = await getHarvestRequest(id);
        if (cancelled) return;
        if (!settle(res.data)) timer = setTimeout(() => void poll(id, n + 1), pollDelay(n + 1));
      } catch {
        if (!cancelled) timer = setTimeout(() => void poll(id, n + 1), POLL_ERROR_MS);
      }
    };

    void (async () => {
      try {
        const res = await requestHarvest(JSON.parse(key) as HarvestRequestBody);
        if (cancelled) return;
        if (!settle(res.data) && res.data.id !== null) {
          const id = res.data.id;
          timer = setTimeout(() => void poll(id, 0), pollDelay(0));
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiClientError && (err.status === 404 || err.status === 422)) {
          setState({ kind: 'unavailable' });
          return;
        }
        setState({
          kind: 'failed',
          message:
            err instanceof ApiClientError && err.message
              ? err.message
              : 'Tidak dapat meminta pengambilan data dari INAPROC.',
        });
      }
    })();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [key, attempt]);

  return { state, retry: () => setAttempt((n) => n + 1) };
}

/**
 * Plain loading state while missing INAPROC data is fetched on demand: one status line and a
 * skeleton. A whole-institution table can take longer, so it also shows row progress and the
 * provisional first page as soon as the harvester has it.
 */
export function HarvestStatusPanel({
  state,
  onRetry,
  kind = 'scope',
}: {
  state: HarvestState;
  onRetry: () => void;
  /** scope = a whole institution table; detail = one package's detail page. */
  kind?: 'scope' | 'detail';
}) {
  if (state.kind === 'idle' || state.kind === 'done' || state.kind === 'unavailable' || state.kind === 'too_large') {
    return null;
  }

  if (state.kind === 'failed') {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
        <span>{state.message}</span>
        <Button size="sm" variant="outline" onClick={onRetry}>
          <RefreshCw aria-hidden="true" />
          Coba lagi
        </Button>
      </div>
    );
  }

  const request = state.kind === 'waiting' ? state.request : null;
  const progress = request?.progress ?? null;
  const share = progress && progress.rows_total ? Math.min(progress.rows_captured / progress.rows_total, 1) : null;
  const queued = request?.status === 'queued' && (request.queue_position ?? 0) > 1;

  let label = kind === 'scope' ? 'Memuat data realisasi dari INAPROC' : 'Memuat rincian paket dari INAPROC';
  if (queued) label = `Menunggu antrean (posisi ${formatNumber(request!.queue_position!)})`;
  else if (kind === 'scope' && progress?.rows_total)
    label = `Memuat ${formatNumber(progress.rows_captured)} dari ${formatNumber(progress.rows_total)} baris dari INAPROC`;

  const preview = kind === 'scope' ? (request?.preview ?? []) : [];

  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-xs" aria-busy="true">
      <div className="flex items-center gap-2.5 px-5 py-3.5 text-sm text-muted-foreground" role="status" aria-live="polite">
        <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-hidden="true" />
        <span className="tabular-nums">{label}…</span>
      </div>
      {kind === 'scope' && share !== null && <Progress value={share * 100} className="h-1 rounded-none" />}

      {preview.length > 0 ? (
        <div className="border-t">
          <div className="px-5 pt-3 pb-1 text-xs text-muted-foreground">
            Pratinjau {formatNumber(preview.length)} baris pertama · belum lengkap
          </div>
          <ul className="max-h-80 divide-y overflow-auto">
            {preview.map((r, i) => (
              <li key={`${r.kode_paket ?? ''}-${i}`} className="flex items-center justify-between gap-4 px-5 py-2.5 text-sm">
                <div className="min-w-0">
                  <div className="line-clamp-1">{r.nama_paket ?? '-'}</div>
                  <div className="line-clamp-1 text-xs text-muted-foreground">{r.nama_penyedia ?? ''}</div>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  {r.sumber_transaksi && (
                    <Tag tone={sumberTransaksiTone(r.sumber_transaksi)} className="hidden sm:inline-flex">
                      {r.sumber_transaksi}
                    </Tag>
                  )}
                  <span className="tabular-nums">{typeof r.total_nilai === 'number' ? formatRupiah(r.total_nilai) : '-'}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="border-t">
          <SkeletonRows rows={kind === 'scope' ? 5 : 3} />
        </div>
      )}
    </div>
  );
}
