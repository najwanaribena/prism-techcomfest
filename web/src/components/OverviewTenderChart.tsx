'use client';

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartTooltip, GRID_STROKE, SERIES, axisProps } from './charts';

export const OVERVIEW_CATEGORIES = [
  { key: 'works', label: 'Konstruksi', color: SERIES[0] },
  { key: 'goods', label: 'Barang', color: SERIES[1] },
  { key: 'services', label: 'Jasa', color: SERIES[2] },
] as const;

export interface OverviewChartRow {
  year: string;
  works: number;
  goods: number;
  services: number;
}

export function OverviewTenderChart({
  data,
  metric,
  format,
}: {
  data: OverviewChartRow[];
  metric: 'award' | 'tenders';
  format: (v: number) => string;
}) {
  return (
    <div className="h-72">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 4, right: 0, left: 0, bottom: 0 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke={GRID_STROKE} />
          <XAxis dataKey="year" {...axisProps} />
          <YAxis
            {...axisProps}
            width={48}
            tickFormatter={(v: number) =>
              metric === 'award' ? `${Math.round(v / 1e12)} T` : `${Math.round(v / 1000)} rb`
            }
          />
          <Tooltip
            cursor={{ fill: 'var(--muted)', opacity: 0.45 }}
            content={<ChartTooltip format={format} title={(l) => `Tahun ${l}`} total />}
          />
          {OVERVIEW_CATEGORIES.map((c, i) => (
            <Bar
              key={c.key}
              dataKey={c.key}
              name={c.label}
              stackId="a"
              fill={c.color}
              stroke="var(--card)"
              strokeWidth={1}
              radius={i === OVERVIEW_CATEGORIES.length - 1 ? [4, 4, 0, 0] : 0}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
