# Kamus Data PRISM

> Diukur dari database PRISM pada 18 Desember 2026. Angka "Terisi" adalah persentase baris yang kolomnya tidak kosong. Untuk teks, string kosong dihitung kosong. Untuk JSON, `[]` dan `{}` juga dihitung kosong.

Dokumen ini menjelaskan isi setiap tabel di database PRISM: dari mana datanya, apa arti kolomnya, seberapa lengkap, dan apa yang **tidak** ada.

Untuk endpoint dan bentuk respons API, lihat `api-interface.md`. Untuk cara pengambilan data, lihat `data-acquisition.md`. Untuk cakupan dan celah per sumber, lihat `data-coverage.md`.

## Daftar isi

1. [Jenis nilai uang](#1-jenis-nilai-uang)
2. [Kunci penghubung antarsumber](#2-kunci-penghubung-antarsumber)
3. [Tabel referensi dan provenance](#3-tabel-referensi-dan-provenance)
4. [Instansi (K/L/PD)](#4-instansi-klpd)
5. [LKPP: agregat rencana, realisasi, PDN](#5-lkpp-agregat-rencana-realisasi-pdn)
6. [OCDS: tender dan pemenang 2014–2023](#6-ocds-tender-dan-pemenang-20142023)
7. [SiRUP: rencana paket 2026–2027](#7-sirup-rencana-paket-20262027)
7b. [INAPROC: realisasi per paket/pesanan](#7b-inaproc-realisasi-per-paketpesanan)
8. [Tabel turunan (materialized view)](#8-tabel-turunan-materialized-view)
9. [Data yang tidak tersedia](#9-data-yang-tidak-tersedia)

## 1. Jenis nilai uang

Nilai-nilai ini berbeda arti, berasal dari tahap yang berbeda, dan **tidak boleh dijumlahkan atau dibandingkan seolah-olah sama**.

| Istilah | Arti | Kolom | Sumber |
|---|---|---|---|
| **Pagu** | Batas anggaran yang direncanakan untuk satu paket. Ini rencana, bukan belanja. | `sirup_packages.pagu`, `ocds_plans.budget_amount` | SiRUP, OCDS |
| **Nilai RUP** | Jumlah pagu seluruh rencana pengadaan satu instansi dalam setahun. | `lkpp_aggregates` metrik `rup_value_idr` | LKPP |
| **HPS** | Harga Perkiraan Sendiri: perkiraan harga oleh panitia sebelum tender. | `ocds_tenders.tender_min_value` | OCDS |
| **Nilai penetapan pemenang (award)** | Nilai saat pemenang ditetapkan. **Bukan** nilai kontrak akhir, dan bukan pembayaran. | `ocds_awards.value_amount` | OCDS |
| **Realisasi** | Nilai pengadaan yang sudah terlaksana menurut LKPP, dijumlahkan per instansi. | `lkpp_aggregates` metrik `realization_value_idr` | LKPP |
| **Nilai tercatat realisasi (INAPROC)** | Nilai yang tercatat untuk satu paket atau pesanan, atau untuk satu baris barang di pesanan e-Katalog 5.0. **Bukan harga satuan.** | `inaproc_realisasi_lines.total_nilai` | INAPROC |
| **Realisasi PDN** | Bagian realisasi untuk Produk Dalam Negeri. | `lkpp_aggregates` metrik `pdn_realization_value_idr` | LKPP |

Semua nilai dalam rupiah penuh (`numeric(22,2)`), tanpa penyesuaian inflasi.

## 2. Kunci penghubung antarsumber

PRISM hanya menghubungkan sumber lewat **kode yang bisa diverifikasi**, tidak pernah lewat kemiripan nama.

| Kunci | Contoh | Menghubungkan |
|---|---|---|
| **Kode K/L/PD** | `D142`, `K18`, `L47` | `institutions.code` = OCDS `buyer_id` = SiRUP `kldi_id` = LKPP `institution_code`. Untuk LKPP, kode ini didapat lewat tabel alias (§4). |
| **Kode RUP** | `43480353` | SiRUP `kode_rup` = OCDS `ocds_plans.kode_rup` / `ocds_tenders.kode_rup` |
| **OCID** | `ocds-20h3g7-10000065` | Semua tabel OCDS untuk satu tender |
| **ID penyedia** | `298064-1` | `ocds_award_suppliers.supplier_id`. ID ini berasal dari sistem LPSE, jadi tetap sama walaupun nama penyedia ditulis berbeda-beda. |

Tingkat keterhubungan:
- **Tender OCDS → kode instansi:** 81,0% tender punya `buyer_id`. Sisanya, kebanyakan dari 2014–2016, tidak punya kode pembeli di sumbernya.
- **Tender OCDS → kode RUP:** 211.167 dari 1.084.798 tender yang tanggalnya valid (19,5%).
- **Nama instansi LKPP → kode:** 655 dari 658 nama (§4).

## 3. Tabel referensi dan provenance

### `sources`: daftar sumber data

Berisi 4 baris, diisi lewat migrasi.

| Kolom | Arti |
|---|---|
| `id` | `ocds_icw`, `sirup`, `lkpp_portal`, `inaproc` |
| `name`, `publisher`, `homepage_url` | Identitas sumber |
| `is_official` | `true` jika diterbitkan pemerintah sendiri |
| `license`, `license_url` | Lisensi. `null` berarti tidak ditemukan lisensi eksplisit (SiRUP, INAPROC). |
| `access_method`, `notes` | Cara pengambilan data dan catatannya |

Lisensi yang tercatat:
- `ocds_icw`: **ODbL 1.0** (wajib atribusi, *share-alike*).
- `lkpp_portal`: syarat dan ketentuan Portal Satu Data LKPP (boleh diunduh dan diolah, atribusi dianjurkan).

### `ingestion_runs`: log setiap pengambilan data

Ini tulang punggung provenance. Setiap baris data menyimpan `ingestion_run_id` atau `first_seen_run_id`/`last_seen_run_id` yang menunjuk ke tabel ini.

| Kolom | Arti |
|---|---|
| `id` | Nomor run |
| `source_id`, `job` | Sumber dan nama job, mis. `sirup` + `packages:2026` |
| `status` | `running`, `succeeded`, `failed`, `skipped` |
| `started_at`, `finished_at` | Waktu mulai dan selesai |
| `params` | Parameter job (JSON) |
| `artifact_url` | URL asal data |
| `artifact_path`, `artifact_sha256` | Salinan mentah di disk dan hash-nya. Run dilewati kalau hash-nya sama dengan run terakhir yang sukses. |
| `rows_read`, `rows_upserted`, `rows_rejected` | Jumlah baris yang dibaca, disimpan, dan ditolak |
| `checkpoint` | Penanda untuk job inkremental, mis. kode RUP tertinggi |
| `message`, `error_detail` | Alasan skip atau pesan error |

## 4. Instansi (K/L/PD)

### `institutions`: daftar induk instansi

Berisi 684 baris, dengan kode dan nama terisi 100%.

| Kolom | Arti | Contoh |
|---|---|---|
| `code` | Kode K/L/PD resmi LKPP (kunci utama) | `D142` |
| `name` | Nama resmi, persis seperti di sumber | `Pemerintah Daerah Kabupaten Tegal` |
| `code_prefix` | Huruf awal kode | `D`, `K`, `L` |
| `kind` | Jenis instansi yang dinormalkan | lihat di bawah |
| `source_id` | Asal baris: `lkpp_portal`, atau `sirup` untuk instansi yang belum ada di daftar LKPP | |
| `first_seen_run_id`, `last_seen_run_id` | Provenance | |

Jumlah per `kind`: kabupaten 415, kota 93, kementerian 60, lembaga 58, provinsi 38, lainnya 20.

Daftar LKPP `/api/klpd` tertinggal dari perubahan kabinet. Contohnya, K58, K74, dan L112 tidak ada di sana. Kode seperti ini ditambahkan dari SiRUP (`source_id = 'sirup'`).

### `institution_aliases`: nama instansi di sumber lain → kode

Berisi 658 baris, semuanya dari dataset LKPP yang hanya memuat nama instansi tanpa kode.

| Kolom | Arti |
|---|---|
| `source_id` | Sumber nama: `lkpp_portal` |
| `alias`, `alias_kind` | Nama dan jenis instansi, persis seperti di CSV (mis. `Kabupaten Aceh Jaya`, `KABUPATEN`) |
| `alias_norm` | Kunci pencocokan yang dinormalkan |
| `institution_code` | Kode hasil pencocokan. `null` berarti belum tersambung. Kode **tidak pernah ditebak**. |
| `method` | Cara pencocokan (lihat di bawah) |
| `evidence` | Bukti pencocokan |

Cara pencocokan (`method`):

| `method` | Jumlah | Cara |
|---|---|---|
| `rule` | 525 | Aturan awalan pemda: "Kabupaten X" → "Pemerintah Daerah Kabupaten X" |
| `exact` | 97 | Nama persis sama dengan nama resmi |
| `manual` | 33 | Dikurasi tim dengan bukti kode dari SiRUP `idKldi` (`src/curation/lkpp-manual-aliases.csv`). Tidak pernah ditimpa job otomatis. |
| `unmatched` | 3 | Belum tersambung: BP2MI, BP Haji, Dewan Pertahanan Nasional |

## 5. LKPP: agregat rencana, realisasi, PDN

### `lkpp_aggregates`

Berisi 1.974 baris: 658 instansi × 3 metrik, **tahun 2025 saja**. Formatnya panjang: satu baris untuk satu instansi, satu tahun, dan satu metrik.

| Kolom | Arti | Terisi |
|---|---|---|
| `dataset` | Nama dataset LKPP | 100% |
| `year` | Tahun anggaran (saat ini hanya 2025) | 100% |
| `institution_name`, `institution_kind` | Nama dan jenis instansi, persis seperti di CSV | 100% |
| `metric` | Nama metrik (lihat di bawah) | 100% |
| `value` | Nilai rupiah. Bisa `0` (instansi melapor nol). | 100% |
| `institution_code` | Kode instansi, hasil pencocokan lewat `institution_aliases` | 99,5% |
| `ingestion_run_id` | Provenance | 100% |

Metrik per dataset:

| Dataset | `metric` | Arti |
|---|---|---|
| `nilai-perencanaan-dan-realisasi-pbj-tahun-2025` | `rup_value_idr` | Nilai RUP (rencana) |
| ″ | `realization_value_idr` | Nilai realisasi |
| `nilai-realisasi-penggunaan-pdn-dalam-pbj-tahun-2025` | `pdn_realization_value_idr` | Realisasi Produk Dalam Negeri |

Rasio turunan yang dihitung API:
- realisasi ÷ RUP
- PDN ÷ realisasi

Untuk Pemprov, angkanya **hanya pemerintah provinsi itu sendiri**, tidak termasuk kabupaten dan kota di wilayahnya.

## 6. OCDS: tender dan pemenang 2014–2023

Sumbernya OCDS Indonesia dari Indonesia Corruption Watch (opentender.net), dengan lisensi **ODbL 1.0**. Isinya hanya tender yang sudah punya pemenang (`status = complete`). Satu tender punya satu *release*. Data per paket berhenti di 2023.

Kualitas tanggal (`date_quality`):
- `ok`: 1.084.798 baris.
- `missing`: 1.626 baris.
- `implausible`: 1 baris, mis. tahun 2120.

Analisis dan API hanya memakai `ok`. Rentang `release_date` yang valid adalah 2010-11 sampai 2025-07, tetapi tahun di luar 2014–2023 hanya berisi sedikit baris, jadi disembunyikan dari grafik.

### `ocds_tenders`

Berisi 1.086.425 baris, satu per tender.

| Kolom | Arti | Terisi | Contoh |
|---|---|---|---|
| `ocid` | ID tender global (kunci utama) | 100% | `ocds-20h3g7-10000065` |
| `release_id`, `release_date` | ID dan tanggal *release* OCDS | 100% / 99,9% | |
| `date_quality` | `ok` / `missing` / `implausible` (lihat di atas) | 100% | |
| `source_file` | Tahun berkas sumber | 100% | `2016` |
| `tender_id` | ID tender di LPSE | 100% | `10984255` |
| `title` | Nama paket | 100% | `Belanja Alat Tulis Kantor` |
| `status` | Status tender; selalu `complete` | 100% | |
| `status_details` | Catatan status; sering berisi teks kosong seperti `None \| None` | 12,4% | `Tidak ada peserta yang lulus evaluasi penawaran` |
| `main_category` | Kategori utama: `works` (konstruksi), `goods` (barang), `services` (jasa) | 100% | Kategori 2020 **tidak andal**: 69.300 dari 75.768 berlabel placeholder |
| `additional_categories` | Kategori tambahan (array) | 23,6% | |
| `item_classification` | Klasifikasi LPSE; `kgr_nama` adalah placeholder dari sumber | 100% | `Pekerjaan Konstruksi` |
| `date_published`, `tender_start_date` | Tanggal publikasi dan mulai tender | 100% | |
| `tender_min_value` | **HPS** (OCDS `tender.minValue`) | 100% | |
| `currency` | Selalu `IDR` | 100% | |
| `buyer_id` | **Kode K/L/PD pembeli** | **81,0%** | `K18` |
| `buyer_name`, `buyer_classification`, `buyer_unit_name` | Nama instansi, jenisnya, dan satuan kerjanya, persis seperti di sumber | 80–84% | `DINAS PEKERJAAN UMUM …` |
| `procuring_entity_id`, `procuring_entity_name` | LPSE pelaksana | 100% | `LPSE Kementerian PUPR` |
| `kode_rup` | Kode RUP, dari `relatedProcesses` | 19,5% | `43480353` |
| `ingestion_run_id` | Provenance | 100% | |

### `ocds_awards`

Berisi 1.086.425 baris, satu penetapan pemenang per tender.

| Kolom | Arti | Terisi |
|---|---|---|
| `ocid`, `award_id` | Kunci | 100% |
| `award_date` | Tanggal award. **Di sumber ini sama dengan tanggal rilis data, jadi tidak bisa dipakai untuk menghitung durasi tender.** | 99,9% |
| `title` | Nama paket | 100% |
| `value_amount`, `currency` | **Nilai penetapan pemenang** (bukan kontrak, bukan pembayaran), IDR | 100% |

### `ocds_award_suppliers`

Berisi 1.086.441 baris, satu per pemenang per award. Hanya 14 award yang punya lebih dari satu pemenang (konsorsium).

| Kolom | Arti | Terisi |
|---|---|---|
| `ocid`, `award_id` | Kunci ke award | 100% |
| `supplier_id` | ID penyedia dari LPSE (stabil) | 100% |
| `supplier_name` | Nama penyedia, persis seperti di sumber; satu ID bisa punya beberapa ejaan | 100% |

### `ocds_plans`

Berisi 216.949 baris: tahap perencanaan yang terhubung ke tender lewat kode RUP. 95,6% berasal dari berkas 2021–2023, 8.905 dari berkas 2020, dan 531 dari berkas berlabel `1970` (tanggal sumber yang rusak).

| Kolom | Arti | Terisi |
|---|---|---|
| `ocid` | `ocds-20h3g7-RUP-{tender_id}-{kode_rup}` | 100% |
| `release_id`, `release_date`, `date_quality`, `source_file` | Sama seperti `ocds_tenders` | 100% |
| `kode_rup`, `tender_id` | Kunci penghubung ke SiRUP dan ke tender | 100% |
| `title` | Nama paket RUP | 100% |
| `budget_id` | ID anggaran (MAK) | 100% |
| `budget_amount` | **Pagu** paket RUP itu | 100% |
| `budget_source` | `APBN`, `APBD`, `APBDP`, … | 100% |
| `budget_year` | Tahun anggaran | 100% |
| `buyer_id`, `buyer_name`, `buyer_unit_name` | Pembeli | 99–100% |
| `procuring_entity_id`, `procuring_entity_name` | LPSE | 100% |

Satu tender konsolidasi bisa menggabungkan beberapa paket RUP, tetapi `budget_amount` hanya memuat pagu **satu** paket. Karena itu, perbandingan award dengan pagu tidak dipakai sebagai indikator (lihat `data-coverage.md`).

## 7. SiRUP: rencana paket 2026–2027

### `sirup_packages`

Berisi 10.000 baris: 5.000 paket penyedia terbaru untuk TA 2026 dan 5.000 untuk TA 2027. **Ini cakupan parsial.** SiRUP memuat 3,7 juta paket untuk TA 2026. Hasil `GET /v1/rup` selalu menyertakan `coverage`.

| Kolom | Arti | Terisi | Contoh |
|---|---|---|---|
| `kode_rup` | Kode RUP (kunci utama, urutan global) | 100% | `69432491` |
| `tahun_anggaran` | Tahun anggaran | 100% | `2026`, `2027` |
| `nama_paket` | Nama paket | 100% | |
| `pagu` | **Pagu** (rencana) | 100% | |
| `kldi_id` | **Kode K/L/PD** | 100% | `L47` |
| `kldi_name`, `satker_id`, `satker_name` | Nama instansi dan satuan kerja (ID satker adalah nomor internal SiRUP) | 100% | |
| `lokasi` | Lokasi mentah | 100% | `Jawa Timur, Surabaya (Kota)` |
| `lokasi_provinsi`, `lokasi_kabkota` | Hasil parsing, hanya jika paket punya tepat **satu** lokasi | 99,8% | `Jawa Timur`, `Surabaya (Kota)` |
| `jenis_pengadaan` | Jenis pengadaan | 100% | `Barang`, `Jasa Lainnya`, `Pekerjaan Konstruksi` |
| `metode` | Metode pemilihan | 100% | `Pengadaan Langsung`, `E-Purchasing`, `Dikecualikan` |
| `sumber_dana` | Sumber dana mentah; bisa berisi beberapa nilai dipisah koma | 100% | `APBN`, `APBD` |
| `pemilihan`, `pemilihan_month` | Bulan rencana pemilihan, dalam bentuk teks mentah dan tanggal | 100% | `January 2027` |
| `is_pdn`, `is_umk` | Ditandai Produk Dalam Negeri / Usaha Mikro-Kecil | 100% | |
| `raw` | Baris JSON lengkap dari sumber | 100% | |
| `first_seen_run_id`, `last_seen_run_id`, `fetched_at` | Provenance | 100% | |

### `sirup_package_details`

Rincian satu paket, diambil **saat dibuka** (`GET /v1/rup/{kode_rup}`) lalu disimpan 24 jam. Jumlah barisnya bergantung pada paket yang pernah dibuka.

| Kolom | Arti |
|---|---|
| `kode_rup`, `status` | `ok` atau `not_found`. SiRUP menjawab 200 dengan halaman kosong untuk kode yang tidak ada. |
| `fetched_at`, `source_url`, `html_sha256`, `parser_version` | Provenance halaman |
| `nama_paket`, `kldi_name`, `satker_name`, `tahun_anggaran` | Identitas paket |
| `lokasi` | JSON `[{provinsi, kabupaten_kota, detail}]` |
| `volume`, `uraian`, `spesifikasi` | Teks bebas dari halaman paket |
| `is_pdn`, `is_umk`, `pra_dipa` | Penanda |
| `sumber_dana` | JSON `[{sumber_dana, tahun_anggaran, klpd, mak, pagu}]` |
| `jenis_pengadaan` | JSON `[{jenis, pagu}]` |
| `total_pagu`, `metode_pemilihan` | Total pagu dan metode |
| `pemanfaatan`, `jadwal_kontrak`, `jadwal_pemilihan` | JSON `{mulai, akhir}`, berupa label bulan |
| `tanggal_umumkan` | Tanggal pengumuman, teks mentah |

## 7b. INAPROC: realisasi per paket/pesanan

Sumbernya tabel "Realisasi" di data.inaproc.id. **Download CSV** dilakukan manual oleh tim per instansi per tahun, lalu diimpor oleh job `inaproc:realisasi` (lihat `data-acquisition.md` S3). Pada 18 Des 2026 baru Kab. Tegal 2025 yang dimuat.

### `inaproc_realisasi_lines`

Satu baris CSV = satu baris tabel. Kab. Tegal 2025 berisi 8.507 baris.

| Kolom | Arti | Terisi (Tegal 2025) |
|---|---|---|
| `institution_name` | `nama_instansi` mentah, mis. `KAB. TEGAL` | 100% |
| `institution_code` | Kode K/L/PD hasil pencocokan pasti; `null` = belum tersambung | 100% |
| `satker_raw`, `satker_name`, `satker_code` | Satuan kerja: teks mentah, nama, dan kode (mis. `1.02.0.00.0.00.02.0000`) | 100% / 100% / sebagian |
| `kode_paket` | ID paket atau pesanan di INAPROC. **Tidak unik**: pesanan e-Katalog 5.0 punya satu baris per barang. | 100% |
| `kode_rup_raw`, `kode_rups` | Kode RUP, mentah dan sebagai array (bisa lebih dari satu) | 99,9% |
| `year` | Tahun anggaran | 100% |
| `sumber_transaksi` | `E-Katalog Versi 5.0`, `E-Katalog Versi 6.0`, `Non Tender`, `Tender`, `Pencatatan Non Tender`, `Pencatatan Swakelola`, … | 100% |
| `sumber_dana` | `APBD`, `BLUD`, `APBDP`, `APBD;APBDP`, … | 100% |
| `supplier_name` | Nama penyedia mentah, **tanpa ID** | 98% |
| `metode_pengadaan`, `jenis_pengadaan` | Metode dan jenis pengadaan; penulisan jenis berbeda per sistem (`Barang` vs `Pengadaan Barang`) | 100% / 97% |
| `nama` | Nama paket. Untuk pesanan e-Katalog 5.0 multi-baris: **nama barang**. | 100% |
| `status_paket`, `tahapan_pengadaan` | Status mentah per sistem asal (mis. `COMPLETED`, `PAYMENT OUTSIDE SYSTEM`, `KONTRAK SELESAI`) dan tahapannya | 100% |
| `is_tahun_jamak`, `informasi_tahun_jamak` | Penanda kontrak tahun jamak dan keterangannya | 100% / 29% |
| `nilai_pagu` | Pagu (rencana); sering 0 pada baris katalog | 100% |
| `total_nilai` | **Nilai tercatat** paket atau baris | 100% |
| `nilai_pdn`, `nilai_umk` | Bagian nilai untuk Produk Dalam Negeri dan Usaha Mikro-Kecil | 98% |
| `line_no`, `lines_in_order` | Urutan baris dalam pesanan yang sama (`sumber_transaksi` + `kode_paket`) | 100% |
| `file_sha256`, `source_row`, `ingestion_run_id` | Provenance: file asal, nomor baris di CSV, dan run impor | 100% |

### `inaproc_realisasi_files` dan `inaproc_realisasi_scopes`

- `inaproc_realisasi_files`: setiap file yang sudah diimpor (`sha256`, nama file, `downloaded_at` dari cap waktu di nama file, jumlah baris, dan run impor).
- `inaproc_realisasi_scopes`: untuk setiap (instansi, tahun, sumber transaksi), file mana yang sedang dipakai, beserta jumlah baris dan totalnya. Inilah **cakupan** sumber ini (`GET /v1/realization/coverage`).

## 8. Tabel turunan (materialized view)

Tabel-tabel ini disegarkan setelah setiap impor OCDS (`REFRESH … CONCURRENTLY`) dan hanya memakai tender dengan `date_quality = 'ok'`.

| View | Isi | Aturan |
|---|---|---|
| `ocds_award_facts` | Satu baris per pemenang per award (1,08 juta), berisi `buyer_id`, `main_category`, `year`, `supplier_id`, `attributed_value` | Untuk award dengan beberapa pemenang, `attributed_value` = nilai award ÷ jumlah pemenang, supaya total nilai tidak terhitung dua kali |
| `ocds_yearly_stats` | Per tahun dan kategori: `tenders`, `tenders_with_buyer`, `award_value`, `tender_min_value` | Dasar grafik tren nasional |
| `ocds_supplier_summary` | Per penyedia (156.031): `name` (ejaan terbanyak), `name_variants`, `awards`, `award_value`, `buyers`, `first_year`, `last_year` | Dikelompokkan per `supplier_id`, bukan per nama |
| `ocds_buyer_indicators` | Per instansi (683), periode **2017–2023**: `tenders`, `award_value`, `with_hps`, `near_hps`, `above_hps`, `with_pagu`, `above_pagu`, `suppliers`, `top1_share`, `hhi` | Dasar `/v1/indicators`. `near_hps` = award ≥ 99% HPS. `top1_share` dan `hhi` dihitung dari `attributed_value`. `with_pagu`/`above_pagu` disimpan untuk analisis tetapi **tidak** dipakai sebagai indikator. |

## 9. Data yang tidak tersedia

Hal-hal ini sering diasumsikan ada, padahal **tidak ada** di data publik yang dipakai PRISM. Karena itu, fitur yang membutuhkannya sengaja tidak dibuat.

| Yang tidak ada | Akibatnya |
|---|---|
| Jumlah peserta atau penawar tender (`numberOfTenderers`, `bids`) | Tidak ada indikator "tender satu peserta" |
| Metode pengadaan di OCDS (`procurementMethod`) | Tidak ada analisis metode untuk tender 2014–2023. Metode hanya ada di SiRUP, yang cakupannya parsial. |
| Tanggal award yang sebenarnya (`award_date` = tanggal rilis data) | Tidak ada indikator durasi tender |
| Nilai kontrak akhir, adendum, dan pembayaran | Nilai award tidak boleh disebut "nilai kontrak" atau "belanja" |
| Harga satuan, jumlah, dan spesifikasi barang yang bisa dibandingkan | Tidak ada perbandingan harga e-Katalog atau harga pasar |
| Data per paket setelah 2023 (OCDS) | Tren tender berhenti di 2023. Agregat LKPP hanya ada untuk 2025. |
| Realisasi per paket untuk semua instansi | Tersedia di data.inaproc.id, tetapi CSV hanya bisa diunduh manual per instansi per tahun. Yang dimuat hanya instansi yang sudah diunduh. |
| Jumlah dan harga satuan barang per pesanan | Hanya ada di halaman detail pesanan e-Katalog 6.0 di INAPROC, satu halaman per pesanan, tanpa ekspor massal. Belum ada perbandingan harga satuan. |
| Geometri batas wilayah | Peta harus memakai GeoJSON dari sumber berlisensi jelas; disediakan web |
| Kode instansi untuk 19% tender OCDS (kebanyakan 2014–2016) | Tender tersebut tidak masuk profil instansi. Grafik instansi dimulai 2017. |
