import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MANUAL_ALIASES_FILE, isApproved, parseManualAliases } from '../src/pipelines/lkpp/manual-aliases-file.ts';

describe('lkpp-manual-aliases.csv', () => {
  const rows = parseManualAliases(readFileSync(MANUAL_ALIASES_FILE, 'utf8'));

  it('parses, with valid codes and evidence on every row', () => {
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.institution_code).toMatch(/^[A-Z]{1,3}\d{1,5}$/);
      expect(r.evidence).not.toBe('');
      expect(['', 'ya', 'tidak']).toContain(r.approved.toLowerCase());
    }
  });

  it('has each source name at most once', () => {
    const names = rows.map((r) => r.alias.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });

  it('only applies rows marked ya', () => {
    expect(isApproved({ ...rows[0]!, approved: 'Ya' })).toBe(true);
    expect(isApproved({ ...rows[0]!, approved: '' })).toBe(false);
    expect(isApproved({ ...rows[0]!, approved: 'tidak' })).toBe(false);
  });
});
