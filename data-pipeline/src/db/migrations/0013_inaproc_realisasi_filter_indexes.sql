-- Indexes for the INAPROC Realisasi filter endpoints (GET /v1/realization, /facets, /summary).
create index if not exists inaproc_realisasi_lines_sumber_idx
  on inaproc_realisasi_lines (sumber_transaksi);
create index if not exists inaproc_realisasi_lines_dana_idx
  on inaproc_realisasi_lines (sumber_dana);
create index if not exists inaproc_realisasi_lines_metode_idx
  on inaproc_realisasi_lines (metode_pengadaan);
create index if not exists inaproc_realisasi_lines_jenis_idx
  on inaproc_realisasi_lines (jenis_pengadaan);
create index if not exists inaproc_realisasi_lines_status_idx
  on inaproc_realisasi_lines (status_paket);
create index if not exists inaproc_realisasi_lines_satker_idx
  on inaproc_realisasi_lines (satker_code);
create index if not exists inaproc_realisasi_lines_jamak_idx
  on inaproc_realisasi_lines (is_tahun_jamak);
create index if not exists inaproc_realisasi_lines_scope_source_idx
  on inaproc_realisasi_lines (year, institution_code, sumber_transaksi);
