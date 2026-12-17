-- GET /v1/rup sorts "newest" by kode RUP as a number (text order would put 9xxxxxxx above 6xxxxxxxx).
create index sirup_packages_kode_num_idx on sirup_packages ((kode_rup::bigint) desc);
