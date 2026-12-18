// Pure parsing of the INAPROC "Realisasi" CSV (data.inaproc.id → Realisasi → Download CSV).
// No I/O here so it can be unit-tested; the import job lives in realisasi.ts.
import { parse } from 'csv-parse/sync';

/** Columns of the CSV, in order, as downloaded on 2026-12-18. A file with other columns is rejected. */
export const REALISASI_COLUMNS = [
  'nama_instansi',
  'nama_satuan_kerja',
  'kode_paket',
  'kode_rup',
  'tahun_anggaran',
  'sumber_transaksi',
  'sumber_dana',
  'nama_penyedia',
  'metode_pengadaan',
  'jenis_pengadaan',
  'nama_paket',
  'status_paket',
  'tahapan_pengadaan',
  'is_tahun_jamak',
  'informasi_tahun_jamak',
  'nilai_pagu',
  'total_nilai',
  'nilai_pdn',
  'nilai_umk',
] as const;

export interface RealisasiLine {
  institution_name: string;
  satker_raw: string;
  satker_name: string;
  satker_code: string | null;
  kode_paket: string;
  kode_rup_raw: string | null;
  kode_rups: string[];
  year: number;
  sumber_transaksi: string;
  sumber_dana: string | null;
  supplier_name: string | null;
  metode_pengadaan: string | null;
  jenis_pengadaan: string | null;
  nama: string;
  status_paket: string | null;
  tahapan_pengadaan: string | null;
  is_tahun_jamak: boolean | null;
  informasi_tahun_jamak: string | null;
  nilai_pagu: string | null;
  total_nilai: string | null;
  nilai_pdn: string | null;
  nilai_umk: string | null;
  line_no: number;
  lines_in_order: number;
  source_row: number;
}

export interface Scope {
  institution_name: string;
  year: number;
  sumber_transaksi: string;
  rows: number;
  total_nilai: number;
}

/** "" and "-" mean "no value" in this export. */
function text(v: string | undefined): string | null {
  const s = (v ?? '').trim();
  return s === '' || s === '-' ? null : s;
}

/** Plain decimal rupiah amount, kept as a string so numeric precision survives. */
export function parseAmount(v: string | undefined): string | null {
  const s = text(v);
  if (s === null) return null;
  if (!/^-?\d+(\.\d+)?$/.test(s)) throw new Error(`unexpected amount "${s}"`);
  return s;
}

/** "DINAS KESEHATAN - 1.02.0.00.0.00.01.0000" -> name + code; "DINAS KESEHATAN - " -> name, no code. */
export function parseSatker(raw: string): { name: string; code: string | null } {
  const m = raw.match(/^(.*?)\s+-\s*([\d.]*)\s*$/);
  if (!m) return { name: raw.trim(), code: null };
  return { name: m[1]!.trim(), code: m[2] ? m[2] : null };
}

/** "54812199" -> ["54812199"]; "1;2" or "1,2" -> both; non-numeric parts are dropped. */
export function parseKodeRups(raw: string | null): string[] {
  if (!raw) return [];
  return [...new Set(raw.split(/[;,\s]+/).filter((p) => /^\d+$/.test(p)))];
}

function parseYesNo(v: string | undefined): boolean | null {
  const s = (text(v) ?? '').toLowerCase();
  if (s === 'yes' || s === 'ya' || s === 'true') return true;
  if (s === 'no' || s === 'tidak' || s === 'false') return false;
  return null;
}

/**
 * Download time from the export's file name, e.g. data_dashboard_realisasi_table_20261218_040237_….csv
 * (the stamp is UTC: a download at 11:02 WIB is stamped 040237). null when the name has no stamp.
 */
export function downloadedAtFromName(fileName: string): Date | null {
  const m = fileName.match(/_(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})(?:_|\.)/);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!));
  return Number.isNaN(d.getTime()) ? null : d;
}

type CsvRecord = Record<(typeof REALISASI_COLUMNS)[number], string>;

/** One line of a parsed source record (CSV row or dashboard API table row). */
function normalizeRealisasiRecord(r: CsvRecord, row: number): RealisasiLine {
  const institution = text(r.nama_instansi);
  const kodePaket = text(r.kode_paket);
  const sumber = text(r.sumber_transaksi);
  const year = Number(text(r.tahun_anggaran));
  if (!institution || !kodePaket || !sumber || !Number.isInteger(year)) {
    throw new Error(`row ${row}: missing nama_instansi, kode_paket, sumber_transaksi or tahun_anggaran`);
  }
  const satker = parseSatker(r.nama_satuan_kerja);
  const kodeRup = text(r.kode_rup);
  try {
    return {
      institution_name: institution,
      satker_raw: r.nama_satuan_kerja.trim(),
      satker_name: satker.name,
      satker_code: satker.code,
      kode_paket: kodePaket,
      kode_rup_raw: kodeRup,
      kode_rups: parseKodeRups(kodeRup),
      year,
      sumber_transaksi: sumber,
      sumber_dana: text(r.sumber_dana),
      supplier_name: text(r.nama_penyedia),
      metode_pengadaan: text(r.metode_pengadaan),
      jenis_pengadaan: text(r.jenis_pengadaan),
      nama: r.nama_paket.trim(),
      status_paket: text(r.status_paket),
      tahapan_pengadaan: text(r.tahapan_pengadaan),
      is_tahun_jamak: parseYesNo(r.is_tahun_jamak),
      informasi_tahun_jamak: text(r.informasi_tahun_jamak),
      nilai_pagu: parseAmount(r.nilai_pagu),
      total_nilai: parseAmount(r.total_nilai),
      nilai_pdn: parseAmount(r.nilai_pdn),
      nilai_umk: parseAmount(r.nilai_umk),
      line_no: 0,
      lines_in_order: 0,
      source_row: row,
    };
  } catch (err) {
    throw new Error(`row ${row}: ${(err as Error).message}`);
  }
}

/** Number lines of multi-line orders (E-Katalog 5.0 lists one row per item) and group scopes. */
function finalizeLines(lines: RealisasiLine[]): { lines: RealisasiLine[]; scopes: Scope[] } {
  const groups = new Map<string, RealisasiLine[]>();
  for (const l of lines) {
    const key = `${l.sumber_transaksi}\u0000${l.kode_paket}`;
    const g = groups.get(key);
    if (g) g.push(l);
    else groups.set(key, [l]);
  }
  for (const g of groups.values()) g.forEach((l, i) => Object.assign(l, { line_no: i + 1, lines_in_order: g.length }));

  const scopes = new Map<string, Scope>();
  for (const l of lines) {
    const key = `${l.institution_name}\u0000${l.year}\u0000${l.sumber_transaksi}`;
    const s = scopes.get(key) ?? { institution_name: l.institution_name, year: l.year, sumber_transaksi: l.sumber_transaksi, rows: 0, total_nilai: 0 };
    s.rows++;
    s.total_nilai += Number(l.total_nilai ?? 0);
    scopes.set(key, s);
  }
  return { lines, scopes: [...scopes.values()] };
}

/** Parse a whole CSV. Throws on a header that is not the known export, or on a malformed row. */
export function parseRealisasiCsv(bytes: Buffer | string): { lines: RealisasiLine[]; scopes: Scope[] } {
  const records = parse(bytes, { bom: true, skip_empty_lines: true, relax_column_count: false }) as string[][];
  const header = (records.shift() ?? []).map((h) => h.trim());
  if (header.join(',') !== REALISASI_COLUMNS.join(',')) {
    throw new Error(`not an INAPROC Realisasi export: header is "${header.join(',')}"`);
  }
  const lines = records.map((rec, i) => {
    const r = Object.fromEntries(REALISASI_COLUMNS.map((c, j) => [c, rec[j] ?? ''])) as CsvRecord;
    return normalizeRealisasiRecord(r, i + 1);
  });
  return finalizeLines(lines);
}

/**
 * Dashboard API table rows use JSON types (null, numbers, booleans) instead of CSV text.
 * Convert them to the same text shape the CSV parser uses, so one normaliser handles both.
 */
function jsonValueToText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('unexpected non-finite number');
    const s = String(value);
    return /[eE]/.test(s) ? value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 10 }) : s;
  }
  throw new Error('unexpected JSON value in table row');
}

export interface HarvestMeta {
  institution_code: string;
  year: number;
  source_url: string;
  captured_at: string;
  table_total_rows: number;
  pages: number;
}

/**
 * Raw artifact of one harvested (institution, year) from data.inaproc.id:
 * first line is metadata, every following line is one raw tableRows object.
 */
export function serializeRealisasiHarvest(meta: HarvestMeta, rows: unknown[]): Buffer {
  const lines = [
    JSON.stringify({ _type: 'meta', ...meta }),
    ...rows.map((row) => JSON.stringify({ _type: 'row', row })),
  ];
  return Buffer.from(`${lines.join('\n')}\n`, 'utf8');
}

export function parseRealisasiHarvestJsonl(bytes: Buffer | string): {
  meta: HarvestMeta;
  lines: RealisasiLine[];
  scopes: Scope[];
  rows: number;
} {
  const textBytes = typeof bytes === 'string' ? bytes : bytes.toString('utf8');
  const rawLines = textBytes.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (rawLines.length === 0) throw new Error('empty harvest artifact');
  let metaObj: Record<string, unknown>;
  try {
    metaObj = JSON.parse(rawLines[0]!) as Record<string, unknown>;
  } catch {
    throw new Error('harvest artifact line 1 is not valid JSON');
  }
  if (metaObj._type !== 'meta') throw new Error('harvest artifact does not start with a meta line');
  const institutionCode = typeof metaObj.institution_code === 'string' ? metaObj.institution_code.trim() : '';
  const year = Number(metaObj.year);
  const sourceUrl = typeof metaObj.source_url === 'string' ? metaObj.source_url.trim() : '';
  const capturedAt = typeof metaObj.captured_at === 'string' ? metaObj.captured_at.trim() : '';
  const totalRows = Number(metaObj.table_total_rows);
  const pages = Number(metaObj.pages);
  if (!institutionCode || !sourceUrl || !capturedAt || !Number.isInteger(year) || !Number.isInteger(totalRows) || totalRows < 0 || !Number.isInteger(pages) || pages < 0) {
    throw new Error('harvest artifact meta is missing required fields');
  }
  if (Number.isNaN(new Date(capturedAt).getTime())) throw new Error('harvest artifact captured_at is not a date');
  const meta: HarvestMeta = {
    institution_code: institutionCode,
    year,
    source_url: sourceUrl,
    captured_at: capturedAt,
    table_total_rows: totalRows,
    pages,
  };

  const lines: RealisasiLine[] = [];
  for (let i = 1; i < rawLines.length; i++) {
    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(rawLines[i]!) as Record<string, unknown>;
    } catch {
      throw new Error(`harvest artifact line ${i + 1} is not valid JSON`);
    }
    if (obj._type !== 'row' || !obj.row || typeof obj.row !== 'object' || Array.isArray(obj.row)) {
      throw new Error(`harvest artifact line ${i + 1} is not a row record`);
    }
    const rawRow = obj.row as Record<string, unknown>;
    try {
      const rec = Object.fromEntries(
        REALISASI_COLUMNS.map((c) => [c, jsonValueToText(rawRow[c])]),
      ) as CsvRecord;
      lines.push(normalizeRealisasiRecord(rec, i));
    } catch (err) {
      const message = (err as Error).message;
      throw new Error(message.startsWith(`row ${i}:`) ? message : `line ${i}: ${message}`);
    }
  }
  if (lines.length !== meta.table_total_rows) {
    throw new Error(`harvest artifact has ${lines.length} rows but meta says ${meta.table_total_rows}`);
  }
  return { meta, ...finalizeLines(lines), rows: lines.length };
}

/**
 * Link to the package's own page on data.inaproc.id, for the transaction sources whose detail URL
 * was verified (2026-12-17/18). Other sources get null rather than a guessed URL.
 */
const DETAIL_SOURCE: Record<string, string> = {
  'E-Katalog Versi 6.0': 'E-Katalog 6.0',
  'Non Tender': 'Non Tender',
};
export function inaprocDetailUrl(sumber: string, kodePaket: string, year: number): string | null {
  const detail = DETAIL_SOURCE[sumber];
  if (!detail) return null;
  const qs = new URLSearchParams({ tahun: String(year), kode: kodePaket, detail_sumber: detail });
  return `https://data.inaproc.id/realisasi?${qs.toString().replace(/%20/g, '+')}`;
}
