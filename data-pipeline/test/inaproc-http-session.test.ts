import { describe, expect, it } from 'vitest';
import {
  DashboardSession,
  dashboardTableApiUrl,
  inaprocSignedHeaders,
} from '../src/pipelines/inaproc/dashboard-session.ts';

describe('INAPROC dashboard signing', () => {
  it('builds x-request-time and reversed base64 x-secret', () => {
    const headers = inaprocSignedHeaders(1797583947187);
    expect(headers['x-request-time']).toBe('1797583947187');
    expect(headers['x-secret']).toBe('NzgxNzQ5Mzg1Nzk3MQ==');
    expect(headers.accept).toBe('application/json');
  });

  it('builds table API URLs with page and cursor', () => {
    const p1 = new URL(dashboardTableApiUrl({ year: 2025, institutionCode: 'D5', limit: 100 }));
    expect(p1.origin + p1.pathname).toBe('https://data.inaproc.id/dashboard-api/realisasi/table');
    expect(p1.searchParams.get('tahun')).toBe('2025');
    expect(p1.searchParams.get('instansi')).toBe('D5');
    expect(p1.searchParams.get('limit')).toBe('100');
    expect(p1.searchParams.has('page')).toBe(false);

    const p2 = new URL(
      dashboardTableApiUrl({ year: 2025, institutionCode: 'D5', limit: 100, page: 2, cursor: 'abc==' }),
    );
    expect(p2.searchParams.get('page')).toBe('2');
    expect(p2.searchParams.get('cursor')).toBe('abc==');
  });
});

describe('DashboardSession with fetch (no browser)', () => {
  const tableBody = {
    filters: { tahun: 2025, instansi: ['D5'], jenis: [] },
    tableState: { page: 1, limit: 100 },
    tableRows: [{ kode_paket: '123', nama_paket: 'Test' }],
    tableTotalRows: 1,
    tablePagination: { hasMore: false, nextCursor: '', limit: 100 },
  };

  it('fetches a table page directly with signed headers', async () => {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
      return new Response(JSON.stringify(tableBody), { status: 200 });
    }) as typeof fetch;

    const session = await DashboardSession.start({ delayMs: 0, fetchImpl: fakeFetch });
    const result = await session.openListPage({ year: 2025, institutionCode: 'D5' });
    expect(result.table.totalRows).toBe(1);
    expect(result.table.rows[0]?.kode_paket).toBe('123');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toContain('/dashboard-api/realisasi/table?');
    expect(calls[0]!.url).toContain('tahun=2025');
    expect(calls[0]!.url).toContain('instansi=D5');
    expect(calls[0]!.headers['x-request-time']).toMatch(/^\d+$/);
    expect(calls[0]!.headers['x-secret']).toBe(
      Buffer.from(calls[0]!.headers['x-request-time']!.split('').reverse().join('')).toString('base64'),
    );
    await session.close();
  });

  it('fetches ekatalog detail and tender detail + jadwal via direct endpoints', async () => {
    const calls: string[] = [];
    const fakeFetch = (async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('/detail/ekatalog')) {
        return new Response(JSON.stringify({ detail: { kode_paket: 'EK1', barang: [] } }), { status: 200 });
      }
      if (url.includes('/detail/jadwal')) {
        return new Response(JSON.stringify({ jadwal: [{ tahap: 'Mulai' }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ detail: { kode_paket: 'TN1', kode_tender: 'TENDER-9' } }), { status: 200 });
    }) as typeof fetch;

    const session = await DashboardSession.start({ delayMs: 0, fetchImpl: fakeFetch });
    const ekat = await session.captureDetailByUrl('EK1', 'ekatalog', 2025);
    expect(ekat.detail).toMatchObject({ kode_paket: 'EK1' });
    expect(ekat.jadwal).toBeNull();
    expect(calls[0]).toContain('/dashboard-api/realisasi/detail/ekatalog?kode=EK1');

    const tender = await session.captureDetailByUrl('TN1', 'tender', 2025);
    expect(tender.detail).toMatchObject({ kode_tender: 'TENDER-9' });
    expect(tender.jadwal).toEqual([{ tahap: 'Mulai' }]);
    expect(calls[1]).toContain('/dashboard-api/realisasi/detail?kode=TN1');
    expect(calls[2]).toContain('/dashboard-api/realisasi/detail/jadwal?kode_tender=TENDER-9');
    await session.close();
  });

  it('retries transient 5xx/network errors and treats 403 or HTML challenge as fatal', async () => {
    let calls = 0;
    const flakyFetch = (async () => {
      calls++;
      if (calls === 1) return new Response('oops', { status: 503 });
      return new Response(JSON.stringify(tableBody), { status: 200 });
    }) as typeof fetch;
    const retrySession = await DashboardSession.start({ delayMs: 0, retries: 1, fetchImpl: flakyFetch });
    const ok = await retrySession.openListPage({ year: 2025, institutionCode: 'D5' });
    expect(ok.table.totalRows).toBe(1);
    expect(calls).toBe(2);
    await retrySession.close();

    let forbiddenCalls = 0;
    const forbiddenFetch = (async () => {
      forbiddenCalls++;
      return new Response('{"error":"Forbidden."}', { status: 403 });
    }) as typeof fetch;
    const forbiddenSession = await DashboardSession.start({ delayMs: 0, retries: 2, fetchImpl: forbiddenFetch });
    await expect(forbiddenSession.openListPage({ year: 2025, institutionCode: 'D5' })).rejects.toMatchObject({
      status: 403,
    });
    expect(forbiddenCalls).toBe(1);
    await forbiddenSession.close();

    const htmlFetch = (async () =>
      new Response('<!DOCTYPE html><html><title>Just a moment</title></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })) as typeof fetch;
    const htmlSession = await DashboardSession.start({ delayMs: 0, fetchImpl: htmlFetch });
    await expect(htmlSession.openListPage({ year: 2025, institutionCode: 'D5' })).rejects.toThrow(/Cloudflare/i);
    await htmlSession.close();
  });

  it('fetches the K/L/PD filter list directly', async () => {
    const fakeFetch = (async () =>
      new Response(
        JSON.stringify({
          items: [
            { kode: 'D5', nama: 'KAB. ACEH BARAT' },
            { kode: 'bad code', nama: 'ignored' },
          ],
        }),
        { status: 200 },
      )) as typeof fetch;
    const session = await DashboardSession.start({ delayMs: 0, fetchImpl: fakeFetch });
    expect(await session.fetchKlpdList(2025, '4')).toEqual([{ code: 'D5', name: 'KAB. ACEH BARAT' }]);
    await session.close();
  });
});
