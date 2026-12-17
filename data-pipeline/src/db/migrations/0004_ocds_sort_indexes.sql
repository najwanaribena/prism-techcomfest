-- Indexes matching the exact ORDER BY clauses of GET /v1/tenders, so "latest first" and
-- "largest award first" read the index instead of sorting ~1.1M rows.
drop index if exists ocds_tenders_date_idx;
create index ocds_tenders_date_desc_idx on ocds_tenders (release_date desc nulls last, ocid desc);
create index ocds_tenders_date_asc_idx on ocds_tenders (release_date asc nulls last, ocid asc);

drop index if exists ocds_awards_value_idx;
create index ocds_awards_value_desc_idx on ocds_awards (value_amount desc nulls last, ocid);
