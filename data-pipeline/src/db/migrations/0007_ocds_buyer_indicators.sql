-- Per-institution (buyer) inputs for the "perlu ditinjau" indicators over OCDS tenders.
-- Period 2017-2023: before 2017 the buyer is missing for up to ~75% of records, after 2023 the
-- source is a fragment. Only counts and sums are stored; peer percentiles are computed per request
-- (about 650 rows), so peer groups and thresholds can change without a refresh.
-- Refreshed with the other OCDS summaries after an import.
-- with_pagu/above_pagu are kept for analysis but not used as an indicator: almost every "award above
-- pagu" case is a consolidated tender whose planning record holds the pagu of one RUP package only.

create materialized view ocds_buyer_indicators as
with awarded as (
  select t.ocid, t.buyer_id, t.tender_min_value as hps, a.value_amount as award, p.budget_amount as pagu
  from ocds_tenders t
  join ocds_awards a on a.ocid = t.ocid
  -- the planning record of the same package and tender (kode RUP + tender id is unique)
  left join ocds_plans p on p.kode_rup = t.kode_rup and p.tender_id = t.tender_id
  where t.date_quality = 'ok'
    and t.buyer_id is not null
    and extract(year from t.release_date) between 2017 and 2023
    and a.value_amount > 0
),
base as (
  select
    buyer_id,
    count(*)                                                      as tenders,
    sum(award)                                                    as award_value,
    count(*) filter (where hps > 0)                               as with_hps,
    count(*) filter (where hps > 0 and award >= 0.99 * hps)       as near_hps,
    count(*) filter (where hps > 0 and award > hps)               as above_hps,
    count(*) filter (where pagu > 0)                              as with_pagu,
    count(*) filter (where pagu > 0 and award > pagu)             as above_pagu
  from awarded
  group by buyer_id
),
per_supplier as (
  -- KSO awards are already split equally between their suppliers in ocds_award_facts
  select buyer_id, supplier_id, sum(attributed_value) as value
  from ocds_award_facts
  where year between 2017 and 2023 and buyer_id is not null and attributed_value > 0
  group by buyer_id, supplier_id
),
concentration as (
  select
    buyer_id,
    count(*)                       as suppliers,
    max(value) / sum(value)        as top1_share,
    sum((value / total) ^ 2)       as hhi
  from (select *, sum(value) over (partition by buyer_id) as total from per_supplier) s
  group by buyer_id
)
select b.*, c.suppliers, c.top1_share, c.hhi
from base b
left join concentration c using (buyer_id);

create unique index ocds_buyer_indicators_pk on ocds_buyer_indicators (buyer_id);
