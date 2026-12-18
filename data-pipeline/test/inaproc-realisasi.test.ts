import { describe, expect, it } from 'vitest';
import { matchInstitution, normalizeName } from '../src/lib/institution-names.ts';
import {
  downloadedAtFromName,
  inaprocDetailUrl,
  parseKodeRups,
  parseRealisasiCsv,
  parseSatker,
  REALISASI_COLUMNS,
} from '../src/pipelines/inaproc/realisasi-parse.ts';

// Rows shaped like the real export (Kab. Tegal 2025), including a two-line E-Katalog 5.0 order,
// a "-" supplier and a quoted name with a comma.
const CSV = [
  REALISASI_COLUMNS.join(','),
  'KAB. TEGAL,RSUD DR. SOESELO - 1.02.0.00.0.00.02.0000,12058691,54812199,2025,E-Katalog Versi 5.0,BLUD,PT BREGAS,E-Purchasing,Pengadaan Barang,Folleycatheter 3way no 24,MELAKUKAN PENGIRIMAN DAN PENERIMAAN,Kontrak,No,,0,1609500,1609500,0',
  'KAB. TEGAL,RSUD DR. SOESELO - 1.02.0.00.0.00.02.0000,12058691,54812199,2025,E-Katalog Versi 5.0,BLUD,PT BREGAS,E-Purchasing,Pengadaan Barang,Korset Lumbal XXL,MELAKUKAN PENGIRIMAN DAN PENERIMAAN,Kontrak,No,,0,1831500,1831500,0',
  'KAB. TEGAL,DINAS KESEHATAN - ,01K82E71DBQ7QTNMK939CDH1Q3,60786632,2025,E-Katalog Versi 6.0,APBD,NOVAPHARIN,E-Purchasing,Barang,"Belanja Obat, Lainnya",COMPLETED,Serah Terima,No,,433865958,6250410,6250410,0',
  'KAB. TEGAL,KECAMATAN ADIWERNA - 7.01.0.00.0.00.04.0000,10917872000,60334354;60334355,2025,Pencatatan Non Tender,"APBD;APBDP",-,Pengadaan Langsung,,Belanja Bahan Bangunan,KONTRAK SELESAI,Serah Terima,No,,10629500,10455400,-,-',
].join('\n');

describe('parseRealisasiCsv', () => {
  const { lines, scopes } = parseRealisasiCsv(CSV);

  it('reads every row with raw and parsed fields', () => {
    expect(lines).toHaveLength(4);
    expect(lines[2]).toMatchObject({
      institution_name: 'KAB. TEGAL',
      satker_name: 'DINAS KESEHATAN',
      satker_code: null,
      kode_paket: '01K82E71DBQ7QTNMK939CDH1Q3',
      kode_rups: ['60786632'],
      nama: 'Belanja Obat, Lainnya',
      total_nilai: '6250410',
      source_row: 3,
    });
    expect(lines[3]).toMatchObject({ supplier_name: null, nilai_pdn: null, jenis_pengadaan: null, kode_rups: ['60334354', '60334355'] });
    expect(lines[0]!.is_tahun_jamak).toBe(false);
  });

  it('numbers the lines of multi-line orders', () => {
    expect(lines.map((l) => [l.line_no, l.lines_in_order])).toEqual([[1, 2], [2, 2], [1, 1], [1, 1]]);
  });

  it('groups rows into (institution, year, sumber_transaksi) scopes', () => {
    expect(scopes.map((s) => [s.sumber_transaksi, s.rows, s.total_nilai])).toEqual([
      ['E-Katalog Versi 5.0', 2, 3441000],
      ['E-Katalog Versi 6.0', 1, 6250410],
      ['Pencatatan Non Tender', 1, 10455400],
    ]);
  });

  it('rejects a file that is not the Realisasi export', () => {
    expect(() => parseRealisasiCsv('a,b\n1,2')).toThrow(/not an INAPROC Realisasi export/);
  });

  it('rejects malformed amounts with the row number', () => {
    expect(() => parseRealisasiCsv(CSV.replace('1609500,1609500', 'Rp 1.609.500,1609500'))).toThrow(/row 1: unexpected amount/);
  });
});

describe('field helpers', () => {
  it('splits satker name and code', () => {
    expect(parseSatker('DINAS PENDIDIKAN DAN KEBUDAYAAN - 1.01.2.22.0.00.02.0000')).toEqual({
      name: 'DINAS PENDIDIKAN DAN KEBUDAYAAN',
      code: '1.01.2.22.0.00.02.0000',
    });
    expect(parseSatker('SEKRETARIAT DAERAH')).toEqual({ name: 'SEKRETARIAT DAERAH', code: null });
  });

  it('parses kode RUP lists', () => {
    expect(parseKodeRups('1;2, 2')).toEqual(['1', '2']);
    expect(parseKodeRups(null)).toEqual([]);
  });

  it('reads the UTC download stamp from the export file name', () => {
    expect(downloadedAtFromName('data_dashboard_realisasi_table_20261218_040237_731a46e1.csv')?.toISOString()).toBe(
      '2026-12-18T04:02:37.000Z',
    );
    expect(downloadedAtFromName('tegal.csv')).toBeNull();
  });

  it('links only verified detail pages', () => {
    expect(inaprocDetailUrl('E-Katalog Versi 6.0', 'ABC', 2025)).toBe(
      'https://data.inaproc.id/realisasi?tahun=2025&kode=ABC&detail_sumber=E-Katalog+6.0',
    );
    expect(inaprocDetailUrl('E-Katalog Versi 5.0', '123', 2025)).toBeNull();
  });
});

describe('INAPROC institution names', () => {
  const official = new Map(
    [
      ['Pemerintah Daerah Kabupaten Tegal', 'D142'],
      ['Pemerintah Daerah Provinsi D. I. Yogyakarta', 'D63'],
      ['Kementerian Kesehatan', 'K24'],
    ].map(([n, c]) => [normalizeName(n!), c!]),
  );

  it('matches the export spellings deterministically', () => {
    expect(matchInstitution('KAB. TEGAL', undefined, official)).toMatchObject({ code: 'D142', method: 'rule' });
    expect(matchInstitution('PROVINSI DI YOGYAKARTA', undefined, official)).toMatchObject({ code: 'D63', method: 'rule' });
    expect(matchInstitution('KEMENTERIAN KESEHATAN', undefined, official)).toMatchObject({ code: 'K24', method: 'exact' });
    expect(matchInstitution('KAB. TEGAL BARAT', undefined, official)).toMatchObject({ code: null, method: 'unmatched' });
  });
});
