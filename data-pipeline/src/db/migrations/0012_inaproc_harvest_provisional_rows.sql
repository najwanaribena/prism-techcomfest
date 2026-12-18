-- Provisional rows of a running table harvest.
--
-- While inaproc:harvest pages through one (institution, year) Realisasi table, every captured
-- page is stored here (preview fields only), so the web can page through the rows loaded so far
-- (GET /v1/realization/harvest-requests/{id}/rows) instead of only the first page. These rows are
-- unvalidated and incomplete: they are cleared when the scope starts, finishes or fails. Only
-- complete, validated tables are written to inaproc_realisasi_lines.
create table inaproc_harvest_provisional_rows (
  institution_code text    not null,
  year             integer not null,
  row_no           integer not null,   -- 1-based position in dashboard order
  row              jsonb   not null,
  primary key (institution_code, year, row_no)
);
