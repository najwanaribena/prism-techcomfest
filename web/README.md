# PRISM Web (`web/`)

Antarmuka web untuk mengeksplorasi dan menganalisis data pengadaan publik Indonesia menggunakan kontrak **PRISM Data API** (`../data-pipeline/docs/api-interface.md`, v0.4). Dibangun dengan **React + Vite + TypeScript + Tailwind CSS + Recharts**.

> Aplikasi ini adalah lapisan analisis di atas data publik, bukan marketplace dan bukan alat menuduh.

## Menjalankan Proyek

```bash
npm install
npm run dev
```

Secara default (saat `VITE_API_BASE_URL` kosong), aplikasi berjalan dalam **mode snapshot offline** memakai respons asli API dari 17 Desember 2026 (`src/data/fixtures/`).

### Menghubungkan ke Server API Aktif

1. Salin `.env.example` menjadi `.env`.
2. Isi satu variabel lingkungan:

```env
VITE_API_BASE_URL=https://<domain-mini-pc>/v1
VITE_API_KEY=<isi-jika-server-mengaktifkan-API_KEYS>
```

(Untuk pengembangan lokal: `http://localhost:8000/v1`. Jangan commit file `.env` ke git.)

3. Jalankan ulang `npm run dev` atau `npm run build`. Lencana di header akan otomatis berubah menjadi **API Aktif**.

## Halaman & Endpoint yang Terintegrasi

| Rute | Endpoint API | Keterangan |
| --- | --- | --- |
| `#/` | `/stats/tenders-yearly`, `/rup` | Beranda ringkas, peta waktu ketersediaan data, pratinjau tren 2014–2023 & RUP terbaru |
| `#/dashboard` | `/stats/tenders-yearly`, `/rup` | Tren nasional tender/award per kategori (tanda 2020* & 2024†), cakupan SiRUP, feed RUP |
| `#/instansi` & `#/instansi/{code}` | `/institutions`, `/institutions/{code}`, `/tender-stats`, `/top-suppliers`, `/rup-summary`* | Cari K/L/PD, RUP vs realisasi & PDN 2025, tren tender (mulai 2017), penyedia teratas & indikator konsentrasi (HHI, Top-1, Top-5), serta ringkasan rencana RUP parsial |
| `#/peringkat` | `/institutions/rankings`* | Papan peringkat instansi 2025 menurut rasio realisasi ÷ RUP atau porsi PDN, dengan filter jenis instansi & urutan |
| `#/tender` & `#/tender/{ocid}` | `/tenders`, `/tenders/{ocid}` | Filter server & paging, detail jejak RUP → tender → pemenang, selisih pagu vs award |
| `#/rup` & `#/rup/{kode_rup}` | `/rup`, `/rup/{kode_rup}`, `/rup/facets`* | Explorer RUP TA 2026–2027, dropdown filter dinamis dengan jumlah paket + sumber dana, banner cakupan parsial, cek langsung kode RUP (menangani semua 5 `detail_status`) |
| `#/penyedia` & `#/penyedia/{id}` | `/suppliers`, `/suppliers/{id}` | Cari penyedia, tren nilai per tahun, variasi nama, instansi pembeli utama |
| `#/sumber` | `/meta/sources` | Daftar sumber, lisensi, pembaruan terakhir, dan perbedaan jenis nilai uang |

### Contoh ID untuk Dicoba di Mode Snapshot Offline

- Instansi: `D142` (Pemerintah Daerah Kabupaten Tegal)
- Tender: `ocds-20h3g7-10000065` (terhubung ke RUP `43480353` & penyedia `298064-1`)
- RUP: `43480353` (terhubung ke OCDS) atau `69436151` (TA 2027)
- Penyedia: `298064-1` (`PT. ANDALAN REREKA CONSULTINDO`)

## Catatan Keterbatasan & Fitur yang Belum Tersedia

Dicatat di dokumentasi (tidak ditampilkan sebagai bagian terpisah di UI):
- **Perbandingan harga e-Katalog / pasar:** menunggu pembacaan syarat & ketentuan e-Katalog V6 dan data produk.
- **Realisasi per paket, e-purchasing, & penyedia 2024–2026:** menunggu file CSV unduhan manual dari `data.inaproc.id`.
- **Peta sebaran per provinsi:** belum ada data geometri batas wilayah yang lisensinya diverifikasi.
- **Endpoint v0.4 yang sudah terhubung:** `/institutions/rankings`, `/institutions/{code}/rup-summary`, dan `/rup/facets` (termasuk header opsional `X-API-Key` lewat `VITE_API_KEY`).

## Atribusi

Data tender: OCDS Indonesia oleh Indonesia Corruption Watch / opentender.net, lisensi [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
