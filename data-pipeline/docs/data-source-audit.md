# Audit Sumber Data

Diuji pada **17 Desember 2026** tanpa login, dengan volume request kecil. Tidak ada login, CAPTCHA, atau challenge yang diakali.

Dokumen ini menjawab tiga hal: **sumber apa saja yang ada, apa isinya, dan apakah boleh dan bisa diambil.** Cara mengambil data dan strategi update ada di [`data-acquisition.md`](data-acquisition.md).

Bukti uji ada di `docs/evidence/`, skrip untuk mengulang uji ada di `scripts/audit/`, dan sampel data ada di `data/samples/`.

---

## Ringkasan

| ID | Sumber | Penerbit | Isi | Tahun | Akses | Lisensi / ketentuan | Peran di aplikasi |
|---|---|---|---|---|---|---|---|
| **S1** | OCDS Registry, dataset ICW | Indonesia Corruption Watch (pihak ketiga), data asal LKPP | Rencana + tender + **award (pemenang)** per paket | 2014–2023 (2024 sangat sedikit) | ✅ Unduhan bulk resmi | **ODbL 1.0** | Data historis tender & pemenang |
| **S2** | SiRUP | LKPP | **RUP paket penyedia** per paket + detail (lokasi, MAK, jadwal) | 2013–2026, live | ✅ Endpoint JSON halaman publik (tidak terdokumentasi) | Tidak ada lisensi eksplisit; informasi publik | Rencana terkini + lokasi per paket |
| **S3** | Data INAPROC: RUP & Realisasi | LKPP | **RUP (penyedia + swakelola)** dan **Realisasi per paket**, termasuk **e-purchasing** dan nama penyedia | Minimal RUP 2026 & Realisasi 2025 terverifikasi | ⚠️ `/dashboard-api` perlu header signature (`x-request-time` + `x-secret`); tersedia juga **Download CSV** | S&K belum ditemukan | Realisasi & transaksi 2024–2026 |
| **S4** | Portal Satu Data LKPP | LKPP (Pusdatin) | **Master 649 K/L/PD**, agregat per instansi 2025 (RUP vs realisasi, PDN) | 2025 | ✅ API publik + CSV | S&K: data terbuka boleh diunduh/diolah, atribusi dianjurkan | Master instansi + kartu agregat |
| **S5** | Katalog Elektronik V6 | LKPP | Produk, **harga tayang**, satuan, stok, lokasi penjual | Saat ini | ⚠️ Halaman produk bisa; `/api/` dilarang robots; S&K terhalang Cloudflare | **Belum terverifikasi** | Belum dipakai |

### Kunci penghubung (terverifikasi)

```
                  kode K/L/PD (K38, D142, ...)
S1 buyer.id  ─────────────┬──────────── S2 idKldi
                          └──────────── S4 /api/klpd id

                  kode RUP (43480353, ...)
S1 relatedProcesses[].identifier ─── S2 id ─── S3 kode_rup (RUP & Realisasi)
   (format: ocds-20h3g7-RUP-{tenderId}-{kodeRUP})
```

- **Kode K/L/PD** di S1, S2, dan S4 identik. S3 dan CSV S4 hanya memuat **nama** instansi. Untuk itu ada aturan pencocokan deterministik, tanpa fuzzy matching: 602/658 baris CSV S4 cocok. Sisanya kebanyakan K/L baru hasil restrukturisasi kabinet, dan ditandai "belum terhubung".
- **Kode RUP** S1 ↔ S2: 5/5 sampel acak 2023 cocok (judul, instansi, tahun). S3 memakai field `kode_rup` yang sama.
- **Kode satker** di S3 muncul di dalam teks `nama_satker` ("INSPEKTORAT - 6.01.0.00.0.00.02.0000"). S2 memakai `idSatker` numerik internal. Keduanya **belum** terbukti bisa dihubungkan.
- **Identitas penyedia lintas sumber belum ada.** S1 memakai ID internal (`298064-1`), sedangkan S3 hanya memuat nama. Jangan menggabungkan penyedia berdasarkan nama.

### Jenis nilai: jangan dicampur

| Nilai | Sumber/field | Arti |
|---|---|---|
| Pagu RUP | S2 `pagu`, S3 RUP `total_nilai`, S3 Realisasi `nilai_pagu`, S1 `planning.budget.amount` | Rencana anggaran, **bukan belanja** |
| HPS (perkiraan) | S1 `tender.minValue` | **Dugaan** HPS: award ≤ minValue di 75.618/75.619 kasus dan minValue ≤ pagu. Tidak dikonfirmasi publisher |
| Nilai award | S1 `awards[].value.amount` | Nilai hasil pemilihan, bukan nilai kontrak |
| Nilai realisasi | S3 Realisasi `total_nilai` | Nilai paket/pesanan yang tercatat, **bukan harga satuan** |
| Harga katalog | S5 `price`/`priceWithTax` | Harga tayang, **bukan harga transaksi** |

---

## S1 — OCDS Registry: Indonesia (ICW)

- **Halaman:** https://data.open-contracting.org/en/publication/101
- **Penerbit:** Indonesia Corruption Watch via opentender.net (pihak ketiga). Data aslinya dari LKPP (SPSE/SiRUP).
- **Lisensi:** ODbL 1.0, dengan dua kewajiban:
  - **Atribusi** ke ICW/opentender.net.
  - **Share-alike**: database turunan yang dipublikasikan juga harus ODbL.
- **Pembaruan:** registry mengambil ulang tiap bulan (terakhir 3 Agustus 2026). Frekuensi update publisher: "-". Datanya **praktis berhenti di 2023**.
- **Format:** `/en/publication/101/download?name={tahun|full}.{jsonl.gz|csv.tar.gz|xlsx}`. Ukuran full 211 MB (gz). Per tahun 2014–2023 masing-masing 11–22 MB.
- **Uji:** 2023 (14,6 MB gz, 200 MB mentah) berisi **133.846 proses**. 2024 berisi 2.629 proses, 2025 berisi 1.
- **Profil 2023** (`scripts/audit/profile_ocds.py`):
  - Ada 75.619 proses tender lengkap (award + supplier + nilai) dan 58.227 record rencana (`ocds-20h3g7-RUP-…`).
  - 583 buyer, 28.491 ID supplier, maksimal 1 award per proses.
  - Kategori: works 56.025, services 15.967, goods 3.627.
  - 62.483 tender punya tautan kode RUP.
- **Kosong atau hampir kosong:**
  - Lokasi (0,1%).
  - Metode pengadaan.
  - Peserta tender.
  - Kontrak, dokumen.
  - NPWP penyedia.
- **Kualitas data** (catatan registry):
  - Tanggal typo sampai tahun 3020; ada file "1970" dan "2120".
  - Ada pihak yang sama dengan ID berbeda.
  - Sebagian kecil proses tanpa buyer atau nama supplier.

## S2 — SiRUP

- **Halaman:** https://sirup.inaproc.id/ (robots.txt: 404).
- **Endpoint yang diuji:**

| Endpoint | Hasil |
|---|---|
| `GET /sirup/caripaketctr/search?tahunAnggaran=…&draw&start&length&search[value]&order[0][column]&order[0][dir]&columns[i][data]…` (cookie sesi dari `/caripaketctr/index`, header `X-Requested-With`) | ✅ JSON |
| Jumlah paket penyedia per TA | 2023: 3.959.077 · 2024: 4.247.858 · 2025: 4.030.133 · 2026: 3.720.803 |
| `length=1000` | ✅ 1.000 baris, sekitar 0,7 detik, sekitar 500 B/baris |
| `order[0][column]=11` (`id` = kode RUP) `desc`/`asc` | ✅ Terurut. Ini memungkinkan **pengambilan inkremental paket baru** |
| `search[value]={kodeRUP}` | ✅ Tepat 1 hasil |
| Filter `kldi=D142` | ❌ `data: null`; format parameternya belum diketahui |
| `GET /sirup/rup/detailPaketPenyedia2020?idPaket={kodeRUP}` | ✅ HTML: lokasi (provinsi, kab/kota, alamat), uraian, spesifikasi, sumber dana + MAK, jenis, metode, jadwal, PDN/UMK |
| `/sirup/unduhctr/unduh` | Hanya panduan PDF, bukan dataset |

- **Field pencarian:** `id`, `paket`, `pagu`, `idKldi`, `kldi`, `idSatker`, `satuanKerja`, `lokasi`, `idsLokasi`, `jenisPengadaan`, `metode`, `sumberDana`, `pemilihan` (bulan), `isPDN`, `isUMK`, `pds`.
- **Batasan:**
  - Hanya **paket penyedia**; swakelola belum diuji.
  - Endpoint tidak resmi dan bisa berubah sewaktu-waktu.
  - Domain berada di balik Cloudflare. Akses dari IP datacenter (server hosting) **belum diuji**.

## S3 — Data INAPROC: RUP & Realisasi

- **Halaman:**
  - https://data.inaproc.id/rup?tahun=2026
  - https://data.inaproc.id/realisasi?tahun=2025
  - https://data.inaproc.id/profil-pengadaan
- **Akses:**
  - `curl` ke `/dashboard-api/*` → **403**.
  - Headless Chrome → diblokir Cloudflare ("Akses Ditolak").
  - **Chrome biasa (headful)** → terbuka normal **tanpa login** dan tanpa challenge. `user/info` = 401, artinya memang tidak perlu login.
  - Bukti: `docs/evidence/inaproc_rup_headful.json`, `inaproc_realisasi_headful.json`.
- **Waktu sinkron data:** "Data Tersinkron: 17 Des 26, 02.42 WIB" (`/dashboard-api/last-update`). **Indikasinya sinkron harian dini hari.** Ini baru 1 observasi.
- **RUP TA 2026:**
  - `jumlah_rup` **4.851.254**, total pagu Rp 1.150.283.258.874.467. Ini penyedia **+ swakelola**.
  - Field: `kode_rup`, `nama_paket`, `nama_instansi`, `nama_satker` (+kode satker), `tahun_anggaran`, `cara_pengadaan`, `metode_pengadaan`, `jenis_pengadaan`, `sumber_dana`, `produk_dalam_negeri`, `status_umk`, `is_multiyears_agg`, `total_nilai`.
- **Realisasi TA 2025:**
  - `jumlah_paket` **4.914.168**, total nilai Rp 741.441.166.213.533.
  - Field: `kode_paket`, `kode_rup`, `nama_paket`, `nama_instansi`, `nama_satuan_kerja`, `tahun_anggaran`, `sumber_transaksi`, `sumber_dana`, **`nama_penyedia`**, `metode_pengadaan`, `jenis_pengadaan`, `status_paket`, `tahapan_pengadaan`, `is_tahun_jamak`, `informasi_tahun_jamak`, `nilai_pagu`, `total_nilai`, `nilai_pdn`, `nilai_umk`.
  - `sumber_transaksi`: E-Katalog 5.0/6.0, E-Order DKI, Toko Daring, Tender (v5/v6), Non Tender (v5), Pencatatan Non Tender (v5), SimpelPencatatan, Pencatatan Swakelola (v5), SPSE ICB.
- **Rincian barang per pesanan e-Katalog: ADA (diverifikasi 18 Des 2026).**
  - Halaman `realisasi?kode={kode_paket}&detail_sumber=E-Katalog+6.0` memanggil `GET /dashboard-api/realisasi/detail/ekatalog?kode={kode_paket}`.
  - Isinya:
    - `pesanan`: instansi, satker, lokasi, dan `data_rup[]` (kode RUP, status, termin, pagu, total tagihan).
    - `barang[]`: `kode_produk` (UUID), `nama_produk`, `kode_kategori`, `nama_kategori`, **`harga_asli`, `harga_satuan`, `kuantitas`, `subtotal`**, `is_inovasi`.
  - Ini **harga transaksi per barang**, bukan harga tayang.
  - Hanya satu pesanan per permintaan, dan halaman detail tidak punya tombol unduh. Jalur ini **tidak** boleh di-crawl (lihat aturan di atas).
  - Bukti: `docs/evidence/inaproc_realisasi_ekatalog_detail.json`.
- **Download CSV:** klik otomatis tidak memicu unduhan apa pun, baik permintaan jaringan maupun dialog. Tombol ini perlu dicoba manual oleh tim: perlu login atau tidak, apa saja kolomnya, apakah ada batas baris, dan apakah ada ekspor rincian barang.
- **Belum diuji:**
  - Isi dan batas file **Download CSV** (perlu login atau tidak, dan jumlah baris maksimum).
  - Tahun lain selain RUP 2026 dan Realisasi 2025.
  - S&K penggunaan data.

## S4 — Portal Satu Data LKPP

- **Halaman:** https://data.lkpp.go.id/. URL lama `/dataset/` dan API CKAN `/api/3/action/*` sudah **404**.
- **S&K** (https://data.lkpp.go.id/tnc):
  - Data terbuka boleh diunduh, diolah, dan dimanfaatkan, termasuk untuk keperluan komersial.
  - Atribusi dianjurkan.
  - Dilarang mengambil data secara berlebihan.
- **Endpoint:**
  - `GET /api/search-datasets?offset=0&limit=50`: 45 dataset, semuanya publik, masing-masing 1 CSV di `/api/download/{uuid}/{file}.csv`.
  - `GET /api/klpd`: **649 K/L/PD** (D 541, L 52, K 35, I 15, P 5, N 1).
  - `GET /api/katalog-data/list`: metadata atribut.
- **Dataset yang berguna:**
  - Nilai Perencanaan dan Realisasi PBJ 2025 (658 baris per instansi).
  - Nilai Realisasi PDN 2025 (658 baris).
  - Jumlah produk tayang e-Katalog 2025: **12.428.076**.
- **Tidak berguna:** Data ITKP (kosong), Data Konsolidasi Pemda (semua sel `[TERBATAS]`), dan sisanya (indeks nasional, data internal LKPP).

## S5 — Katalog Elektronik V6

- **Halaman:** https://katalog.inaproc.id/
- **robots.txt:**
  - `Allow: /` untuk halaman produk.
  - **`Disallow: /api/`**, `/orders/*`, `/negotiation/*`, `/payment/*`, dan lain-lain.
  - Sitemap: `/sitemap/category/category-index.xml.gz`.
- **Halaman produk** (SSR Next.js) memuat:
  - Harga: `price`, `priceWithTax`, `taxablePrice`, `isRegionPrice`.
  - Satuan dan stok: `stockUnit`, `stock`, `minPurchase`.
  - `unitSold`.
  - `sellerLocation.paramId` (kode wilayah Kemendagri).
  - `tkdn`, `category`.
- **S&K:** https://bantuan.inaproc.id/hc/id-id/articles/10157833668111-… **tidak terbaca**. HTTP biasa mendapat 403, dan headless Chrome mendapat challenge Cloudflare. **Tim perlu membacanya manual.**
- **Status:** jangan dipakai sampai S&K terbaca. Kalau nanti diizinkan, hanya sampel kecil dengan label "harga tayang katalog".

## Belum diaudit

- data.go.id, BPS, DJPK, Geoportal BIG (batas wilayah untuk peta, perlu cek lisensi), dan dokumentasi OCDS.
