import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DETAIL_LIMIT,
  amountOrNull,
  detailKindForSource,
  detailRequestKind,
  detailRequestMatches,
  jadwalRequestMatches,
  normalizeEkatalogDetail,
  parseDetailHarvestArgs,
  parseHarvestArgs,
  parseLokasi,
  parseTableResponse,
  realisasiDetailUrl,
  realisasiListUrl,
  tableRequestMatches,
  textOrNull,
} from '../src/pipelines/inaproc/dashboard-parse.ts';
import {
  parseRealisasiHarvestJsonl,
  serializeRealisasiHarvest,
  type HarvestMeta,
} from '../src/pipelines/inaproc/realisasi-parse.ts';

// Rows shaped like data.inaproc.id's /dashboard-api/realisasi/table JSON (Kab. Tegal 2025 sample):
// a two-line E-Katalog 5.0 order, an E-Katalog 6.0 order, and a row with null/"-" fields.
const TABLE_ROWS: Record<string, unknown>[] = [
  {
    nama_instansi: 'KAB. TEGAL',
    nama_satuan_kerja: 'RSUD DR. SOESELO - 1.02.0.00.0.00.02.0000',
    kode_paket: '12058691',
    kode_rup: '54812199',
    tahun_anggaran: 2025,
    sumber_transaksi: 'E-Katalog Versi 5.0',
    sumber_dana: 'BLUD',
    nama_penyedia: 'PT BREGAS',
    metode_pengadaan: 'E-Purchasing',
    jenis_pengadaan: 'Pengadaan Barang',
    nama_paket: 'Folleycatheter 3way no 24',
    status_paket: 'MELAKUKAN PENGIRIMAN DAN PENERIMAAN',
    tahapan_pengadaan: 'Kontrak',
    is_tahun_jamak: 'No',
    informasi_tahun_jamak: null,
    nilai_pagu: 0,
    total_nilai: 1609500,
    nilai_pdn: 1609500,
    nilai_umk: 0,
  },
  {
    nama_instansi: 'KAB. TEGAL',
    nama_satuan_kerja: 'RSUD DR. SOESELO - 1.02.0.00.0.00.02.0000',
    kode_paket: '12058691',
    kode_rup: '54812199',
    tahun_anggaran: 2025,
    sumber_transaksi: 'E-Katalog Versi 5.0',
    sumber_dana: 'BLUD',
    nama_penyedia: 'PT BREGAS',
    metode_pengadaan: 'E-Purchasing',
    jenis_pengadaan: 'Pengadaan Barang',
    nama_paket: 'Korset Lumbal XXL',
    status_paket: 'MELAKUKAN PENGIRIMAN DAN PENERIMAAN',
    tahapan_pengadaan: 'Kontrak',
    is_tahun_jamak: 'No',
    informasi_tahun_jamak: null,
    nilai_pagu: 0,
    total_nilai: 1831500,
    nilai_pdn: 1831500,
    nilai_umk: 0,
  },
  {
    nama_instansi: 'KAB. TEGAL',
    nama_satuan_kerja: 'DINAS KESEHATAN - ',
    kode_paket: '01K82E71DBQ7QTNMK939CDH1Q3',
    kode_rup: '60786632',
    tahun_anggaran: 2025,
    sumber_transaksi: 'E-Katalog Versi 6.0',
    sumber_dana: 'APBD',
    nama_penyedia: 'NOVAPHARIN',
    metode_pengadaan: 'E-Purchasing',
    jenis_pengadaan: 'Barang',
    nama_paket: 'Belanja Obat, Lainnya',
    status_paket: 'COMPLETED',
    tahapan_pengadaan: 'Serah Terima',
    is_tahun_jamak: 'No',
    informasi_tahun_jamak: null,
    nilai_pagu: 433865958,
    total_nilai: 6250410,
    nilai_pdn: 6250410,
    nilai_umk: 0,
  },
  {
    nama_instansi: 'KAB. TEGAL',
    nama_satuan_kerja: 'KECAMATAN ADIWERNA - 7.01.0.00.0.00.04.0000',
    kode_paket: '10917872000',
    kode_rup: '60334354;60334355',
    tahun_anggaran: 2025,
    sumber_transaksi: 'Pencatatan Non Tender',
    sumber_dana: 'APBD;APBDP',
    nama_penyedia: '-',
    metode_pengadaan: 'Pengadaan Langsung',
    jenis_pengadaan: null,
    nama_paket: 'Belanja Bahan Bangunan',
    status_paket: 'KONTRAK SELESAI',
    tahapan_pengadaan: 'Serah Terima',
    is_tahun_jamak: 'No',
    informasi_tahun_jamak: null,
    nilai_pagu: null,
    total_nilai: 10455400,
    nilai_pdn: null,
    nilai_umk: null,
  },
];

const META: HarvestMeta = {
  institution_code: 'D142',
  year: 2025,
  source_url: 'https://data.inaproc.id/realisasi?tahun=2025&instansi=D142&limit=100',
  captured_at: '2026-12-18T05:00:00.000Z',
  table_total_rows: TABLE_ROWS.length,
  pages: 1,
};

describe('dashboard harvest artifact (JSONL)', () => {
  const artifact = serializeRealisasiHarvest(META, TABLE_ROWS);
  const parsed = parseRealisasiHarvestJsonl(artifact);

  it('round-trips rows into normalised lines with the same shape as the CSV parser', () => {
    expect(parsed.meta).toEqual(META);
    expect(parsed.rows).toBe(4);
    expect(parsed.lines).toHaveLength(4);
    expect(parsed.lines[2]).toMatchObject({
      institution_name: 'KAB. TEGAL',
      satker_name: 'DINAS KESEHATAN',
      satker_code: null,
      kode_paket: '01K82E71DBQ7QTNMK939CDH1Q3',
      kode_rups: ['60786632'],
      nama: 'Belanja Obat, Lainnya',
      nilai_pagu: '433865958',
      total_nilai: '6250410',
      source_row: 3,
    });
    expect(parsed.lines[3]).toMatchObject({
      supplier_name: null,
      jenis_pengadaan: null,
      kode_rups: ['60334354', '60334355'],
      nilai_pagu: null,
      total_nilai: '10455400',
      nilai_pdn: null,
    });
    expect(parsed.lines[0]!.is_tahun_jamak).toBe(false);
  });

  it('numbers multi-line orders and groups (institution, year, source) scopes', () => {
    expect(parsed.lines.map((l) => [l.line_no, l.lines_in_order])).toEqual([
      [1, 2],
      [2, 2],
      [1, 1],
      [1, 1],
    ]);
    expect(parsed.scopes.map((s) => [s.institution_name, s.sumber_transaksi, s.rows, s.total_nilai])).toEqual([
      ['KAB. TEGAL', 'E-Katalog Versi 5.0', 2, 3441000],
      ['KAB. TEGAL', 'E-Katalog Versi 6.0', 1, 6250410],
      ['KAB. TEGAL', 'Pencatatan Non Tender', 1, 10455400],
    ]);
  });

  it('keeps the raw row in the artifact', () => {
    const text = artifact.toString('utf8');
    expect(text.split('\n')[1]).toContain('"kode_paket":"12058691"');
    expect(JSON.parse(text.split('\n')[0]!)._type).toBe('meta');
  });

  it('rejects incomplete or malformed artifacts', () => {
    const lines = artifact.toString('utf8').trim().split('\n');
    expect(() => parseRealisasiHarvestJsonl(lines.slice(0, -1).join('\n'))).toThrow(/meta says 4/);
    expect(() => parseRealisasiHarvestJsonl('{"_type":"meta","institution_code":"D142"}')).toThrow(/missing required fields/);
    expect(() => parseRealisasiHarvestJsonl('not json')).toThrow(/not valid JSON/);
    const badRow = JSON.stringify({ _type: 'row', row: { ...TABLE_ROWS[2], nama_instansi: null } });
    expect(() =>
      parseRealisasiHarvestJsonl([lines[0], badRow].join('\n')),
    ).toThrow(/row 1: missing nama_instansi/);
    const badAmount = JSON.stringify({ _type: 'row', row: { ...TABLE_ROWS[2], nilai_pagu: 'Rp 1' } });
    expect(() => parseRealisasiHarvestJsonl([lines[0], badAmount].join('\n'))).toThrow(/unexpected amount/);
    expect(() => parseRealisasiHarvestJsonl('')).toThrow(/empty harvest artifact/);
  });

  it('converts JSON booleans and large plain amounts', () => {
    const row = { ...TABLE_ROWS[2], is_tahun_jamak: true, nilai_pagu: 433865958 };
    const out = parseRealisasiHarvestJsonl(
      serializeRealisasiHarvest({ ...META, table_total_rows: 1 }, [row]),
    );
    expect(out.lines[0]!.is_tahun_jamak).toBe(true);
    expect(out.lines[0]!.nilai_pagu).toBe('433865958');
  });
});

describe('table response validation', () => {
  const valid = {
    filters: { tahun: 2025, instansi: ['D5'] },
    tableState: { page: 1, limit: 100, sortBy: '', sortDir: 'desc' },
    tableRows: [{ kode_paket: '1' }],
    tableTotalRows: 1,
    tablePagination: { nextCursor: 'WzkxXQ==', hasMore: true, limit: 100 },
  };

  it('parses a valid response', () => {
    expect(parseTableResponse(JSON.stringify(valid))).toMatchObject({
      rows: [{ kode_paket: '1' }],
      totalRows: 1,
      page: 1,
      limit: 100,
      hasMore: true,
      nextCursor: 'WzkxXQ==',
    });
  });

  it('handles the last page with no next cursor', () => {
    const body = { ...valid, tablePagination: { hasMore: false, limit: 100 } };
    expect(parseTableResponse(JSON.stringify(body))).toMatchObject({ hasMore: false, nextCursor: null });
  });

  it('rejects malformed responses', () => {
    expect(() => parseTableResponse('no json')).toThrow(/not JSON/);
    expect(() => parseTableResponse('{}')).toThrow(/no tableRows array/);
    expect(() => parseTableResponse(JSON.stringify({ ...valid, tableTotalRows: 'x' }))).toThrow(/invalid tableTotalRows/);
    expect(() => parseTableResponse(JSON.stringify({ ...valid, tablePagination: { hasMore: true } }))).toThrow(/no nextCursor/);
    expect(() => parseTableResponse(JSON.stringify({ ...valid, tableRows: ['x'] }))).toThrow(/row is not an object/);
  });
});

describe('dashboard URL builders and matchers', () => {
  it('builds list and detail page URLs', () => {
    const list = new URL(realisasiListUrl({ year: 2025, institutionCode: 'D142', limit: 100 }));
    expect(list.origin).toBe('https://data.inaproc.id');
    expect(list.pathname).toBe('/realisasi');
    expect(list.searchParams.get('tahun')).toBe('2025');
    expect(list.searchParams.get('instansi')).toBe('D142');
    expect(list.searchParams.get('limit')).toBe('100');
    expect(list.searchParams.has('page')).toBe(false);

    const page2 = new URL(realisasiListUrl({ year: 2025, institutionCode: 'D142', limit: 100, page: 2, cursor: 'WzkxXQ==' }));
    expect(page2.searchParams.get('page')).toBe('2');
    expect(page2.searchParams.get('cursor')).toBe('WzkxXQ==');
    expect(page2.searchParams.get('limit')).toBe('100');

    const detail = new URL(realisasiDetailUrl({ year: 2025, kode: 'ABC', detailSumber: 'E-Katalog 6.0' }));
    expect(detail.searchParams.get('kode')).toBe('ABC');
    expect(detail.searchParams.get('detail_sumber')).toBe('E-Katalog 6.0');
  });

  it('matches table requests by scope, page and cursor', () => {
    const base = 'https://data.inaproc.id/dashboard-api/realisasi/table';
    expect(tableRequestMatches(`${base}?tahun=2025&instansi=D5&limit=100`, { year: 2025, institutionCode: 'D5', page: 1 })).toBe(true);
    expect(tableRequestMatches(`${base}?tahun=2025&instansi=D5&limit=100`, { year: 2025, institutionCode: 'D142' })).toBe(false);
    expect(tableRequestMatches(`${base}?tahun=2026&instansi=D5`, { year: 2025, institutionCode: 'D5' })).toBe(false);
    expect(tableRequestMatches(`${base}?tahun=2025&instansi=D5&page=2&cursor=WzkxXQ%3D%3D`, { year: 2025, institutionCode: 'D5', page: 2, cursor: 'WzkxXQ==' })).toBe(true);
    expect(tableRequestMatches(`${base}?tahun=2025&instansi=D5&page=2&cursor=other`, { year: 2025, institutionCode: 'D5', page: 2, cursor: 'WzkxXQ==' })).toBe(false);
    expect(tableRequestMatches(`${base}?tahun=2025&instansi=D5&page=2`, { year: 2025, institutionCode: 'D5', page: 1 })).toBe(false);
    expect(tableRequestMatches('https://data.inaproc.id/dashboard-api/realisasi/summary?tahun=2025', { year: 2025 })).toBe(false);
  });

  it('classifies and matches detail requests', () => {
    const detail = 'https://data.inaproc.id/dashboard-api/realisasi/detail?kode=1001';
    const ekatalog = 'https://data.inaproc.id/dashboard-api/realisasi/detail/ekatalog?kode=01K99';
    const jadwal = 'https://data.inaproc.id/dashboard-api/realisasi/detail/jadwal?kode_tender=1001';
    expect(detailRequestKind(detail)).toBe('tender');
    expect(detailRequestKind(ekatalog)).toBe('ekatalog');
    expect(detailRequestKind(jadwal)).toBe('jadwal');
    expect(detailRequestMatches(detail, { kind: 'tender', kode: '1001' })).toBe(true);
    expect(detailRequestMatches(ekatalog, { kind: 'ekatalog', kode: '01K99' })).toBe(true);
    expect(detailRequestMatches(detail, { kind: 'ekatalog', kode: '1001' })).toBe(false);
    expect(jadwalRequestMatches(jadwal, { kodeTender: '1001' })).toBe(true);
    expect(jadwalRequestMatches(jadwal, { kodeTender: '1002' })).toBe(false);
  });

  it('maps source labels to detail kinds only for verified sources', () => {
    expect(detailKindForSource('E-Katalog Versi 6.0')).toBe('ekatalog');
    expect(detailKindForSource('Tender')).toBe('tender');
    expect(detailKindForSource('Tender v5')).toBe('tender');
    expect(detailKindForSource('E-Katalog Versi 5.0')).toBeNull();
    expect(detailKindForSource('Non Tender')).toBeNull();
  });
});

describe('harvest job arguments', () => {
  it('parses harvest args, including repeated and comma-separated institutions', () => {
    const opts = parseHarvestArgs([
      '--year=2025',
      '--institution=d5,D142',
      '--institution=K38',
      '--limit=10',
      '--refresh',
      '--delay-ms=0',
      '--max-pages=20',
      '--concurrency=20',
    ]);
    expect(opts).toEqual({
      year: 2025,
      institutions: ['D5', 'D142', 'K38'],
      all: false,
      limit: 10,
      refresh: true,
      delayMs: 0,
      maxPages: 20,
      concurrency: 20,
    });
  });

  it('defaults the year to the current Jakarta year and supports --all and --key value', () => {
    const opts = parseHarvestArgs(['--all']);
    expect(opts.all).toBe(true);
    expect(opts.institutions).toEqual([]);
    expect(opts.year).toBeGreaterThanOrEqual(2024);
    const spaced = parseHarvestArgs(['--year', '2025', '--institution', 'D5']);
    expect(spaced.year).toBe(2025);
    expect(spaced.institutions).toEqual(['D5']);
  });

  it('rejects invalid harvest args with readable errors', () => {
    expect(() => parseHarvestArgs([])).toThrow(/choose --all or --institution/);
    expect(() => parseHarvestArgs(['--all', '--institution=D5'])).toThrow(/use either --all or --institution/);
    expect(() => parseHarvestArgs(['--year=20'])).toThrow(/invalid year/);
    expect(() => parseHarvestArgs(['--institution=d5', '--limit=0'])).toThrow(/invalid limit/);
    expect(() => parseHarvestArgs(['--institution=not a code'])).toThrow(/invalid institution code/);
    expect(() => parseHarvestArgs(['--institution=D5', '--nope=1'])).toThrow(/unknown option/);
    expect(() => parseHarvestArgs(['--institution=D5', 'stray'])).toThrow(/unexpected argument/);
  });

  it('parses detail args and defaults', () => {
    expect(parseDetailHarvestArgs([])).toEqual({
      year: null,
      institutions: [],
      kodes: [],
      kinds: ['ekatalog', 'tender'],
      limit: DEFAULT_DETAIL_LIMIT,
      refresh: false,
      delayMs: null,
      concurrency: null,
    });
    expect(
      parseDetailHarvestArgs(['--year=2025', '--institution=D5', '--kind=ekatalog', '--limit=0', '--refresh']),
    ).toEqual({
      year: 2025,
      institutions: ['D5'],
      kodes: [],
      kinds: ['ekatalog'],
      limit: 0,
      refresh: true,
      delayMs: null,
      concurrency: null,
    });
    expect(parseDetailHarvestArgs(['--kind=tender']).kinds).toEqual(['tender']);
    expect(parseDetailHarvestArgs(['--kind=all']).kinds).toEqual(['ekatalog', 'tender']);
    expect(() => parseDetailHarvestArgs(['--kind=other'])).toThrow(/invalid kind/);
    expect(() => parseDetailHarvestArgs(['--kind'])).toThrow(/option --kind needs a value/);
    expect(parseDetailHarvestArgs(['--kode=01JYEH8M8Y1DT4XS7S3ZMGNKKM, 12058691', '--kode=12058691']).kodes).toEqual([
      '01JYEH8M8Y1DT4XS7S3ZMGNKKM',
      '12058691',
    ]);
    expect(() => parseDetailHarvestArgs(['--kode=bad kode'])).toThrow(/invalid kode_paket/);
  });
});

describe('detail normalisation helpers', () => {
  const detail = {
    pesanan: {
      order_id: '01K99F2KVQY66E2XY51WYG63S6',
      jenis_klpd: 'PROVINSI',
      nama_klpd: 'Provinsi Jawa Timur',
      nama_satker: 'RSUD HUSADA PRIMA',
      nama_paket: 'Belanja Obat-Obatan',
      jenis_pengadaan: 'Barang',
      metode_pengadaan: 'E-Purchasing',
      lokasi: '[{"city":"Surabaya (Kota)","province":"Jawa Timur","idProvinsi":15,"idKabupaten":14847}]',
      data_rup: [{ kode_rup: '54657463', tahun_anggaran: 2025, pagu_anggaran: 5000000000 }],
    },
    barang: [
      {
        order_id: '01K99F2KVQY66E2XY51WYG63S6',
        kode_produk: '1231c273-7dbb-433d-a0f0-2a32cafcc105',
        nama_produk: 'RESFAR - Acetylcysteine 200 mg/ml Infus',
        kode_kategori: '923d1f3e-3ee5-4587-b34d-f777a6a3c7dc',
        nama_kategori: 'Obat, Obat Bahan Alam, Vaksin dan PKMK',
        harga_asli: 189049,
        harga_satuan: 189049,
        kuantitas: 200,
        subtotal: 37809800,
        is_inovasi: false,
        tahun_anggaran: 2025,
      },
      {
        order_id: null,
        kode_produk: null,
        nama_produk: 'Item tanpa kode',
        kode_kategori: null,
        nama_kategori: null,
        harga_asli: null,
        harga_satuan: '-',
        kuantitas: null,
        subtotal: null,
        is_inovasi: null,
        tahun_anggaran: null,
      },
    ],
  };

  it('extracts E-Katalog item lines while keeping raw types intact', () => {
    const out = normalizeEkatalogDetail(detail);
    expect(out.items).toHaveLength(2);
    expect(out.items[0]).toEqual({
      line_no: 1,
      order_id: '01K99F2KVQY66E2XY51WYG63S6',
      kode_produk: '1231c273-7dbb-433d-a0f0-2a32cafcc105',
      nama_produk: 'RESFAR - Acetylcysteine 200 mg/ml Infus',
      kode_kategori: '923d1f3e-3ee5-4587-b34d-f777a6a3c7dc',
      nama_kategori: 'Obat, Obat Bahan Alam, Vaksin dan PKMK',
      harga_asli: '189049',
      harga_satuan: '189049',
      kuantitas: '200',
      subtotal: '37809800',
      is_inovasi: false,
      tahun_anggaran: 2025,
    });
    expect(out.items[1]).toMatchObject({
      line_no: 2,
      order_id: null,
      harga_asli: null,
      harga_satuan: null,
      kuantitas: null,
      subtotal: null,
      is_inovasi: null,
      tahun_anggaran: null,
    });
    expect(out.pesanan?.order_id).toBe('01K99F2KVQY66E2XY51WYG63S6');
  });

  it('rejects malformed E-Katalog details', () => {
    expect(() => normalizeEkatalogDetail(null)).toThrow(/not an object/);
    expect(() => normalizeEkatalogDetail({ barang: 'x' })).toThrow(/barang is not an array/);
    expect(() => normalizeEkatalogDetail({ barang: [1] })).toThrow(/barang\[0\] is not an object/);
    expect(() => normalizeEkatalogDetail({ barang: [{ harga_asli: 'x' }] })).toThrow(/unexpected amount/);
  });

  it('handles amount, text and lokasi edge cases', () => {
    expect(amountOrNull(undefined)).toBeNull();
    expect(amountOrNull('-')).toBeNull();
    expect(amountOrNull('12.50')).toBe('12.50');
    expect(amountOrNull(1e-7)).toBe('0.0000001');
    expect(textOrNull('  -  ')).toBeNull();
    expect(textOrNull(42)).toBe('42');
    expect(textOrNull(false)).toBe('false');
    expect(parseLokasi('[{"city":"Tegal"}]')).toEqual([{ city: 'Tegal' }]);
    expect(parseLokasi('not json')).toBeNull();
    expect(parseLokasi([{ a: 1 }, null, 'x'])).toEqual([{ a: 1 }]);
  });
});
