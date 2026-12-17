import type { ReactNode } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Info,
  RefreshCw,
  SearchX,
} from 'lucide-react';
import { API_MODE, type ApiClientError } from '../services/apiClient';
import { useLatestDataUpdate } from '../hooks/useApi';
import type { Provenance, RupCoverage } from '../types/api';
import { formatDateWib, formatNumber, formatSourceName } from '../services/formatters';

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="28" height="28" rx="7" fill="#2563EB" />
      <rect x="6" y="7" width="10" height="2.4" rx="1.2" fill="#FFFFFF" />
      <rect x="6" y="12.2" width="7" height="2.4" rx="1.2" fill="#BFDBFE" />
      <rect x="6" y="17.4" width="6" height="2.4" rx="1.2" fill="#BFDBFE" />
      <circle cx="18.2" cy="16.2" r="4" stroke="#FFFFFF" strokeWidth="2.2" />
      <path d="M21.2 19.2L23.4 21.4" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export function ApiModeBadge() {
  const { label } = useLatestDataUpdate();
  return (
    <span
      className="inline-flex items-center whitespace-nowrap rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 tabular-nums"
      title={
        API_MODE === 'live'
          ? 'Waktu pembaruan terakhir sumber data aktif (WIB). Indikator bersifat informasi awal, bukan tuduhan.'
          : 'Menampilkan data per 17 Des 2026. Indikator bersifat informasi awal, bukan tuduhan.'
      }
    >
      {label}
    </span>
  );
}

export function FixturePartialBanner({ sampleHint }: { sampleHint?: ReactNode }) {
  if (API_MODE === 'live') return null;
  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
      <div>
        <strong>Data parsial (17 Des 2026):</strong> Rincian penuh untuk ID ini belum tersedia pada
        berkas data contoh lokal. {sampleHint}
      </div>
    </div>
  );
}

export function OcdsAttribution({ className = '' }: { className?: string }) {
  return (
    <p className={`text-xs text-slate-500 ${className}`}>
      Data tender: OCDS Indonesia oleh Indonesia Corruption Watch / opentender.net, lisensi{' '}
      <a
        href="https://opendatacommons.org/licenses/odbl/1-0/"
        target="_blank"
        rel="noreferrer"
        className="underline hover:text-slate-800"
      >
        ODbL 1.0
      </a>
      .
    </p>
  );
}

export function DataNotes({
  notes,
  title = 'Catatan sumber & keterbatasan data',
}: {
  notes?: string[] | null;
  title?: string;
}) {
  if (!notes || notes.length === 0) return null;
  return (
    <details className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
      <summary className="cursor-pointer select-none font-medium text-slate-700 hover:text-slate-900">
        {title} ({notes.length})
      </summary>
      <ul className="mt-2.5 list-disc space-y-1 pl-4 leading-relaxed">
        {notes.map((n, i) => (
          <li key={i}>{n}</li>
        ))}
      </ul>
    </details>
  );
}

export function ProvenanceLine({ provenance }: { provenance?: Provenance | null }) {
  if (!provenance) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
      <span>Sumber: {formatSourceName(provenance.source_id)}</span>
      {provenance.fetched_at && (
        <span className="tabular-nums">Diambil: {formatDateWib(provenance.fetched_at, true)}</span>
      )}
      {provenance.ingestion_run_id !== null && (
        <span className="tabular-nums">Batch #{provenance.ingestion_run_id}</span>
      )}
    </div>
  );
}

export function RupCoverageStrip({ coverage }: { coverage: RupCoverage[] }) {
  if (!coverage || coverage.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-sky-200 bg-sky-50/70 px-4 py-2.5 text-xs text-sky-900">
      <Info className="h-4 w-4 shrink-0 text-sky-600" aria-hidden="true" />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 tabular-nums">
        {coverage.map((c) => {
          const pct =
            c.source_total && c.source_total > 0
              ? ((c.packages_stored / c.source_total) * 100).toFixed(2).replace('.', ',')
              : null;
          return (
            <span key={c.tahun_anggaran}>
              <strong>TA {c.tahun_anggaran}:</strong> {formatNumber(c.packages_stored)}
              {c.source_total !== null ? ` dari ${formatNumber(c.source_total)} paket` : ' paket'}
              {pct ? ` (${pct}%)` : ''}
              {c.last_success_at ? ` · terakhir ${formatDateWib(c.last_success_at, true)}` : ''}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export function PaginationBar({
  total,
  limit,
  offset,
  onChangeOffset,
}: {
  total: number;
  limit: number;
  offset: number;
  onChangeOffset: (nextOffset: number) => void;
}) {
  if (total <= limit && offset === 0) return null;
  const page = Math.floor(offset / limit) + 1;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const from = total === 0 ? 0 : offset + 1;
  const to = Math.min(offset + limit, total);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
      <span className="tabular-nums">
        Menampilkan {formatNumber(from)}–{formatNumber(to)} dari {formatNumber(total)} (halaman{' '}
        {formatNumber(page)} / {formatNumber(totalPages)})
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={offset <= 0}
          onClick={() => onChangeOffset(Math.max(0, offset - limit))}
          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Sebelumnya
        </button>
        <button
          type="button"
          disabled={offset + limit >= total}
          onClick={() => onChangeOffset(offset + limit)}
          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45"
        >
          Berikutnya
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function Tag({
  children,
  tone = 'slate',
  title,
}: {
  children: ReactNode;
  tone?: 'slate' | 'blue' | 'emerald' | 'amber' | 'red' | 'sky';
  title?: string;
}) {
  const styles: Record<typeof tone, string> = {
    slate: 'bg-slate-100 text-slate-700 border-slate-200',
    blue: 'bg-blue-50 text-blue-700 border-blue-200',
    emerald: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    amber: 'bg-amber-50 text-amber-800 border-amber-200',
    red: 'bg-red-50 text-red-800 border-red-200',
    sky: 'bg-sky-50 text-sky-800 border-sky-200',
  };
  return (
    <span
      title={title}
      className={`inline-flex items-center whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium ${styles[tone]}`}
    >
      {children}
    </span>
  );
}

export function DateQualityBadge({ quality }: { quality: 'ok' | 'implausible' | 'missing' }) {
  if (quality === 'ok') return null;
  return (
    <Tag
      tone="amber"
      title="Kualitas tanggal pada data sumber ditandai tidak wajar atau kosong."
    >
      <AlertTriangle className="mr-1 h-3 w-3" aria-hidden="true" />
      {quality === 'implausible' ? 'Tanggal tidak wajar' : 'Tanggal kosong'}
    </Tag>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500">
        <SearchX className="h-5 w-5" aria-hidden="true" />
      </div>
      <h3 className="mt-4 text-sm font-semibold text-slate-900">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-slate-600">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorPanel({
  error,
  onRetry,
  title = 'Data tidak dapat dimuat',
}: {
  error: ApiClientError;
  onRetry?: () => void;
  title?: string;
}) {
  return (
    <div className="panel flex flex-col items-center justify-center px-6 py-12 text-center">
      <AlertCircle className="h-7 w-7 text-red-600" aria-hidden="true" />
      <h3 className="mt-3 text-sm font-semibold text-slate-900">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-slate-600">{error.message}</p>
      <p className="mt-1 font-mono text-[11px] text-slate-400">Kode: {error.code}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Coba lagi
        </button>
      )}
    </div>
  );
}

export function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="divide-y divide-slate-100 animate-pulse" aria-busy="true" aria-label="Memuat">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center justify-between gap-4 px-5 py-4">
          <div className="space-y-2 flex-1">
            <div className="h-4 w-2/3 rounded bg-slate-200" />
            <div className="h-3 w-1/3 rounded bg-slate-100" />
          </div>
          <div className="h-4 w-24 rounded bg-slate-200" />
        </div>
      ))}
    </div>
  );
}
