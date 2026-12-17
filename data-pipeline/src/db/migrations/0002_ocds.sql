-- OCDS (Indonesia Corruption Watch / opentender.net), licence ODbL 1.0.
-- One compiled release per contracting process (ocid). ICW publishes two kinds of process:
--   * tender processes  (ocds-20h3g7-<tenderId>)       -> ocds_tenders (+ awards, suppliers)
--   * planning records  (ocds-20h3g7-RUP-<tenderId>-<kodeRUP>) -> ocds_plans
-- Field names follow OCDS; value columns say exactly which OCDS field they come from.

create table ocds_tenders (
  ocid                    text primary key,
  release_id              text not null,
  release_date            timestamptz,
  date_quality            text not null check (date_quality in ('ok', 'implausible', 'missing')),
  source_file             text not null,                 -- registry file it came from, e.g. "2023"
  tender_id               text not null,                 -- SPSE tender id
  title                   text,
  status                  text,                          -- OCDS tender.status (complete, ...)
  status_details          text,
  main_category           text,                          -- goods / works / services
  additional_categories   text[],
  item_classification     text,                          -- tender.items[0].classification.description (jenis pengadaan)
  date_published          timestamptz,
  tender_start_date       timestamptz,
  -- tender.minValue: most likely the HPS (owner's estimate); NOT confirmed by the publisher.
  tender_min_value        numeric(22, 2),
  currency                text,
  buyer_id                text,                          -- = LKPP K/L/PD code (institutions.code), raw
  buyer_name              text,
  buyer_classification    text,                          -- KABUPATEN / KEMENTERIAN / ... (raw)
  buyer_unit_name         text,                          -- buyer party additionalIdentifiers[0].legalName (satker), raw
  procuring_entity_id     text,
  procuring_entity_name   text,                          -- LPSE
  kode_rup                text,                          -- from relatedProcesses[].identifier (planning)
  ingestion_run_id        bigint not null references ingestion_runs(id)
);
create index ocds_tenders_buyer_idx on ocds_tenders (buyer_id, release_date);
create index ocds_tenders_kode_rup_idx on ocds_tenders (kode_rup);
create index ocds_tenders_date_idx on ocds_tenders (release_date);
create index ocds_tenders_title_trgm_idx on ocds_tenders using gin (title gin_trgm_ops);

create table ocds_awards (
  ocid             text not null references ocds_tenders(ocid) on delete cascade,
  award_id         text not null,
  award_date       timestamptz,
  title            text,
  value_amount     numeric(22, 2),                       -- awards[].value.amount: award (selection result), not contract value
  currency         text,
  primary key (ocid, award_id)
);
create index ocds_awards_date_idx on ocds_awards (award_date);

create table ocds_award_suppliers (
  ocid          text not null,
  award_id      text not null,
  supplier_id   text not null,                           -- publisher's party id, e.g. "298064-1" (not an NPWP)
  supplier_name text,
  primary key (ocid, award_id, supplier_id),
  foreign key (ocid, award_id) references ocds_awards(ocid, award_id) on delete cascade
);
create index ocds_award_suppliers_supplier_idx on ocds_award_suppliers (supplier_id);
create index ocds_award_suppliers_name_trgm_idx on ocds_award_suppliers using gin (supplier_name gin_trgm_ops);

create table ocds_plans (
  ocid                  text primary key,
  release_id            text not null,
  release_date          timestamptz,
  date_quality          text not null check (date_quality in ('ok', 'implausible', 'missing')),
  source_file           text not null,
  kode_rup              text,
  tender_id             text,
  title                 text,
  budget_id             text,
  budget_amount         numeric(22, 2),                  -- planning.budget.amount.amount: pagu (plan, not spending)
  currency              text,
  budget_source         text,                            -- planning.budget.description, e.g. APBN / APBD (raw)
  budget_year           integer,                         -- planning.budget.budgetBreakdown[0].classifications.Year
  buyer_id              text,
  buyer_name            text,
  buyer_unit_name       text,
  procuring_entity_id   text,
  procuring_entity_name text,
  ingestion_run_id      bigint not null references ingestion_runs(id)
);
create index ocds_plans_kode_rup_idx on ocds_plans (kode_rup);
create index ocds_plans_buyer_idx on ocds_plans (buyer_id, budget_year);
