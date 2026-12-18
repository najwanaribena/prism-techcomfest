-- INAPROC "Realisasi" rows from the CSVs the team downloads by hand from data.inaproc.id
-- ("Download CSV" works per institution and year). The pipeline only reads files dropped in
-- RAW_DATA_DIR/inbox/inaproc/realisasi/; it never contacts data.inaproc.id.
--
-- One CSV covers one institution and year, for every sumber_transaksi or a single one. The rows of
-- an (institution, year, sumber_transaksi) scope are replaced as a whole by the newest download of
-- that scope, so packages that disappear from the source disappear here too.
--
-- Value types: total_nilai is the recorded value of the package/order (or of one line of a
-- multi-line E-Katalog 5.0 order), not a unit price; nilai_pagu is the plan (often 0 on catalogue lines).

-- Every imported file, once (keyed by content hash).
create table inaproc_realisasi_files (
  sha256            text primary key,
  file_name         text not null,
  artifact_path     text not null,                  -- relative to RAW_DATA_DIR
  downloaded_at     timestamptz,                    -- from the file name stamp (UTC), else file mtime
  rows              integer not null,
  ingestion_run_id  bigint not null references ingestion_runs (id),
  imported_at       timestamptz not null default now()
);

-- Which file currently provides each scope: the coverage of this source.
create table inaproc_realisasi_scopes (
  institution_name  text not null,                  -- nama_instansi exactly as in the CSV, e.g. "KAB. TEGAL"
  year              integer not null,
  sumber_transaksi  text not null,
  institution_code  text,                           -- deterministic match; null = not linked
  file_sha256       text not null references inaproc_realisasi_files (sha256),
  downloaded_at     timestamptz,
  rows              integer not null,
  total_nilai       numeric(22, 2),
  primary key (institution_name, year, sumber_transaksi)
);

create table inaproc_realisasi_lines (
  id                     bigserial primary key,
  institution_name       text not null,             -- raw nama_instansi
  institution_code       text,                      -- matched K/L/PD code, null = not linked
  satker_raw             text not null,             -- raw nama_satuan_kerja, e.g. "DINAS KESEHATAN - 1.02.0.00..."
  satker_name            text not null,             -- name part of satker_raw
  satker_code            text,                      -- code part of satker_raw when present
  kode_paket             text not null,             -- order/package id in INAPROC (not unique: multi-line orders)
  kode_rup_raw           text,
  kode_rups              text[] not null default '{}',
  year                   integer not null,
  sumber_transaksi       text not null,             -- E-Katalog Versi 5.0/6.0, Tender, Non Tender, Pencatatan ...
  sumber_dana            text,
  supplier_name          text,                      -- raw nama_penyedia; null when "-" or empty. No supplier id in the CSV.
  metode_pengadaan       text,
  jenis_pengadaan        text,
  nama                   text not null,             -- raw nama_paket; for multi-line E-Katalog 5.0 orders: the item name
  status_paket           text,
  tahapan_pengadaan      text,
  is_tahun_jamak         boolean,
  informasi_tahun_jamak  text,
  nilai_pagu             numeric(22, 2),
  total_nilai            numeric(22, 2),
  nilai_pdn              numeric(22, 2),
  nilai_umk              numeric(22, 2),
  line_no                integer not null,          -- 1-based position within (sumber_transaksi, kode_paket) in the file
  lines_in_order         integer not null,
  file_sha256            text not null references inaproc_realisasi_files (sha256),
  source_row             integer not null,          -- 1-based data row in the CSV
  ingestion_run_id       bigint not null references ingestion_runs (id)
);

create index inaproc_realisasi_lines_scope_idx on inaproc_realisasi_lines (institution_name, year, sumber_transaksi);
create index inaproc_realisasi_lines_institution_idx on inaproc_realisasi_lines (institution_code, year);
create index inaproc_realisasi_lines_order_idx on inaproc_realisasi_lines (kode_paket);
create index inaproc_realisasi_lines_rup_idx on inaproc_realisasi_lines using gin (kode_rups);
create index inaproc_realisasi_lines_nilai_idx on inaproc_realisasi_lines (total_nilai desc nulls last, id);
create index inaproc_realisasi_lines_nama_trgm_idx on inaproc_realisasi_lines using gin (nama gin_trgm_ops);
create index inaproc_realisasi_lines_supplier_trgm_idx on inaproc_realisasi_lines using gin (supplier_name gin_trgm_ops);
