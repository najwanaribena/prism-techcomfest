'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Building2,
  CalendarClock,
  Info,
  MessageSquare,
  X,
} from 'lucide-react';
import {
  getIndicatorRankings,
  getProvinces,
  getRupList,
} from '../services/apiClient';
import { useApiQuery } from '../hooks/useApi';
import {
  formatCompactRupiah,
  formatDateWib,
  formatNumber,
  formatRatioPercent,
  formatRupiah,
} from '../services/formatters';
import { navigateTo } from '../services/router';
import type { IndicatorValue, ProvinceRow } from '../types/api';
import {
  Button,
  DataNotes,
  ErrorPanel,
  OcdsAttribution,
  PaginationBar,
  RupCoverageStrip,
  SkeletonRows,
  Tag,
} from '../components/ui';

type MapMetric = 'realization_gap' | 'pdn_gap' | 'indicators';
type TableSort = 'province' | 'realization_ratio' | 'pdn_share' | 'rup_value' | 'rup_packages';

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

/**
 * Gradien kontinu dari putih (#FFFFFF = paling sehat) ke merah pekat (#B91C1C = paling perlu perhatian).
 */
const RED_STOPS: Array<[number, number, number]> = [
  [255, 255, 255], // 0.00 putih
  [254, 226, 226], // 0.25 rose sangat muda
  [252, 165, 165], // 0.50 merah muda
  [239, 68, 68],   // 0.75 merah
  [185, 28, 28],   // 1.00 merah pekat
];

function severityToRedWhite(severity: number | null): string {
  if (severity === null || Number.isNaN(severity)) return '#E2E8F0';
  const t = Math.max(0, Math.min(1, severity));
  const scaled = t * (RED_STOPS.length - 1);
  const idx = Math.min(Math.floor(scaled), RED_STOPS.length - 2);
  const frac = scaled - idx;
  const c0 = RED_STOPS[idx];
  const c1 = RED_STOPS[idx + 1];
  const r = Math.round(c0[0] + (c1[0] - c0[0]) * frac);
  const g = Math.round(c0[1] + (c1[1] - c0[1]) * frac);
  const b = Math.round(c0[2] + (c1[2] - c0[2]) * frac);
  return `rgb(${r}, ${g}, ${b})`;
}

function indicatorStatusLabel(status: IndicatorValue['status']): {
  text: string;
  tone: 'red' | 'emerald' | 'slate';
} {
  if (status === 'review') return { text: 'Perlu ditinjau', tone: 'red' };
  if (status === 'typical') return { text: 'Dalam rentang umum', tone: 'emerald' };
  return { text: 'Data belum cukup', tone: 'slate' };
}

export function MapPage() {
  const [metric, setMetric] = useState<MapMetric>('realization_gap');
  const [rupYear, setRupYear] = useState<string>('');
  const [geo, setGeo] = useState<ProjectedProvince[]>([]);
  const [geoLoading, setGeoLoading] = useState(true);
  const [geoError, setGeoError] = useState<string | null>(null);

  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [pointer, setPointer] = useState<{ x: number; y: number; w: number }>({
    x: 0,
    y: 0,
    w: 1000,
  });
  const [sortKey, setSortKey] = useState<TableSort>('realization_ratio');
  const [sortAsc, setSortAsc] = useState(true);
  const [tableOffset, setTableOffset] = useState(0);
  const [tableLimit, setTableLimit] = useState(50);

  const provincesQuery = useApiQuery(() => getProvinces({ rup_year: rupYear }), [rupYear]);
  const hpsIndicatorsQuery = useApiQuery(
    () => getIndicatorRankings({ indicator: 'award_near_hps', kind: 'provinsi', limit: 50 }),
    []
  );
  const supplierIndicatorsQuery = useApiQuery(
    () => getIndicatorRankings({ indicator: 'top_supplier_share', kind: 'provinsi', limit: 50 }),
    []
  );

  useEffect(() => {
    let cancelled = false;
    setGeoLoading(true);
    setGeoError(null);
    fetch('/api/geo/provinces')
      .then((res) => {
        if (!res.ok) throw new Error('Gagal memuat batas wilayah provinsi.');
        return res.json() as Promise<GeoCollection>;
      })
      .then((fc) => {
        if (cancelled) return;
        const projected = (fc.features ?? [])
          .map(featureToProjected)
          .filter((p): p is ProjectedProvince => p !== null);
        setGeo(projected);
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
    for (const row of provincesQuery.data?.data ?? []) {
      m.set(row.province_key, row);
    }
    return m;
  }, [provincesQuery.data]);

  // Peta indikator Pemprov berdasarkan kode instansi (D1, D25, dst.)
  const indicatorsByCode = useMemo(() => {
    const m = new Map<string, IndicatorValue[]>();
    const addList = (rows?: Array<{ institution: { code: string }; indicator: IndicatorValue }>) => {
      if (!rows) return;
      for (const r of rows) {
        const list = m.get(r.institution.code) ?? [];
        list.push(r.indicator);
        m.set(r.institution.code, list);
      }
    };
    addList(hpsIndicatorsQuery.data?.data);
    addList(supplierIndicatorsQuery.data?.data);
    return m;
  }, [hpsIndicatorsQuery.data, supplierIndicatorsQuery.data]);

  // Hitung rentang min/max untuk normalisasi gradien merah → putih
  const range = useMemo(() => {
    const rows = provincesQuery.data?.data ?? [];
    const realVals = rows
      .map((r) => r.provincial_government?.realization_ratio)
      .filter((v): v is number => v !== null && v !== undefined);
    const pdnVals = rows
      .map((r) => r.provincial_government?.pdn_share)
      .filter((v): v is number => v !== null && v !== undefined);

    return {
      realMin: realVals.length ? Math.min(...realVals) : 0,
      realMax: realVals.length ? Math.max(...realVals) : 1,
      pdnMin: pdnVals.length ? Math.min(...pdnVals) : 0,
      pdnMax: pdnVals.length ? Math.max(...pdnVals) : 1,
    };
  }, [provincesQuery.data]);

  const getProvinceSeverity = (row: ProvinceRow | undefined): number | null => {
    if (!row) return null;
    if (metric === 'realization_gap') {
      const val = row.provincial_government?.realization_ratio;
      if (val === null || val === undefined) return null;
      const span = Math.max(range.realMax - range.realMin, 0.01);
      // Makin rendah realisasi ÷ RUP → makin merah (1); makin tinggi → makin putih (0)
      return 1 - (val - range.realMin) / span;
    }
    if (metric === 'pdn_gap') {
      const val = row.provincial_government?.pdn_share;
      if (val === null || val === undefined) return null;
      const span = Math.max(range.pdnMax - range.pdnMin, 0.01);
      return 1 - (val - range.pdnMin) / span;
    }
    const code = row.institution?.code;
    if (!code) return null;
    const inds = indicatorsByCode.get(code) ?? [];
    if (inds.length === 0 || inds.every((i) => i.status === 'insufficient_data')) return null;
    const reviewCount = inds.filter((i) => i.status === 'review').length;
    return Math.min(1, reviewCount / 2);
  };

  const selectedProvince = selectedKey ? provinceMap.get(selectedKey) ?? null : null;
  const hoveredProvince = hoveredKey ? provinceMap.get(hoveredKey) ?? null : null;

  // Muat daftar paket RUP nyata saat provinsi dipilih/diklik
  const selectedRupQuery = useApiQuery(
    () =>
      getRupList({
        provinsi: selectedProvince?.province,
        year: rupYear,
        sort: 'pagu_desc',
        limit: 6,
      }),
    [selectedProvince?.province, rupYear],
    Boolean(selectedProvince?.province)
  );

  const sortedProvinces = useMemo(() => {
    const rows = [...(provincesQuery.data?.data ?? [])];
    rows.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'province') cmp = a.province.localeCompare(b.province);
      else if (sortKey === 'realization_ratio') {
        cmp =
          (a.provincial_government?.realization_ratio ?? -1) -
          (b.provincial_government?.realization_ratio ?? -1);
      } else if (sortKey === 'pdn_share') {
        cmp =
          (a.provincial_government?.pdn_share ?? -1) -
          (b.provincial_government?.pdn_share ?? -1);
      } else if (sortKey === 'rup_value') {
        cmp =
          (a.provincial_government?.rup_value ?? -1) -
          (b.provincial_government?.rup_value ?? -1);
      } else if (sortKey === 'rup_packages') {
        cmp = a.rup_by_location.packages - b.rup_by_location.packages;
      }
      return sortAsc ? cmp : -cmp;
    });
    return rows;
  }, [provincesQuery.data, sortKey, sortAsc]);

  const toggleSort = (key: TableSort) => {
    if (sortKey === key) setSortAsc((a) => !a);
    else {
      setSortKey(key);
      setSortAsc(key === 'province' || key === 'realization_ratio' || key === 'pdn_share');
    }
  };

  const legendInfo =
    metric === 'realization_gap'
      ? {
          title: 'Realisasi ÷ RUP Pemerintah Provinsi 2025',
          lowLabel: `Rendah / perlu perhatian (${formatRatioPercent(range.realMin)})`,
          highLabel: `Tinggi / lebih sehat (${formatRatioPercent(range.realMax)})`,
        }
      : metric === 'pdn_gap'
        ? {
            title: 'Porsi PDN ÷ Realisasi Pemerintah Provinsi 2025',
            lowLabel: `Rendah (${formatRatioPercent(range.pdnMin)})`,
            highLabel: `Tinggi (${formatRatioPercent(range.pdnMax)})`,
          }
        : {
            title: 'Indikator "Perlu Ditinjau" Pemprov (OCDS 2017-2023)',
            lowLabel: '2 indikator perlu ditinjau',
            highLabel: '0 indikator (dalam rentang umum)',
          };

  const selectedIndicators = selectedProvince?.institution?.code
    ? indicatorsByCode.get(selectedProvince.institution.code) ?? []
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-bold tracking-tight text-foreground">
          Peta Pengadaan (38 Provinsi)
        </h1>

        <select
          value={rupYear}
          onChange={(e) => setRupYear(e.target.value)}
          aria-label="Filter tahun anggaran RUP"
          className="control-input px-3 text-xs"
        >
          <option value="">RUP: Semua TA (2026-2027)</option>
          <option value="2027">RUP: TA 2027</option>
          <option value="2026">RUP: TA 2026</option>
        </select>
      </div>

      {/* Layer switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-md border border-border bg-card p-0.5" role="group">
          {(
            [
              ['realization_gap', 'Realisasi Pemprov 2025'],
              ['pdn_gap', 'Porsi PDN Pemprov 2025'],
              ['indicators', 'Indikator Pemprov (2017-2023)'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setMetric(id)}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                metric === id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {provincesQuery.data?.lkpp.fetched_at && (
          <span className="text-xs text-slate-500 tabular-nums">
            Data LKPP {provincesQuery.data.lkpp.year} · diambil{' '}
            {formatDateWib(provincesQuery.data.lkpp.fetched_at)}
          </span>
        )}
      </div>

      {/* Map canvas */}
      <section className="panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3">
          <h2 className="text-sm font-semibold text-slate-900">{legendInfo.title}</h2>
          {/* Red -> White gradient legend */}
          <div className="flex flex-col items-end gap-1">
            <div className="flex items-center gap-2 text-[11px] text-slate-600">
              <span className="font-medium text-red-800">{legendInfo.lowLabel}</span>
              <span
                className="h-3 w-32 rounded-full border border-slate-300"
                style={{
                  background:
                    'linear-gradient(90deg, #B91C1C 0%, #EF4444 35%, #FCA5A5 68%, #FFFFFF 100%)',
                }}
                aria-hidden="true"
              />
              <span className="font-medium text-slate-700">{legendInfo.highLabel}</span>
            </div>
            <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
              <span className="inline-block h-2.5 w-2.5 rounded-xs bg-slate-200 border border-slate-300" />
              Data belum tersedia / belum cukup
            </div>
          </div>
        </div>

        {provincesQuery.error ? (
          <div className="p-5">
            <ErrorPanel error={provincesQuery.error} onRetry={provincesQuery.reload} />
          </div>
        ) : geoError ? (
          <div className="p-8 text-center text-sm text-red-700">{geoError}</div>
        ) : geoLoading || provincesQuery.loading ? (
          <div className="h-[360px] flex items-center justify-center bg-slate-100/70 text-sm text-slate-500">
            Memuat peta 38 provinsi Indonesia...
          </div>
        ) : (
          <div
            className="relative bg-slate-100/80 select-none"
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setPointer({ x: e.clientX - rect.left, y: e.clientY - rect.top, w: rect.width });
            }}
            onMouseLeave={() => setHoveredKey(null)}
          >
            <svg
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              className="w-full h-auto block"
              role="img"
              aria-label="Peta sebaran pengadaan 38 provinsi Indonesia"
            >
              {geo.map((feat) => {
                const row = provinceMap.get(feat.key);
                const severity = getProvinceSeverity(row);
                const fill = severityToRedWhite(severity);
                const isActive = hoveredKey === feat.key || selectedKey === feat.key;
                return (
                  <path
                    key={feat.key}
                    d={feat.path}
                    fill={fill}
                    stroke={isActive ? '#0F172A' : '#64748B'}
                    strokeWidth={isActive ? 1.5 : 0.65}
                    strokeLinejoin="round"
                    className="cursor-pointer transition-colors duration-100"
                    onMouseEnter={() => setHoveredKey(feat.key)}
                    onClick={() => setSelectedKey((prev) => (prev === feat.key ? null : feat.key))}
                  />
                );
              })}
            </svg>

            {/* Floating Hover Tooltip */}
            {hoveredProvince && (
              <div
                className="pointer-events-none absolute z-20 w-72 rounded-lg border border-slate-200 bg-white/95 p-3.5 shadow-xl backdrop-blur-xs text-xs"
                style={{
                  left: Math.min(pointer.x + 16, Math.max(12, pointer.w - 300)),
                  top: Math.max(pointer.y - 12, 12),
                }}
              >
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2">
                  <div>
                    <div className="font-semibold text-slate-900 text-sm">
                      {hoveredProvince.province}
                    </div>
                    {hoveredProvince.institution && (
                      <div className="text-[11px] text-slate-500">Pemprov</div>
                    )}
                  </div>
                  {hoveredProvince.provincial_government?.realization_ratio !== null &&
                    hoveredProvince.provincial_government?.realization_ratio !== undefined && (
                      <Tag
                        tone={
                          hoveredProvince.provincial_government.realization_ratio < 0.4
                            ? 'red'
                            : hoveredProvince.provincial_government.realization_ratio < 0.6
                              ? 'amber'
                              : 'emerald'
                        }
                      >
                        {formatRatioPercent(
                          hoveredProvince.provincial_government.realization_ratio
                        )}
                      </Tag>
                    )}
                </div>

                <dl className="mt-2 space-y-1.5 tabular-nums">
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Nilai RUP Pemprov 2025</dt>
                    <dd className="font-medium text-slate-900">
                      {formatCompactRupiah(hoveredProvince.provincial_government?.rup_value)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Realisasi Pemprov 2025</dt>
                    <dd className="font-semibold text-blue-700">
                      {formatCompactRupiah(
                        hoveredProvince.provincial_government?.realization_value
                      )}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Porsi PDN 2025</dt>
                    <dd className="font-medium text-slate-900">
                      {formatRatioPercent(hoveredProvince.provincial_government?.pdn_share)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 border-t border-slate-100 pt-1.5">
                    <dt className="text-slate-500">RUP di wilayah (parsial)</dt>
                    <dd className="font-medium text-slate-900">
                      {formatNumber(hoveredProvince.rup_by_location.packages)} paket ·{' '}
                      {formatCompactRupiah(hoveredProvince.rup_by_location.pagu)}
                    </dd>
                  </div>
                  {hoveredProvince.institution?.code &&
                    (indicatorsByCode.get(hoveredProvince.institution.code)?.length ?? 0) > 0 && (
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500">Indikator 2017-2023</dt>
                        <dd className="font-medium text-slate-900">
                          {
                            (indicatorsByCode.get(hoveredProvince.institution.code) ?? []).filter(
                              (i) => i.status === 'review'
                            ).length
                          }{' '}
                          perlu ditinjau
                        </dd>
                      </div>
                    )}
                </dl>
                <div className="mt-2 pt-1.5 border-t border-slate-100 text-[11px] text-blue-600 font-medium">
                  Klik provinsi untuk melihat daftar paket & detail
                </div>
              </div>
            )}
          </div>
        )}

        <div className="border-t border-slate-200 bg-white px-5 py-2.5 text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2">
          <span>
            Batas wilayah 38 provinsi:{' '}
            <a
              href="https://github.com/denyherianto/indonesia-geojson-topojson-maps-with-38-provinces"
              target="_blank"
              rel="noreferrer"
              className="underline hover:text-slate-800"
            >
              denyherianto/indonesia-geojson-topojson-maps-with-38-provinces
            </a>{' '}
            (lisensi{' '}
            <a
              href="https://creativecommons.org/licenses/by/4.0/"
              target="_blank"
              rel="noreferrer"
              className="underline hover:text-slate-800"
            >
              CC BY 4.0
            </a>
            , tanpa perubahan).
          </span>
          <span>Klik provinsi pada peta atau baris tabel di bawah untuk menyematkan detail.</span>
        </div>
      </section>

      {/* Pinned province detail panel */}
      {selectedProvince && (
        <section className="panel overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 bg-slate-50 px-5 py-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">{selectedProvince.province}</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                {selectedProvince.institution?.name ?? 'Pemerintah Provinsi'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {selectedProvince.institution && (
                <>
                  <Button
                    size="sm"
                    onClick={() => navigateTo('instansi', selectedProvince.institution!.code)}
                  >
                    <Building2 className="h-3.5 w-3.5" /> Profil Pemprov
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      navigateTo('forum', null, {
                        new: '1',
                        entity_type: 'instansi',
                        entity_id: selectedProvince.institution!.code,
                        entity_label: selectedProvince.institution!.name,
                      })
                    }
                  >
                    <MessageSquare className="h-3.5 w-3.5" /> Diskusikan
                  </Button>
                </>
              )}
              <button
                type="button"
                onClick={() => setSelectedKey(null)}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200"
                aria-label="Tutup panel detail provinsi"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* 4 strictly separated KPIs */}
          <dl className="grid grid-cols-2 divide-x divide-slate-200 border-b border-slate-200 lg:grid-cols-4">
            <div className="p-4">
              <dt className="text-xs text-slate-500">Nilai RUP Pemprov 2025</dt>
              <dd
                className="mt-1 text-lg font-bold text-slate-900 tabular-nums"
                title={formatRupiah(selectedProvince.provincial_government?.rup_value)}
              >
                {formatCompactRupiah(selectedProvince.provincial_government?.rup_value)}
              </dd>
              <dd className="text-[11px] text-slate-500">Rencana (LKPP)</dd>
            </div>
            <div className="p-4">
              <dt className="text-xs text-slate-500">Realisasi Pemprov 2025</dt>
              <dd
                className="mt-1 text-lg font-bold text-blue-700 tabular-nums"
                title={formatRupiah(selectedProvince.provincial_government?.realization_value)}
              >
                {formatCompactRupiah(selectedProvince.provincial_government?.realization_value)}
              </dd>
              <dd className="text-[11px] text-slate-600 tabular-nums">
                Rasio ÷ RUP:{' '}
                <strong>
                  {formatRatioPercent(selectedProvince.provincial_government?.realization_ratio)}
                </strong>
              </dd>
            </div>
            <div className="p-4 border-t lg:border-t-0 border-slate-200">
              <dt className="text-xs text-slate-500">Realisasi PDN 2025</dt>
              <dd
                className="mt-1 text-lg font-bold text-emerald-700 tabular-nums"
                title={formatRupiah(selectedProvince.provincial_government?.pdn_realization_value)}
              >
                {formatCompactRupiah(
                  selectedProvince.provincial_government?.pdn_realization_value
                )}
              </dd>
              <dd className="text-[11px] text-slate-600 tabular-nums">
                Porsi ÷ realisasi:{' '}
                <strong>{formatRatioPercent(selectedProvince.provincial_government?.pdn_share)}</strong>
              </dd>
            </div>
            <div className="p-4 border-t lg:border-t-0 border-slate-200">
              <dt className="text-xs text-slate-500">Paket RUP berlokasi di sini</dt>
              <dd className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                {formatNumber(selectedProvince.rup_by_location.packages)} paket
              </dd>
              <dd className="text-[11px] text-slate-500 tabular-nums">
                Pagu parsial: {formatCompactRupiah(selectedProvince.rup_by_location.pagu)}
              </dd>
            </div>
          </dl>

          <div className="grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
            {/* Indicators */}
            <div className="p-5 space-y-3 lg:col-span-5">
              <h3 className="text-xs font-semibold text-slate-700">
                Indikator Pemprov (OCDS 2017-2023)
              </h3>
              {selectedIndicators.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Data indikator belum tersedia untuk Pemprov ini.
                </p>
              ) : (
                <div className="space-y-3">
                  {selectedIndicators.map((ind) => {
                    const badge = indicatorStatusLabel(ind.status);
                    return (
                      <div
                        key={ind.id}
                        className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-1.5 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-slate-900">{ind.label}</span>
                          <Tag tone={badge.tone}>{badge.text}</Tag>
                        </div>
                        <div className="flex flex-wrap justify-between gap-2 text-slate-600 tabular-nums">
                          <span>
                            Nilai: <strong className="text-slate-900">{formatRatioPercent(ind.value)}</strong>
                            {ind.numerator !== null
                              ? ` (${formatNumber(ind.numerator)}/${formatNumber(ind.denominator)})`
                              : ` (${formatNumber(ind.denominator)} tender)`}
                          </span>
                          <span>Median pemprov: {formatRatioPercent(ind.peer_median)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="flex items-start gap-1.5 text-[11px] text-slate-500">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Status &quot;Perlu ditinjau&quot; berarti nilai berada di 10% teratas kelompok
                  provinsi, bukan temuan pelanggaran.
                </span>
              </div>
            </div>

            {/* Live RUP packages in this province */}
            <div className="lg:col-span-7">
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
                <h3 className="text-xs font-semibold text-slate-700">
                  Paket RUP terbesar berlokasi di {selectedProvince.province} (SiRUP)
                </h3>
                <button
                  type="button"
                  onClick={() => navigateTo('rup', null, { provinsi: selectedProvince.province })}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
                >
                  <CalendarClock className="h-3.5 w-3.5" /> Lihat semua
                </button>
              </div>
              {selectedRupQuery.loading ? (
                <SkeletonRows rows={4} />
              ) : (selectedRupQuery.data?.data.length ?? 0) === 0 ? (
                <div className="px-5 py-8 text-center text-xs text-slate-500">
                  Belum ada paket RUP tersimpan untuk lokasi ini pada filter tahun tersebut.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {selectedRupQuery.data!.data.map((pkg) => (
                    <button
                      key={pkg.kode_rup}
                      type="button"
                      onClick={() => navigateTo('rup', pkg.kode_rup)}
                      className="flex w-full items-start justify-between gap-3 px-5 py-3 text-left hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-slate-900">
                          {pkg.nama_paket ?? `Paket ${pkg.kode_rup}`}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-500">
                          TA {pkg.tahun_anggaran} · {pkg.institution.name ?? 'Instansi -'}
                          {pkg.metode ? ` · ${pkg.metode}` : ''}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-xs font-semibold text-slate-900 tabular-nums">
                          {formatCompactRupiah(pkg.pagu)}
                        </div>
                        <div className="text-[10px] text-slate-500">Pagu</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {provincesQuery.data?.coverage && (
        <RupCoverageStrip coverage={provincesQuery.data.coverage} />
      )}

      {/* Sortable 38-province table */}
      <section className="panel overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Ringkasan seluruh 38 provinsi (klik baris untuk memilih di peta)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 whitespace-nowrap">
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleSort('province')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    Provinsi
                    {sortKey === 'province' &&
                      (sortAsc ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                  </button>
                </th>
                <th className="px-3.5 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('rup_value')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    RUP Pemprov 2025
                    {sortKey === 'rup_value' &&
                      (sortAsc ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                  </button>
                </th>
                <th className="px-3.5 py-3 text-right">Realisasi 2025</th>
                <th className="px-3.5 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('realization_ratio')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    Realisasi ÷ RUP
                    {sortKey === 'realization_ratio' &&
                      (sortAsc ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                  </button>
                </th>
                <th className="px-3.5 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('pdn_share')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    Porsi PDN
                    {sortKey === 'pdn_share' &&
                      (sortAsc ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                  </button>
                </th>
                <th className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('rup_packages')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    RUP di Wilayah (Parsial)
                    {sortKey === 'rup_packages' &&
                      (sortAsc ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {sortedProvinces.slice(tableOffset, tableOffset + tableLimit).map((row) => {
                const isSelected = selectedKey === row.province_key;
                const sev = getProvinceSeverity(row);
                return (
                  <tr
                    key={row.province_key}
                    onClick={() => {
                      setSelectedKey(row.province_key);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-3 w-3 shrink-0 rounded-xs border border-slate-300"
                          style={{ backgroundColor: severityToRedWhite(sev) }}
                          aria-hidden="true"
                        />
                        <span className="font-medium text-slate-900">{row.province}</span>
                      </div>
                    </td>
                    <td className="px-3.5 py-3 text-right tabular-nums text-slate-700 whitespace-nowrap">
                      {formatCompactRupiah(row.provincial_government?.rup_value)}
                    </td>
                    <td className="px-3.5 py-3 text-right tabular-nums font-medium text-slate-900 whitespace-nowrap">
                      {formatCompactRupiah(row.provincial_government?.realization_value)}
                    </td>
                    <td className="px-3.5 py-3 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {formatRatioPercent(row.provincial_government?.realization_ratio)}
                    </td>
                    <td className="px-3.5 py-3 text-right tabular-nums text-slate-700 whitespace-nowrap">
                      {formatRatioPercent(row.provincial_government?.pdn_share)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700 whitespace-nowrap">
                      {formatNumber(row.rup_by_location.packages)} paket ·{' '}
                      {formatCompactRupiah(row.rup_by_location.pagu)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <PaginationBar
          total={sortedProvinces.length}
          limit={tableLimit}
          offset={tableOffset}
          onChangeOffset={setTableOffset}
          onChangeLimit={(next) => {
            setTableLimit(next);
            setTableOffset(0);
          }}
        />
      </section>

      <DataNotes notes={provincesQuery.data?.notes} />
      <OcdsAttribution />
    </div>
  );
}
