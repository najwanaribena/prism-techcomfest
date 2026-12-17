// Minimal client for sirup.inaproc.id. The search endpoint is the undocumented AJAX endpoint behind
// the public "Cari Paket" page (needs that page's session cookie); keep request volume low.
import { createHash } from 'node:crypto';
import { politeFetch } from '../../lib/http.ts';
import type { SirupSearchRow } from './parse.ts';

export const SIRUP_BASE = 'https://sirup.inaproc.id/sirup';
// Column order of the search table; column 11 = id (kode RUP), used to sort newest first.
const COLUMNS = ['', 'paket', 'pagu', 'jenisPengadaan', 'isPDN', 'isUMK', 'metode', 'pemilihan', 'kldi', 'satuanKerja', 'lokasi', 'id'];

export const detailUrl = (kodeRup: string) => `${SIRUP_BASE}/rup/detailPaketPenyedia2020?idPaket=${encodeURIComponent(kodeRup)}`;

export class SirupClient {
  private cookie: string | null = null;

  private async session(): Promise<string> {
    if (this.cookie) return this.cookie;
    const res = await politeFetch(`${SIRUP_BASE}/caripaketctr/index`);
    await res.arrayBuffer();
    this.cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    return this.cookie;
  }

  /** One page of packages for a budget year, ordered by kode RUP descending (newest first). */
  async searchNewest(tahunAnggaran: number, start: number, length: number, keyword = '') {
    const p = new URLSearchParams({
      tahunAnggaran: String(tahunAnggaran),
      jenisPengadaan: '', metodePengadaan: '', minPagu: '', maxPagu: '', bulan: '', lokasi: '', kldi: '', pdn: '', ukm: '',
      draw: '1', start: String(start), length: String(length),
      'search[value]': keyword, 'search[regex]': 'false',
      'order[0][column]': '11', 'order[0][dir]': 'desc',
    });
    COLUMNS.forEach((c, i) => {
      p.set(`columns[${i}][data]`, c);
      p.set(`columns[${i}][searchable]`, 'true');
      p.set(`columns[${i}][orderable]`, 'true');
    });
    const res = await politeFetch(`${SIRUP_BASE}/caripaketctr/search?${p}`, {
      headers: { 'X-Requested-With': 'XMLHttpRequest', Cookie: await this.session() },
      timeoutMs: 120_000,
    });
    const body = (await res.json()) as { recordsTotal: number; data: SirupSearchRow[] | null };
    return { total: body.recordsTotal, rows: body.data ?? [] };
  }

  /** Raw package page HTML (empty string for unknown codes) plus its sha256. */
  async fetchDetailHtml(kodeRup: string, timeoutMs = 8000) {
    const res = await politeFetch(detailUrl(kodeRup), { timeoutMs });
    const html = await res.text();
    return { html, sha256: createHash('sha256').update(html).digest('hex'), url: detailUrl(kodeRup) };
  }
}
