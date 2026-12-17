-- Pre-computed summaries over OCDS so list/stat endpoints stay fast on ~1.1M processes.
-- Refreshed by the ocds:import job after any file was (re)imported.
--
-- Award value attribution: an award won jointly by several suppliers (KSO; 14 cases in the
-- 2026-12 import) is split equally between them, so supplier totals add up to the award total.

create index ocds_awards_value_idx on ocds_awards (value_amount);

create materialized view ocds_award_facts as
select
  t.ocid,
  t.buyer_id,
  t.main_category,
  extract(year from t.release_date)::int as year,
  a.award_id,
  s.supplier_id,
  s.supplier_name,
  a.value_amount / count(*) over (partition by a.ocid, a.award_id) as attributed_value
from ocds_tenders t
join ocds_awards a on a.ocid = t.ocid
join ocds_award_suppliers s on s.ocid = a.ocid and s.award_id = a.award_id
where t.date_quality = 'ok';
create index ocds_award_facts_supplier_idx on ocds_award_facts (supplier_id, year);
create index ocds_award_facts_buyer_idx on ocds_award_facts (buyer_id, year);
create unique index ocds_award_facts_pk on ocds_award_facts (ocid, award_id, supplier_id);

create materialized view ocds_supplier_summary as
select
  supplier_id,
  mode() within group (order by supplier_name) as name,           -- most frequent spelling
  count(distinct supplier_name)                as name_variants,
  count(*)                                     as awards,
  sum(attributed_value)                        as award_value,
  count(distinct buyer_id)                     as buyers,
  min(year)                                    as first_year,
  max(year)                                    as last_year
from ocds_award_facts
group by supplier_id;
create unique index ocds_supplier_summary_pk on ocds_supplier_summary (supplier_id);
create index ocds_supplier_summary_name_trgm_idx on ocds_supplier_summary using gin (name gin_trgm_ops);
create index ocds_supplier_summary_value_idx on ocds_supplier_summary (award_value desc);

create materialized view ocds_yearly_stats as
select
  extract(year from t.release_date)::int as year,
  t.main_category,
  count(*)                                   as tenders,
  count(t.buyer_id)                          as tenders_with_buyer,
  sum(a.value_amount)                        as award_value,
  sum(t.tender_min_value)                    as tender_min_value
from ocds_tenders t
left join ocds_awards a on a.ocid = t.ocid
where t.date_quality = 'ok'
group by 1, 2;
create unique index ocds_yearly_stats_pk on ocds_yearly_stats (year, main_category);
