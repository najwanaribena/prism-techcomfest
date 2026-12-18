# PRISM

**Public Resource Intelligence & Spending Monitor**: cek ke mana uang pengadaan pemerintah Indonesia dibelanjakan.

**Demo:** https://prism.bohonpiner.site (bisa dibuka tanpa login)

PRISM menyatukan data pengadaan yang sudah terbuka untuk publik: **rencana**, **tender**, dan **realisasi**, per instansi. Setiap angka disertai sumber dan periodenya.

Karya untuk TECHCOMFEST 2027, kategori Web Application, sub-tema *Smart Governance & Public Service* (SDG 16).

## Fitur

- **Cari instansi**: kementerian, lembaga, dan pemda, lengkap dengan rencana, tender, dan realisasinya.
- **Peta**: bandingkan 38 provinsi dan 514 kabupaten/kota.
- **Rencana (RUP)**: paket pengadaan dari SiRUP.
- **Tender**: arsip tender dan pemenangnya, 2014–2023.
- **Realisasi**: transaksi per paket, termasuk rincian barang untuk pesanan E-Katalog 6.0.
- **Peringkat**: urutan instansi menurut belanja, PDN, dan serapan.
- **Forum**: diskusi tentang data. Butuh login untuk menulis.

## Struktur

| Folder | Isi |
|---|---|
| [`data-pipeline/`](data-pipeline/) | **Data API**: mengambil data dari sumber, menyimpannya di PostgreSQL, dan menyajikannya lewat API read-only. |
| [`web/`](web/) | **Aplikasi web**: tampilan, akun, dan forum, dengan database sendiri. Data pengadaan hanya diambil lewat Data API. |

Stack: TypeScript, Node 24, Hono, PostgreSQL/PostGIS, Next.js 15, React 19, Tailwind CSS, Docker Compose.

## Menjalankan

**1. Data API**

```bash
cd data-pipeline
cp .env.example .env            # isi POSTGRES_PASSWORD
docker compose up -d --build    # database kosong terisi otomatis dalam ±7 menit
```

Dokumentasi API: http://localhost:8000/docs

**2. Web**

```bash
cd web
cp .env.example .env            # isi WEB_DB_PASSWORD dan PRISM_API_KEY
docker compose up -d --build    # http://localhost:3000
```

Untuk mengisi forum dengan diskusi contoh (berlabel "Contoh"), jalankan `docker compose run --rm web-migrate node db/seed.mjs`.

Untuk development tanpa Docker, lihat [`web/README.md`](web/README.md).

## Sumber data

| Sumber | Data |
|---|---|
| SiRUP (LKPP) | Rencana pengadaan (RUP) |
| OCDS Indonesia (ICW / opentender.net) | Tender dan pemenang, 2014–2023 |
| Data INAPROC (LKPP) | Realisasi transaksi |
| Portal Satu Data LKPP | Daftar instansi, agregat rencana vs realisasi |

Data tender dari OCDS Indonesia oleh Indonesia Corruption Watch / opentender.net berlisensi [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

Cakupan dan keterbatasan tiap sumber: [`data-pipeline/docs/data-coverage.md`](data-pipeline/docs/data-coverage.md).

## Prinsip

- PRISM hanya menampilkan data publik. PRISM bukan marketplace dan bukan alat untuk menuduh siapa pun.
- Indikator memakai bahasa netral seperti "perlu ditinjau".
- Nilai dari tahap yang berbeda (rencana, tender, realisasi) tidak pernah dijumlahkan.
