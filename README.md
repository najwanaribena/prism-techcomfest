# PRISM: Public Resource Intelligence & Spending Monitor

PRISM adalah aplikasi web untuk menjelajahi dan menganalisis data pengadaan barang/jasa pemerintah Indonesia yang sudah terbuka untuk publik:

- rencana (RUP),
- tender dan pemenangnya,
- agregat realisasi per instansi.

PRISM adalah lapisan analisis di atas data publik. PRISM bukan marketplace dan bukan alat untuk menuduh pihak mana pun. Setiap angka disertai sumber, periode, dan cakupannya, dan indikator memakai bahasa netral.

Karya untuk TECHCOMFEST 2027, kategori Web Application, sub-tema *Smart Governance & Public Service* (SDG 16).

## Struktur repo

| Folder | Isi |
|---|---|
| [`data-pipeline/`](data-pipeline/) | **PRISM Data API**: pipeline ingestion (LKPP, SiRUP, OCDS ICW), PostgreSQL, dan API read-only dengan dokumentasi OpenAPI. TypeScript di Node 24 + Hono, dijalankan dengan Docker Compose. |
| `web/` | Aplikasi web PRISM *(sedang dibangun; stack dipilih tim web, kemungkinan Next.js)*: UI, halaman, serta login/signup dan fitur pengguna dengan database web sendiri. Data pengadaan diambil **hanya lewat Data API**. |

**Pembagian tanggung jawab.** Data API adalah backend untuk semua data dan analisis pengadaan, dan sifatnya publik serta read-only. Web memegang tampilan dan semua yang berkaitan dengan pengguna. Web tidak pernah membaca database data secara langsung, dan halaman publik tetap bisa dibuka tanpa login.

## Menjalankan Data API

```bash
cd data-pipeline
cp .env.example .env              # isi POSTGRES_PASSWORD
docker compose up -d --build      # db + migrate + api (:8000) + worker
docker compose logs -f worker     # database kosong terisi otomatis dalam ±7 menit
```

- Dokumentasi API: http://localhost:8000/docs
- Kontrak data untuk tim web: [`data-pipeline/docs/api-interface.md`](data-pipeline/docs/api-interface.md)
- Arsitektur & deploy: [`data-pipeline/docs/architecture.md`](data-pipeline/docs/architecture.md)
- Kamus data (arti kolom, keterisian, data yang tidak tersedia): [`data-pipeline/docs/data-dictionary.md`](data-pipeline/docs/data-dictionary.md)
- Cakupan & keterbatasan per sumber: [`data-pipeline/docs/data-coverage.md`](data-pipeline/docs/data-coverage.md)

## Sumber data & lisensi

| Sumber | Keterangan |
|---|---|
| Portal Satu Data LKPP | Daftar K/L/PD dan agregat rencana vs realisasi |
| SiRUP (LKPP) | Rencana Umum Pengadaan, paket baru diperiksa tiap jam |
| OCDS Indonesia | Indonesia Corruption Watch / opentender.net, lisensi **ODbL 1.0**. Data tender dan pemenang 2014–2023 yang diturunkan dari sumber ini tunduk pada ketentuan atribusi dan *share-alike* ODbL. |

Rincian sumber, cakupan, dan keterbatasannya ada di [`data-pipeline/docs/`](data-pipeline/docs/).
