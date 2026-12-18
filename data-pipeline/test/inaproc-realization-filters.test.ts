import { describe, expect, it } from 'vitest';
import {
  parseInstitutionCodes,
  parseJenisInstansiKinds,
  parseTahunJamakFilter,
  resolveRealisasiSort,
  splitFilterList,
} from '../src/pipelines/inaproc/realization-filters.ts';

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
});
