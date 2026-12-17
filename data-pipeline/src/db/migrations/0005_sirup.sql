-- SiRUP (LKPP) planning packages (RUP, paket penyedia). Pagu is a plan, not spending.
--   sirup_packages        rows from the public "Cari Paket" JSON (collected incrementally, newest first)
--   sirup_package_details parsed package pages, fetched on demand and cached

create table sirup_packages (
  kode_rup            text primary key,             -- SiRUP "id" / Kode RUP (global, increasing sequence)
  tahun_anggaran      integer not null,
  nama_paket          text,
  pagu                numeric(22, 2),
  kldi_id             text,                         -- idKldi = LKPP K/L/PD code (raw)
  kldi_name           text,
  satker_id           text,                         -- idSatker (SiRUP internal number, raw)
  satker_name         text,
  lokasi              text,                         -- raw, e.g. "Jawa Tengah, Tegal (Kab.)"
  lokasi_provinsi     text,                         -- parsed from lokasi when it has exactly one "prov, kab/kota"
  lokasi_kabkota      text,
  jenis_pengadaan     text,
  metode              text,
  sumber_dana         text,
  pemilihan           text,                         -- raw month label, e.g. "May 2023"
  pemilihan_month     date,                         -- first day of that month
  is_pdn              boolean,
  is_umk              boolean,
  raw                 jsonb not null,               -- full row as received
  first_seen_run_id   bigint references ingestion_runs(id),
  last_seen_run_id    bigint references ingestion_runs(id),
  fetched_at          timestamptz not null default now()
);
create index sirup_packages_kldi_idx on sirup_packages (kldi_id, tahun_anggaran);
create index sirup_packages_year_idx on sirup_packages (tahun_anggaran, kode_rup desc);
create index sirup_packages_pagu_idx on sirup_packages (pagu desc nulls last);
create index sirup_packages_nama_trgm_idx on sirup_packages using gin (nama_paket gin_trgm_ops);

create table sirup_package_details (
  kode_rup            text primary key,
  status              text not null check (status in ('ok', 'not_found')),
  fetched_at          timestamptz not null default now(),
  source_url          text not null,
  html_sha256         text,
  parser_version      integer not null,
  -- parsed, raw text as shown on the page
  nama_paket          text,
  kldi_name           text,
  satker_name         text,
  tahun_anggaran      integer,
  lokasi              jsonb,                        -- [{provinsi, kabupaten_kota, detail}]
  volume              text,
  uraian              text,
  spesifikasi         text,
  is_pdn              boolean,
  is_umk              boolean,
  pra_dipa            boolean,
  sumber_dana         jsonb,                        -- [{sumber_dana, tahun_anggaran, klpd, mak, pagu}]
  jenis_pengadaan     jsonb,                        -- [{jenis, pagu}]
  total_pagu          numeric(22, 2),
  metode_pemilihan    text,
  pemanfaatan         jsonb,                        -- {mulai, akhir} month labels
  jadwal_kontrak      jsonb,
  jadwal_pemilihan    jsonb,
  tanggal_umumkan     text                          -- raw, e.g. "02 Mei 2023 08:17"
);
