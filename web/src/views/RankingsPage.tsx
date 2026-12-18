import { useState } from 'react';
import { getInstitutionRankings } from '../services/apiClient';
import { useApiQuery } from '../hooks/useApi';
import {
  formatCompactRupiah,
  formatDateWib,
  formatInstitutionKind,
  formatNumber,
  formatRatioPercent,
} from '../services/formatters';
import { navigateTo } from '../services/router';
import { INSTITUTION_KIND_OPTIONS, type InstitutionKind, type RankingMetric } from '../types/api';
import { InstitutionLogo } from '../components/InstitutionLogo';
import { AboutData, Button, EmptyState, ErrorPanel, PageHeader, PaginationBar, SkeletonRows } from '../components/ui';
import { ToggleGroup, ToggleGroupItem } from '../components/ui/toggle-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { SERIES } from '../components/charts';

const ALL = 'all';
const DEFAULT_YEAR = 2025;

interface MetricConfig {
  id: RankingMetric;
  tab: string;
  column: string;
  isRatio: boolean;
  color: string;
}

const METRICS: MetricConfig[] = [
  { id: 'realization_value', tab: 'Belanja terbesar', column: 'Realisasi belanja', isRatio: false, color: SERIES[0] },
  { id: 'rup_value', tab: 'Anggaran terbesar', column: 'Rencana anggaran (RUP)', isRatio: false, color: SERIES[0] },
  { id: 'pdn_value', tab: 'Belanja PDN', column: 'Nilai produk dalam negeri', isRatio: false, color: SERIES[2] },
  { id: 'realization_ratio', tab: 'Serapan (%)', column: 'Realisasi ÷ rencana', isRatio: true, color: SERIES[0] },
  { id: 'pdn_share', tab: 'Porsi PDN (%)', column: 'Porsi PDN', isRatio: true, color: SERIES[2] },
];

const METRIC_IDS = new Set<string>(METRICS.map((m) => m.id));

function parseMetricParam(raw: string | null): RankingMetric {
  if (raw && METRIC_IDS.has(raw)) return raw as RankingMetric;
  return 'realization_value';
}

export function RankingsPage({ params }: { params: URLSearchParams }) {
  const [kind, setKind] = useState<string>(params.get('kind') || ALL);
  const [metric, setMetric] = useState<RankingMetric>(() => parseMetricParam(params.get('metric')));
  const [order, setOrder] = useState<'desc' | 'asc'>(params.get('order') === 'asc' ? 'asc' : 'desc');
  const [year, setYear] = useState<number>(DEFAULT_YEAR);
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(20);

  const query = useApiQuery(
    () =>
      getInstitutionRankings({
        year,
        kind: (kind === ALL ? '' : kind) as InstitutionKind | '',
        metric,
        order,
        limit,
        offset,
      }),
    [year, kind, metric, order, limit, offset]
  );

  const cfg = METRICS.find((m) => m.id === metric) ?? METRICS[0];
  const rows = query.data?.data ?? [];
  const availableYears = query.data?.coverage?.available_years ?? [];

  const max = Math.max(
    cfg.isRatio ? 1 : 1e6,
    ...rows.map((r) => {
      const v = r[metric];
      return typeof v === 'number' && v > 0 ? v : 0;
    })
  );

  const formatMetricValue = (v: number | null) =>
    cfg.isRatio ? formatRatioPercent(v) : formatCompactRupiah(v);

  return (
    <div>
      <PageHeader
        title="Peringkat instansi"
        description={`Urutan instansi menurut nilai anggaran, realisasi belanja, dan PDN resmi LKPP ${year}.`}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <ToggleGroup
          type="single"
          variant="outline"
          value={metric}
          onValueChange={(v) => {
            if (!v) return;
            setMetric(v as RankingMetric);
            setOffset(0);
          }}
          className="flex-wrap bg-background"
        >
          {METRICS.map((m) => (
            <ToggleGroupItem key={m.id} value={m.id} className="px-3.5 text-xs sm:text-sm">
              {m.tab}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>

        <Select
          value={kind}
          onValueChange={(v) => {
            setKind(v);
            setOffset(0);
          }}
        >
          <SelectTrigger className="w-44 bg-background" aria-label="Jenis instansi">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Semua jenis</SelectItem>
            {INSTITUTION_KIND_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={order}
          onValueChange={(v) => {
            setOrder(v as 'desc' | 'asc');
            setOffset(0);
          }}
        >
          <SelectTrigger className="w-36 bg-background" aria-label="Urutan">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="desc">Terbesar</SelectItem>
            <SelectItem value="asc">Terkecil</SelectItem>
          </SelectContent>
        </Select>

        {availableYears.length > 1 && (
          <Select
            value={String(year)}
            onValueChange={(v) => {
              setYear(Number(v));
              setOffset(0);
            }}
          >
            <SelectTrigger className="w-24 bg-background" aria-label="Tahun">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {availableYears.map((y) => (
                <SelectItem key={y} value={String(y)}>
                  {y}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
        {query.loading ? (
          <SkeletonRows rows={8} />
        ) : query.error ? (
          <div className="p-5">
            <ErrorPanel error={query.error} onRetry={query.reload} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            title="Belum ada data untuk filter ini"
            action={
              kind !== ALL ? (
                <Button size="sm" variant="outline" onClick={() => setKind(ALL)}>
                  Semua jenis
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12 pl-5 text-right">#</TableHead>
                  <TableHead>Instansi</TableHead>
                  {metric !== 'rup_value' && (
                    <TableHead className="hidden text-right md:table-cell">Anggaran (RUP)</TableHead>
                  )}
                  {metric !== 'realization_value' && (
                    <TableHead className="hidden text-right md:table-cell">Realisasi</TableHead>
                  )}
                  {!cfg.isRatio && (
                    <TableHead className="hidden text-right lg:table-cell">Serapan</TableHead>
                  )}
                  <TableHead className="w-[34%] pr-5">{cfg.column}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => {
                  const v = r[metric];
                  const barPct = v === null || v <= 0 ? 0 : Math.min(100, Math.max(2, (v / max) * 100));
                  return (
                    <TableRow key={r.code} className="cursor-pointer" onClick={() => navigateTo('instansi', r.code)}>
                      <TableCell className="pl-5 text-right text-muted-foreground tabular-nums">
                        {r.rank ?? '-'}
                      </TableCell>
                      <TableCell className="max-w-0 whitespace-normal">
                        <div className="flex items-center gap-2.5">
                          <InstitutionLogo code={r.code} name={r.name} size="sm" />
                          <div className="min-w-0">
                            <div className="line-clamp-1 font-medium">{r.name}</div>
                            <div className="text-xs text-muted-foreground">{formatInstitutionKind(r.kind)}</div>
                          </div>
                        </div>
                      </TableCell>
                      {metric !== 'rup_value' && (
                        <TableCell className="hidden w-28 text-right text-muted-foreground tabular-nums md:table-cell">
                          {formatCompactRupiah(r.rup_value)}
                        </TableCell>
                      )}
                      {metric !== 'realization_value' && (
                        <TableCell className="hidden w-28 text-right text-muted-foreground tabular-nums md:table-cell">
                          {formatCompactRupiah(r.realization_value)}
                        </TableCell>
                      )}
                      {!cfg.isRatio && (
                        <TableCell className="hidden w-20 text-right text-muted-foreground tabular-nums lg:table-cell">
                          {formatRatioPercent(r.realization_ratio)}
                        </TableCell>
                      )}
                      <TableCell className="pr-5">
                        <div className="flex items-center gap-3">
                          <div className="h-2 flex-1 rounded-full bg-muted">
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${barPct}%`, background: cfg.color }}
                            />
                          </div>
                          <span className="w-20 text-right font-medium tabular-nums">
                            {formatMetricValue(v)}
                          </span>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <PaginationBar
              total={query.data!.meta.total}
              limit={limit}
              offset={offset}
              onChangeOffset={setOffset}
              onChangeLimit={(next) => {
                setLimit(next);
                setOffset(0);
              }}
            />
          </>
        )}
      </div>

      <AboutData className="mt-4" notes={query.data?.notes}>
        <p>
          Ini perbandingan deskriptif dari data resmi Portal Satu Data LKPP, bukan skor kinerja. Rasio serapan bisa
          melebihi 100% karena perubahan anggaran atau waktu pencatatan.
        </p>
        {query.data?.coverage && (
          <p>
            {formatNumber(query.data.coverage.linked)} dari {formatNumber(query.data.coverage.institutions_in_source)}{' '}
            instansi di sumber tersambung ke kode K/L/PD
            {query.data.coverage.fetched_at ? `, diambil ${formatDateWib(query.data.coverage.fetched_at, true)}` : ''}.
          </p>
        )}
      </AboutData>
    </div>
  );
}
