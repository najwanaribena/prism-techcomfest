// Pure parsers for SiRUP responses: the "Cari Paket" JSON rows and the package detail HTML.
import * as cheerio from 'cheerio';

export const DETAIL_PARSER_VERSION = 1;

const MONTHS_EN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** "May 2023" -> "2023-05-01"; anything else -> null. */
export function parseMonthLabel(label: unknown): string | null {
  const m = String(label ?? '').trim().toLowerCase().match(/^([a-z]+)\s+(\d{4})$/);
  if (!m) return null;
  const month = MONTHS_EN.indexOf(m[1]!);
  return month < 0 ? null : `${m[2]}-${String(month + 1).padStart(2, '0')}-01`;
}

/** "Jawa Tengah, Tegal (Kab.)" -> provinsi + kab/kota. Ambiguous strings (several commas) -> nulls. */
export function splitLokasi(lokasi: unknown): { provinsi: string | null; kabkota: string | null } {
  const parts = String(lokasi ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  return parts.length === 2 ? { provinsi: parts[0]!, kabkota: parts[1]! } : { provinsi: null, kabkota: null };
}

const text = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v).trim();
  return s === '' ? null : s;
};

export interface SirupSearchRow {
  id: number | string;
  paket?: string;
  pagu?: number | null;
  idKldi?: string;
  kldi?: string;
  idSatker?: number | string;
  satuanKerja?: string;
  lokasi?: string;
  jenisPengadaan?: string;
  metode?: string;
  sumberDana?: string;
  pemilihan?: string;
  isPDN?: boolean;
  isUMK?: boolean;
  [k: string]: unknown;
}

export function mapSearchRow(row: SirupSearchRow, tahunAnggaran: number) {
  const { provinsi, kabkota } = splitLokasi(row.lokasi);
  return {
    kode_rup: String(row.id),
    tahun_anggaran: tahunAnggaran,
    nama_paket: text(row.paket),
    pagu: typeof row.pagu === 'number' && Number.isFinite(row.pagu) ? String(row.pagu) : null,
    kldi_id: text(row.idKldi),
    kldi_name: text(row.kldi),
    satker_id: text(row.idSatker),
    satker_name: text(row.satuanKerja),
    lokasi: text(row.lokasi),
    lokasi_provinsi: provinsi,
    lokasi_kabkota: kabkota,
    jenis_pengadaan: text(row.jenisPengadaan),
    metode: text(row.metode),
    sumber_dana: text(row.sumberDana),
    pemilihan: text(row.pemilihan),
    pemilihan_month: parseMonthLabel(row.pemilihan),
    is_pdn: typeof row.isPDN === 'boolean' ? row.isPDN : null,
    is_umk: typeof row.isUMK === 'boolean' ? row.isUMK : null,
  };
}

export type SirupDetail =
  | { status: 'not_found' }
  | {
      status: 'ok';
      kode_rup: string;
      nama_paket: string | null;
      kldi_name: string | null;
      satker_name: string | null;
      tahun_anggaran: number | null;
      lokasi: { provinsi: string | null; kabupaten_kota: string | null; detail: string | null }[];
      volume: string | null;
      uraian: string | null;
      spesifikasi: string | null;
      is_pdn: boolean | null;
      is_umk: boolean | null;
      pra_dipa: boolean | null;
      sumber_dana: { sumber_dana: string | null; tahun_anggaran: string | null; klpd: string | null; mak: string | null; pagu: string | null }[];
      jenis_pengadaan: { jenis: string | null; pagu: string | null }[];
      total_pagu: string | null;
      metode_pemilihan: string | null;
      pemanfaatan: { mulai: string | null; akhir: string | null } | null;
      jadwal_kontrak: { mulai: string | null; akhir: string | null } | null;
      jadwal_pemilihan: { mulai: string | null; akhir: string | null } | null;
      tanggal_umumkan: string | null;
    };

const yesNo = (v: string | null) => (v === 'Ya' ? true : v === 'Tidak' ? false : null);
const digits = (v: string | null) => (v && /^\d+(\.\d+)?$/.test(v.replace(/\s/g, '')) ? v.replace(/\s/g, '') : null);

/**
 * Parses /sirup/rup/detailPaketPenyedia2020?idPaket=<kode>. SiRUP answers unknown codes with
 * HTTP 200 and an empty body, so "no Kode RUP row" means not_found.
 */
export function parseDetailHtml(html: string): SirupDetail {
  const $ = cheerio.load(html);
  // Top-level label/value rows of the #detil table (nested tables hold lists).
  const fields = new Map<string, cheerio.Cheerio<any>>();
  $('#detil > table > tbody > tr, #detil > table > tr').each((_, tr) => {
    const label = $(tr).children('td.label-left').first().text().replace(/\s+/g, ' ').trim();
    if (label) fields.set(label, $(tr).children('td').eq(1));
  });
  const val = (label: string) => text(fields.get(label)?.text().replace(/\s+/g, ' '));
  const kode = val('Kode RUP');
  if (!kode) return { status: 'not_found' };

  /** Data rows (no <th>) of the first nested table in a field, as arrays of cell texts. */
  const rows = (label: string): string[][] => {
    const cell = fields.get(label);
    if (!cell) return [];
    return cell
      .find('table')
      .first()
      .find('tr')
      .toArray()
      .filter((tr) => $(tr).children('th').length === 0)
      .map((tr) => $(tr).children('td').toArray().map((td) => $(td).text().replace(/\s+/g, ' ').trim()));
  };
  const range = (label: string) => {
    const r = rows(label)[0];
    return r ? { mulai: text(r[0]), akhir: text(r[1]) } : null;
  };
  const badge = (label: string) => yesNo(text(fields.get(label)?.find('.badge').first().text()) ?? val(label));
  const year = Number(val('Tahun Anggaran'));

  return {
    status: 'ok',
    kode_rup: kode,
    nama_paket: val('Nama Paket'),
    kldi_name: val('Nama KLPD'),
    satker_name: val('Satuan Kerja'),
    tahun_anggaran: Number.isInteger(year) ? year : null,
    lokasi: rows('Lokasi Pekerjaan').map((r) => ({ provinsi: text(r[1]), kabupaten_kota: text(r[2]), detail: text(r[3]) })),
    volume: val('Volume Pekerjaan'),
    uraian: val('Uraian Pekerjaan'),
    // keep line breaks in the specification
    spesifikasi: text(fields.get('Spesifikasi Pekerjaan')?.text()),
    is_pdn: badge('Produk Dalam Negeri'),
    is_umk: badge('Usaha Kecil/Koperasi'),
    pra_dipa: badge('Pra DIPA / DPA'),
    sumber_dana: rows('Sumber Dana').map((r) => ({
      sumber_dana: text(r[1]),
      tahun_anggaran: text(r[2]),
      klpd: text(r[3]),
      mak: text(r[4]),
      pagu: digits(text(r[5])),
    })),
    jenis_pengadaan: rows('Jenis Pengadaan').map((r) => ({ jenis: text(r[1]), pagu: digits(text(r[2])) })),
    total_pagu: digits(val('Total Pagu')),
    metode_pemilihan: val('Metode Pemilihan'),
    pemanfaatan: range('Pemanfaatan Barang/Jasa'),
    jadwal_kontrak: range('Jadwal Pelaksanaan Kontrak'),
    jadwal_pemilihan: range('Jadwal Pemilihan Penyedia'),
    tanggal_umumkan: val('Tanggal Umumkan Paket'),
  };
}
