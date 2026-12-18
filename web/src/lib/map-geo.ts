import type { Institution, InstitutionRankingRow } from '../types/api';

export interface GeoFeature {
  type: 'Feature';
  id?: string | number;
  properties: Record<string, unknown>;
  geometry:
    | { type: 'Polygon'; coordinates: number[][][] }
    | { type: 'MultiPolygon'; coordinates: number[][][][] };
}

export interface GeoCollection {
  type: 'FeatureCollection';
  features: GeoFeature[];
}

export interface BBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface ProjectedRegion {
  key: string;
  geoName: string;
  kind: 'provinsi' | 'kabupaten' | 'kota';
  provinceKey?: string;
  kdpkab?: string;
  path: string;
  cx: number;
  cy: number;
  bbox: BBox;
}

export const LON_MIN = 94.8;
export const LON_MAX = 141.3;
export const LAT_MIN = -11.2;
export const LAT_MAX = 6.2;
export const SVG_W = 1000;
export const SVG_H = 374;

const PROVINCE_KEY_ALIASES: Record<string, string> = {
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

/** Official BIG 2026 names -> legacy/variant LKPP institution names (achieves 508/508 autonomous kab/kota match). */
const DISTRICT_KEY_ALIASES: Record<string, string> = {
  'kabupaten:kepulauantanimbar': 'kabupaten:malukutenggarabarat',
  'kota:tidorekepulauan': 'kota:tidore',
  'kabupaten:pulautaliabu': 'kabupaten:taliabu',
  'kabupaten:telukwondama': 'kabupaten:telukwondamah',
  'kabupaten:kepulauanmeranti': 'kabupaten:meranti',
  'kabupaten:kepulauantalaud': 'kabupaten:talaud',
  'kota:padangsidimpuan': 'kota:padangsidempuan',
  'kabupaten:toba': 'kabupaten:tobasamosir',
};

export function normalizeProvinceKey(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/^pemerintah\s+daerah\s+provinsi\s+/i, '')
    .replace(/^provinsi\s+/i, '')
    .replace(/\bkep\.\s*/gi, 'kepulauan')
    .replace(/\bd\.?\s*i\.?\s+/gi, 'di')
    .replace(/[^a-z0-9]/g, '');
  return PROVINCE_KEY_ALIASES[cleaned] ?? cleaned;
}

export function normalizeDistrictCore(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/^pemerintah\s+daerah\s+/i, '')
    .replace(/^pemda\s+/i, '')
    .replace(/^pemkab\s+/i, '')
    .replace(/^pemkot\s+/i, '')
    .replace(/^kabupaten\s+/i, '')
    .replace(/^kab\.?\s+/i, '')
    .replace(/^kota\s+administrasi\s+/i, '')
    .replace(/^administrasi\s+/i, '')
    .replace(/^kota\s+/i, '')
    .replace(/\bkep\.\s*/gi, 'kepulauan')
    .replace(/\bdan\b/gi, '')
    .replace(/[^a-z0-9]/g, '');
}

export function districtMatchKey(kind: 'kabupaten' | 'kota', rawName: string): string {
  const base = `${kind}:${normalizeDistrictCore(rawName)}`;
  return DISTRICT_KEY_ALIASES[base] ?? base;
}

export function formatDistrictDisplayName(rawName: string, kind: 'kabupaten' | 'kota'): string {
  const trimmed = rawName.trim();
  if (/^(Kota|Kabupaten|Kab\.|Administrasi)\b/i.test(trimmed)) return trimmed;
  return kind === 'kota' ? `Kota ${trimmed}` : `Kab. ${trimmed}`;
}

export function projectPoint(lon: number, lat: number): [number, number] {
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
      d += `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`;
    }
    parts.push(`${d}Z`);
  }
  return parts.join('');
}

function ringBoundsArea(ring: number[][]): { area: number; bbox: BBox } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x, y] = projectPoint(ring[i][0], ring[i][1]);
    const [px, py] = projectPoint(ring[j][0], ring[j][1]);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    area += (px + x) * (py - y);
  }
  return { area: Math.abs(area) * 0.5, bbox: { minX, maxX, minY, maxY } };
}

export function projectFeature(
  feature: GeoFeature,
  level: 'provinsi' | 'kabkota'
): ProjectedRegion | null {
  const props = feature.properties ?? {};
  const rawName =
    level === 'provinsi'
      ? String(props.PROVINSI ?? props.provinsi ?? props.Propinsi ?? props.NAME_1 ?? props.name ?? '').trim()
      : String(props.name ?? props.WADMKK ?? '').trim();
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
  let bestArea = -1;
  let bestCx = 0;
  let bestCy = 0;

  for (const poly of polygons) {
    path += ringsToSvgPath(poly);
    const outer = poly[0] ?? [];
    if (outer.length === 0) continue;
    const { area, bbox } = ringBoundsArea(outer);
    if (bbox.minX < minX) minX = bbox.minX;
    if (bbox.maxX > maxX) maxX = bbox.maxX;
    if (bbox.minY < minY) minY = bbox.minY;
    if (bbox.maxY > maxY) maxY = bbox.maxY;
    if (area > bestArea) {
      bestArea = area;
      bestCx = (bbox.minX + bbox.maxX) / 2;
      bestCy = (bbox.minY + bbox.maxY) / 2;
    }
  }

  if (!Number.isFinite(minX)) return null;

  const bbox: BBox = { minX, maxX, minY, maxY };

  if (level === 'provinsi') {
    return {
      key: normalizeProvinceKey(rawName),
      geoName: rawName,
      kind: 'provinsi',
      path,
      cx: bestCx,
      cy: bestCy,
      bbox,
    };
  }

  const kind: 'kabupaten' | 'kota' =
    props.kind === 'kota' || /^Kota\b/i.test(rawName) ? 'kota' : 'kabupaten';
  const kdpkab = props.kdpkab ? String(props.kdpkab) : undefined;
  const provinceKey = props.province_key
    ? String(props.province_key)
    : props.province
      ? normalizeProvinceKey(String(props.province))
      : undefined;

  return {
    key: kdpkab ? `${provinceKey ?? ''}:${kdpkab}` : `${kind}:${normalizeDistrictCore(rawName)}`,
    geoName: formatDistrictDisplayName(rawName, kind),
    kind,
    provinceKey,
    kdpkab,
    path,
    cx: bestCx,
    cy: bestCy,
    bbox,
  };
}

/** Compute an aspect-ratio-locked viewBox framed cleanly around a region bbox with breathing room. */
export function computeFitViewBox(
  bbox: BBox,
  padRatio = 0.16
): { x: number; y: number; w: number; h: number } {
  const aspect = SVG_W / SVG_H;
  const rawW = Math.max(bbox.maxX - bbox.minX, 6);
  const rawH = Math.max(bbox.maxY - bbox.minY, 6);
  const cx = (bbox.minX + bbox.maxX) / 2;
  const cy = (bbox.minY + bbox.maxY) / 2;

  let w = rawW * (1 + padRatio * 2);
  let h = rawH * (1 + padRatio * 2);

  if (w / h > aspect) {
    h = w / aspect;
  } else {
    w = h * aspect;
  }

  // Clamp zoom-in so tiny regions like DKI Jakarta still show crisp neighboring context
  const minW = SVG_W / 18;
  if (w < minW) {
    w = minW;
    h = w / aspect;
  }
  if (w > SVG_W) {
    w = SVG_W;
    h = SVG_H;
  }

  const x = Math.max(-w * 0.1, Math.min(SVG_W - w * 0.9, cx - w / 2));
  const y = Math.max(-h * 0.1, Math.min(SVG_H - h * 0.9, cy - h / 2));
  return { x, y, w, h };
}

export interface DistrictDataRow {
  geoKey: string;
  name: string;
  kind: 'kabupaten' | 'kota';
  provinceKey: string;
  provinceName: string;
  institutionCode: string | null;
  institutionName: string | null;
  rup_value: number | null;
  realization_value: number | null;
  realization_ratio: number | null;
  pdn_share: number | null;
  pdn_value: number | null;
  isDkiAdmin?: boolean;
}

export function buildDistrictLookup(
  rankings: InstitutionRankingRow[],
  institutions: Institution[]
): Map<string, { code: string; name: string; ranking: InstitutionRankingRow | null }> {
  const rankingByCode = new Map<string, InstitutionRankingRow>();
  for (const r of rankings) rankingByCode.set(r.code, r);

  const lookup = new Map<string, { code: string; name: string; ranking: InstitutionRankingRow | null }>();
  for (const inst of institutions) {
    if (inst.kind !== 'kabupaten' && inst.kind !== 'kota') continue;
    const mk = districtMatchKey(inst.kind, inst.name);
    lookup.set(mk, { code: inst.code, name: inst.name, ranking: rankingByCode.get(inst.code) ?? null });
  }
  // Also index any ranking rows not present in institutions list
  for (const r of rankings) {
    if (r.kind !== 'kabupaten' && r.kind !== 'kota') continue;
    const mk = districtMatchKey(r.kind, r.name);
    if (!lookup.has(mk)) {
      lookup.set(mk, { code: r.code, name: r.name, ranking: r });
    }
  }
  return lookup;
}
