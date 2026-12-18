import { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { getRealizationCoverage, getRupList, getYearlyTenderStats } from '../services/apiClient';
import { useApiQuery } from '../hooks/useApi';
import { formatCompactRupiah, formatNumber } from '../services/formatters';
import { navigateTo } from '../services/router';
import {
  AboutData,
  Button,
  ChartSkeleton,
  ErrorPanel,
  OcdsAttribution,
  PageHeader,
  RupCoverageStrip,
  Section,
  SkeletonRows,
  Stat,
  StatGrid,
} from '../components/ui';
import { ToggleGroup, ToggleGroupItem } from '../components/ui/toggle-group';
import { ChartLegend, ChartTooltip, GRID_STROKE, SERIES, axisProps } from '../components/charts';

const CATEGORIES = [
  { key: 'works', label: 'Konstruksi', color: SERIES[0] },
  { key: 'goods', label: 'Barang', color: SERIES[1] },
  { key: 'services', label: 'Jasa', color: SERIES[2] },
] as const;

export function OverviewPage() {
  const [metric, setMetric] = useState<'award' | 'tenders'>('award');
  const statsQuery = useApiQuery(() => getYearlyTenderStats(), []);
  const rupQuery = useApiQuery(() => getRupList({ sort: 'newest', limit: 5 }), []);
  const realQuery = useApiQuery(() => getRealizationCoverage(), []);

  const { chartData, totalTenders, totalAward } = useMemo(() => {
    const rows = statsQuery.data?.data ?? [];
    const byYear = new Map<number, { year: string; works: number; goods: number; services: number }>();
    let tenders = 0;
    let award = 0;
    for (const r of rows) {
      if (r.year < 2014 || r.year > 2023) continue;
      tenders += r.tenders;
      award += r.award_value ?? 0;
      const cur = byYear.get(r.year) ?? { year: String(r.year), works: 0, goods: 0, services: 0 };
      const v = metric === 'award' ? (r.award_value ?? 0) : r.tenders;
      if (r.main_category === 'works') cur.works += v;
      else if (r.main_category === 'goods') cur.goods += v;
      else cur.services += v;
      byYear.set(r.year, cur);
    }
    return {
      chartData: [...byYear.values()].sort((a, b) => a.year.localeCompare(b.year)),
      totalTenders: tenders,
      totalAward: award,
    };
  }, [statsQuery.data, metric]);

  const rupStored = (rupQuery.data?.coverage ?? []).reduce((a, c) => a + c.packages_stored, 0);
  const fmt = (v: number) => (metric === 'award' ? formatCompactRupiah(v) : `${formatNumber(v)} tender`);

  return (
    <div className="space-y-6">
      <PageHeader title="Ringkasan" description="Gambaran singkat data pengadaan yang ada di PRISM." />

      <StatGrid>
        <Stat
          label="Tender 2014–2023"
          value={formatNumber(totalTenders)}
          loading={statsQuery.loading}
          info="Tender dan pemenangnya dari data OCDS Indonesia (ICW). Data per paket berakhir di 2023."
        />
        <Stat
          label="Nilai pemenang"
          value={formatCompactRupiah(totalAward)}
          tone="primary"
          loading={statsQuery.loading}
          hint="2014–2023"
          info="Nilai penetapan pemenang tender. Bukan nilai kontrak atau pembayaran."
        />
        <Stat
          label="Paket rencana (RUP)"
          value={formatNumber(rupStored)}
          loading={rupQuery.loading}
          hint="TA 2026–2027"
          info="Paket RUP dari SiRUP yang sudah tersimpan di PRISM. Cakupannya parsial; lihat halaman RUP."
        />
        <Stat
          label="Realisasi tercatat"
          value={formatCompactRupiah(realQuery.data?.totals.total_nilai ?? null)}
          loading={realQuery.loading}
          hint={realQuery.data ? `${formatNumber(realQuery.data.totals.institutions)} instansi · 2025` : undefined}
          info="Nilai pesanan yang tercatat di dashboard INAPROC untuk instansi yang sudah dimuat."
        />
      </StatGrid>

      <Section
        title="Tender per tahun"
        description={metric === 'award' ? 'Nilai pemenang, rupiah' : 'Jumlah tender'}
        action={
          <ToggleGroup
            type="single"
            size="sm"
            variant="outline"
            value={metric}
            onValueChange={(v) => v && setMetric(v as 'award' | 'tenders')}
          >
            <ToggleGroupItem value="award" className="px-3 text-xs">
              Nilai
            </ToggleGroupItem>
            <ToggleGroupItem value="tenders" className="px-3 text-xs">
              Jumlah
            </ToggleGroupItem>
          </ToggleGroup>
        }
        bodyClassName="px-5 pb-5 space-y-4"
      >
        {statsQuery.error ? (
          <ErrorPanel error={statsQuery.error} onRetry={statsQuery.reload} />
        ) : statsQuery.loading ? (
          <ChartSkeleton height={280} />
        ) : (
          <>
            <ChartLegend items={CATEGORIES.map((c) => ({ label: c.label, color: c.color }))} />
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 4, right: 0, left: 0, bottom: 0 }} barCategoryGap="28%">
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
                    cursor={{ fill: 'rgba(0,0,0,0.04)' }}
                    content={<ChartTooltip format={fmt} title={(l) => `Tahun ${l}`} total />}
                  />
                  {CATEGORIES.map((c, i) => (
                    <Bar
                      key={c.key}
                      dataKey={c.key}
                      name={c.label}
                      stackId="a"
                      fill={c.color}
                      stroke="#fff"
                      strokeWidth={1}
                      radius={i === CATEGORIES.length - 1 ? [4, 4, 0, 0] : 0}
                      isAnimationActive={false}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
            <AboutData notes={statsQuery.data?.notes}>
              <p>
                Kategori 2020 tidak andal di sumber (sebagian besar berlabel placeholder). Tahun ≤2013, 2024, dan
                2025 tidak ditampilkan karena datanya sangat sedikit.
              </p>
              <OcdsAttribution />
            </AboutData>
          </>
        )}
      </Section>

      <Section
        title="Paket rencana terbaru"
        action={
          <Button variant="ghost" size="sm" onClick={() => navigateTo('rup')}>
            Semua RUP
            <ArrowRight />
          </Button>
        }
      >
        {rupQuery.loading ? (
          <SkeletonRows rows={5} />
        ) : rupQuery.error ? (
          <div className="p-5">
            <ErrorPanel error={rupQuery.error} onRetry={rupQuery.reload} />
          </div>
        ) : (
          <ul className="divide-y border-t">
            {(rupQuery.data?.data ?? []).map((pkg) => (
              <li key={pkg.kode_rup}>
                <button
                  type="button"
                  onClick={() => navigateTo('rup', pkg.kode_rup)}
                  className="flex w-full items-center justify-between gap-4 px-5 py-3 text-left transition-colors hover:bg-muted/50"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{pkg.nama_paket ?? `Paket ${pkg.kode_rup}`}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {pkg.institution.name ?? 'Instansi tidak tercatat'} · TA {pkg.tahun_anggaran}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-sm font-medium tabular-nums">{formatCompactRupiah(pkg.pagu)}</div>
                    <div className="text-xs text-muted-foreground">pagu</div>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
        {rupQuery.data?.coverage && (
          <div className="border-t px-5 py-3">
            <AboutData title="Cakupan RUP">
              <RupCoverageStrip coverage={rupQuery.data.coverage} />
            </AboutData>
          </div>
        )}
      </Section>
    </div>
  );
}
