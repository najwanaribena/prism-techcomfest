import type { ReactNode } from 'react';

/** Categorical slots in fixed order (dataviz reference palette, validated adjacent-safe). */
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#6a4ce2'] as const;
/** Sequential blue ramp, light -> dark. */
export const SEQ = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'] as const;

export const AXIS_TICK = { fontSize: 12, fill: 'var(--muted-foreground)' };
export const GRID_STROKE = 'var(--border)';

export const axisProps = {
  tick: AXIS_TICK,
  axisLine: false,
  tickLine: false,
} as const;

interface TooltipPayloadItem {
  name?: string | number;
  value?: number | string;
  color?: string;
  dataKey?: string | number;
  payload?: Record<string, unknown>;
}

/** recharts `content` renderer: a small card with a title and one row per series. */
export function ChartTooltip({
  active,
  payload,
  label,
  format,
  title,
  total,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string | number;
  format: (v: number) => string;
  title?: (label: string | number | undefined, payload: TooltipPayloadItem[]) => ReactNode;
  total?: boolean;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const items = payload.filter((p) => typeof p.value === 'number');
  const sum = items.reduce((a, p) => a + (p.value as number), 0);
  return (
    <div className="min-w-40 rounded-lg border bg-popover px-3 py-2 text-xs shadow-md">
      <div className="mb-1.5 font-medium text-foreground">{title ? title(label, payload) : label}</div>
      <div className="space-y-1">
        {[...items].reverse().map((p) => (
          <div key={String(p.dataKey ?? p.name)} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span className="size-2 rounded-[2px]" style={{ background: p.color }} />
              {p.name}
            </span>
            <span className="font-medium tabular-nums text-foreground">{format(p.value as number)}</span>
          </div>
        ))}
        {total && items.length > 1 && (
          <div className="flex items-center justify-between gap-4 border-t pt-1">
            <span className="text-muted-foreground">Total</span>
            <span className="font-semibold tabular-nums text-foreground">{format(sum)}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/** Legend row rendered outside the plot (identity never by colour alone: always a name). */
export function ChartLegend({ items }: { items: Array<{ label: string; color: string }> }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}

/** Horizontal share bar list: label, value, thin bar. Replaces ad-hoc progress-bar lists. */
export function ShareBars({
  rows,
  format,
  color = SERIES[0],
  onSelect,
}: {
  rows: Array<{ key: string; label: ReactNode; value: number; share: number | null; hint?: ReactNode }>;
  format: (v: number) => string;
  color?: string;
  onSelect?: (key: string) => void;
}) {
  const max = Math.max(...rows.map((r) => r.share ?? 0), 0.0001);
  return (
    <ul className="space-y-3">
      {rows.map((r) => {
        const inner = (
          <>
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 truncate">{r.label}</span>
                {r.hint && <span className="shrink-0 text-xs text-muted-foreground">{r.hint}</span>}
              </span>
              <span className="shrink-0 tabular-nums">
                <span className="font-medium">{format(r.value)}</span>
                {r.share !== null && (
                  <span className="ml-1.5 text-muted-foreground">{(r.share * 100).toFixed(1).replace('.', ',')}%</span>
                )}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 rounded-full bg-muted">
              <div
                className="h-full rounded-full"
                style={{ width: `${Math.max(1.5, ((r.share ?? 0) / max) * 100)}%`, background: color }}
              />
            </div>
          </>
        );
        return (
          <li key={r.key}>
            {onSelect ? (
              <button type="button" className="w-full rounded-md text-left hover:opacity-80" onClick={() => onSelect(r.key)}>
                {inner}
              </button>
            ) : (
              inner
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Short rupiah tick for axes: "18 M", "450 jt", "1,2 T" (no "Rp", at most one decimal). */
export function axisRupiah(v: number): string {
  const abs = Math.abs(v);
  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','));
  if (abs >= 1e12) return `${fmt(v / 1e12)} T`;
  if (abs >= 1e9) return `${fmt(v / 1e9)} M`;
  if (abs >= 1e6) return `${fmt(v / 1e6)} jt`;
  return String(v);
}
