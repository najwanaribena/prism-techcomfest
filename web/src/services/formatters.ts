export function formatRupiah(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '-';
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(value);
}

function formatDecimalId(num: number, digits: number): string {
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(num);
}

export function formatCompactRupiah(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '-';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000_000_000) {
    const num = abs / 1_000_000_000_000;
    return `${sign}Rp${formatDecimalId(num, num >= 100 ? 1 : 2)} T`;
  }
  if (abs >= 1_000_000_000) {
    const num = abs / 1_000_000_000;
    return `${sign}Rp${formatDecimalId(num, num >= 100 ? 1 : 2)} M`;
  }
  if (abs >= 1_000_000) {
    const num = abs / 1_000_000;
    return `${sign}Rp${formatDecimalId(num, num >= 100 ? 0 : 1)} jt`;
  }
  return formatRupiah(value);
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '-';
  return new Intl.NumberFormat('id-ID').format(value);
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '-';
  return `${value.toFixed(digits).replace('.', ',')}%`;
}

export function formatRatioPercent(ratio0To1: number | null | undefined, digits = 1): string {
  if (ratio0To1 === null || ratio0To1 === undefined || Number.isNaN(ratio0To1)) return '-';
  return formatPercent(ratio0To1 * 100, digits);
}

export function formatSignedPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '-';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(digits).replace('.', ',')}%`;
}

export function formatDateWib(iso: string | null | undefined, withTime = false): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const formatted = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}),
  }).format(date);
  return withTime ? `${formatted} WIB` : formatted;
}

export function formatMonthYear(iso: string | null | undefined): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function parseSumberDana(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const clean = part.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function formatInstitutionKind(kind: string | null | undefined): string {
  switch (kind) {
    case 'kementerian':
      return 'Kementerian';
    case 'lembaga':
      return 'Lembaga';
    case 'provinsi':
      return 'Provinsi';
    case 'kabupaten':
      return 'Kabupaten';
    case 'kota':
      return 'Kota';
    case 'lainnya':
      return 'Lainnya';
    default:
      return 'Tidak tercatat';
  }
}

export function formatCategoryLabel(cat: string | null | undefined): string {
  switch (cat) {
    case 'goods':
      return 'Barang';
    case 'works':
      return 'Konstruksi';
    case 'services':
      return 'Jasa';
    default:
      return 'Lainnya';
  }
}

export function classifyHhi(hhi: number | null): {
  label: string;
  tone: 'emerald' | 'amber' | 'red' | 'slate';
} {
  if (hhi === null || Number.isNaN(hhi)) return { label: 'Tidak tersedia', tone: 'slate' };
  if (hhi < 0.15) return { label: 'Rendah (HHI < 0,15)', tone: 'emerald' };
  if (hhi <= 0.25) return { label: 'Sedang (0,15-0,25)', tone: 'amber' };
  return { label: 'Tinggi (HHI > 0,25)', tone: 'red' };
}

export function formatSourceName(sourceId: string | null | undefined): string {
  switch (sourceId) {
    case 'ocds_icw':
      return 'OCDS ICW / opentender.net';
    case 'sirup':
      return 'SiRUP (LKPP)';
    case 'lkpp_portal':
      return 'Portal Satu Data LKPP';
    case 'inaproc':
      return 'Data INAPROC';
    default:
      return sourceId ?? '-';
  }
}

/** Tag colour for an INAPROC "sumber transaksi" value (e-Katalog, Tender, Non Tender, Pencatatan, ...). */
export function sumberTransaksiTone(
  sumber: string | null | undefined
): 'blue' | 'sky' | 'emerald' | 'amber' | 'slate' {
  const s = (sumber ?? '').toLowerCase();
  if (s.startsWith('e-katalog')) return 'blue';
  if (s === 'tender' || s.startsWith('tender ')) return 'emerald';
  if (s.startsWith('non tender')) return 'sky';
  if (s.startsWith('pencatatan')) return 'amber';
  return 'slate';
}

export function formatRelativeTimeId(iso: string | null | undefined): string {
  if (!iso) return '-';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '-';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'baru saja';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} jam`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay} hari`;
  return formatDateWib(iso);
}
