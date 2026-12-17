import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dateQuality, mapRelease } from '../src/pipelines/ocds/map.ts';

// 50 real releases from the ICW 2023 file (ODbL), see data/samples/README.md
const sample = readFileSync(join(import.meta.dirname, '../data/samples/ocds-icw-2023-sample50.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l));

describe('mapRelease on the ICW sample', () => {
  const mapped = sample.map((r) => mapRelease(r, '2023'));

  it('maps every release without throwing', () => {
    expect(mapped).toHaveLength(50);
  });

  it('maps the audited tender 10000065 exactly', () => {
    const m = mapped.find((x) => x.kind === 'tender' && x.tender.ocid === 'ocds-20h3g7-10000065');
    expect(m?.kind).toBe('tender');
    if (m?.kind !== 'tender') return;
    expect(m.tender).toMatchObject({
      tender_id: '10000065',
      buyer_id: 'K38',
      buyer_classification: 'KEMENTERIAN',
      buyer_unit_name: 'Direktorat Jenderal Tata Ruang',
      main_category: 'services',
      tender_min_value: '1468459000',
      kode_rup: '43480353',
      date_quality: 'ok',
      status_details: null, // " | " placeholder dropped
    });
    expect(m.awards).toEqual([
      expect.objectContaining({ award_id: '10000065-1', value_amount: '1401695000', currency: 'IDR' }),
    ]);
    expect(m.suppliers).toEqual([
      expect.objectContaining({ supplier_id: '298064-1', supplier_name: 'PT. ANDALAN REREKA CONSULTINDO' }),
    ]);
  });
});

describe('mapRelease planning records', () => {
  it('recognises RUP planning records by their ocid', () => {
    const m = mapRelease(
      {
        id: 'x',
        ocid: 'ocds-20h3g7-RUP-10000065-43480353',
        date: '2023-05-02T08:17:22Z',
        buyer: { id: 'K38', name: 'Kementerian Agraria dan Tata Ruang/BPN' },
        tender: { title: 'Penyusunan Matek', status: 'planning' },
        planning: {
          budget: {
            id: '1000006543480353',
            amount: { amount: 1468460000.0, currency: 'IDR' },
            description: 'APBN',
            budgetBreakdown: [{ id: '1', classifications: { Year: '2023' } }],
          },
        },
      },
      '2023',
    );
    expect(m).toEqual({
      kind: 'plan',
      plan: expect.objectContaining({
        kode_rup: '43480353',
        tender_id: '10000065',
        budget_amount: '1468460000',
        budget_source: 'APBN',
        budget_year: 2023,
      }),
    });
  });
});

describe('dateQuality', () => {
  const now = new Date('2026-12-17T00:00:00Z');
  it('flags typo dates instead of dropping them', () => {
    expect(dateQuality('2023-05-02T00:00:00.000Z', now)).toBe('ok');
    expect(dateQuality('1970-01-01T00:00:00.000Z', now)).toBe('implausible');
    expect(dateQuality('3020-01-01T00:00:00.000Z', now)).toBe('implausible');
    expect(dateQuality(null, now)).toBe('missing');
  });
});
