'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Building2,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  Maximize2,
  Minus,
  Plus,
  X,
} from 'lucide-react';
import {
  getAllKabKotaData,
  getAllKabKotaIndicators,
  getIndicatorRankings,
  getProvinces,
  getRupList,
} from '../services/apiClient';
import { useApiQuery } from '../hooks/useApi';
import { formatCompactRupiah, formatDateWib, formatNumber, formatRatioPercent } from '../services/formatters';
import { navigateTo } from '../services/router';
import type { IndicatorValue, ProvinceRow } from '../types/api';
import {
  SVG_H,
  SVG_W,
  buildDistrictLookup,
  computeFitViewBox,
  districtMatchKey,
  projectFeature,
  type DistrictDataRow,
  type GeoCollection,
  type ProjectedRegion,
} from '../lib/map-geo';
import { InstitutionLogo } from '../components/InstitutionLogo';
import logoManifest from '../data/institutionLogos.json';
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

const LOGOS = logoManifest as Record<string, string>;

type MapMetric = 'realization' | 'pdn' | 'indicators';
type TableSort = 'name' | 'realization_ratio' | 'pdn_share' | 'rup_value';

interface ViewBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const FULL_VB: ViewBox = { x: 0, y: 0, w: SVG_W, h: SVG_H };
const MAX_ZOOM = 16;

/** Five sequential blue steps (light = low, dark = high) and the no-data grey. */
const BINS = ['#cce3fd', '#9dc8f7', '#6aabf1', '#2370cd', '#0e3d7e'] as const;
const NO_DATA = 'var(--muted)';

interface Legend {
  title: string;
  caption: string;
  steps: Array<{ color: string; label: string }>;
}

function clampViewBox(vb: ViewBox): ViewBox {
  const aspect = SVG_W / SVG_H;
  const minW = SVG_W / MAX_ZOOM;
  const w = Math.max(minW, Math.min(SVG_W, vb.w));
  const h = w / aspect;
  const padX = w * 0.15;
  const padY = h * 0.15;
  const x = Math.max(-padX, Math.min(SVG_W - w + padX, vb.x));
  const y = Math.max(-padY, Math.min(SVG_H - h + padY, vb.y));
  return { x, y, w, h };
}

function provinceMetricValue(
  row: ProvinceRow | undefined,
  metric: MapMetric,
  reviews: (code: string) => number | null
): number | null {
  if (!row) return null;
  if (metric === 'realization') return row.provincial_government?.realization_ratio ?? null;
  if (metric === 'pdn') return row.provincial_government?.pdn_share ?? null;
  return row.institution?.code ? reviews(row.institution.code) : null;
}

function districtMetricValue(
  row: DistrictDataRow | undefined,
  metric: MapMetric,
  reviews: (code: string) => number | null
): number | null {
  if (!row) return null;
  if (metric === 'realization') return row.realization_ratio;
  if (metric === 'pdn') return row.pdn_share;
  return row.institutionCode ? reviews(row.institutionCode) : null;
}

function formatMetric(v: number | null, metric: MapMetric): string {
  if (v === null) return '–';
  return metric === 'indicators' ? `${v} dari 2` : formatRatioPercent(v);
}

export function MapPage() {
  const [metric, setMetric] = useState<MapMetric>('realization');
  const [provincesGeo, setProvincesGeo] = useState<ProjectedRegion[]>([]);
  const [geoLoading, setGeoLoading] = useState(true);
  const [geoError, setGeoError] = useState<string | null>(null);

  // Drill-down state: activeProvinceKey = zoomed into a province showing its Kab/Kota
  const [activeProvinceKey, setActiveProvinceKey] = useState<string | null>(null);
  const [selectedDistrictKey, setSelectedDistrictKey] = useState<string | null>(null);
  const [hoveredProvKey, setHoveredProvKey] = useState<string | null>(null);
  const [hoveredDistKey, setHoveredDistKey] = useState<string | null>(null);

  // Per-province Kab/Kota GeoJSON cache
  const [kabGeoCache, setKabGeoCache] = useState<Record<string, ProjectedRegion[]>>({});
  const [kabGeoLoading, setKabGeoLoading] = useState(false);

  // Zoom & pan viewBox state + smooth animation ref
  const [viewBox, setViewBox] = useState<ViewBox>(FULL_VB);
  const viewBoxRef = useRef<ViewBox>(FULL_VB);
  viewBoxRef.current = viewBox;
  const animRef = useRef<number | null>(null);
  const svgContainerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    startVb: ViewBox;
    pxPerSvgUnit: number;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [pointer, setPointer] = useState({ x: 0, y: 0, w: 1000 });
  const [sortKey, setSortKey] = useState<TableSort>('realization_ratio');
  const [sortAsc, setSortAsc] = useState(false);

  // National data
  const provincesQuery = useApiQuery(() => getProvinces({ rup_year: '' }), []);
  const hpsQuery = useApiQuery(() => getIndicatorRankings({ indicator: 'award_near_hps', kind: 'provinsi', limit: 50 }), []);
  const supQuery = useApiQuery(() => getIndicatorRankings({ indicator: 'top_supplier_share', kind: 'provinsi', limit: 50 }), []);

  // Lazy-load Kab/Kota data once the user drills into any province
  const [kabDataEnabled, setKabDataEnabled] = useState(false);
  const kabDataQuery = useApiQuery(
    () => (kabDataEnabled ? getAllKabKotaData(2025) : Promise.resolve(null)),
    [kabDataEnabled]
  );
  const kabIndicatorsQuery = useApiQuery(
    () => (kabDataEnabled ? getAllKabKotaIndicators() : Promise.resolve(null)),
    [kabDataEnabled]
  );

  // Smooth animated viewBox transition
  const animateViewBoxTo = useCallback((target: ViewBox) => {
    const clamped = clampViewBox(target);
    if (animRef.current !== null) cancelAnimationFrame(animRef.current);
    const from = viewBoxRef.current;
    const start = performance.now();
    const duration = 340;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const ease = 1 - Math.pow(1 - t, 3);
      setViewBox({
        x: from.x + (clamped.x - from.x) * ease,
        y: from.y + (clamped.y - from.y) * ease,
        w: from.w + (clamped.w - from.w) * ease,
        h: from.h + (clamped.h - from.h) * ease,
      });
      if (t < 1) {
        animRef.current = requestAnimationFrame(step);
      } else {
        animRef.current = null;
      }
    };
    animRef.current = requestAnimationFrame(step);
  }, []);

  useEffect(() => {
    return () => {
      if (animRef.current !== null) cancelAnimationFrame(animRef.current);
    };
  }, []);

  // Load 38-province GeoJSON
  useEffect(() => {
    let cancelled = false;
    fetch('/api/geo/provinces')
      .then((res) => {
        if (!res.ok) throw new Error('Gagal memuat batas wilayah provinsi.');
        return res.json() as Promise<GeoCollection>;
      })
      .then((fc) => {
        if (cancelled) return;
        setProvincesGeo(
          (fc.features ?? [])
            .map((f) => projectFeature(f, 'provinsi'))
            .filter((p): p is ProjectedRegion => p !== null)
        );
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

  // Load Kab/Kota GeoJSON on demand when entering a province
  useEffect(() => {
    if (!activeProvinceKey) return;
    setKabDataEnabled(true);
    if (kabGeoCache[activeProvinceKey]) return;

    let cancelled = false;
    setKabGeoLoading(true);
    fetch(`/api/geo/kabkota/${encodeURIComponent(activeProvinceKey)}`)
      .then((res) => {
        if (!res.ok) throw new Error('Gagal memuat batas kab/kota.');
        return res.json() as Promise<GeoCollection>;
      })
      .then((fc) => {
        if (cancelled) return;
        const projected = (fc.features ?? [])
          .map((f) => projectFeature(f, 'kabkota'))
          .filter((p): p is ProjectedRegion => p !== null);
        setKabGeoCache((prev) => ({ ...prev, [activeProvinceKey]: projected }));
        setKabGeoLoading(false);
      })
      .catch(() => {
        if (!cancelled) setKabGeoLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeProvinceKey, kabGeoCache]);

  // Non-passive wheel zoom listener so scrolling inside the map zooms around the cursor smoothly
  useEffect(() => {
    const el = svgContainerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (animRef.current !== null) {
        cancelAnimationFrame(animRef.current);
        animRef.current = null;
      }
      const svg = svgRef.current;
      const ctm = svg?.getScreenCTM();
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const factor = e.deltaY < 0 ? 0.8 : 1.25;
      setViewBox((cur) => {
        const nextW = Math.max(SVG_W / MAX_ZOOM, Math.min(SVG_W, cur.w * factor));
        const nextH = nextW / (SVG_W / SVG_H);

        let mx: number;
        let my: number;
        if (svg && ctm && ctm.a !== 0) {
          const pt = svg.createSVGPoint();
          pt.x = e.clientX;
          pt.y = e.clientY;
          const svgPt = pt.matrixTransform(ctm.inverse());
          mx = svgPt.x;
          my = svgPt.y;
        } else {
          mx = cur.x + ((e.clientX - rect.left) / rect.width) * cur.w;
          my = cur.y + ((e.clientY - rect.top) / rect.height) * cur.h;
        }

        const fx = (mx - cur.x) / cur.w;
        const fy = (my - cur.y) / cur.h;
        return clampViewBox({
          x: mx - fx * nextW,
          y: my - fy * nextH,
          w: nextW,
          h: nextH,
        });
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [geoLoading, provincesQuery.loading]);

  const provinceMap = useMemo(() => {
    const m = new Map<string, ProvinceRow>();
    for (const row of provincesQuery.data?.data ?? []) m.set(row.province_key, row);
    return m;
  }, [provincesQuery.data]);

  const provinceGeoMap = useMemo(() => {
    const m = new Map<string, ProjectedRegion>();
    for (const g of provincesGeo) m.set(g.key, g);
    return m;
  }, [provincesGeo]);

  // Combined indicators map (provinsi + kab/kota)
  const indicatorsByCode = useMemo(() => {
    const m = new Map<string, IndicatorValue[]>();
    for (const list of [hpsQuery.data?.data, supQuery.data?.data, kabIndicatorsQuery.data ?? undefined]) {
      for (const r of list ?? []) {
        const cur = m.get(r.institution.code) ?? [];
        if (!cur.some((x) => x.id === r.indicator.id)) cur.push(r.indicator);
        m.set(r.institution.code, cur);
      }
    }
    return m;
  }, [hpsQuery.data, supQuery.data, kabIndicatorsQuery.data]);

  const reviews = useCallback(
    (code: string): number | null => {
      const inds = indicatorsByCode.get(code) ?? [];
      if (inds.length === 0 || inds.every((i) => i.status === 'insufficient_data')) return null;
      return inds.filter((i) => i.status === 'review').length;
    },
    [indicatorsByCode]
  );

  // District lookup across all 508 autonomous kab/kota
  const districtLookup = useMemo(() => {
    if (!kabDataQuery.data) return new Map();
    return buildDistrictLookup(kabDataQuery.data.rankings, kabDataQuery.data.institutions);
  }, [kabDataQuery.data]);

  const activeKabGeo = activeProvinceKey ? (kabGeoCache[activeProvinceKey] ?? []) : [];
  const activeProvinceRow = activeProvinceKey ? (provinceMap.get(activeProvinceKey) ?? null) : null;

  // Build DistrictDataRow list for the active province
  const districtRowsMap = useMemo(() => {
    const m = new Map<string, DistrictDataRow>();
    if (!activeProvinceKey) return m;
    const isDki = activeProvinceKey === 'dkijakarta';
    const dkiPg = isDki ? activeProvinceRow?.provincial_government : null;
    const dkiInst = isDki ? activeProvinceRow?.institution : null;

    for (const feat of activeKabGeo) {
      if (feat.kind !== 'kabupaten' && feat.kind !== 'kota') continue;
      const mk = districtMatchKey(feat.kind, feat.geoName);
      const match = districtLookup.get(mk) as
        | { code: string; name: string; ranking: { rup_value: number | null; realization_value: number | null; realization_ratio: number | null; pdn_value: number | null; pdn_share: number | null } | null }
        | undefined;

      if (isDki && !match) {
        m.set(feat.key, {
          geoKey: feat.key,
          name: feat.geoName,
          kind: feat.kind,
          provinceKey: activeProvinceKey,
          provinceName: activeProvinceRow?.province ?? 'DKI Jakarta',
          institutionCode: dkiInst?.code ?? null,
          institutionName: dkiInst?.name ?? 'Pemerintah Daerah Provinsi DKI Jakarta',
          rup_value: dkiPg?.rup_value ?? null,
          realization_value: dkiPg?.realization_value ?? null,
          realization_ratio: dkiPg?.realization_ratio ?? null,
          pdn_share: dkiPg?.pdn_share ?? null,
          pdn_value: dkiPg?.pdn_realization_value ?? null,
          isDkiAdmin: true,
        });
      } else {
        m.set(feat.key, {
          geoKey: feat.key,
          name: feat.geoName,
          kind: feat.kind,
          provinceKey: activeProvinceKey,
          provinceName: activeProvinceRow?.province ?? activeProvinceKey,
          institutionCode: match?.code ?? null,
          institutionName: match?.name ?? null,
          rup_value: match?.ranking?.rup_value ?? null,
          realization_value: match?.ranking?.realization_value ?? null,
          realization_ratio: match?.ranking?.realization_ratio ?? null,
          pdn_share: match?.ranking?.pdn_share ?? null,
          pdn_value: match?.ranking?.pdn_value ?? null,
        });
      }
    }
    return m;
  }, [activeProvinceKey, activeKabGeo, districtLookup, activeProvinceRow]);

  const activeDistrictRows = useMemo(() => [...districtRowsMap.values()], [districtRowsMap]);

  // Color scale & legend adapt automatically to National (38 Provinsi) vs Province Drill-Down (Kab/Kota)
  const inProvinceView = Boolean(activeProvinceKey && activeKabGeo.length > 0);

  const { colorOf, legend } = useMemo(() => {
    const scopeLabel = inProvinceView
      ? `kabupaten/kota di ${activeProvinceRow?.province ?? 'provinsi ini'}`
      : 'pemerintah provinsi';

    if (metric === 'indicators') {
      return {
        colorOf: (v: number | null) => (v === null ? NO_DATA : v >= 2 ? BINS[4] : v >= 1 ? BINS[2] : BINS[0]),
        legend: {
          title: 'Indikator tender “perlu ditinjau”',
          caption: `Jumlah dari 2 indikator, ${scopeLabel}, tender 2017–2023`,
          steps: [
            { color: BINS[0], label: '0' },
            { color: BINS[2], label: '1' },
            { color: BINS[4], label: '2' },
          ],
        } satisfies Legend,
      };
    }

    const vals = inProvinceView
      ? activeDistrictRows
          .map((r) => (metric === 'realization' ? r.realization_ratio : r.pdn_share))
          .filter((v): v is number => typeof v === 'number')
      : (provincesQuery.data?.data ?? [])
          .map((r) =>
            metric === 'realization'
              ? r.provincial_government?.realization_ratio
              : r.provincial_government?.pdn_share
          )
          .filter((v): v is number => typeof v === 'number');

    const min = vals.length ? Math.min(...vals) : 0;
    const max = vals.length ? Math.max(...vals) : 1;
    const step = Math.max((max - min) / BINS.length, 0.0001);
    const binOf = (v: number) => Math.min(BINS.length - 1, Math.max(0, Math.floor((v - min) / step)));
    const pct = (v: number) => `${Math.round(v * 100)}%`;

    return {
      colorOf: (v: number | null) => (v === null ? NO_DATA : BINS[binOf(v)]),
      legend: {
        title: metric === 'realization' ? 'Realisasi dibanding rencana' : 'Porsi produk dalam negeri',
        caption:
          metric === 'realization'
            ? `Realisasi ÷ RUP ${scopeLabel}, 2025`
            : `Porsi PDN dari realisasi ${scopeLabel}, 2025`,
        steps: BINS.map((c, i) => ({ color: c, label: `${pct(min + step * i)}–${pct(min + step * (i + 1))}` })),
      } satisfies Legend,
    };
  }, [provincesQuery.data, activeDistrictRows, inProvinceView, activeProvinceRow, metric]);

  // Actions: drill into province / zoom back out / zoom buttons
  const openProvince = useCallback(
    (provKey: string) => {
      setActiveProvinceKey(provKey);
      setSelectedDistrictKey(null);
      setHoveredProvKey(null);
      setHoveredDistKey(null);
      const feat = provinceGeoMap.get(provKey);
      if (feat) animateViewBoxTo(computeFitViewBox(feat.bbox, 0.14));
    },
    [provinceGeoMap, animateViewBoxTo]
  );

  const resetToNational = useCallback(() => {
    setActiveProvinceKey(null);
    setSelectedDistrictKey(null);
    setHoveredProvKey(null);
    setHoveredDistKey(null);
    animateViewBoxTo(FULL_VB);
  }, [animateViewBoxTo]);

  const zoomBy = useCallback(
    (factor: number) => {
      const cur = viewBoxRef.current;
      const nextW = Math.max(SVG_W / MAX_ZOOM, Math.min(SVG_W, cur.w * factor));
      const nextH = nextW / (SVG_W / SVG_H);
      const cx = cur.x + cur.w / 2;
      const cy = cur.y + cur.h / 2;
      animateViewBoxTo({ x: cx - nextW / 2, y: cy - nextH / 2, w: nextW, h: nextH });
    },
    [animateViewBoxTo]
  );

  const resetZoom = useCallback(() => {
    if (activeProvinceKey) {
      const feat = provinceGeoMap.get(activeProvinceKey);
      if (feat) {
        animateViewBoxTo(computeFitViewBox(feat.bbox, 0.14));
        return;
      }
    }
    animateViewBoxTo(FULL_VB);
  }, [activeProvinceKey, provinceGeoMap, animateViewBoxTo]);

  // Drag-to-pan handlers
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    if (animRef.current !== null) {
      cancelAnimationFrame(animRef.current);
      animRef.current = null;
    }
    const ctm = svgRef.current?.getScreenCTM();
    const rect = e.currentTarget.getBoundingClientRect();
    const pxPerSvgUnit = ctm && ctm.a > 0 ? ctm.a : Math.max(1, rect.width) / viewBoxRef.current.w;
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      startVb: viewBoxRef.current,
      pxPerSvgUnit,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setPointer({ x: e.clientX - rect.left, y: e.clientY - rect.top, w: rect.width });

    const d = dragRef.current;
    if (!d || !d.active) return;
    const dxPx = e.clientX - d.startX;
    const dyPx = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dxPx, dyPx) < 4) return;
    if (!d.moved) {
      d.moved = true;
      setIsDragging(true);
    }
    const dxSvg = dxPx / d.pxPerSvgUnit;
    const dySvg = dyPx / d.pxPerSvgUnit;
    setViewBox(
      clampViewBox({
        x: d.startVb.x - dxSvg,
        y: d.startVb.y - dySvg,
        w: d.startVb.w,
        h: d.startVb.h,
      })
    );
  };

  const endDrag = () => {
    if (dragRef.current) {
      // Keep `moved` readable during the synchronous click event that immediately follows mouseup
      const wasMoved = dragRef.current.moved;
      dragRef.current = null;
      setIsDragging(false);
      if (wasMoved) {
        // Brief suppression guard via dataset
        const el = svgContainerRef.current;
        if (el) {
          el.dataset.dragged = '1';
          setTimeout(() => {
            if (el) delete el.dataset.dragged;
          }, 50);
        }
      }
    }
  };

  const wasDragged = () => svgContainerRef.current?.dataset.dragged === '1';

  const zoomRatio = SVG_W / viewBox.w;
  const provValueOf = (row: ProvinceRow | undefined) => provinceMetricValue(row, metric, reviews);
  const distValueOf = (row: DistrictDataRow | undefined) => districtMetricValue(row, metric, reviews);

  const selectedDistrict = selectedDistrictKey ? (districtRowsMap.get(selectedDistrictKey) ?? null) : null;
  const hoveredProvince = hoveredProvKey ? (provinceMap.get(hoveredProvKey) ?? null) : null;
  const hoveredDistrict = hoveredDistKey ? (districtRowsMap.get(hoveredDistKey) ?? null) : null;

  // Selected feature centroid for rendering the Pemda crest marker on the map
  const activePin = useMemo(() => {
    if (selectedDistrictKey) {
      const feat = activeKabGeo.find((f) => f.key === selectedDistrictKey);
      const row = districtRowsMap.get(selectedDistrictKey);
      const code = row?.institutionCode;
      if (feat && code && LOGOS[code]) {
        return { cx: feat.cx, cy: feat.cy, logo: `${LOGOS[code]}?v=2`, label: row.name };
      }
    }
    if (activeProvinceKey) {
      const feat = provinceGeoMap.get(activeProvinceKey);
      const code = activeProvinceRow?.institution?.code;
      if (feat && code && LOGOS[code] && !selectedDistrictKey) {
        return { cx: feat.cx, cy: feat.cy, logo: `${LOGOS[code]}?v=2`, label: activeProvinceRow.province };
      }
    }
    return null;
  }, [selectedDistrictKey, activeKabGeo, districtRowsMap, activeProvinceKey, provinceGeoMap, activeProvinceRow]);

  // National ranked provinces
  const rankedProvinces = useMemo(() => {
    return [...(provincesQuery.data?.data ?? [])]
      .map((r) => ({ row: r, v: provinceMetricValue(r, metric, reviews) }))
      .filter((x): x is { row: ProvinceRow; v: number } => x.v !== null)
      .sort((a, b) => b.v - a.v);
  }, [provincesQuery.data, metric, reviews]);

  // Ranked districts inside active province
  const rankedDistricts = useMemo(() => {
    return [...activeDistrictRows]
      .map((r) => ({ row: r, v: districtMetricValue(r, metric, reviews) }))
      .sort((a, b) => (b.v ?? -1) - (a.v ?? -1));
  }, [activeDistrictRows, metric, reviews]);

  const loading = geoLoading || provincesQuery.loading;
  const pinRadius = Math.max(1.2, 13 / zoomRatio);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Peta"
        description="Klik provinsi untuk zoom dan melihat rincian kabupaten/kota. Scroll untuk zoom, geser untuk mengarahkan peta."
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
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

        {/* Breadcrumb when zoomed into a province */}
        {activeProvinceKey && (
          <div className="flex flex-wrap items-center gap-1.5 text-sm">
            <Button variant="outline" size="sm" onClick={resetToNational} className="bg-background">
              <ArrowLeft className="size-3.5" />
              Indonesia
            </Button>
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
            <button
              type="button"
              onClick={() => {
                setSelectedDistrictKey(null);
                resetZoom();
              }}
              className="inline-flex items-center gap-2 rounded-lg border bg-card px-2.5 py-1 text-xs font-medium shadow-2xs transition hover:border-primary/40"
            >
              <InstitutionLogo
                code={activeProvinceRow?.institution?.code}
                name={activeProvinceRow?.institution?.name}
                size="xs"
                className="size-4 border-0"
              />
              <span>{activeProvinceRow?.province ?? activeProvinceKey}</span>
              {activeKabGeo.length > 0 && (
                <span className="text-muted-foreground">({activeKabGeo.length} kab/kota)</span>
              )}
            </button>
            {selectedDistrict && (
              <>
                <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/5 px-2.5 py-1 text-xs font-medium text-foreground">
                  <InstitutionLogo
                    code={selectedDistrict.institutionCode}
                    name={selectedDistrict.institutionName}
                    size="xs"
                    className="size-4 border-0"
                  />
                  <span>{selectedDistrict.name}</span>
                </span>
              </>
            )}
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <Section
          title={legend.title}
          description={legend.caption}
          className="flex flex-col"
          action={
            kabGeoLoading || (kabDataEnabled && kabDataQuery.loading) ? (
              <span className="text-xs text-muted-foreground">Memuat kab/kota…</span>
            ) : (
              <span className="text-xs tabular-nums text-muted-foreground">
                {zoomRatio > 1.05 ? `${zoomRatio.toFixed(1).replace('.', ',')}×` : '1×'}
              </span>
            )
          }
          bodyClassName="flex flex-1 flex-col px-3 pb-4 sm:px-5"
        >
          {provincesQuery.error ? (
            <ErrorPanel error={provincesQuery.error} onRetry={provincesQuery.reload} />
          ) : geoError ? (
            <div className="py-16 text-center text-sm text-destructive">{geoError}</div>
          ) : loading ? (
            <div className="relative min-h-[320px] flex-1 overflow-hidden rounded-lg">
              <Skeleton className="absolute inset-0" />
              <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
                Memuat peta…
              </div>
            </div>
          ) : (
            <div
              ref={svgContainerRef}
              className={cn(
                'relative min-h-[320px] flex-1 overflow-hidden rounded-lg border bg-muted/20 select-none touch-none',
                isDragging ? 'cursor-grabbing' : zoomRatio > 1.05 ? 'cursor-grab' : 'cursor-default'
              )}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onMouseLeave={() => {
                setHoveredProvKey(null);
                setHoveredDistKey(null);
                endDrag();
              }}
            >
              <svg
                ref={svgRef}
                viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
                preserveAspectRatio="xMidYMid meet"
                className="absolute inset-0 block h-full w-full"
                role="img"
                aria-label={
                  inProvinceView
                    ? `Peta kabupaten/kota ${activeProvinceRow?.province ?? ''}: ${legend.title}`
                    : `Peta 38 provinsi: ${legend.title}`
                }
              >
                {/* Layer 1: Provinces (full choropleth at national level, dimmed context when drilled into a province) */}
                {provincesGeo.map((feat) => {
                  const row = provinceMap.get(feat.key);
                  const isCurrentProv = activeProvinceKey === feat.key;
                  const active = !inProvinceView && (hoveredProvKey === feat.key || isCurrentProv);
                  const fill = inProvinceView
                    ? isCurrentProv
                      ? 'var(--muted)'
                      : 'var(--muted)'
                    : colorOf(provValueOf(row));
                  return (
                    <path
                      key={feat.key}
                      d={feat.path}
                      fill={fill}
                      fillOpacity={inProvinceView ? (isCurrentProv ? 0.55 : 0.35) : 1}
                      stroke={active ? 'var(--foreground)' : 'var(--card)'}
                      strokeWidth={active ? 1.8 : 0.8}
                      vectorEffect="non-scaling-stroke"
                      strokeLinejoin="round"
                      className="cursor-pointer transition-[fill,fill-opacity] duration-200"
                      onMouseEnter={() => {
                        if (!inProvinceView) setHoveredProvKey(feat.key);
                        else if (!isCurrentProv) {
                          setHoveredDistKey(null);
                          setHoveredProvKey(feat.key);
                        }
                      }}
                      onMouseLeave={() => {
                        setHoveredProvKey((cur) => (cur === feat.key ? null : cur));
                      }}
                      onClick={() => {
                        if (wasDragged()) return;
                        openProvince(feat.key);
                      }}
                    />
                  );
                })}

                {/* Layer 2: Kabupaten/Kota polygons for the active zoomed province */}
                {inProvinceView &&
                  activeKabGeo.map((feat) => {
                    const row = districtRowsMap.get(feat.key);
                    const active = hoveredDistKey === feat.key || selectedDistrictKey === feat.key;
                    return (
                      <path
                        key={feat.key}
                        d={feat.path}
                        fill={colorOf(distValueOf(row))}
                        stroke={active ? 'var(--foreground)' : 'var(--card)'}
                        strokeWidth={active ? 2 : 0.9}
                        vectorEffect="non-scaling-stroke"
                        strokeLinejoin="round"
                        className="cursor-pointer transition-[fill] duration-200"
                        onMouseEnter={() => {
                          setHoveredProvKey(null);
                          setHoveredDistKey(feat.key);
                        }}
                        onMouseLeave={() => {
                          setHoveredDistKey((cur) => (cur === feat.key ? null : cur));
                        }}
                        onClick={() => {
                          if (wasDragged()) return;
                          setSelectedDistrictKey((prev) => (prev === feat.key ? null : feat.key));
                          animateViewBoxTo(computeFitViewBox(feat.bbox, 0.7));
                        }}
                      />
                    );
                  })}

                {/* Layer 3: Official Pemda crest pin on the selected province or kabupaten/kota */}
                {activePin && (
                  <g className="pointer-events-none">
                    <circle
                      cx={activePin.cx}
                      cy={activePin.cy}
                      r={pinRadius}
                      fill="#ffffff"
                      stroke="var(--primary)"
                      strokeWidth={1.6}
                      vectorEffect="non-scaling-stroke"
                    />
                    <image
                      href={activePin.logo}
                      x={activePin.cx - pinRadius * 0.72}
                      y={activePin.cy - pinRadius * 0.72}
                      width={pinRadius * 1.44}
                      height={pinRadius * 1.44}
                      preserveAspectRatio="xMidYMid meet"
                    />
                  </g>
                )}
              </svg>

              {/* Floating Zoom Controls */}
              <div
                className="absolute right-3 bottom-3 z-10 flex flex-col gap-1 rounded-lg border bg-card/95 p-1 shadow-sm backdrop-blur"
                onMouseEnter={() => {
                  setHoveredProvKey(null);
                  setHoveredDistKey(null);
                }}
              >
                <button
                  type="button"
                  onClick={() => zoomBy(0.65)}
                  aria-label="Perbesar peta"
                  title="Perbesar"
                  className="flex size-7 items-center justify-center rounded-md text-foreground hover:bg-muted"
                >
                  <Plus className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => zoomBy(1.5)}
                  aria-label="Perkecil peta"
                  title="Perkecil"
                  className="flex size-7 items-center justify-center rounded-md text-foreground hover:bg-muted"
                >
                  <Minus className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={resetZoom}
                  aria-label="Pas-kan tampilan"
                  title={activeProvinceKey ? 'Pas-kan provinsi' : 'Reset ke seluruh Indonesia'}
                  className="flex size-7 items-center justify-center rounded-md text-foreground hover:bg-muted"
                >
                  <Maximize2 className="size-3.5" />
                </button>
              </div>

              {/* Hover tooltip: Kab/Kota */}
              {hoveredDistrict && !isDragging && (
                <div
                  className="pointer-events-none absolute z-20 w-60 rounded-lg border bg-popover px-3 py-2.5 text-xs shadow-lg"
                  style={{
                    left: Math.min(pointer.x + 14, Math.max(8, pointer.w - 252)),
                    top: Math.max(pointer.y - 10, 8),
                  }}
                >
                  <div className="flex items-center gap-2">
                    <InstitutionLogo
                      code={hoveredDistrict.institutionCode}
                      name={hoveredDistrict.institutionName}
                      size="sm"
                      className="size-7 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{hoveredDistrict.name}</div>
                      <div className="truncate text-[11px] text-muted-foreground">
                        {hoveredDistrict.isDkiAdmin ? 'Wilayah administratif DKI' : hoveredDistrict.provinceName}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <span
                      className="size-2.5 rounded-sm"
                      style={{ background: colorOf(distValueOf(hoveredDistrict)) }}
                    />
                    <span className="text-lg font-semibold tabular-nums">
                      {formatMetric(distValueOf(hoveredDistrict), metric)}
                    </span>
                  </div>
                  <div className="mt-0.5 text-muted-foreground">
                    {hoveredDistrict.isDkiAdmin
                      ? 'Menggunakan anggaran Pemprov DKI Jakarta'
                      : metric === 'indicators'
                        ? 'indikator perlu ditinjau'
                        : `${formatCompactRupiah(
                            metric === 'realization' ? hoveredDistrict.realization_value : hoveredDistrict.pdn_value
                          )} dari ${formatCompactRupiah(
                            metric === 'realization' ? hoveredDistrict.rup_value : hoveredDistrict.realization_value
                          )}`}
                  </div>
                </div>
              )}

              {/* Hover tooltip: Provinsi */}
              {!hoveredDistrict && hoveredProvince && !isDragging && (
                <div
                  className="pointer-events-none absolute z-20 w-60 rounded-lg border bg-popover px-3 py-2.5 text-xs shadow-lg"
                  style={{
                    left: Math.min(pointer.x + 14, Math.max(8, pointer.w - 252)),
                    top: Math.max(pointer.y - 10, 8),
                  }}
                >
                  <div className="flex items-center gap-2">
                    <InstitutionLogo
                      code={hoveredProvince.institution?.code}
                      name={hoveredProvince.institution?.name}
                      size="sm"
                      className="size-7 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{hoveredProvince.province}</div>
                      <div className="truncate text-[11px] text-muted-foreground">Klik untuk lihat kab/kota</div>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <span
                      className="size-2.5 rounded-sm"
                      style={{ background: colorOf(provValueOf(hoveredProvince)) }}
                    />
                    <span className="text-lg font-semibold tabular-nums">
                      {formatMetric(provValueOf(hoveredProvince), metric)}
                    </span>
                  </div>
                  <div className="mt-0.5 text-muted-foreground">
                    {metric === 'indicators'
                      ? 'indikator perlu ditinjau'
                      : `${formatCompactRupiah(
                          metric === 'realization'
                            ? hoveredProvince.provincial_government?.realization_value
                            : hoveredProvince.provincial_government?.pdn_realization_value
                        )} dari ${formatCompactRupiah(
                          metric === 'realization'
                            ? hoveredProvince.provincial_government?.rup_value
                            : hoveredProvince.provincial_government?.realization_value
                        )}`}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Stepped legend */}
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

        {/* Right Side Panel: District Detail OR Province Detail (+ Kab/Kota list) OR National Rankings */}
        {selectedDistrict ? (
          <DistrictPanel
            row={selectedDistrict}
            indicators={
              selectedDistrict.institutionCode ? (indicatorsByCode.get(selectedDistrict.institutionCode) ?? []) : []
            }
            onClose={() => {
              setSelectedDistrictKey(null);
              resetZoom();
            }}
          />
        ) : activeProvinceRow ? (
          <ProvincePanel
            row={activeProvinceRow}
            indicators={
              activeProvinceRow.institution?.code ? (indicatorsByCode.get(activeProvinceRow.institution.code) ?? []) : []
            }
            districts={rankedDistricts}
            metric={metric}
            colorOf={colorOf}
            loadingDistricts={kabGeoLoading || kabDataQuery.loading}
            onSelectDistrict={(geoKey) => {
              setSelectedDistrictKey(geoKey);
              const feat = activeKabGeo.find((f) => f.key === geoKey);
              if (feat) animateViewBoxTo(computeFitViewBox(feat.bbox, 0.7));
            }}
            onClose={resetToNational}
          />
        ) : (
          <Section title="Peringkat" description={legend.caption} bodyClassName="pb-2">
            {loading ? (
              <SkeletonRows rows={6} />
            ) : (
              <RankList
                title="Tertinggi"
                items={rankedProvinces.slice(0, 5)}
                metric={metric}
                colorOf={colorOf}
                onSelect={openProvince}
              />
            )}
            {!loading && (
              <RankList
                title="Terendah"
                items={rankedProvinces.slice(-5).reverse()}
                metric={metric}
                colorOf={colorOf}
                onSelect={openProvince}
              />
            )}
          </Section>
        )}
      </div>

      {/* Collapsible table: 38 Provinsi at national level, or Kab/Kota list when zoomed into a province */}
      <Collapsible defaultOpen className="group/table">
        <CollapsibleTrigger asChild>
          <Button variant="outline" size="sm" className="bg-background">
            {inProvinceView
              ? `Tabel ${activeDistrictRows.length} kab/kota di ${activeProvinceRow?.province ?? ''}`
              : 'Tabel 38 provinsi'}
            <ChevronDown className="transition-transform group-data-[state=open]/table:rotate-180" />
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-3 data-[state=open]:animate-fade-up">
          {inProvinceView ? (
            <DistrictTable
              rows={activeDistrictRows}
              sortKey={sortKey}
              sortAsc={sortAsc}
              onSort={(k) => {
                if (k === sortKey) setSortAsc((a) => !a);
                else {
                  setSortKey(k);
                  setSortAsc(k === 'name');
                }
              }}
              selectedKey={selectedDistrictKey}
              onSelect={(geoKey) => {
                setSelectedDistrictKey(geoKey);
                const feat = activeKabGeo.find((f) => f.key === geoKey);
                if (feat) animateViewBoxTo(computeFitViewBox(feat.bbox, 0.7));
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          ) : (
            <ProvinceTable
              rows={provincesQuery.data?.data ?? []}
              sortKey={sortKey}
              sortAsc={sortAsc}
              onSort={(k) => {
                if (k === sortKey) setSortAsc((a) => !a);
                else {
                  setSortKey(k);
                  setSortAsc(k === 'name');
                }
              }}
              selectedKey={activeProvinceKey}
              onSelect={(k) => {
                openProvince(k);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          )}
        </CollapsibleContent>
      </Collapsible>

      <AboutData notes={provincesQuery.data?.notes}>
        <p>
          Angka rencana, realisasi, dan PDN adalah agregat resmi Portal Satu Data LKPP
          {provincesQuery.data?.lkpp.fetched_at ? `, diambil ${formatDateWib(provincesQuery.data.lkpp.fetched_at)}` : ''}. Warna dibagi
          rata antara nilai terendah dan tertinggi; lebih gelap berarti nilainya lebih tinggi, bukan lebih baik atau buruk.
        </p>
        <p>
          Batas provinsi:{' '}
          <a
            href="https://github.com/denyherianto/indonesia-geojson-topojson-maps-with-38-provinces"
            target="_blank"
            rel="noreferrer"
            className="underline"
          >
            denyherianto/indonesia-geojson-topojson-maps-with-38-provinces
          </a>{' '}
          (CC BY 4.0). Batas kabupaten/kota: Badan Informasi Geospasial (BIG) Edisi 2026 Semester 1 via{' '}
          <a
            href="https://github.com/dmxsan/indonesia-admin-boundaries"
            target="_blank"
            rel="noreferrer"
            className="underline"
          >
            dmxsan/indonesia-admin-boundaries
          </a>
          . Data batas yang berstatus indikatif tidak dapat dijadikan referensi hukum.
        </p>
        {provincesQuery.data?.coverage && <RupCoverageStrip coverage={provincesQuery.data.coverage} />}
        <OcdsAttribution />
      </AboutData>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Subcomponents                                                                              */
/* ------------------------------------------------------------------------------------------ */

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
              className="flex w-full items-center justify-between gap-2.5 px-5 py-1.5 text-left text-sm hover:bg-muted/60"
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="size-2 shrink-0 rounded-full" style={{ background: colorOf(v) }} />
                <InstitutionLogo
                  code={row.institution?.code}
                  name={row.institution?.name}
                  size="xs"
                  className="size-5 shrink-0"
                />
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

function ProvincePanel({
  row,
  indicators,
  districts,
  metric,
  colorOf,
  loadingDistricts,
  onSelectDistrict,
  onClose,
}: {
  row: ProvinceRow;
  indicators: IndicatorValue[];
  districts: Array<{ row: DistrictDataRow; v: number | null }>;
  metric: MapMetric;
  colorOf: (v: number | null) => string;
  loadingDistricts: boolean;
  onSelectDistrict: (geoKey: string) => void;
  onClose: () => void;
}) {
  const pg = row.provincial_government;
  const review = indicators.filter((i) => i.status === 'review').length;

  return (
    <Section
      action={
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Kembali ke Indonesia">
          <X />
        </Button>
      }
      className="animate-fade-up"
      bodyClassName="space-y-4 px-5 pb-5"
    >
      <div className="flex items-center gap-3 pt-1">
        <InstitutionLogo
          code={row.institution?.code}
          name={row.institution?.name}
          size="lg"
          className="shrink-0"
        />
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold">{row.province}</h3>
          <p className="truncate text-xs text-muted-foreground">{row.institution?.name ?? 'Pemerintah provinsi'}</p>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-2.5">
        {[
          ['Rencana 2025', formatCompactRupiah(pg?.rup_value)],
          ['Realisasi 2025', formatCompactRupiah(pg?.realization_value)],
          ['Realisasi ÷ rencana', formatRatioPercent(pg?.realization_ratio)],
          ['Produk dalam negeri', formatRatioPercent(pg?.pdn_share)],
        ].map(([l, v]) => (
          <div key={l} className="rounded-lg bg-muted/60 px-3 py-2">
            <dt className="text-[11px] text-muted-foreground">{l}</dt>
            <dd className="text-sm font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>

      {indicators.length > 0 && (
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground">Indikator tender pemprov</span>
          <Tag tone={review > 0 ? 'red' : 'emerald'}>{review > 0 ? `${review} perlu ditinjau` : 'Umum'}</Tag>
        </div>
      )}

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

      {/* Scrollable Kabupaten / Kota list inside this province */}
      <div className="border-t pt-3">
        <div className="mb-2 flex items-center justify-between text-xs font-medium text-muted-foreground">
          <span>Kabupaten &amp; Kota ({districts.length})</span>
          <span>Klik untuk detail</span>
        </div>
        {loadingDistricts && districts.length === 0 ? (
          <div className="space-y-2">
            <Skeleton className="h-7 w-full" />
            <Skeleton className="h-7 w-full" />
            <Skeleton className="h-7 w-4/5" />
          </div>
        ) : (
          <ul className="max-h-44 space-y-0.5 overflow-y-auto pr-1">
            {districts.map(({ row: d, v }) => (
              <li key={d.geoKey}>
                <button
                  type="button"
                  onClick={() => onSelectDistrict(d.geoKey)}
                  className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition hover:bg-muted/70"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: colorOf(v) }} />
                    <InstitutionLogo
                      code={d.institutionCode}
                      name={d.institutionName}
                      size="xs"
                      className="size-5 shrink-0"
                    />
                    <span className="truncate font-medium text-foreground">{d.name}</span>
                  </span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">{formatMetric(v, metric)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Section>
  );
}

function DistrictPanel({
  row,
  indicators,
  onClose,
}: {
  row: DistrictDataRow;
  indicators: IndicatorValue[];
  onClose: () => void;
}) {
  const rupQuery = useApiQuery(
    () =>
      row.institutionCode
        ? getRupList({ institution: row.institutionCode, sort: 'pagu_desc', limit: 3 })
        : Promise.resolve(null),
    [row.institutionCode]
  );
  const review = indicators.filter((i) => i.status === 'review').length;

  return (
    <Section
      action={
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Tutup">
          <X />
        </Button>
      }
      className="animate-fade-up"
      bodyClassName="space-y-4 px-5 pb-5"
    >
      <div className="flex items-center gap-3 pt-1">
        <InstitutionLogo
          code={row.institutionCode}
          name={row.institutionName}
          size="lg"
          className="shrink-0"
        />
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold">{row.name}</h3>
          <p className="truncate text-xs text-muted-foreground">
            {row.institutionName ?? row.provinceName}
          </p>
        </div>
      </div>

      {row.isDkiAdmin && (
        <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
          Wilayah administratif di DKI Jakarta tidak memiliki APBD terpisah; angka di bawah adalah agregat Pemprov DKI Jakarta.
        </p>
      )}

      <dl className="grid grid-cols-2 gap-2.5">
        {[
          ['Rencana 2025', formatCompactRupiah(row.rup_value)],
          ['Realisasi 2025', formatCompactRupiah(row.realization_value)],
          ['Realisasi ÷ rencana', formatRatioPercent(row.realization_ratio)],
          ['Produk dalam negeri', formatRatioPercent(row.pdn_share)],
        ].map(([l, v]) => (
          <div key={l} className="rounded-lg bg-muted/60 px-3 py-2">
            <dt className="text-[11px] text-muted-foreground">{l}</dt>
            <dd className="text-sm font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>

      {indicators.length > 0 && (
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground">Indikator tender</span>
          <Tag tone={review > 0 ? 'red' : 'emerald'}>{review > 0 ? `${review} perlu ditinjau` : 'Umum'}</Tag>
        </div>
      )}

      {row.institutionCode && (
        <div>
          <div className="mb-1.5 text-xs font-medium text-muted-foreground">Paket RUP terbesar</div>
          {rupQuery.loading ? (
            <div className="space-y-2">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-4/5" />
            </div>
          ) : (rupQuery.data?.data.length ?? 0) === 0 ? (
            <p className="text-xs text-muted-foreground">Belum ada paket RUP tersimpan.</p>
          ) : (
            <ul className="space-y-1.5">
              {rupQuery.data!.data.map((pkg) => (
                <li key={pkg.kode_rup}>
                  <button
                    type="button"
                    onClick={() => navigateTo('rup', pkg.kode_rup)}
                    className="flex w-full items-baseline justify-between gap-3 text-left text-xs hover:text-primary"
                  >
                    <span className="line-clamp-1">{pkg.nama_paket ?? pkg.kode_rup}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{formatCompactRupiah(pkg.pagu)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {row.institutionCode && (
          <Button size="sm" onClick={() => navigateTo('instansi', row.institutionCode!)}>
            <Building2 />
            Profil pemda
          </Button>
        )}
        {row.institutionCode && (
          <Button size="sm" variant="outline" onClick={() => navigateTo('rup', null, { institution: row.institutionCode! })}>
            <CalendarClock />
            Paket RUP
          </Button>
        )}
      </div>

      <button
        type="button"
        onClick={onClose}
        className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" />
        Kembali ke daftar kab/kota {row.provinceName}
      </button>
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
      if (sortKey === 'name') return r.province;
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
    <TableHead className={cn(right && 'text-right', k === 'name' && 'pl-5')}>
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
            <Head k="name">Provinsi</Head>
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
              <TableCell className="pl-5 font-medium">
                <div className="flex items-center gap-2.5">
                  <InstitutionLogo code={r.institution?.code} name={r.institution?.name} size="xs" />
                  <span>{r.province}</span>
                </div>
              </TableCell>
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

function DistrictTable({
  rows,
  sortKey,
  sortAsc,
  onSort,
  selectedKey,
  onSelect,
}: {
  rows: DistrictDataRow[];
  sortKey: TableSort;
  sortAsc: boolean;
  onSort: (k: TableSort) => void;
  selectedKey: string | null;
  onSelect: (geoKey: string) => void;
}) {
  const sorted = useMemo(() => {
    const val = (r: DistrictDataRow): number | string => {
      if (sortKey === 'name') return r.name;
      if (sortKey === 'realization_ratio') return r.realization_ratio ?? -1;
      if (sortKey === 'pdn_share') return r.pdn_share ?? -1;
      return r.rup_value ?? -1;
    };
    return [...rows].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const c = typeof x === 'string' ? x.localeCompare(String(y)) : x - (y as number);
      return sortAsc ? c : -c;
    });
  }, [rows, sortKey, sortAsc]);

  const Head = ({ k, children, right }: { k: TableSort; children: React.ReactNode; right?: boolean }) => (
    <TableHead className={cn(right && 'text-right', k === 'name' && 'pl-5')}>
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
            <Head k="name">Kabupaten / Kota</Head>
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
              key={r.geoKey}
              data-state={selectedKey === r.geoKey ? 'selected' : undefined}
              className="cursor-pointer"
              onClick={() => onSelect(r.geoKey)}
            >
              <TableCell className="pl-5 font-medium">
                <div className="flex items-center gap-2.5">
                  <InstitutionLogo code={r.institutionCode} name={r.institutionName} size="xs" />
                  <span>{r.name}</span>
                </div>
              </TableCell>
              <TableCell className="text-right tabular-nums">{formatCompactRupiah(r.rup_value)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatCompactRupiah(r.realization_value)}</TableCell>
              <TableCell className="text-right font-medium tabular-nums">
                {formatRatioPercent(r.realization_ratio)}
              </TableCell>
              <TableCell className="pr-5 text-right tabular-nums">{formatRatioPercent(r.pdn_share)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="border-t px-5 py-2.5 text-xs text-muted-foreground">{formatNumber(rows.length)} kab/kota</div>
    </div>
  );
}
