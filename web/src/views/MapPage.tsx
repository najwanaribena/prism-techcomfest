'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Building2, CalendarClock, ChevronDown, X } from 'lucide-react';
import { getIndicatorRankings, getProvinces, getRupList } from '../services/apiClient';
import { useApiQuery } from '../hooks/useApi';
import { formatCompactRupiah, formatDateWib, formatNumber, formatRatioPercent } from '../services/formatters';
import { navigateTo } from '../services/router';
import type { IndicatorValue, ProvinceRow } from '../types/api';
import {
  AboutData,
  Button,
  ErrorPanel,
  OcdsAttribution,
  PageHeader,
  RupCoverageStrip,
  Section,
  Skeleton,
  SkeletonRows,
  Tag,
} from '../components/ui';
import { ToggleGroup, ToggleGroupItem } from '../components/ui/toggle-group';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../components/ui/collapsible';
import { cn } from '@/lib/utils';

type MapMetric = 'realization' | 'pdn' | 'indicators';
type TableSort = 'province' | 'realization_ratio' | 'pdn_share' | 'rup_value';

interface GeoFeature {
  type: 'Feature';
  id?: string | number;
  properties: Record<string, unknown>;
  geometry:
    | { type: 'Polygon'; coordinates: number[][][] }
    | { type: 'MultiPolygon'; coordinates: number[][][][] };
}

interface GeoCollection {
  type: 'FeatureCollection';
  features: GeoFeature[];
}

interface ProjectedProvince {
  key: string;
  geoName: string;
  path: string;
  cx: number;
  cy: number;
}

const LON_MIN = 94.8;
const LON_MAX = 141.3;
const LAT_MIN = -11.2;
const LAT_MAX = 6.2;
const SVG_W = 1000;
const SVG_H = 374;

const KEY_ALIASES: Record<string, string> = {
  daerahkhususibukotajakarta: 'dkijakarta',
  jakarta: 'dkijakarta',
  jakartaraya: 'dkijakarta',
  daerahistimewayogyakarta: 'diyogyakarta',
  yogyakarta: 'diyogyakarta',
  nanggroeacehdarussalam: 'aceh',
  bangkabelitung: 'kepulauanbangkabelitung',
  kepbangkabelitung: 'kepulauanbangkabelitung',
  kepriau: 'kepulauanriau',
};

function normalizeProvinceKey(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/^pemerintah\s+daerah\s+provinsi\s+/i, '')
    .replace(/^provinsi\s+/i, '')
    .replace(/\bkep\.\s*/gi, 'kepulauan')
    .replace(/\bd\.?\s*i\.?\s+/gi, 'di')
    .replace(/[^a-z0-9]/g, '');
  return KEY_ALIASES[cleaned] ?? cleaned;
}

function projectPoint(lon: number, lat: number): [number, number] {
  const x = ((lon - LON_MIN) / (LON_MAX - LON_MIN)) * SVG_W;
  const y = ((LAT_MAX - lat) / (LAT_MAX - LAT_MIN)) * SVG_H;
  return [x, y];
}

function ringsToSvgPath(rings: number[][][]): string {
  const parts: string[] = [];
  for (const ring of rings) {
    if (ring.length < 2) continue;
    let d = '';
    for (let i = 0; i < ring.length; i++) {
      const [lon, lat] = ring[i];
      const [x, y] = projectPoint(lon, lat);
      d += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    }
    parts.push(`${d}Z`);
  }
  return parts.join('');
}

function featureToProjected(feature: GeoFeature): ProjectedProvince | null {
  const props = feature.properties ?? {};
  const rawName = String(
    props.PROVINSI ?? props.provinsi ?? props.Propinsi ?? props.NAME_1 ?? props.name ?? ''
  ).trim();
  if (!rawName) return null;

  const polygons =
    feature.geometry.type === 'Polygon'
      ? [feature.geometry.coordinates]
      : feature.geometry.type === 'MultiPolygon'
        ? feature.geometry.coordinates
        : [];

  if (polygons.length === 0) return null;

  let path = '';
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const poly of polygons) {
    path += ringsToSvgPath(poly);
    const outer = poly[0] ?? [];
    for (const [lon, lat] of outer) {
      const [x, y] = projectPoint(lon, lat);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  return {
    key: normalizeProvinceKey(rawName),
    geoName: rawName,
    path,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

/** Five sequential blue steps (light = low, dark = high) and the no-data grey. */
const BINS = ['#cce3fd', '#9dc8f7', '#6aabf1', '#2370cd', '#0e3d7e'] as const;
const NO_DATA = 'var(--muted)';

interface Legend {
  title: string;
  caption: string;
  steps: Array<{ color: string; label: string }>;
}

function metricValue(row: ProvinceRow | undefined, metric: MapMetric, reviews: (code: string) => number | null): number | null {
  if (!row) return null;
  if (metric === 'realization') return row.provincial_government?.realization_ratio ?? null;
  if (metric === 'pdn') return row.provincial_government?.pdn_share ?? null;
  return row.institution?.code ? reviews(row.institution.code) : null;
}

function formatMetric(v: number | null, metric: MapMetric): string {
  if (v === null) return '–';
  return metric === 'indicators' ? `${v} dari 2` : formatRatioPercent(v);
}

export function MapPage() {
  const [metric, setMetric] = useState<MapMetric>('realization');
  const [geo, setGeo] = useState<ProjectedProvince[]>([]);
  const [geoLoading, setGeoLoading] = useState(true);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [pointer, setPointer] = useState({ x: 0, y: 0, w: 1000 });
  const [sortKey, setSortKey] = useState<TableSort>('realization_ratio');
  const [sortAsc, setSortAsc] = useState(false);

  const provincesQuery = useApiQuery(() => getProvinces({ rup_year: '' }), []);
  const hpsQuery = useApiQuery(() => getIndicatorRankings({ indicator: 'award_near_hps', kind: 'provinsi', limit: 50 }), []);
  const supQuery = useApiQuery(() => getIndicatorRankings({ indicator: 'top_supplier_share', kind: 'provinsi', limit: 50 }), []);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/geo/provinces')
      .then((res) => {
        if (!res.ok) throw new Error('Gagal memuat batas wilayah provinsi.');
        return res.json() as Promise<GeoCollection>;
      })
      .then((fc) => {
        if (cancelled) return;
        setGeo((fc.features ?? []).map(featureToProjected).filter((p): p is ProjectedProvince => p !== null));
        setGeoLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setGeoError(err instanceof Error ? err.message : 'Gagal memuat peta.');
        setGeoLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const provinceMap = useMemo(() => {
    const m = new Map<string, ProvinceRow>();
    for (const row of provincesQuery.data?.data ?? []) m.set(row.province_key, row);
    return m;
  }, [provincesQuery.data]);

  const indicatorsByCode = useMemo(() => {
    const m = new Map<string, IndicatorValue[]>();
    for (const list of [hpsQuery.data?.data, supQuery.data?.data]) {
      for (const r of list ?? []) {
        const cur = m.get(r.institution.code) ?? [];
        cur.push(r.indicator);
        m.set(r.institution.code, cur);
      }
    }
    return m;
  }, [hpsQuery.data, supQuery.data]);

  const reviews = (code: string): number | null => {
    const inds = indicatorsByCode.get(code) ?? [];
    if (inds.length === 0 || inds.every((i) => i.status === 'insufficient_data')) return null;
    return inds.filter((i) => i.status === 'review').length;
  };

  // Equal-width bins between the observed min and max of the current metric.
  const { colorOf, legend } = useMemo(() => {
    const rows = provincesQuery.data?.data ?? [];
    if (metric === 'indicators') {
      const steps = [
        { color: BINS[0], label: '0' },
        { color: BINS[2], label: '1' },
        { color: BINS[4], label: '2' },
      ];
      return {
        colorOf: (v: number | null) => (v === null ? NO_DATA : v >= 2 ? BINS[4] : v >= 1 ? BINS[2] : BINS[0]),
        legend: {
          title: 'Indikator tender “perlu ditinjau”',
          caption: 'Jumlah dari 2 indikator, pemerintah provinsi, tender 2017–2023',
          steps,
        } satisfies Legend,
      };
    }
    const vals = rows
      .map((r) => (metric === 'realization' ? r.provincial_government?.realization_ratio : r.provincial_government?.pdn_share))
      .filter((v): v is number => typeof v === 'number');
    const min = vals.length ? Math.min(...vals) : 0;
    const max = vals.length ? Math.max(...vals) : 1;
    const step = Math.max((max - min) / BINS.length, 0.0001);
    const binOf = (v: number) => Math.min(BINS.length - 1, Math.floor((v - min) / step));
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    return {
      colorOf: (v: number | null) => (v === null ? NO_DATA : BINS[binOf(v)]),
      legend: {
        title: metric === 'realization' ? 'Realisasi dibanding rencana' : 'Porsi produk dalam negeri',
        caption:
          metric === 'realization'
            ? 'Realisasi ÷ RUP pemerintah provinsi, 2025'
            : 'Porsi PDN dari realisasi pemerintah provinsi, 2025',
        steps: BINS.map((c, i) => ({ color: c, label: `${pct(min + step * i)}–${pct(min + step * (i + 1))}` })),
      } satisfies Legend,
    };
  }, [provincesQuery.data, metric]);

  const valueOf = (row: ProvinceRow | undefined) => metricValue(row, metric, reviews);
  const selected = selectedKey ? (provinceMap.get(selectedKey) ?? null) : null;
  const hovered = hoveredKey ? (provinceMap.get(hoveredKey) ?? null) : null;

  const ranked = useMemo(() => {
    return [...(provincesQuery.data?.data ?? [])]
      .map((r) => ({ row: r, v: metricValue(r, metric, reviews) }))
      .filter((x): x is { row: ProvinceRow; v: number } => x.v !== null)
      .sort((a, b) => b.v - a.v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provincesQuery.data, metric, indicatorsByCode]);

  const loading = geoLoading || provincesQuery.loading;

  return (
    <div className="space-y-6">
      <PageHeader title="Peta" description="Bandingkan pemerintah provinsi. Arahkan atau klik provinsi untuk detail." />

      <ToggleGroup
        type="single"
        variant="outline"
        value={metric}
        onValueChange={(v) => v && setMetric(v as MapMetric)}
        className="bg-background"
      >
        <ToggleGroupItem value="realization" className="px-4">
          Realisasi
        </ToggleGroupItem>
        <ToggleGroupItem value="pdn" className="px-4">
          Produk dalam negeri
        </ToggleGroupItem>
        <ToggleGroupItem value="indicators" className="px-4">
          Indikator
        </ToggleGroupItem>
      </ToggleGroup>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Section
          title={legend.title}
          description={legend.caption}
          bodyClassName="px-3 pb-4 sm:px-5"
        >
          {provincesQuery.error ? (
            <ErrorPanel error={provincesQuery.error} onRetry={provincesQuery.reload} />
          ) : geoError ? (
            <div className="py-16 text-center text-sm text-destructive">{geoError}</div>
          ) : loading ? (
            <div className="relative aspect-[1000/374] w-full overflow-hidden rounded-lg">
              <Skeleton className="absolute inset-0" />
              <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">Memuat peta…</div>
            </div>
          ) : (
            <div
              className="relative select-none"
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setPointer({ x: e.clientX - rect.left, y: e.clientY - rect.top, w: rect.width });
              }}
              onMouseLeave={() => setHoveredKey(null)}
            >
              <svg viewBox={`0 0 ${SVG_W} ${SVG_H}`} className="block h-auto w-full" role="img" aria-label={`Peta 38 provinsi: ${legend.title}`}>
                {geo.map((feat) => {
                  const row = provinceMap.get(feat.key);
                  const active = hoveredKey === feat.key || selectedKey === feat.key;
                  return (
                    <path
                      key={feat.key}
                      d={feat.path}
                      fill={colorOf(valueOf(row))}
                      stroke={active ? 'var(--foreground)' : 'var(--card)'}
                      strokeWidth={active ? 1.6 : 0.7}
                      strokeLinejoin="round"
                      className="cursor-pointer transition-[fill] duration-300"
                      onMouseEnter={() => setHoveredKey(feat.key)}
                      onClick={() => setSelectedKey((prev) => (prev === feat.key ? null : feat.key))}
                    />
                  );
                })}
              </svg>

              {hovered && (
                <div
                  className="pointer-events-none absolute z-20 w-56 rounded-lg border bg-popover px-3 py-2.5 text-xs shadow-lg"
                  style={{ left: Math.min(pointer.x + 14, Math.max(8, pointer.w - 236)), top: Math.max(pointer.y - 10, 8) }}
                >
                  <div className="text-sm font-medium">{hovered.province}</div>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="size-2.5 rounded-sm" style={{ background: colorOf(valueOf(hovered)) }} />
                    <span className="text-lg font-semibold tabular-nums">{formatMetric(valueOf(hovered), metric)}</span>
                  </div>
                  <div className="mt-0.5 text-muted-foreground">
                    {metric === 'indicators'
                      ? 'indikator perlu ditinjau'
                      : `${formatCompactRupiah(
                          metric === 'realization'
                            ? hovered.provincial_government?.realization_value
                            : hovered.provincial_government?.pdn_realization_value
                        )} dari ${formatCompactRupiah(
                          metric === 'realization'
                            ? hovered.provincial_government?.rup_value
                            : hovered.provincial_government?.realization_value
                        )}`}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Stepped legend: every colour has its range written next to it. */}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 px-2 text-xs text-muted-foreground">
            {legend.steps.map((s) => (
              <span key={s.label} className="inline-flex items-center gap-1.5 tabular-nums">
                <span className="h-3 w-5 rounded-[3px]" style={{ background: s.color }} />
                {s.label}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-5 rounded-[3px]" style={{ background: NO_DATA }} />
              Tidak ada data
            </span>
          </div>
        </Section>

        {selected ? (
          <ProvincePanel
            row={selected}
            indicators={selected.institution?.code ? (indicatorsByCode.get(selected.institution.code) ?? []) : []}
            onClose={() => setSelectedKey(null)}
          />
        ) : (
          <Section title="Peringkat" description={legend.caption} bodyClassName="pb-2">
            {loading ? (
              <SkeletonRows rows={6} />
            ) : (
              <RankList
                title="Tertinggi"
                items={ranked.slice(0, 5)}
                metric={metric}
                colorOf={colorOf}
                onSelect={setSelectedKey}
              />
            )}
            {!loading && (
              <RankList
                title="Terendah"
                items={ranked.slice(-5).reverse()}
                metric={metric}
                colorOf={colorOf}
                onSelect={setSelectedKey}
              />
            )}
          </Section>
        )}
      </div>

      <Collapsible className="group/table">
        <CollapsibleTrigger asChild>
          <Button variant="outline" size="sm" className="bg-background">
            Tabel 38 provinsi
            <ChevronDown className="transition-transform group-data-[state=open]/table:rotate-180" />
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-3 data-[state=open]:animate-fade-up">
          <ProvinceTable
            rows={provincesQuery.data?.data ?? []}
            sortKey={sortKey}
            sortAsc={sortAsc}
            onSort={(k) => {
              if (k === sortKey) setSortAsc((a) => !a);
              else {
                setSortKey(k);
                setSortAsc(k === 'province');
              }
            }}
            selectedKey={selectedKey}
            onSelect={(k) => {
              setSelectedKey(k);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        </CollapsibleContent>
      </Collapsible>

      <AboutData notes={provincesQuery.data?.notes}>
        <p>
          Angka rencana, realisasi, dan PDN adalah agregat resmi Portal Satu Data LKPP
          {provincesQuery.data?.lkpp.fetched_at ? `, diambil ${formatDateWib(provincesQuery.data.lkpp.fetched_at)}` : ''}. Warna dibagi
          rata antara nilai terendah dan tertinggi; lebih gelap berarti nilainya lebih tinggi, bukan lebih baik atau buruk.
        </p>
        <p>
          Batas wilayah:{' '}
          <a
            href="https://github.com/denyherianto/indonesia-geojson-topojson-maps-with-38-provinces"
            target="_blank"
            rel="noreferrer"
            className="underline"
          >
            denyherianto/indonesia-geojson-topojson-maps-with-38-provinces
          </a>{' '}
          (CC BY 4.0, tanpa perubahan).
        </p>
        {provincesQuery.data?.coverage && <RupCoverageStrip coverage={provincesQuery.data.coverage} />}
        <OcdsAttribution />
      </AboutData>
    </div>
  );
}

function RankList({
  title,
  items,
  metric,
  colorOf,
  onSelect,
}: {
  title: string;
  items: Array<{ row: ProvinceRow; v: number }>;
  metric: MapMetric;
  colorOf: (v: number | null) => string;
  onSelect: (key: string) => void;
}) {
  return (
    <div className="border-t pt-2">
      <div className="px-5 pb-1 text-xs font-medium text-muted-foreground">{title}</div>
      <ul>
        {items.map(({ row, v }) => (
          <li key={row.province_key}>
            <button
              type="button"
              onClick={() => onSelect(row.province_key)}
              className="flex w-full items-center justify-between gap-3 px-5 py-1.5 text-left text-sm hover:bg-muted/60"
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="size-2.5 shrink-0 rounded-sm" style={{ background: colorOf(v) }} />
                <span className="truncate">{row.province}</span>
              </span>
              <span className="shrink-0 font-medium tabular-nums">{formatMetric(v, metric)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ProvincePanel({ row, indicators, onClose }: { row: ProvinceRow; indicators: IndicatorValue[]; onClose: () => void }) {
  const pg = row.provincial_government;
  const rupQuery = useApiQuery(
    () => getRupList({ provinsi: row.province, sort: 'pagu_desc', limit: 3 }),
    [row.province]
  );
  const review = indicators.filter((i) => i.status === 'review').length;
  return (
    <Section
      title={row.province}
      description={row.institution?.name ?? 'Pemerintah provinsi'}
      action={
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Tutup">
          <X />
        </Button>
      }
      className="animate-fade-up"
      bodyClassName="space-y-4 px-5 pb-5"
    >
      <dl className="grid grid-cols-2 gap-3">
        {[
          ['Rencana 2025', formatCompactRupiah(pg?.rup_value)],
          ['Realisasi 2025', formatCompactRupiah(pg?.realization_value)],
          ['Realisasi ÷ rencana', formatRatioPercent(pg?.realization_ratio)],
          ['Produk dalam negeri', formatRatioPercent(pg?.pdn_share)],
        ].map(([l, v]) => (
          <div key={l} className="rounded-lg bg-muted/60 px-3 py-2">
            <dt className="text-xs text-muted-foreground">{l}</dt>
            <dd className="text-base font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {indicators.length > 0 && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">Indikator tender</span>
          <Tag tone={review > 0 ? 'red' : 'emerald'}>{review > 0 ? `${review} perlu ditinjau` : 'Umum'}</Tag>
        </div>
      )}
      <div>
        <div className="mb-1.5 text-xs font-medium text-muted-foreground">Paket RUP terbesar di wilayah ini</div>
        {rupQuery.loading ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-4/5" />
          </div>
        ) : (rupQuery.data?.data.length ?? 0) === 0 ? (
          <p className="text-sm text-muted-foreground">Belum ada paket tersimpan.</p>
        ) : (
          <ul className="space-y-1.5">
            {rupQuery.data!.data.map((pkg) => (
              <li key={pkg.kode_rup}>
                <button
                  type="button"
                  onClick={() => navigateTo('rup', pkg.kode_rup)}
                  className="flex w-full items-baseline justify-between gap-3 text-left text-sm hover:text-primary"
                >
                  <span className="line-clamp-1">{pkg.nama_paket ?? pkg.kode_rup}</span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatCompactRupiah(pkg.pagu)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {row.institution && (
          <Button size="sm" onClick={() => navigateTo('instansi', row.institution!.code)}>
            <Building2 />
            Profil pemprov
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={() => navigateTo('rup', null, { provinsi: row.province })}>
          <CalendarClock />
          Paket RUP
        </Button>
      </div>
    </Section>
  );
}

function ProvinceTable({
  rows,
  sortKey,
  sortAsc,
  onSort,
  selectedKey,
  onSelect,
}: {
  rows: ProvinceRow[];
  sortKey: TableSort;
  sortAsc: boolean;
  onSort: (k: TableSort) => void;
  selectedKey: string | null;
  onSelect: (key: string) => void;
}) {
  const sorted = useMemo(() => {
    const val = (r: ProvinceRow): number | string => {
      if (sortKey === 'province') return r.province;
      if (sortKey === 'realization_ratio') return r.provincial_government?.realization_ratio ?? -1;
      if (sortKey === 'pdn_share') return r.provincial_government?.pdn_share ?? -1;
      return r.provincial_government?.rup_value ?? -1;
    };
    return [...rows].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const c = typeof x === 'string' ? x.localeCompare(String(y)) : x - (y as number);
      return sortAsc ? c : -c;
    });
  }, [rows, sortKey, sortAsc]);

  const Head = ({ k, children, right }: { k: TableSort; children: React.ReactNode; right?: boolean }) => (
    <TableHead className={cn(right && 'text-right', k === 'province' && 'pl-5')}>
      <button type="button" onClick={() => onSort(k)} className="inline-flex items-center gap-1 hover:text-foreground">
        {children}
        {sortKey === k && (sortAsc ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
      </button>
    </TableHead>
  );

  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <Table>
        <TableHeader>
          <TableRow>
            <Head k="province">Provinsi</Head>
            <Head k="rup_value" right>
              Rencana 2025
            </Head>
            <TableHead className="text-right">Realisasi 2025</TableHead>
            <Head k="realization_ratio" right>
              Realisasi ÷ rencana
            </Head>
            <Head k="pdn_share" right>
              PDN
            </Head>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sorted.map((r) => (
            <TableRow
              key={r.province_key}
              data-state={selectedKey === r.province_key ? 'selected' : undefined}
              className="cursor-pointer"
              onClick={() => onSelect(r.province_key)}
            >
              <TableCell className="pl-5 font-medium">{r.province}</TableCell>
              <TableCell className="text-right tabular-nums">{formatCompactRupiah(r.provincial_government?.rup_value)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatCompactRupiah(r.provincial_government?.realization_value)}</TableCell>
              <TableCell className="text-right font-medium tabular-nums">
                {formatRatioPercent(r.provincial_government?.realization_ratio)}
              </TableCell>
              <TableCell className="pr-5 text-right tabular-nums">{formatRatioPercent(r.provincial_government?.pdn_share)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="border-t px-5 py-2.5 text-xs text-muted-foreground">{formatNumber(rows.length)} provinsi</div>
    </div>
  );
}
