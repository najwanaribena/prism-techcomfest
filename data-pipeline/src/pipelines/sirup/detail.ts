// On-demand SiRUP package detail with a database cache.
//
// API requests must not hang on SiRUP: a live fetch gets at most LIVE_BUDGET_MS. If it is slower,
// the caller gets the cached (possibly stale) copy or nothing, and the fetch keeps running in the
// background so the next request finds it cached. Fetches are de-duplicated per kode RUP and the
// number in flight is capped, so our API can never be used to hammer SiRUP.
import type { Sql } from '../../db/client.ts';
import { SirupClient } from './client.ts';
import { DETAIL_PARSER_VERSION, parseDetailHtml } from './parse.ts';

const TTL_MS = 24 * 3600_000;
const NOT_FOUND_TTL_MS = 3600_000;
const LIVE_BUDGET_MS = 3000;
const MAX_IN_FLIGHT = 4;

const client = new SirupClient();
const inFlight = new Map<string, Promise<void>>();

export type DetailStatus = 'fresh' | 'cached' | 'stale' | 'not_found' | 'unavailable';

export interface DetailResult {
  status: DetailStatus;
  row: Record<string, any> | null;
}

async function readCache(sql: Sql, kode: string) {
  const [row] = await sql`select * from sirup_package_details where kode_rup = ${kode}`;
  return row ?? null;
}

async function fetchAndStore(sql: Sql, kode: string): Promise<void> {
  const { html, sha256, url } = await client.fetchDetailHtml(kode, 10_000);
  const d = parseDetailHtml(html);
  const j = (v: unknown) => (v === null || v === undefined ? null : sql.json(v as never));
  const row =
    d.status === 'ok'
      ? {
          kode_rup: kode, status: 'ok', source_url: url, html_sha256: sha256, parser_version: DETAIL_PARSER_VERSION,
          nama_paket: d.nama_paket, kldi_name: d.kldi_name, satker_name: d.satker_name, tahun_anggaran: d.tahun_anggaran,
          lokasi: j(d.lokasi), volume: d.volume, uraian: d.uraian, spesifikasi: d.spesifikasi, is_pdn: d.is_pdn, is_umk: d.is_umk,
          pra_dipa: d.pra_dipa, sumber_dana: j(d.sumber_dana), jenis_pengadaan: j(d.jenis_pengadaan), total_pagu: d.total_pagu,
          metode_pemilihan: d.metode_pemilihan, pemanfaatan: j(d.pemanfaatan), jadwal_kontrak: j(d.jadwal_kontrak),
          jadwal_pemilihan: j(d.jadwal_pemilihan), tanggal_umumkan: d.tanggal_umumkan,
        }
      : { kode_rup: kode, status: 'not_found', source_url: url, html_sha256: sha256, parser_version: DETAIL_PARSER_VERSION };
  const cols = Object.keys(row);
  await sql`
    insert into sirup_package_details ${sql(row as never, ...(cols as never[]))}
    on conflict (kode_rup) do update set ${sql({ ...row, fetched_at: new Date() } as never, ...([...cols, 'fetched_at'] as never[]))}`;
}

function startFetch(sql: Sql, kode: string): Promise<void> | null {
  const existing = inFlight.get(kode);
  if (existing) return existing;
  if (inFlight.size >= MAX_IN_FLIGHT) return null;
  const p = fetchAndStore(sql, kode)
    .catch((err) => console.warn(`sirup detail ${kode}: ${err instanceof Error ? err.message : err}`))
    .finally(() => inFlight.delete(kode));
  inFlight.set(kode, p);
  return p;
}

export async function getPackageDetail(sql: Sql, kode: string): Promise<DetailResult> {
  const cached = await readCache(sql, kode);
  if (cached) {
    const age = Date.now() - new Date(cached.fetched_at).getTime();
    const ttl = cached.status === 'not_found' ? NOT_FOUND_TTL_MS : TTL_MS;
    if (age < ttl && cached.parser_version === DETAIL_PARSER_VERSION) {
      return { status: cached.status === 'not_found' ? 'not_found' : 'cached', row: cached };
    }
  }
  const p = startFetch(sql, kode);
  if (p) {
    const done = await Promise.race([p.then(() => true), new Promise<false>((r) => setTimeout(() => r(false), LIVE_BUDGET_MS))]);
    if (done) {
      const fresh = await readCache(sql, kode);
      if (fresh && fresh !== cached && (!cached || new Date(fresh.fetched_at) > new Date(cached.fetched_at))) {
        return { status: fresh.status === 'not_found' ? 'not_found' : 'fresh', row: fresh };
      }
    }
  }
  if (cached) return { status: cached.status === 'not_found' ? 'not_found' : 'stale', row: cached };
  return { status: 'unavailable', row: null };
}
