-- On-demand INAPROC harvest requests.
--
-- When a visitor opens an institution or a package whose INAPROC data is not loaded yet, the web
-- app asks the API to queue a harvest (POST /v1/realization/harvest-requests). The harvester
-- process (node src/cli.ts harvest-daemon, one headful Chrome, see Dockerfile.harvester) takes
-- requests one at a time, oldest first, and runs the existing jobs inaproc:harvest (scope) or
-- inaproc:harvest-details (one package). Requests never run in the API process, and a page never
-- waits for one: it shows the request status and reloads when the request is done.
create table inaproc_harvest_requests (
  id                 bigint generated always as identity primary key,
  kind               text not null check (kind in ('scope', 'detail')),
  institution_code   text,                          -- scope: K/L/PD code; detail: the package's institution, if known
  year               integer,                       -- scope: tahun anggaran; detail: the package's year
  kode_paket         text,                          -- detail only
  detail_kind        text check (detail_kind in ('ekatalog', 'tender')),
  status             text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  times_requested    integer not null default 1,    -- how often visitors asked while it was queued/running
  attempts           integer not null default 0,
  ingestion_run_id   bigint references ingestion_runs (id),
  message            text,                          -- last job summary or error
  requested_at       timestamptz not null default now(),
  last_requested_at  timestamptz not null default now(),
  started_at         timestamptz,
  finished_at        timestamptz,
  check (
    (kind = 'scope' and institution_code is not null and year is not null and kode_paket is null)
    or (kind = 'detail' and kode_paket is not null and detail_kind is not null)
  )
);

-- At most one open request per target.
create unique index inaproc_harvest_requests_open_uq
  on inaproc_harvest_requests (kind, coalesce(institution_code, ''), coalesce(year, 0), coalesce(kode_paket, ''))
  where status in ('queued', 'running');
create index inaproc_harvest_requests_queue_idx on inaproc_harvest_requests (status, requested_at);
create index inaproc_harvest_requests_target_idx on inaproc_harvest_requests (kind, institution_code, year, kode_paket, finished_at desc);

-- Live progress of a running table harvest, so the web can show "X of Y rows" and a provisional
-- preview of the first page while the full table is still being captured. Only complete,
-- validated tables are written to inaproc_realisasi_lines; the preview is cleared when done.
alter table inaproc_harvest_scopes add column preview jsonb;
