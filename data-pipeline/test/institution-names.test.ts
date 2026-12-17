import { describe, expect, it } from 'vitest';
import { codePrefix, kindFromOfficial, matchInstitution, normalizeName, pemdaKey } from '../src/lib/institution-names.ts';

const official = new Map(
  [
    ['D1', 'Pemerintah Daerah Provinsi Aceh'],
    ['D142', 'Pemerintah Daerah Kabupaten Tegal'],
    ['D101', 'Pemerintah Daerah Kota Bogor'],
    ['D200', 'Pemerintah Daerah Kabupaten Kotawaringin Barat'],
    ['K38', 'Kementerian Agraria dan Tata Ruang/BPN'],
  ].map(([code, name]) => [normalizeName(name!), code!]),
);

describe('normalizeName', () => {
  it('lower-cases and collapses whitespace only', () => {
    expect(normalizeName('  Kementerian   Agraria\tdan Tata Ruang/BPN ')).toBe('kementerian agraria dan tata ruang/bpn');
  });
});

describe('kindFromOfficial', () => {
  it('reads pemda kind from the official name, not the code', () => {
    expect(kindFromOfficial('D1', 'Pemerintah Daerah Provinsi Aceh')).toBe('provinsi');
    expect(kindFromOfficial('N1', 'Pemerintah Daerah Kabupaten Dompu')).toBe('kabupaten');
    expect(kindFromOfficial('D101', 'Pemerintah Daerah Kota Bogor')).toBe('kota');
  });
  it('falls back to the code prefix', () => {
    expect(kindFromOfficial('K38', 'Kementerian Agraria dan Tata Ruang/BPN')).toBe('kementerian');
    expect(kindFromOfficial('L40', 'Mahkamah Agung')).toBe('lembaga');
    expect(kindFromOfficial('I105', 'Institut Teknologi Sepuluh Nopember')).toBe('lainnya');
  });
  it('extracts multi-letter prefixes', () => {
    expect(codePrefix('PT6')).toBe('PT');
    expect(codePrefix('D142')).toBe('D');
  });
});

describe('pemdaKey', () => {
  it('rewrites common spellings to the official form', () => {
    expect(pemdaKey('Kabupaten Tegal')).toBe('pemerintah daerah kabupaten tegal');
    expect(pemdaKey('KAB. TEGAL')).toBe('pemerintah daerah kabupaten tegal');
    expect(pemdaKey('Kota Bogor')).toBe('pemerintah daerah kota bogor');
    expect(pemdaKey('PROVINSI ACEH')).toBe('pemerintah daerah provinsi aceh');
  });
  it('uses the kind hint for bare names', () => {
    expect(pemdaKey('Aceh', 'PROVINSI')).toBe('pemerintah daerah provinsi aceh');
    expect(pemdaKey('Aceh')).toBeNull();
  });
  it('does not mistake "Kotawaringin" for a city', () => {
    expect(pemdaKey('Kabupaten Kotawaringin Barat')).toBe('pemerintah daerah kabupaten kotawaringin barat');
    expect(pemdaKey('Kotawaringin Barat')).toBeNull();
  });
});

describe('matchInstitution', () => {
  it('prefers an exact match', () => {
    expect(matchInstitution('Kementerian Agraria dan Tata Ruang/BPN', 'KEMENTERIAN', official)).toEqual({
      code: 'K38',
      method: 'exact',
      key: 'kementerian agraria dan tata ruang/bpn',
    });
  });
  it('matches local governments through the rule', () => {
    expect(matchInstitution('Kabupaten Tegal', 'KABUPATEN', official).code).toBe('D142');
    expect(matchInstitution('Aceh', 'PROVINSI', official)).toMatchObject({ code: 'D1', method: 'rule' });
  });
  it('leaves unknown names unmatched instead of guessing', () => {
    expect(matchInstitution('Badan Gizi Nasional', 'LEMBAGA', official)).toMatchObject({ code: null, method: 'unmatched' });
    expect(matchInstitution('Kabupaten Tegall', 'KABUPATEN', official).code).toBeNull();
  });
});
