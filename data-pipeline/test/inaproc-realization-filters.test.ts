import { describe, expect, it } from 'vitest';
import {
  normalizeInaprocSumberCodes,
  parseInstitutionCodes,
  parseJenisInstansiCodes,
  parseJenisInstansiKinds,
  parseTahunJamakFilter,
  resolveRealisasiSort,
  splitFilterList,
} from '../src/pipelines/inaproc/realization-filters.ts';
import { buildInaprocRealisasiParams } from '../src/pipelines/inaproc/live-realisasi.ts';

describe('realization filter parsing', () => {
  it('splits comma-separated lists, trims and dedupes', () => {
    expect(splitFilterList(' APBD, APBN ,, APBD ')).toEqual(['APBD', 'APBN']);
    expect(splitFilterList('')).toEqual([]);
    expect(splitFilterList(undefined)).toEqual([]);
  });

  it('parses institution codes and jenis instansi types', () => {
    expect(parseInstitutionCodes('d5, D142')).toEqual(['D5', 'D142']);
    expect(parseJenisInstansiKinds('1,4,kota,LEMBAGA')).toEqual(['kementerian', 'kabupaten', 'kota', 'lembaga']);
    expect(parseJenisInstansiKinds('unknown')).toEqual([]);
  });

  it('parses tahun jamak values accepted from the dashboard or booleans', () => {
    expect(parseTahunJamakFilter('Ya')).toBe(true);
    expect(parseTahunJamakFilter('No')).toBe(false);
    expect(parseTahunJamakFilter('Tidak')).toBe(false);
    expect(parseTahunJamakFilter('true')).toBe(true);
    expect(parseTahunJamakFilter('0')).toBe(false);
    expect(parseTahunJamakFilter(undefined)).toBeNull();
  });

  it('resolves legacy order and sort_by/sort_dir safely', () => {
    expect(resolveRealisasiSort({ order: 'nilai_asc' })).toMatchObject({
      columnKey: 'total_nilai',
      column: 'l.total_nilai',
      direction: 'asc',
    });
    expect(resolveRealisasiSort({ sort_by: 'nama_paket', sort_dir: 'asc' })).toMatchObject({
      columnKey: 'nama_paket',
      column: 'l.nama',
      direction: 'asc',
    });
    expect(resolveRealisasiSort({ sort_by: 'bad;drop', sort_dir: 'bad' })).toMatchObject({
      columnKey: 'total_nilai',
      column: 'l.total_nilai',
      direction: 'desc',
    });
  });

  it('maps jenis instansi and sumber transaksi labels to INAPROC API codes', () => {
    expect(parseJenisInstansiCodes('1,kabupaten,KOTA,1')).toEqual(['1', '4', '5']);
    expect(normalizeInaprocSumberCodes('E-Katalog Versi 6.0, Tender, Toko Daring, E-Katalog 6.0')).toEqual([
      'E-Katalog 6.0',
      'Tender',
      'Tokodaring',
    ]);
  });

  it('builds INAPROC live table params with cursor pagination and snapped limit', () => {
    const { year, params } = buildInaprocRealisasiParams(
      {
        year: 2026,
        jenis_instansi: '4',
        institution: 'd142',
        sumber_transaksi: 'E-Katalog Versi 6.0,Tender',
        is_tahun_jamak: 'Tidak',
        q: 'laptop',
        sort_by: 'total_nilai',
        sort_dir: 'desc',
        limit: 50,
        page: 2,
        cursor: 'abc123',
      },
      { includePagination: true },
    );
    expect(year).toBe(2026);
    expect(params.get('tahun')).toBe('2026');
    expect(params.get('jenis')).toBe('4');
    expect(params.get('instansi')).toBe('D142');
    expect(params.get('sumber')).toBe('E-Katalog 6.0,Tender');
    expect(params.get('is_tahun_jamak')).toBe('No');
    expect(params.get('search_paket')).toBe('laptop');
    expect(params.get('limit')).toBe('50');
    expect(params.get('page')).toBe('2');
    expect(params.get('cursor')).toBe('abc123');
  });
});
