-- INAPROC Realisasi dashboard harvest queue, and captured package detail responses.
--
-- The team confirmed (2026-12-18) that harvesting the public Realisasi dashboard through a normal
-- headful browser session is allowed. The harvester runs one Chrome instance on the host (not in
-- the API/worker image), opens the Realisasi page with the dashboard's own filter parameters and
-- intercepts the same JSON responses the page renders. Rows land in inaproc_realisasi_lines via
-- an archived JSONL artifact registered in inaproc_realisasi_files (so provenance and the API are
-- identical to imported CSV exports).

-- Persistent scope queue: one row per (institution, budget year) harvested from the dashboard.
create table inaproc_harvest_scopes (
  institution_code   text not null,                 -- K/L/PD code used in the dashboard instansi filter
  year               integer not null,              -- tahun anggaran
  institution_name   text,                          -- dashboard name (e.g. "KAB. TEGAL"), when known
  status             text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed')),
  source_url         text,                          -- Realisasi page URL that was opened
  table_total_rows   integer,
  rows_captured      integer not null default 0,
  pages              integer not null default 0,
  file_sha256        text references inaproc_realisasi_files (sha256),
  last_run_id        bigint references ingestion_runs (id),
  last_error         text,
  started_at         timestamptz,
  finished_at        timestamptz,
  updated_at         timestamptz not null default now(),
  primary key (institution_code, year)
);
create index inaproc_harvest_scopes_status_idx on inaproc_harvest_scopes (status, year);

-- Package detail responses intercepted from the dashboard's detail view.
-- detail_kind = 'ekatalog': /dashboard-api/realisasi/detail/ekatalog (E-Katalog 6.0 order + items)
-- detail_kind = 'tender':  /dashboard-api/realisasi/detail (+ jadwal) for Tender sources
-- has_detail = false remembers a source answer of {"detail": null} so it is not retried forever.
create table inaproc_realisasi_details (
  id                 bigint generated always as identity primary key,
  kode_paket         text not null,
  detail_kind        text not null check (detail_kind in ('ekatalog', 'tender')),
  sumber_transaksi   text,
  year               integer,
  institution_code   text,
  has_detail         boolean not null default true,
  detail             jsonb,                         -- raw response.detail (object or null)
  jadwal             jsonb,                         -- tender schedule array, when present
  source_url         text not null,
  fetched_at         timestamptz not null default now(),
  ingestion_run_id   bigint not null references ingestion_runs (id),
  unique (kode_paket, detail_kind)
);
create index inaproc_realisasi_details_kode_idx on inaproc_realisasi_details (kode_paket);
create index inaproc_realisasi_details_inst_idx on inaproc_realisasi_details (institution_code, year);

-- Normalised item lines of E-Katalog 6.0 order details (unit prices and quantities are only here).
create table inaproc_realisasi_ekatalog_items (
  detail_id        bigint not null references inaproc_realisasi_details (id) on delete cascade,
  line_no          integer not null,
  order_id         text,
  kode_produk      text,
  nama_produk      text,
  kode_kategori    text,
  nama_kategori    text,
  harga_asli       numeric(22, 2),
  harga_satuan     numeric(22, 2),
  kuantitas        numeric(18, 2),
  subtotal         numeric(22, 2),
  is_inovasi       boolean,
  tahun_anggaran   integer,
  primary key (detail_id, line_no)
);
create index inaproc_realisasi_ekatalog_items_kode_produk_idx on inaproc_realisasi_ekatalog_items (kode_produk);

update sources
set access_method = 'Manual "Download CSV" + headful browser harvest (Chrome/CDP)',
    notes = 'Dashboard API signs requests in the page JS; PRISM also harvests through a normal headful Chrome session (team permission confirmed 2026-12-18; see data-acquisition.md).'
where id = 'inaproc';
