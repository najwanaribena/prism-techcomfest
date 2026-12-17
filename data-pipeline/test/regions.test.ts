import { describe, expect, it } from 'vitest';
import { provinceKey } from '../src/lib/province-key.ts';

describe('provinceKey', () => {
  it('joins LKPP provincial government names with SiRUP location labels', () => {
    const pairs: [string, string][] = [
      ['Pemerintah Daerah Provinsi D. I. Yogyakarta', 'DI Yogyakarta'],
      ['Pemerintah Daerah Provinsi Kepulauan Bangka Belitung', 'Kep. Bangka Belitung'],
      ['Provinsi Papua Barat Daya', 'Papua Barat Daya'],
      ['Pemerintah Daerah Provinsi Jawa Tengah', 'Jawa Tengah'],
    ];
    for (const [lkpp, sirup] of pairs) expect(provinceKey(lkpp)).toBe(provinceKey(sirup));
  });
  it('keeps different provinces apart', () => {
    expect(provinceKey('Papua Barat')).not.toBe(provinceKey('Papua Barat Daya'));
    expect(provinceKey('Kepulauan Riau')).not.toBe(provinceKey('Riau'));
  });
});
