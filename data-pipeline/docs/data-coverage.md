# Cakupan Data

Angka di bawah dihitung dari database setelah impor pada 17 Desember 2026. Ulangi dengan query yang sama setelah setiap impor besar.

## OCDS ICW (sumber S1), tender + award

- **1.086.425 proses tender**. Semuanya punya tepat 1 award. Tidak ada proses dengan lebih dari 1 award.
- **156.105 ID penyedia**.
- **216.949 record rencana (RUP)**, hanya untuk 2020–2023 (dan 531 record bertanggal 1970).
- Ukuran DB setelah impor: sekitar 1,3 GB.
- Waktu impor penuh: sekitar 5,5 menit, ditambah sekitar 19 detik untuk refresh ringkasan.

| Tahun (tanggal release) | Tender | Tanpa buyer | Nilai award (Rp triliun) |
|---|---|---|---|
| 2013 | 574 | 574 (100%) | 0,97 |
| 2014 | 99.802 | 75.159 (75%) | 129,19 |
| 2015 | 144.890 | 76.452 (53%) | 261,95 |
| 2016 | 145.107 | 45.755 (32%) | 316,53 |
| 2017 | 125.019 | 5.804 (5%) | 313,62 |
| 2018 | 117.770 | 1.811 (2%) | 301,62 |
| 2019 | 115.354 | 253 | 290,25 |
| 2020 | 75.768 | 296 | 272,61 |
| 2021 | 96.396 | 325 | 259,13 |
| 2022 | 85.865 | 192 | 300,27 |
| 2023 | 75.619 | 7 | 269,79 |
| 2024 | 2.629 | 46 | 9,16 (sangat tidak lengkap) |
| 2010/2012/2025 | 5 | — | — |
| Tanggal kosong (file "undated") | 1.626 | 5 | — |
| Tanggal mustahil (file "2120") | 1 | — | — |

### Konsekuensi untuk aplikasi

- **Per instansi:** angka sebelum 2017 tidak lengkap karena buyer kosong. Kosongnya tersebar tidak merata, jadi tren per instansi sebaiknya dimulai dari **2017**. Record tanpa buyer hanya punya LPSE (`procuring_entity_name`), dan **LPSE bukan buyer**, karena satu LPSE melayani banyak instansi.
- **Nasional:** tren 2014–2023 bisa ditampilkan, asal disertai catatan bahwa yang dihitung hanya tender yang sampai ke tahap award.
- **2024 ke atas:** praktis kosong di OCDS. Perlu sumber lain (Realisasi INAPROC, SiRUP).
- **Buyer tidak ada di master LKPP:** 4.983 tender punya `buyer_id` yang tidak ada di `/api/klpd`. Contohnya D203, D71–D75 (nama kosong), L22 Badan SAR Nasional, dan I99 SKK Migas. Kemungkinan kode lama atau instansi yang sudah berubah. Statusnya belum terhubung, dan tidak ditebak.
- **Kode RUP:** 211.661 tender (19%) punya kode RUP, dan **semuanya** ditemukan di record rencana OCDS. Tender sebelum 2020 tidak punya tautan ke RUP.
- **`tender_min_value`:** ada 819 award yang nilainya **melebihi** `tender_min_value`. Kebanyakan dari 2014–2017: 2014 = 126, 2015 = 199, 2016 = 145, 2017 = 124, 2018 = 109, lalu turun ke 1 di 2023. Jadi anggapan bahwa field ini "HPS" tidak selalu berlaku untuk data lama. Field ini tetap diberi label "dugaan HPS".
- **Kategori 2020 tidak bisa diandalkan:** 69.300 dari 75.768 tender 2020 punya `item_classification = "kgr_nama"` (placeholder template dari ekspor sumber), dan semuanya diberi kategori `services`. Nilai mentah dibiarkan apa adanya, tanpa ditebak. Grafik per kategori harus menandai 2020, atau tidak menampilkan kategori untuk tahun itu. Di 2019 ada 3.274 kasus serupa dan di 2021 ada 195.
- **Award bersama (KSO):** 14 award dimenangkan beberapa penyedia. Di ringkasan per penyedia, nilainya dibagi rata.
- **Tanggal award = tanggal rilis.** Di 2017–2023, `awards[].date` **100%** sama dengan `release.date`. Belum bisa dipastikan bahwa itu tanggal penetapan pemenang yang sebenarnya, jadi tidak dipakai untuk indikator durasi tender.
- **Award "melebihi pagu" hampir selalu tender konsolidasi.** Ada 6.181 award yang lebih besar dari pagu catatan perencanaannya (kode RUP + ID tender sama), dan 6.170 di antaranya juga punya HPS di atas pagu. Contohnya Kab. Tegal 2022: pagu Rp196 juta, tender "Konsolidasi Pemeliharaan Berkala Jalan" Rp2,3 miliar. Satu tender menggabungkan beberapa paket RUP, sedangkan record perencanaan OCDS hanya menyimpan pagu satu paket. Rasio award ÷ pagu karena itu **tidak dipakai** sebagai indikator.

### Indikator "perlu ditinjau" (`/v1/indicators`, `/v1/institutions/{code}/indicators`)

- Periode 2017–2023, tender berpemenang dengan instansi pembeli diketahui: 683.103 tender dari 683 instansi (view `ocds_buyer_indicators`).
- Dua indikator: **nilai pemenang ≥ 99% perkiraan HPS** dan **porsi nilai award penyedia teratas** (dengan HHI). Setiap instansi dibandingkan dengan instansi sejenis. Status `review` = 10% teratas kelompoknya, di atas median, minimal 20 data.
- Sebaran per jenis instansi (instansi dengan ≥ 50 tender): median "dekat HPS" kabupaten 21%, kota 15%, kementerian 16%; median porsi penyedia teratas kabupaten 6%, lembaga 13%. Perbedaan ini alasan pembandingan per kelompok sejenis.
- Pada 17 Des 2026: 61 instansi berstatus `review` untuk "dekat HPS", dan 70 untuk "porsi pemenang terbesar".

## LKPP (sumber S4)

- 649 K/L/PD di master: 541 D, 52 L, 35 K, 15 I, 5 P, 1 N.
- CSV agregat 2025: 658 nama instansi. **655 terhubung** ke kode (17 Des 2026): 602 saat impor, 20 K/L baru lewat `aggregates:relink` setelah kodenya masuk master dari SiRUP, dan 33 lewat alias manual yang disetujui tim.
- Sebelum alias manual, **36 nama belum terhubung**. Sekarang tinggal 3 (BP2MI, BP Haji, Dewan Pertahanan Nasional), dan ketiganya tidak ikut di `/institutions/rankings`. Isi 36 nama itu:
  - ejaan berbeda dari daftar resmi, misalnya "Kabupaten Gunungkidul", "Kota Pare-Pare", "Kabupaten Tolitoli";
  - provinsi baru di Papua;
  - beberapa K/L baru yang belum muncul di SiRUP.

  Ini harus dipetakan **manual** oleh tim (`institution_aliases.method = 'manual'`), bukan dengan kemiripan nama.
- Kandidat untuk 34 dari 36 nama ada di `src/curation/lkpp-manual-aliases.csv`. Kodenya diambil dari SiRUP (`idKldi` paket instansi itu), bukan dari kemiripan nama. Baris berlaku setelah kolom `approved=ya` diisi, lalu jalankan `lkpp:manual-aliases`.
  - 2 nama belum punya kandidat kode: BP2MI dan BP Haji. Keduanya punya realisasi 2025 dengan RUP 0, dan penerusnya tercatat terpisah.
  - Kemiripan nama terbukti menyesatkan. Contohnya: BRIN = L103, bukan K47; Kemenko Polkam = K50, bukan K14; Kementerian Pariwisata = K35, bukan K46.
- Realisasi bisa melebihi RUP. Contohnya K73 Kementerian Pekerjaan Umum 2025: RUP Rp53,1 T, realisasi Rp83,7 T. Angka ditampilkan apa adanya.

## SiRUP (sumber S2), paket RUP penyedia

- Pengumpulan dimulai 17 Desember 2026. Bootstrap: 5.000 paket terbaru untuk TA 2026 (dari 3.720.803 menurut SiRUP) dan 5.000 untuk TA 2027 (dari 73.654).
- Setelah itu worker berjalan tiap jam dan hanya mengambil paket baru. Cakupan per tahun ada di `coverage` pada `GET /v1/rup`. Pada 17 Des 2026 total di sumber tidak berubah antara ±19.40 dan 21.07 WIB, jadi indeks pencarian SiRUP tampaknya bertambah sekitar sekali sehari; worker tiap jam hanya memastikan paket baru cepat tertangkap.
- Perubahan pada paket yang sudah tersimpan tidak terambil oleh worker. Detail terbaru diambil saat paket dibuka (cache 24 jam).
- 21 kode K/L/PD di SiRUP belum ada di daftar LKPP. Semuanya K/L baru hasil restrukturisasi kabinet, misalnya K58 Kemendikdasmen, K74 Kemenhut, dan L112 Badan Gizi Nasional. Kode-kode itu ditambahkan ke master dengan sumber `sirup`.
- Kolom `lokasi`: paket dengan lebih dari satu lokasi (dipisah `|`) tidak dipecah ke provinsi/kab-kota.

## Data INAPROC Realisasi (sumber S3)

- Diimpor dari CSV yang diunduh manual **per instansi per tahun**, atau dihasilkan job harvest dashboard (`inaproc:harvest`, fetch HTTP bertanda tangan tanpa browser; lihat `data-acquisition.md`). Keduanya mengisi tabel dan cakupan yang sama. Cakupan terkini ada di `GET /v1/realization/coverage` dan di `/v1/overview` (`realization_packages`). Instansi yang belum diunduh/di-harvest berarti **belum dimuat**, bukan tidak ada belanja.
- Pada 18 Des 2026 baru Kab. Tegal 2025 yang dimuat: 8.507 baris, 4.078 paket/pesanan, Rp536,0 M. Angka ini 101,4% dari angka realisasi LKPP untuk instansi dan tahun yang sama.
  - Per sumber transaksi: E-Katalog 5.0 Rp218,4 M (744 pesanan, 5.173 baris barang), Non Tender Rp158,7 M, E-Katalog 6.0 Rp147,5 M (901 pesanan), Pencatatan Non Tender Rp8,1 M, Swakelola Rp2,4 M, Tender Rp1,0 M.
- **E-Katalog 5.0:** satu pesanan bisa terdiri dari banyak baris, satu per barang. `nama_paket` berisi nama barang dan `total_nilai` berisi nilai baris. Tidak ada jumlah dan harga satuan, jadi **jangan menampilkan nilai baris sebagai harga satuan**.
- **E-Katalog 6.0:** satu baris per pesanan. Rincian barang (produk, jumlah, harga satuan) hanya ada di halaman detail INAPROC; API memberi tautannya (`inaproc_url`). Untuk paket yang sudah diproses `inaproc:harvest-details`, rinciannya tersedia di `GET /v1/realization/{kode_paket}/detail` (tidak otomatis untuk semua paket). Detail Tender + jadwal juga tersedia lewat endpoint yang sama untuk sumber Tender.
- **Perbedaan kecil nilai mentah:** API dashboard dapat mengirim `nilai_pdn`/`nilai_umk` bernilai `null` pada sebagian baris E-Katalog 5.0 sedangkan CSV ekspor menulis `0`; nilai mentah dipertahankan apa adanya.
- **Penyedia:** CSV hanya berisi nama, tanpa ID. Pengelompokan penyedia hanya berdasarkan nama yang persis sama, jadi ejaan berbeda dihitung sebagai penyedia berbeda. 2% baris tidak punya nama penyedia (swakelola dan pencatatan).
- **Status** ditulis berbeda per sistem, mis. `COMPLETED`/`ON PROCESS`/`PAYMENT OUTSIDE SYSTEM` di e-Katalog 6.0 dan `KONTRAK SELESAI`/`PAKET SELESAI` di sistem lain. Nilai mentahnya ditampilkan apa adanya.
- `nilai_pagu` sering 0 pada baris katalog. `informasi_tahun_jamak` hanya terisi 29%.

## Belum diimpor

- CSV RUP INAPROC (S3). RUP per paket diambil dari SiRUP.
- Rincian barang per pesanan e-Katalog 6.0 untuk paket yang belum diproses `inaproc:harvest-details` (sumber tidak menyediakan ekspor massal; diambil per paket lewat halaman detail).
- e-Katalog (S5, menunggu S&K).
