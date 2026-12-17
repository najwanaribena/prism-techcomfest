// Hourly incremental collection of new SiRUP packages (paket penyedia), newest first.
//
// Kode RUP is one global increasing sequence (TA 2026 and TA 2027 interleave), except for a small
// block of ~965,xxx,xxx ids that always sorts on top (14 rows in TA 2026 on 2026-12-17). So the
// stop rule is not "id <= highest stored id" but: walk pages sorted by id desc and stop after the
// first page whose LAST (smallest) row is already stored; everything below it is older.
//
// First run for a year (nothing stored): take only BOOTSTRAP_PAGES newest pages. We never pull a
// whole year (~3.7M rows); coverage = "packages announced since collection started".
// Edits to packages that are already stored are not picked up here (the detail page is refreshed
// on demand instead).
import type { Sql } from '../../db/client.ts';
import { withIngestionRun } from '../../lib/ingestion.ts';
import { codePrefix, kindFromOfficial } from '../../lib/institution-names.ts';
import { SirupClient } from './client.ts';
import { mapSearchRow } from './parse.ts';

const PAGE_SIZE = 1000;
const BOOTSTRAP_PAGES = 5;
const MAX_PAGES = 30; // per year per run; ~30k packages/hour is far above the observed rate

/** Budget years to follow: the current one and the next (next-year plans appear from ~November). */
function defaultYears(now = new Date()): number[] {
  const y = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Jakarta', year: 'numeric' }).format(now));
  return [y, y + 1];
}

export async function importSirupPackages(sql: Sql, args: string[] = []) {
  const years = args.length ? args.map(Number) : defaultYears();
  if (years.some((y) => !Number.isInteger(y) || y < 2018 || y > 2100)) throw new Error(`Bad budget years: ${args.join(' ')}`);
  const client = new SirupClient();
  const results = [];
  for (const year of years) {
    results.push({ year, ...(await importYear(sql, client, year)) });
  }
  return results;
}

async function importYear(sql: Sql, client: SirupClient, year: number) {
  return withIngestionRun(sql, 'sirup', `packages:${year}`, { year }, async (run) => {
    const [{ stored }] = (await sql`
      select count(*)::int as stored from sirup_packages where tahun_anggaran = ${year}`) as unknown as [{ stored: number }];
    const bootstrap = stored === 0;
    const pageLimit = bootstrap ? BOOTSTRAP_PAGES : MAX_PAGES;

    let rowsRead = 0;
    let inserted = 0;
    let reachedKnown = false;
    let sourceTotal = 0;
    let newest: string | null = null;
    for (let page = 0; page < pageLimit; page++) {
      const { total, rows } = await client.searchNewest(year, page * PAGE_SIZE, PAGE_SIZE);
      sourceTotal = total;
      if (rows.length === 0) break;
      rowsRead += rows.length;
      const mapped = rows.map((r) => ({ ...mapSearchRow(r, year), raw: r }));
      newest ??= mapped[0]!.kode_rup;
      const lastKode = mapped[mapped.length - 1]!.kode_rup;
      const [{ known }] = (await sql`
        select exists (select 1 from sirup_packages where kode_rup = ${lastKode}) as known`) as unknown as [{ known: boolean }];

      const written = await sql`
        insert into sirup_packages ${sql(
          mapped.map((m) => ({ ...m, raw: sql.json(m.raw as never), first_seen_run_id: run.id, last_seen_run_id: run.id })) as never,
          'kode_rup', 'tahun_anggaran', 'nama_paket', 'pagu', 'kldi_id', 'kldi_name', 'satker_id', 'satker_name', 'lokasi',
          'lokasi_provinsi', 'lokasi_kabkota', 'jenis_pengadaan', 'metode', 'sumber_dana', 'pemilihan', 'pemilihan_month',
          'is_pdn', 'is_umk', 'raw', 'first_seen_run_id', 'last_seen_run_id',
        )}
        on conflict (kode_rup) do update set
          nama_paket = excluded.nama_paket, pagu = excluded.pagu, kldi_id = excluded.kldi_id, kldi_name = excluded.kldi_name,
          satker_id = excluded.satker_id, satker_name = excluded.satker_name, lokasi = excluded.lokasi,
          lokasi_provinsi = excluded.lokasi_provinsi, lokasi_kabkota = excluded.lokasi_kabkota,
          jenis_pengadaan = excluded.jenis_pengadaan, metode = excluded.metode, sumber_dana = excluded.sumber_dana,
          pemilihan = excluded.pemilihan, pemilihan_month = excluded.pemilihan_month, is_pdn = excluded.is_pdn,
          is_umk = excluded.is_umk, raw = excluded.raw, last_seen_run_id = excluded.last_seen_run_id, fetched_at = now()
        returning (xmax = 0) as inserted`;
      inserted += written.filter((w) => w.inserted).length;
      await run.update({ rowsRead, rowsUpserted: inserted });
      if (known) {
        reachedKnown = true;
        break;
      }
      if (rows.length < PAGE_SIZE) break;
    }

    await addMissingInstitutions(sql, year, run.id);
    const capped = !bootstrap && !reachedKnown && rowsRead >= pageLimit * PAGE_SIZE;
    return {
      rowsRead,
      rowsUpserted: inserted,
      checkpoint: newest ?? undefined,
      message: [
        bootstrap ? `bootstrap: newest ${rowsRead} of ${sourceTotal} packages` : `${inserted} new packages (source total ${sourceTotal})`,
        capped ? `WARNING: page cap reached before known packages; packages between may be missing` : null,
      ]
        .filter(Boolean)
        .join('; '),
    };
  });
}

/**
 * SiRUP's idKldi uses the same K/L/PD codes as the LKPP list, which lags behind (e.g. ministries
 * created in late 2024 such as K58 Kementerian Pendidikan Dasar dan Menengah are missing). Codes the
 * list does not have yet are added with source_id 'sirup'; existing rows are never touched.
 */
async function addMissingInstitutions(sql: Sql, year: number, runId: number) {
  const missing = await sql<{ code: string; name: string }[]>`
    select distinct on (p.kldi_id) p.kldi_id as code, p.kldi_name as name
    from sirup_packages p
    where p.tahun_anggaran = ${year} and p.kldi_id ~ '^[A-Z]{1,3}[0-9]{1,5}$' and p.kldi_name is not null
      and not exists (select 1 from institutions i where i.code = p.kldi_id)
    order by p.kldi_id, p.kode_rup::bigint desc`;
  if (missing.length === 0) return;
  const rows = missing.map(({ code, name }) => ({
    code, name, code_prefix: codePrefix(code), kind: kindFromOfficial(code, name), source_id: 'sirup',
    first_seen_run_id: runId, last_seen_run_id: runId,
  }));
  await sql`insert into institutions ${sql(rows)} on conflict (code) do nothing`;
}
