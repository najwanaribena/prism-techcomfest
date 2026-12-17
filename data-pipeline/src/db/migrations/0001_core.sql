-- Core tables: sources, ingestion runs, institutions (K/L/PD master) and LKPP aggregates.
-- Rule: raw values from the source are kept as-is; normalised values live in separate columns.

create extension if not exists pg_trgm;

-- Every dataset we read from. Rows are reference data, maintained in this migration.
create table sources (
  id            text primary key,
  name          text not null,
  publisher     text not null,
  is_official   boolean not null,          -- published by the government itself?
  homepage_url  text not null,
  license       text,                      -- null = no explicit license found
  license_url   text,
  access_method text not null,
  notes         text
);

insert into sources (id, name, publisher, is_official, homepage_url, license, license_url, access_method, notes) values
  ('lkpp_portal', 'Portal Satu Data LKPP', 'LKPP - Pusat Data dan Informasi', true,
   'https://data.lkpp.go.id/', 'Syarat & Ketentuan Portal Satu Data LKPP (data terbuka boleh diunduh dan diolah; atribusi dianjurkan)',
   'https://data.lkpp.go.id/tnc', 'Public JSON API + CSV downloads', null),
  ('ocds_icw', 'OCDS Indonesia (Indonesia Corruption Watch / opentender.net)', 'Indonesia Corruption Watch', false,
   'https://data.open-contracting.org/en/publication/101', 'ODbL 1.0 (attribution + share-alike)',
   'https://opendatacommons.org/licenses/odbl/1-0/', 'Bulk download (JSONL.gz per year)',
   'Third-party compilation of LKPP data. Effectively ends in 2023.'),
  ('sirup', 'SiRUP - Sistem Informasi Rencana Umum Pengadaan', 'LKPP', true,
   'https://sirup.inaproc.id/', null, null, 'Undocumented JSON endpoint behind public search page; HTML detail page',
   'Planning data (RUP). Pagu is a plan, not spending.'),
  ('inaproc', 'Data INAPROC (RUP & Realisasi)', 'LKPP', true,
   'https://data.inaproc.id/', null, null, 'Manual "Download CSV" from the public dashboard',
   'API rejects non-browser clients (403); never crawled automatically.');

-- Log of every ingestion job run: the provenance backbone.
create table ingestion_runs (
  id              bigint generated always as identity primary key,
  source_id       text not null references sources(id),
  job             text not null,
  status          text not null check (status in ('running', 'succeeded', 'failed', 'skipped')),
  started_at      timestamptz not null default now(),
  finished_at     timestamptz,
  params          jsonb not null default '{}'::jsonb,
  artifact_url    text,        -- where the data was fetched from
  artifact_path   text,        -- archived raw copy on disk (relative to RAW_DATA_DIR)
  artifact_sha256 text,
  rows_read       integer,
  rows_upserted   integer,
  rows_rejected   integer,
  checkpoint      text,        -- e.g. highest kode RUP seen, for incremental jobs
  message         text,        -- error message or skip reason
  error_detail    text
);
create index ingestion_runs_job_idx on ingestion_runs (source_id, job, started_at desc);

-- Master list of K/L/PD (ministries, agencies, local governments, ...).
-- `code` is the LKPP code used identically by SiRUP (idKldi) and OCDS (buyer.id).
create table institutions (
  code              text primary key,
  name              text not null,                 -- official name as published (raw)
  code_prefix       text not null,                 -- leading letters of the code: K, L, D, I, P, N, B ...
  kind              text check (kind in ('kementerian', 'lembaga', 'provinsi', 'kabupaten', 'kota', 'lainnya')),
  source_id         text not null references sources(id),
  first_seen_run_id bigint references ingestion_runs(id),
  last_seen_run_id  bigint references ingestion_runs(id),
  updated_at        timestamptz not null default now()
);
create index institutions_name_trgm_idx on institutions using gin (name gin_trgm_ops);
create index institutions_kind_idx on institutions (kind);

-- How names written in other sources map to an institution code.
-- institution_code null = seen but not (yet) linked; we never guess with fuzzy matching.
create table institution_aliases (
  id               bigint generated always as identity primary key,
  source_id        text not null references sources(id),
  alias            text not null,                  -- name exactly as written in that source
  alias_kind       text,                           -- kind label exactly as written in that source, if any
  alias_norm       text not null,                  -- normalised lookup key
  institution_code text references institutions(code),
  method           text not null check (method in ('exact', 'rule', 'manual', 'unmatched')),
  evidence         text,
  updated_at       timestamptz not null default now(),
  unique (source_id, alias_norm)
);
create index institution_aliases_code_idx on institution_aliases (institution_code);

-- Aggregate figures per institution and year from LKPP "Data Prioritas" CSVs (long format).
create table lkpp_aggregates (
  dataset            text not null,                -- LKPP dataset slug
  year               integer not null,
  institution_name   text not null,                -- raw name in the CSV
  institution_kind   text not null,                -- raw jenis_klpd in the CSV
  metric             text not null,                -- e.g. rup_value_idr, realization_value_idr
  value              numeric(22, 2),
  institution_code   text references institutions(code),
  ingestion_run_id   bigint not null references ingestion_runs(id),
  primary key (dataset, year, institution_name, institution_kind, metric)
);
create index lkpp_aggregates_code_idx on lkpp_aggregates (institution_code, year);
