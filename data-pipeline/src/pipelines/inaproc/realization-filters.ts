// Pure parsing helpers for the INAPROC Realisasi filter query parameters.
// The dashboard exposes multi-select filters; our API accepts comma-separated lists (and the
// legacy single-value params still work).

export const JENIS_INSTANSI_OPTIONS = [
  { value: '1', kind: 'kementerian', label: 'KEMENTERIAN' },
  { value: '2', kind: 'lembaga', label: 'LEMBAGA' },
  { value: '3', kind: 'provinsi', label: 'PROVINSI' },
  { value: '4', kind: 'kabupaten', label: 'KABUPATEN' },
  { value: '5', kind: 'kota', label: 'KOTA' },
] as const;

const KIND_BY_TYPE_VALUE: Record<string, string> = {
  '1': 'kementerian',
  '2': 'lembaga',
  '3': 'provinsi',
  '4': 'kabupaten',
  '5': 'kota',
  kementerian: 'kementerian',
  lembaga: 'lembaga',
  provinsi: 'provinsi',
  kabupaten: 'kabupaten',
  kota: 'kota',
  lainnya: 'lainnya',
};

const TYPE_CODE_BY_INPUT: Record<string, string> = {
  '1': '1',
  '2': '2',
  '3': '3',
  '4': '4',
  '5': '5',
  kementerian: '1',
  lembaga: '2',
  provinsi: '3',
  kabupaten: '4',
  kota: '5',
};

/** Maps INAPROC display labels (from tableRows/CSV) to the `kode` values expected by /dashboard-api. */
const SUMBER_CODE_BY_LABEL: Record<string, string> = {
  'e-katalog versi 5.0': 'E-Katalog 5.0',
  'e-katalog 5.0': 'E-Katalog 5.0',
  'e-katalog versi 6.0': 'E-Katalog 6.0',
  'e-katalog 6.0': 'E-Katalog 6.0',
  'e-order dki jaya': 'E-Order DKI',
  'e-order dki': 'E-Order DKI',
  'non tender': 'Non Tender',
  'non tender versi 5': 'Non Tender v5',
  'non tender v5': 'Non Tender v5',
  'pencatatan non tender': 'Pencatatan',
  pencatatan: 'Pencatatan',
  'pencatatan non tender versi 5': 'Pencatatan v5',
  'pencatatan v5': 'Pencatatan v5',
  'simpel pencatatan': 'SimpelPencatatan',
  simpelpencatatan: 'SimpelPencatatan',
  'pencatatan swakelola': 'Swakelola',
  swakelola: 'Swakelola',
  'pencatatan swakelola versi 5': 'Swakelola v5',
  'swakelola v5': 'Swakelola v5',
  tender: 'Tender',
  'tender versi 5': 'Tender v5',
  'tender v5': 'Tender v5',
  'toko daring': 'Tokodaring',
  tokodaring: 'Tokodaring',
  'spse icb': 'SPSE ICB',
};

export function parseJenisInstansiCodes(value: string | null | undefined): string[] {
  const out: string[] = [];
  for (const raw of splitFilterList(value)) {
    const mapped = TYPE_CODE_BY_INPUT[raw.toLowerCase()];
    if (mapped && !out.includes(mapped)) out.push(mapped);
  }
  return out;
}

export function jenisCodeForKind(kind: string | null | undefined): string | null {
  if (!kind) return null;
  return TYPE_CODE_BY_INPUT[kind.trim().toLowerCase()] ?? null;
}

export function normalizeInaprocSumberCodes(value: string | null | undefined): string[] {
  const out: string[] = [];
  for (const raw of splitFilterList(value)) {
    const mapped = SUMBER_CODE_BY_LABEL[raw.toLowerCase()] ?? raw;
    if (!out.includes(mapped)) out.push(mapped);
  }
  return out;
}

export function splitFilterList(value: string | null | undefined): string[] {
  if (!value) return [];
  const out: string[] = [];
  for (const part of value.split(',')) {
    const item = part.trim();
    if (item && !out.includes(item)) out.push(item);
  }
  return out;
}

export function parseInstitutionCodes(value: string | null | undefined): string[] {
  return splitFilterList(value).map((v) => v.toUpperCase());
}

export function parseJenisInstansiKinds(value: string | null | undefined): string[] {
  const out: string[] = [];
  for (const raw of splitFilterList(value)) {
    const mapped = KIND_BY_TYPE_VALUE[raw.toLowerCase()];
    if (mapped && !out.includes(mapped)) out.push(mapped);
  }
  return out;
}

export function parseTahunJamakFilter(value: string | null | undefined): boolean | null {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  if (['ya', 'yes', 'true', '1'].includes(v)) return true;
  if (['no', 'tidak', 'false', '0'].includes(v)) return false;
  return null;
}

export const REALIZATION_SORT_COLUMNS: Record<string, string> = {
  nama_paket: 'l.nama',
  total_nilai: 'l.total_nilai',
  nilai_pdn: 'l.nilai_pdn',
  nilai_umk: 'l.nilai_umk',
  nilai_pagu: 'l.nilai_pagu',
};

export function resolveRealisasiSort(f: {
  order?: string;
  sort_by?: string;
  sort_dir?: string;
}): { columnKey: string; column: string; direction: 'asc' | 'desc' } {
  // Legacy `order` (nilai_desc | nilai_asc) maps to total_nilai.
  if (f.order === 'nilai_asc') return { columnKey: 'total_nilai', column: REALIZATION_SORT_COLUMNS.total_nilai!, direction: 'asc' };
  if (f.order === 'nilai_desc') return { columnKey: 'total_nilai', column: REALIZATION_SORT_COLUMNS.total_nilai!, direction: 'desc' };
  const columnKey = f.sort_by && REALIZATION_SORT_COLUMNS[f.sort_by] ? f.sort_by : 'total_nilai';
  const direction = f.sort_dir === 'asc' ? 'asc' : 'desc';
  return { columnKey, column: REALIZATION_SORT_COLUMNS[columnKey]!, direction };
}
