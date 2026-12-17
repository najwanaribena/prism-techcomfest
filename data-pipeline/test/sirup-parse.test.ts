import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mapSearchRow, parseDetailHtml, parseMonthLabel, splitLokasi } from '../src/pipelines/sirup/parse.ts';

// Real page captured 2026-12-17 from sirup.inaproc.id (kode RUP 43480353).
const html = readFileSync(join(import.meta.dirname, 'fixtures/sirup-detail-43480353.html'), 'utf8');

describe('parseDetailHtml', () => {
  it('parses the audited package page', () => {
    const d = parseDetailHtml(html);
    expect(d.status).toBe('ok');
    if (d.status !== 'ok') return;
    expect(d).toMatchObject({
      kode_rup: '43480353',
      nama_paket: 'Penyusunan Matek dan Ranperkada RDTR Kab. Kotawaringin Timur',
      kldi_name: 'Kementerian Agraria dan Tata Ruang/BPN',
      satker_name: 'Direktorat Jenderal Tata Ruang',
      tahun_anggaran: 2023,
      lokasi: [{ provinsi: 'DKI Jakarta', kabupaten_kota: 'Jakarta Selatan (Kota)', detail: 'Jl. Raden Patah 1 Nomor 1 Kebayoran Baru Jakarta Selatan' }],
      volume: '1',
      is_pdn: true,
      is_umk: true,
      pra_dipa: false,
      sumber_dana: [
        { sumber_dana: 'APBN - RUPIAH MURNI (A)', tahun_anggaran: '2023', klpd: 'Kementerian Agraria dan Tata Ruang/BPN', mak: 'IC.6668.ABT.003.061.0A.522131', pagu: '1468459000' },
      ],
      jenis_pengadaan: [{ jenis: 'Jasa Konsultansi', pagu: '1468459000' }],
      total_pagu: '1468459000',
      metode_pemilihan: 'Seleksi',
      pemanfaatan: { mulai: 'Desember 2023', akhir: 'Desember 2023' },
      jadwal_kontrak: { mulai: 'Juli 2023', akhir: 'Desember 2023' },
      jadwal_pemilihan: { mulai: 'Mei 2023', akhir: 'Juni 2023' },
      tanggal_umumkan: '02 Mei 2023 08:17',
    });
    expect(d.spesifikasi).toContain('Peta digital Rencana Detail Tata Ruang');
    expect(d.spesifikasi).toContain('\n'); // line breaks kept
  });

  it('treats the empty 200 response for unknown codes as not_found', () => {
    expect(parseDetailHtml('')).toEqual({ status: 'not_found' });
  });
});

describe('search row helpers', () => {
  it('parses month labels and locations', () => {
    expect(parseMonthLabel('May 2023')).toBe('2023-05-01');
    expect(parseMonthLabel('Mei 2023')).toBeNull();
    expect(splitLokasi('Jawa Tengah, Tegal (Kab.)')).toEqual({ provinsi: 'Jawa Tengah', kabkota: 'Tegal (Kab.)' });
    expect(splitLokasi('A, B, C')).toEqual({ provinsi: null, kabkota: null });
  });

  it('maps the audited search row', () => {
    expect(
      mapSearchRow(
        {
          id: 43480353, paket: 'Penyusunan Matek', pagu: 1468459000, idKldi: 'K38', kldi: 'Kementerian Agraria dan Tata Ruang/BPN',
          idSatker: 92914, satuanKerja: 'Direktorat Jenderal Tata Ruang', lokasi: 'DKI Jakarta, Jakarta Selatan (Kota)',
          jenisPengadaan: 'Jasa Konsultansi', metode: 'Seleksi', sumberDana: 'APBN', pemilihan: 'May 2023', isPDN: true, isUMK: true,
        },
        2023,
      ),
    ).toMatchObject({
      kode_rup: '43480353', pagu: '1468459000', kldi_id: 'K38', satker_id: '92914',
      lokasi_provinsi: 'DKI Jakarta', lokasi_kabkota: 'Jakarta Selatan (Kota)', pemilihan_month: '2023-05-01',
    });
  });
});
