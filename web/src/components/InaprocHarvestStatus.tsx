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
import { Button, Tag } from './ui';

const POLL_MS = 3000;

export type HarvestState =
  | { kind: 'idle' }
  | { kind: 'starting' }
  | { kind: 'waiting'; request: HarvestRequest }
  | { kind: 'done' }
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
        setState({
          kind: 'failed',
          message: tooLarge
            ? `Tabel realisasi instansi ini terlalu besar untuk diambil langsung dari halaman ini (${formatNumber(Number(tooLarge[1]))} baris). Data ini perlu dimuat oleh tim PRISM.`
            : 'Pengambilan data dari INAPROC belum berhasil. Coba lagi beberapa saat lagi.',
        });
        return true;
      }
      setState({ kind: 'waiting', request });
      return false;
    };

    const poll = async (id: number) => {
      try {
        const res = await getHarvestRequest(id);
        if (cancelled) return;
        if (!settle(res.data)) timer = setTimeout(() => void poll(id), POLL_MS);
      } catch {
        if (!cancelled) timer = setTimeout(() => void poll(id), POLL_MS * 2);
      }
    };

    void (async () => {
      try {
        const res = await requestHarvest(JSON.parse(key) as HarvestRequestBody);
        if (cancelled) return;
        if (!settle(res.data) && res.data.id !== null) {
          const id = res.data.id;
          timer = setTimeout(() => void poll(id), POLL_MS);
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

/** Loading / progress / provisional preview while missing INAPROC data is fetched on demand. */
export function HarvestStatusPanel({
  state,
  onRetry,
  what,
}: {
  state: HarvestState;
  onRetry: () => void;
  /** e.g. "tabel realisasi instansi ini" or "rincian paket ini" */
  what: string;
}) {
  if (state.kind === 'idle' || state.kind === 'done' || state.kind === 'unavailable') return null;

  if (state.kind === 'failed') {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <span>{state.message}</span>
        <Button size="sm" variant="outline" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Coba lagi
        </Button>
      </div>
    );
  }

  const request = state.kind === 'waiting' ? state.request : null;
  const progress = request?.progress ?? null;
  const share =
    progress && progress.rows_total ? Math.min(progress.rows_captured / progress.rows_total, 1) : null;
  let line = 'Meminta data ke INAPROC…';
  if (request?.status === 'queued') {
    line =
      request.queue_position && request.queue_position > 1
        ? `Masuk antrean pengambilan data (posisi ${formatNumber(request.queue_position)}).`
        : 'Masuk antrean pengambilan data, segera diproses.';
  } else if (request?.status === 'running') {
    line = progress
      ? progress.rows_total
        ? `Mengambil ${formatNumber(progress.rows_captured)} dari ${formatNumber(progress.rows_total)} baris (halaman ${formatNumber(progress.pages)}).`
        : `Mengambil halaman ${formatNumber(progress.pages)}…`
      : 'Sedang mengambil data dari INAPROC…';
  }

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-blue-100 bg-blue-50/60 px-4 py-3" role="status" aria-live="polite">
        <div className="flex items-center gap-2 text-sm font-medium text-blue-900">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          {line}
        </div>
        {share !== null && (
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-blue-100" aria-hidden="true">
            <div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: `${Math.max(share * 100, 2)}%` }} />
          </div>
        )}
        <p className="mt-2 text-xs text-blue-900/70">
          Data {what} belum ada di PRISM, jadi sedang diambil langsung dari dashboard publik
          data.inaproc.id. Bagian ini otomatis terisi begitu selesai; halaman lain tetap bisa dipakai.
        </p>
      </div>

      {request?.preview && request.preview.length > 0 && (
        <div className="overflow-hidden rounded-md border border-border">
          <div className="border-b border-border bg-amber-50 px-4 py-2 text-xs text-amber-900">
            <span className="font-semibold">Pratinjau sementara:</span> {formatNumber(request.preview.length)}{' '}
            baris pertama yang sudah terambil
            {progress?.rows_total ? ` dari ${formatNumber(progress.rows_total)}` : ''}. Belum lengkap dan
            belum divalidasi; ringkasan dan angka total muncul setelah seluruh tabel selesai diambil.
          </div>
          <div className="max-h-96 overflow-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead className="sticky top-0 bg-slate-50">
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-2">Paket</th>
                  <th className="px-4 py-2">Sumber transaksi</th>
                  <th className="px-4 py-2">Penyedia</th>
                  <th className="whitespace-nowrap px-4 py-2 text-right">Nilai tercatat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {request.preview.map((r, i) => (
                  <tr key={`${r.kode_paket ?? ''}-${i}`}>
                    <td className="px-4 py-2">
                      <div className="line-clamp-2 text-slate-900">{r.nama_paket ?? '-'}</div>
                      <div className="text-[11px] text-slate-500">{r.nama_satuan_kerja ?? ''}</div>
                    </td>
                    <td className="px-4 py-2">
                      {r.sumber_transaksi ? (
                        <Tag tone={sumberTransaksiTone(r.sumber_transaksi)}>{r.sumber_transaksi}</Tag>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="px-4 py-2 text-xs text-slate-600">{r.nama_penyedia ?? '-'}</td>
                    <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">
                      {typeof r.total_nilai === 'number' ? formatRupiah(r.total_nilai) : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
