import { useEffect, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Info,
  RefreshCw,
  SearchX,
} from 'lucide-react';
import { API_MODE, type ApiClientError } from '../services/apiClient';
import type { Provenance, RupCoverage } from '../types/api';
import { formatDateWib, formatNumber, formatSourceName } from '../services/formatters';
import { cn } from '@/lib/utils';
import { Button } from './ui/button';
import { Skeleton } from './ui/skeleton';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

export { Button } from './ui/button';
export { Badge } from './ui/badge';
export { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from './ui/card';
export { Input } from './ui/input';
export { Separator } from './ui/separator';
export { Skeleton } from './ui/skeleton';

/* ------------------------------------------------------------------------------------------ */
/* Brand                                                                                      */
/* ------------------------------------------------------------------------------------------ */

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true" className="shrink-0">
      <rect width="28" height="28" rx="7" fill="#2370cd" />
      <rect x="6" y="7" width="10" height="2.4" rx="1.2" fill="#FFFFFF" />
      <rect x="6" y="12.2" width="7" height="2.4" rx="1.2" fill="#B6D5F8" />
      <rect x="6" y="17.4" width="6" height="2.4" rx="1.2" fill="#B6D5F8" />
      <circle cx="18.2" cy="16.2" r="4" stroke="#FFFFFF" strokeWidth="2.2" />
      <path d="M21.2 19.2L23.4 21.4" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export function Brand({ onClick }: { onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex items-center gap-2 rounded-md">
      <BrandMark size={26} />
      <span className="text-[15px] font-semibold tracking-tight">PRISM</span>
    </button>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Page structure                                                                             */
/* ------------------------------------------------------------------------------------------ */

/** Title + one short line + actions. Keep `description` to a single sentence. */
export function PageHeader({
  title,
  description,
  actions,
  back,
  eyebrow,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: { label: string; onClick: () => void };
  eyebrow?: ReactNode;
}) {
  return (
    <div className="mb-6 space-y-3">
      {back && (
        <button
          type="button"
          onClick={back.onClick}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
          {back.label}
        </button>
      )}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          {eyebrow && <div className="flex flex-wrap items-center gap-2">{eyebrow}</div>}
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">{title}</h1>
          {description && <p className="max-w-2xl text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

/** A card with a compact header row. */
export function Section({
  title,
  description,
  action,
  children,
  className,
  bodyClassName,
  info,
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  /** Extra explanation behind an (i) tooltip next to the title. */
  info?: ReactNode;
}) {
  return (
    <section className={cn('overflow-hidden rounded-xl border bg-card shadow-xs', className)}>
      {(title || action) && (
        <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4 pb-3">
          <div className="min-w-[10rem] flex-1">
            {title && (
              <h2 className="flex items-center gap-1.5 text-[15px] font-semibold">
                {title}
                {info && <InfoTip>{info}</InfoTip>}
              </h2>
            )}
            {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
          </div>
          {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

export function StatGrid({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('grid grid-cols-2 gap-3 lg:grid-cols-4', className)}>{children}</div>
  );
}

export function Stat({
  label,
  value,
  hint,
  info,
  tone = 'default',
  loading,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  info?: ReactNode;
  tone?: 'default' | 'primary' | 'good';
  loading?: boolean;
}) {
  return (
    <div className="rounded-xl border bg-card px-4 py-3.5 shadow-xs">
      <div className="flex items-center gap-1 text-[13px] text-muted-foreground">
        <span className="truncate">{label}</span>
        {info && <InfoTip>{info}</InfoTip>}
      </div>
      {loading ? (
        <Skeleton className="mt-2 h-7 w-24" />
      ) : (
        <div
          className={cn(
            'mt-1 text-2xl font-semibold tracking-tight tabular-nums',
            tone === 'primary' && 'text-primary',
            tone === 'good' && 'text-emerald-700'
          )}
        >
          {value}
        </div>
      )}
      {hint && !loading && <div className="mt-0.5 text-xs text-muted-foreground tabular-nums">{hint}</div>}
    </div>
  );
}

/** Small (i) icon that reveals an explanation on hover/focus. */
export function InfoTip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className={cn('inline-flex rounded-full text-muted-foreground/70 hover:text-foreground', className)}
          aria-label="Penjelasan"
        >
          <Info className="size-3.5" aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs text-xs leading-relaxed">{children}</TooltipContent>
    </Tooltip>
  );
}

/** Collapsed-by-default block for methodology, caveats and provenance. */
export function AboutData({
  title = 'Tentang data ini',
  notes,
  provenance,
  children,
  className,
}: {
  title?: string;
  notes?: string[] | null;
  provenance?: Provenance | null;
  children?: ReactNode;
  className?: string;
}) {
  const hasNotes = !!notes && notes.length > 0;
  if (!hasNotes && !provenance && !children) return null;
  return (
    <Collapsible className={cn('group/about', className)}>
      <CollapsibleTrigger className="inline-flex items-center gap-1.5 rounded-md text-xs font-medium text-muted-foreground hover:text-foreground">
        <Info className="size-3.5" aria-hidden="true" />
        {title}
        <ChevronDown className="size-3.5 transition-transform group-data-[state=open]/about:rotate-180" aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent className="data-[state=open]:animate-fade-up">
        <div className="mt-2 space-y-2 rounded-lg bg-muted/60 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
          {children}
          {hasNotes && (
            <ul className="list-disc space-y-1 pl-4">
              {notes!.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
          {provenance && <ProvenanceLine provenance={provenance} />}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Backwards-compatible name: notes now live in a collapsible. */
export function DataNotes({ notes, title }: { notes?: string[] | null; title?: string }) {
  return <AboutData notes={notes} title={title ?? 'Catatan data'} />;
}

export function ProvenanceLine({ provenance }: { provenance?: Provenance | null }) {
  if (!provenance) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <span>Sumber: {formatSourceName(provenance.source_id)}</span>
      {provenance.fetched_at && (
        <span className="tabular-nums">Diambil {formatDateWib(provenance.fetched_at, true)}</span>
      )}
    </div>
  );
}

export function OcdsAttribution({ className = '' }: { className?: string }) {
  return (
    <p className={cn('text-xs text-muted-foreground', className)}>
      Data tender: OCDS Indonesia oleh ICW / opentender.net, lisensi{' '}
      <a
        href="https://opendatacommons.org/licenses/odbl/1-0/"
        target="_blank"
        rel="noreferrer"
        className="underline underline-offset-2 hover:text-foreground"
      >
        ODbL 1.0
      </a>
      .
    </p>
  );
}

/** RUP coverage as plain text, for inside AboutData. */
export function RupCoverageStrip({ coverage }: { coverage: RupCoverage[] }) {
  if (!coverage || coverage.length === 0) return null;
  return (
    <ul className="space-y-0.5 tabular-nums">
      {coverage.map((c) => {
        const pct =
          c.source_total && c.source_total > 0
            ? ((c.packages_stored / c.source_total) * 100).toFixed(2).replace('.', ',')
            : null;
        return (
          <li key={c.tahun_anggaran}>
            TA {c.tahun_anggaran}: {formatNumber(c.packages_stored)} paket tersimpan
            {c.source_total !== null ? ` dari ${formatNumber(c.source_total)} di SiRUP` : ''}
            {pct ? ` (${pct}%)` : ''}
          </li>
        );
      })}
    </ul>
  );
}

export function FixturePartialBanner({ sampleHint }: { sampleHint?: ReactNode }) {
  if (API_MODE === 'live') return null;
  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div>Rincian penuh untuk ID ini belum tersedia di data lokal. {sampleHint}</div>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Lists                                                                                      */
/* ------------------------------------------------------------------------------------------ */

export const DEFAULT_LIMIT_OPTIONS = [10, 20, 50, 100] as const;

export function PaginationBar({
  total,
  limit,
  offset,
  onChangeOffset,
  onChangeLimit,
  limitOptions = DEFAULT_LIMIT_OPTIONS,
}: {
  total: number;
  limit: number;
  offset: number;
  onChangeOffset: (nextOffset: number) => void;
  onChangeLimit?: (nextLimit: number) => void;
  limitOptions?: readonly number[];
}) {
  if (total === 0) return null;
  if (!onChangeLimit && total <= limit && offset === 0) return null;
  const page = Math.floor(offset / limit) + 1;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-xs text-muted-foreground">
      <div className="flex items-center gap-3">
        <span className="tabular-nums">
          {formatNumber(offset + 1)}–{formatNumber(Math.min(offset + limit, total))} dari {formatNumber(total)}
        </span>
        {onChangeLimit && (
          <Select value={String(limit)} onValueChange={(v) => onChangeLimit(Math.min(100, Number(v)))}>
            <SelectTrigger size="sm" className="h-7 w-[92px] text-xs" aria-label="Baris per halaman">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {limitOptions.map((opt) => (
                <SelectItem key={opt} value={String(opt)} className="text-xs">
                  {opt} / hal
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        <span className="mr-1 tabular-nums">
          Hal {formatNumber(page)} / {formatNumber(totalPages)}
        </span>
        <Button
          variant="outline"
          size="icon-sm"
          disabled={offset <= 0}
          onClick={() => onChangeOffset(Math.max(0, offset - limit))}
          aria-label="Halaman sebelumnya"
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="outline"
          size="icon-sm"
          disabled={offset + limit >= total}
          onClick={() => onChangeOffset(offset + limit)}
          aria-label="Halaman berikutnya"
        >
          <ChevronRight />
        </Button>
      </div>
    </div>
  );
}

export function Tag({
  children,
  tone = 'slate',
  title,
  className,
}: {
  children: ReactNode;
  tone?: 'slate' | 'blue' | 'emerald' | 'amber' | 'red' | 'sky';
  title?: string;
  className?: string;
}) {
  const styles: Record<typeof tone, string> = {
    slate: 'bg-muted text-foreground/80',
    blue: 'bg-blue-50 text-blue-700',
    emerald: 'bg-emerald-50 text-emerald-700',
    amber: 'bg-amber-50 text-amber-800',
    red: 'bg-red-50 text-red-700',
    sky: 'bg-sky-50 text-sky-700',
  };
  return (
    <span
      title={title}
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-medium',
        styles[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

export function DateQualityBadge({ quality }: { quality: 'ok' | 'implausible' | 'missing' }) {
  if (quality === 'ok') return null;
  return (
    <Tag tone="amber" title="Tanggal pada data sumber tidak wajar atau kosong.">
      <AlertTriangle className="size-3" aria-hidden="true" />
      {quality === 'implausible' ? 'Tanggal tidak wajar' : 'Tanggal kosong'}
    </Tag>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* States                                                                                     */
/* ------------------------------------------------------------------------------------------ */

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        {icon ?? <SearchX className="size-5" aria-hidden="true" />}
      </div>
      <h3 className="mt-3 text-sm font-medium">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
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
    <div className="flex flex-col items-center justify-center rounded-xl border bg-card px-6 py-12 text-center">
      <AlertCircle className="size-6 text-destructive" aria-hidden="true" />
      <h3 className="mt-3 text-sm font-medium">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-muted-foreground">{error.message}</p>
      {onRetry && (
        <Button size="sm" variant="outline" onClick={onRetry} className="mt-4">
          <RefreshCw aria-hidden="true" />
          Coba lagi
        </Button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Skeletons                                                                                  */
/* ------------------------------------------------------------------------------------------ */

export function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="divide-y" aria-busy="true" aria-label="Memuat">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4" style={{ width: `${70 - ((i * 13) % 30)}%` }} />
            <Skeleton className="h-3 w-1/3" />
          </div>
          <Skeleton className="h-4 w-20" />
        </div>
      ))}
    </div>
  );
}

export function StatsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <StatGrid>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-xl border bg-card px-4 py-3.5 shadow-xs">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="mt-2.5 h-7 w-28" />
          <Skeleton className="mt-2 h-3 w-16" />
        </div>
      ))}
    </StatGrid>
  );
}

export function ChartSkeleton({ height = 260 }: { height?: number }) {
  const bars = [45, 70, 90, 85, 78, 72, 66, 60, 80, 68];
  return (
    <div className="flex items-end gap-3 px-5 pb-5" style={{ height }} aria-busy="true" aria-label="Memuat grafik">
      {bars.map((h, i) => (
        <Skeleton key={i} className="flex-1 rounded-b-none" style={{ height: `${h}%` }} />
      ))}
    </div>
  );
}

/** Generic page skeleton: header, stats, one big card. */
export function PageSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Memuat halaman">
      <div className="space-y-2">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <StatsSkeleton />
      <div className="rounded-xl border bg-card shadow-xs">
        <div className="px-5 pt-4 pb-3">
          <Skeleton className="h-5 w-40" />
        </div>
        <SkeletonRows rows={6} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Long-running task loader                                                                   */
/* ------------------------------------------------------------------------------------------ */

export interface LoaderStep {
  label: string;
  /** Shown under the active step, e.g. "200 dari 2.329 baris". */
  detail?: ReactNode;
}

function useElapsedSeconds(active: boolean): number {
  const [start] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return Math.max(0, Math.round((now - start) / 1000));
}

/**
 * Proper loading screen for tasks that take seconds to minutes (INAPROC harvest, marketplace
 * search): an animated "source → PRISM" illustration, a step list and a progress bar.
 */
export function LongTaskLoader({
  title,
  from,
  to = 'PRISM',
  fromIcon,
  steps,
  activeStep,
  progress,
  note,
  className,
}: {
  title: string;
  from: string;
  to?: string;
  fromIcon?: ReactNode;
  steps: LoaderStep[];
  activeStep: number;
  /** 0..1, or null for an indeterminate bar. */
  progress?: number | null;
  note?: ReactNode;
  className?: string;
}) {
  const elapsed = useElapsedSeconds(true);
  return (
    <div
      className={cn('rounded-xl border bg-gradient-to-b from-blue-50/60 to-card p-5 sm:p-6', className)}
      role="status"
      aria-live="polite"
    >
      <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center sm:gap-8">
        {/* Illustration: data packets travelling from the source to PRISM. */}
        <div className="flex shrink-0 items-center gap-0" aria-hidden="true">
          <div className="flex flex-col items-center gap-1.5">
            <div className="flex size-12 items-center justify-center rounded-xl border bg-card text-muted-foreground shadow-xs animate-float">
              {fromIcon ?? <span className="text-xs font-semibold">{from.slice(0, 2)}</span>}
            </div>
            <span className="text-[11px] font-medium text-muted-foreground">{from}</span>
          </div>
          <div className="relative mx-1 mb-5 h-12 w-24 overflow-hidden" style={{ ['--flow-distance' as string]: '96px' }}>
            <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 border-t border-dashed border-blue-300" />
            {[0, 0.53, 1.06].map((d) => (
              <span
                key={d}
                className="absolute top-1/2 -mt-1 size-2 rounded-[3px] bg-primary animate-flow"
                style={{ animationDelay: `${d}s` }}
              />
            ))}
          </div>
          <div className="flex flex-col items-center gap-1.5">
            <div className="flex size-12 items-center justify-center rounded-xl bg-primary shadow-sm">
              <BrandMark size={30} />
            </div>
            <span className="text-[11px] font-medium text-muted-foreground">{to}</span>
          </div>
        </div>

        <div className="w-full min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-sm font-semibold">{title}</h3>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{elapsed} dtk</span>
          </div>

          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-blue-100">
            {progress === null || progress === undefined ? (
              <div className="h-full w-2/5 rounded-full bg-primary animate-indeterminate" />
            ) : (
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-700"
                style={{ width: `${Math.max(3, Math.min(100, progress * 100))}%` }}
              />
            )}
          </div>

          <ol className="mt-3.5 space-y-1.5">
            {steps.map((s, i) => {
              const state = i < activeStep ? 'done' : i === activeStep ? 'active' : 'todo';
              return (
                <li key={s.label} className="flex items-start gap-2.5 text-[13px]">
                  <span
                    className={cn(
                      'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border',
                      state === 'done' && 'border-primary bg-primary text-white',
                      state === 'active' && 'border-primary',
                      state === 'todo' && 'border-border'
                    )}
                  >
                    {state === 'done' && (
                      <svg viewBox="0 0 12 12" className="size-2.5" aria-hidden="true">
                        <path d="M2.5 6.2l2.2 2.2 4.8-4.8" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                    {state === 'active' && <span className="size-2 animate-pulse rounded-full bg-primary" />}
                  </span>
                  <div className="min-w-0">
                    <div className={cn(state === 'todo' ? 'text-muted-foreground' : 'text-foreground', state === 'active' && 'font-medium')}>
                      {s.label}
                    </div>
                    {state === 'active' && s.detail && (
                      <div className="text-xs text-muted-foreground tabular-nums">{s.detail}</div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
          {note && <p className="mt-3 text-xs text-muted-foreground">{note}</p>}
        </div>
      </div>
    </div>
  );
}
