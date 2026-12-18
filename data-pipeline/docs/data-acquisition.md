# Strategi Pengambilan & Pembaruan Data

Dokumen ini menjawab tiga pertanyaan: **bagaimana cara mengambil data dari setiap sumber, seberapa sering perlu diperbarui, dan seberapa berat bebannya.**

Status dan lisensi setiap sumber ada di [`data-source-audit.md`](data-source-audit.md). Kode sumber S1–S5 di bawah merujuk ke dokumen itu.

Semua angka beban di sini **hitungan dari hasil uji 17 Des 2026**, bukan janji. Asumsi ditandai jelas.

---

## 1. Ringkasan jawaban: on-the-fly, cache, atau worker per jam?

**Jawabannya campuran (hybrid). Tidak ada satu pola yang cocok untuk semua sumber.**

| Sumber | Pola | Frekuensi masuk akal | Kenapa |
|---|---|---|---|
| S1 OCDS | **Batch impor sekali** (cek ulang bulanan) | Bulanan | Datanya statis; publisher praktis berhenti di 2023 |
| S4 LKPP | **Batch impor**, cek metadata | Harian (1 request) | Dataset tahunan, jarang berubah |
| S2 SiRUP | **Worker per jam** (inkremental paket baru) + **on-demand + cache** untuk detail | **Per jam** untuk paket baru; detail TTL 24 jam | Ini satu-satunya sumber yang live dan bisa diambil inkremental dengan murah |
| S3 INAPROC | **Impor CSV manual** | **Harian paling cepat** | Sumbernya sendiri sinkron sekali sehari (sekitar 02.42 WIB). Ambil per jam tidak ada gunanya |
| S5 e-Katalog | Tidak dipakai | — | S&K belum terverifikasi |

**Apakah update per jam berat?**
- **Ringan** kalau yang diambil hanya paket baru SiRUP: sekitar 1–2 request per jam.
- **Sangat berat dan tidak etis** kalau ambil ulang semua data per jam: sekitar 89 ribu request dan 45 GB per hari. Hitungannya di bagian 3.
- Untuk sumber lain, per jam **tidak bermanfaat**, karena sumbernya sendiri tidak berubah per jam.

**Aturan untuk halaman web:** request pengguna **tidak boleh menunggu sumber eksternal**. Halaman selalu dibaca dari database kita, sehingga cepat. Ini penting karena fungsionalitas dan performa bernilai 30%. Fetch on-demand ke SiRUP hanya untuk melengkapi detail paket yang belum ada di cache, dengan timeout pendek. Kalau gagal, tampilkan data yang ada dan label "detail SiRUP belum tersedia".

---

## 2. Cara mengambil data per sumber

### S1 — OCDS ICW (batch)

1. Unduh per tahun: `https://data.open-contracting.org/en/publication/101/download?name={2014..2024}.jsonl.gz`. Atau unduh `full.jsonl.gz` (211 MB).
2. Simpan file mentah di `data/raw/ocds-icw/` (tidak di-commit) dan catat URL, tanggal unduh, ukuran, dan sha256.
3. Importer streaming baris demi baris:
   - Pisahkan **record rencana** (OCID `…-RUP-…`) dari **record tender**.
   - Buang atau tandai tanggal di luar 2008–tahun berjalan.
   - Upsert berdasarkan `ocid`.
   - Kode RUP diambil dari segmen terakhir `relatedProcesses[].identifier`.
4. Cek ulang bulanan: unduh ulang dan bandingkan sha256. Kalau sama, lewati.
5. Wajib: halaman Metodologi menampilkan atribusi ICW/opentender.net dan lisensi ODbL.

### S4 — Portal Satu Data LKPP (batch)

1. `GET https://data.lkpp.go.id/api/klpd` → tabel master `institutions` (kode + nama resmi).
2. `GET https://data.lkpp.go.id/api/search-datasets?offset=0&limit=50` → daftar dataset + `metadata_modified`.
3. Unduh CSV yang dipakai (`/api/download/{uuid}/{file}.csv`). Saat ini: Nilai Perencanaan & Realisasi 2025 dan Realisasi PDN 2025.
4. Pencocokan nama ke kode memakai aturan deterministik:
   - `KABUPATEN "Kabupaten X"` → `"Pemerintah Daerah Kabupaten X"` (sama untuk KOTA dan PROVINSI).
   - Hasilnya **602/658** cocok.
   - Sisanya masuk tabel **crosswalk manual** (`institution_aliases`) yang diisi tim dengan bukti, atau ditandai "belum terhubung".
5. Update: worker harian mengecek `metadata_modified` (1 request). Kalau berubah, unduh ulang.

### S2 — SiRUP (worker inkremental + on-demand)

Endpoint: `/sirup/caripaketctr/search` (lihat `scripts/audit/sirup_search.py` dan `sirup_order_test.py`).

**a) Worker per jam (paket baru):**

1. Untuk TA berjalan, dan TA berikutnya mulai sekitar Oktober: minta `order[0][column]=11` (kode RUP) `desc`, `length=1000`.
2. Berhenti ketika bertemu kode RUP yang sudah ada di database. Itu **titik checkpoint**.
3. Upsert semua baris baru ke `procurement_plans`, dengan `source='sirup'` dan `fetched_at`.
4. Jeda minimal 1 detik antar-request, maksimal sekitar 20 request per run. Setiap run dicatat di `ingestion_runs`.

**b) On-demand + cache (detail paket):**

1. Saat pengguna membuka detail paket yang belum punya detail SiRUP, atau detailnya lebih tua dari 24 jam, ambil `detailPaketPenyedia2020?idPaket={kodeRUP}` dengan timeout sekitar 3 detik.
2. Parse lokasi, MAK, jadwal, dan uraian, lalu simpan (raw HTML + kolom hasil parse).
3. Kalau gagal atau timeout, tampilkan data yang ada. Jangan sampai halaman error.

**c) Rekonsiliasi (perubahan dan pembatalan):**

- Worker inkremental **tidak menangkap** paket lama yang diubah, misalnya pagu direvisi atau paket dibatalkan.
- Solusinya: refresh mingguan untuk instansi yang "dipantau" atau paling sering dibuka. Caranya pencarian per instansi; format filter `kldi` belum diketahui, jadi sementara pakai `search[value]` nama instansi.
- **Jangan** mengambil ulang seluruh 4 juta paket.

### S3 — Data INAPROC (CSV manual)

**Realisasi: sudah ada importer** (job `inaproc:realisasi`, 18 Des 2026).

Cara mengunduh, oleh anggota tim di Chrome biasa:
1. Buka https://data.inaproc.id/realisasi.
2. Pilih **Tahun Anggaran**, **Jenis Instansi**, dan **Instansi**. Ketiganya wajib, karena Download CSV hanya bisa per instansi per tahun.
3. Biarkan **Sumber Transaksi = Semua sumber**, dan jangan pasang filter lain seperti satker, sumber dana, atau metode. Isi file menggantikan seluruh data instansi, tahun, dan sumber transaksi yang sama, jadi file yang difilter lebih sempit akan menghapus baris yang tidak ikut terunduh.
4. Klik **Download CSV**. File bernama `data_dashboard_realisasi_table_{YYYYMMDD_HHMMSS}_{id}.csv`. Waktu di nama file adalah UTC dan dipakai sebagai waktu unduh, jadi **jangan ganti nama filenya**.
5. Taruh file di `data/raw/inbox/inaproc/realisasi/`. Di mini PC: `~/Documents/prism-techcomfest/data-pipeline/data/raw/inbox/inaproc/realisasi/`.
6. Worker memeriksa folder itu tiap jam (menit ke-20). Untuk impor langsung: `docker compose exec worker node src/cli.ts run inaproc:realisasi`.

Yang dilakukan importer:
- Setiap file diimpor **sekali**, dikenali dari sha256-nya, dan tercatat di `inaproc_realisasi_files`.
- Header harus persis sama dengan ekspor Realisasi. File lain ditolak, dilaporkan di `ingestion_runs.message`, dan dibiarkan di folder.
- Isi file dikelompokkan per (instansi, tahun, sumber transaksi). Setiap kelompok **menggantikan** data kelompok yang sama, kecuali kalau yang tersimpan berasal dari unduhan yang lebih baru.
- `nama_instansi` (mis. `KAB. TEGAL`, `KOTA BANDUNG`, `PROVINSI DI YOGYAKARTA`, `KEMENTERIAN KESEHATAN`) dicocokkan ke kode K/L/PD dengan aturan pasti: nama persis, aturan pemda (`KAB.` → Kabupaten), lalu perbandingan tanpa titik dan spasi. Pada 36 nama ekspor yang terekam di bukti audit, semuanya tersambung. Nama yang tidak tersambung tetap disimpan dengan kode `null` dan tercatat di `institution_aliases` (`source_id = 'inaproc'`).

Validasi pada Kab. Tegal 2025:
- 8.507 baris dan 4.078 pesanan/paket.
- Total Rp536,0 M = **101,4%** dari realisasi LKPP untuk instansi yang sama (Rp528,4 M).

**RUP INAPROC:** belum ada importer. Data RUP per paket diambil dari SiRUP (S2).

**Rincian barang per pesanan e-Katalog 6.0** (produk, jumlah, harga satuan) **tidak ada di CSV**. Datanya hanya tampil di halaman detail tiap pesanan (lihat `data-source-audit.md` S3). API PRISM menautkan setiap pesanan ke halaman itu (`inaproc_url`). Untuk pesanan **e-Katalog 5.0**, CSV-nya sudah berisi satu baris per barang (nama barang + nilai baris), tanpa jumlah dan harga satuan.

**Yang tidak dilakukan:** crawler otomatis (headless atau headful) yang menyedot `/dashboard-api`. Endpoint ini sengaja menolak klien non-browser, dan volumenya sekitar 5 juta baris per tahun. Kalau butuh otomatisasi, ajukan permohonan resmi lewat https://data.lkpp.go.id/request-data.

### S5 — e-Katalog

Tidak diambil. Setelah S&K dibaca dan mengizinkan, maksimal sampel kecil per kategori dari halaman produk (bukan `/api/`), dengan jeda, dan berlabel "harga tayang".

---

## 3. Hitungan beban

### SiRUP

Hasil uji: 1.000 baris per request, sekitar 0,7 detik, sekitar 500 B per baris (JSON).

| Skenario | Request | Durasi (0,7 detik + jeda 1 detik) | Transfer |
|---|---|---|---|
| Ambil penuh 1 TA (2026: 3.720.803 paket) | 3.721 | sekitar 1,8 jam | sekitar 1,9 GB |
| Ambil penuh 3 TA (2024–2026) | sekitar 12.000 | sekitar 5,7 jam | sekitar 6 GB |
| **Ambil penuh tiap jam** | sekitar 89.000 per hari | — | **sekitar 45 GB per hari** ❌ |
| **Inkremental tiap jam**, rata-rata (3,72 juta ÷ 8.760 jam ≈ 425 paket baru per jam) | 1 per jam | kurang dari 2 detik | sekitar 0,2 MB per jam ✅ |
| Inkremental tiap jam, puncak (*asumsi*: input RUP menumpuk di Des–Feb, sekitar 5.000 paket per jam) | 5 per jam | sekitar 9 detik | sekitar 2,5 MB per jam ✅ |
| Detail on-demand | 1 per paket yang dibuka (cache 24 jam) | sekitar 0,5 detik | sekitar 25 KB per paket |

Kesimpulan:
- **Per jam aman kalau inkremental.**
- Ambil penuh sebaiknya tidak dilakukan sama sekali. Isi database dari OCDS dan CSV INAPROC, dan pakai SiRUP untuk yang baru dan untuk detail.

### Ukuran database (perkiraan kasar)

Perkiraan memakai sekitar 300–400 B per baris di PostgreSQL untuk kolom yang dipakai, ditambah indeks sekitar 50%.

| Data | Baris | Perkiraan |
|---|---|---|
| S1 OCDS 2014–2023 (tender + award + rencana) | sekitar 1,3 juta tender + 1,1 juta award + 0,2 juta rencana | sekitar 0,8–1,2 GB |
| S3 Realisasi, 1 TA penuh | sekitar 4,9 juta | sekitar 2–3 GB |
| S3 RUP, 1 TA penuh | sekitar 4,9 juta | sekitar 2–3 GB |
| S4 + master instansi | kurang dari 2 ribu | kecil |

Konsekuensinya untuk hosting:
- Free tier Postgres umumnya sekitar 0,5 GB, jadi **tidak cukup untuk data nasional penuh**. Pilih salah satu:
  - **Batasi cakupan.** Misalnya OCDS 2019–2023 nasional, ditambah S3 untuk beberapa provinsi atau instansi pilihan.
  - **Simpan agregat saja** untuk data nasional (rekap per instansi/tahun/kategori/metode), dan data per paket hanya untuk cakupan terbatas.
  - **VPS atau Postgres berbayar** dengan kapasitas lebih dari 10 GB.
- Halaman ringkasan dan grafik dibaca dari **tabel agregat atau materialized view** yang di-refresh setelah setiap impor. Jangan menghitung dari jutaan baris per request.

---

## 4. Jadwal worker yang diusulkan

| Job | Jadwal | Isi | Beban |
|---|---|---|---|
| `sirup:incremental` | Tiap jam | Paket baru TA berjalan (dan TA depan mulai Oktober), berhenti di checkpoint | 1–5 request |
| `lkpp:check` | Harian 04.00 WIB | Cek `metadata_modified`; unduh ulang kalau berubah | 1–3 request |
| `aggregates:refresh` | Setelah setiap impor + harian | Refresh materialized view untuk dashboard | Hanya di DB |
| `sirup:reconcile` | Mingguan | Refresh instansi yang dipantau | Puluhan–ratusan request, dengan jeda |
| `ocds:check` | Bulanan | Bandingkan sha256 file tahunan | Unduh sekitar 200 MB |
| `inaproc:realisasi` | Tiap jam (menit ke-20), hanya file baru | Impor CSV Realisasi yang diunduh tim ke folder inbox | Hanya baca folder lokal |

Setiap job harus:
- Idempotent (upsert berdasarkan ID sumber).
- Mencatat ke `ingestion_runs`: mulai, selesai, jumlah baris, error, sumber, dan checkpoint.
- Tidak berjalan bersamaan dengan dirinya sendiri (lock di DB, misalnya advisory lock PostgreSQL). Tidak perlu Redis.

Worker bisa berjalan sebagai cron di server yang sama, atau GitHub Actions terjadwal.

---

## 5. Risiko

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Endpoint SiRUP berubah atau diblokir | Worker inkremental dan detail on-demand berhenti | Aplikasi tetap jalan dari DB; tampilkan "terakhir diperbarui"; worker mencatat error |
| Cloudflare memblokir IP server hosting untuk SiRUP | Sama seperti di atas | **Uji dari server hosting** sebelum mengandalkan; fallback ke data yang sudah diimpor |
| CSV INAPROC dibatasi atau perlu login | Cakupan 2024–2026 berkurang | Unduh per filter sempit; ajukan permohonan resmi |
| Nama instansi tidak cocok ke kode | Agregat per instansi bolong | Crosswalk manual + label "belum terhubung"; jangan fuzzy |
| Lisensi ODbL (share-alike) | Database turunan publik harus ODbL | Cantumkan di Metodologi; ekspor data turunan dengan lisensi ODbL |
| Nama penyedia perorangan di S3 | Isu privasi | Jangan buat profil individu; fokus ke badan usaha dan instansi |

---

## 6. Fetch on-demand: dari server, bukan dari browser

- **Diuji 17 Des 2026:** SiRUP **tidak mengirim header `Access-Control-Allow-Origin`**, baik pada preflight `OPTIONS` maupun `GET`. Artinya browser pengguna **tidak bisa** membaca respons SiRUP langsung dari halaman kita, karena diblokir CORS.
- Karena itu semua fetch ke sumber eksternal dilakukan oleh **backend kita** (server ke server, tidak terkena CORS). Browser hanya memanggil API kita sendiri:
  - `browser → /api/paket/{kodeRUP}` (domain kita) → backend cek cache DB.
  - Kalau perlu, backend memanggil SiRUP → simpan ke DB → kirim ke browser.
- Tidak perlu server proxy terpisah. Endpoint backend itu sendiri yang berperan sebagai proxy + cache. Keuntungannya:
  - Rate limit dan jeda ke SiRUP bisa dikontrol.
  - Satu paket cukup diambil sekali untuk semua pengguna.
  - Provenance (`fetched_at`, URL) tercatat.
- Jangan pernah membuat endpoint "proxy bebas" yang meneruskan URL apa pun dari pengguna (risiko SSRF). Backend hanya memanggil URL SiRUP dengan pola tetap dan parameter tervalidasi (kode RUP numerik).

## 7. Hosting di mini PC

- Rencana: web, PostgreSQL, dan worker berjalan di mini PC milik tim. **Kapasitas disk tidak lagi membatasi**, jadi data nasional penuh (sekitar 10 GB atau lebih) bisa dimuat. Tetap pakai tabel agregat untuk halaman ringkasan agar cepat.
- Request ke SiRUP akan keluar dari IP rumah, sama seperti saat uji. Ini lebih kecil kemungkinannya diblokir Cloudflare dibanding IP datacenter.
- Yang perlu disiapkan:
  - **URL publik** (wajib menurut rulebook). IP rumah biasanya dinamis atau di belakang NAT ISP, jadi pakai tunnel (misalnya Cloudflare Tunnel) atau port-forward + DNS dinamis.
  - Aplikasi harus **bisa diakses selama penjurian (19–28 Des 2026)**. Listrik atau internet mati = aplikasi tidak bisa dinilai. Pertimbangkan UPS, auto-restart service, dan halaman status.
  - Backup database terjadwal ke luar mini PC.

## 8. Prioritas sebelum deadline (18 Des 2026, 23.59 WIB)

1. Impor **S4** (master instansi + agregat 2025) dan **S1** (OCDS; sesuaikan cakupan dengan kapasitas DB).
2. **S3**: unduh CSV Realisasi 2025 untuk cakupan yang dipilih (manual), lalu impor.
3. **S2**: detail on-demand + cache di halaman paket. Worker per jam itu **nice-to-have**, dan bisa ditunjukkan di demo sebagai "data rencana diperbarui tiap jam" kalau sempat.
