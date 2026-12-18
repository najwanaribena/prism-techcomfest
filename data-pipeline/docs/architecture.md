# Arsitektur PRISM Data API

## Gambaran besar

```
            sumber eksternal (LKPP, SiRUP, OCDS/ICW, CSV INAPROC)
                          │
                          ▼
  ┌──────────── worker (cron, Asia/Jakarta) ─────────────┐
  │  jobs.ts → pipelines/<sumber>/*.ts                   │
  │  - fetch sopan (UA tetap, jeda per host, timeout)    │
  │  - arsip file mentah ke data/raw + sha256            │
  │  - upsert idempoten + catat ingestion_runs           │
  └──────────────────────────┬───────────────────────────┘
                             ▼
                  PostgreSQL 18 + PostGIS (db)
                             ▲
  ┌──────────────────────────┴───────────────────────────┐
  │  Data API (Hono, read-only)  /v1/*  /docs            │
  │  - selalu menjawab dari DB, tidak menunggu sumber    │
  │  - (nanti) detail SiRUP on-demand + cache            │
  └──────────────────────────┬───────────────────────────┘
                             ▼
              backend/web aplikasi (terpisah, nanti)
```

- **Satu image, tiga peran:** `api` (`src/server.ts`), `worker` (`src/worker.ts`), dan CLI/`migrate` (`src/cli.ts`). Semuanya di folder `data-pipeline/`, project mandiri (package.json dan lockfile sendiri) di dalam satu repo bersama web, sesuai syarat lomba.
- **Tanpa Redis atau message broker.** Penjadwalan memakai `croner` di proses worker. Pencegah job dobel memakai advisory lock PostgreSQL (`lib/ingestion.ts`).
- **TypeScript dijalankan langsung oleh Node 24** (type stripping), tanpa langkah build. Karena itu, import memakai ekstensi `.ts` dan hanya sintaks yang bisa dihapus (tanpa `enum` atau parameter properties).

## Data model (saat ini)

| Tabel | Isi |
|---|---|
| `sources` | Daftar sumber + lisensi (di-seed oleh migration 0001) |
| `ingestion_runs` | Log setiap job: status, URL, path arsip, sha256, jumlah baris, checkpoint, error |
| `institutions` | Master K/L/PD dari LKPP `/api/klpd`; `code` = kunci yang sama dengan SiRUP `idKldi` dan OCDS `buyer.id` |
| `institution_aliases` | Nama instansi di sumber lain → kode, beserta metodenya (`exact`/`rule`/`manual`/`unmatched`) |
| `lkpp_aggregates` | Agregat per instansi per tahun dari CSV "Data Prioritas" LKPP (format long: `metric`, `value`) |
| `ocds_tenders`, `ocds_awards`, `ocds_award_suppliers` | Proses tender ICW, award, dan pemenang (ODbL). `buyer_id` = kode K/L/PD (bisa kosong, terutama 2014–2016) |
| `ocds_plans` | Record rencana (RUP) ICW 2020–2023, terhubung ke tender lewat `kode_rup` |
| `ocds_award_facts`, `ocds_supplier_summary`, `ocds_yearly_stats` | Materialized view untuk endpoint cepat; di-refresh `CONCURRENTLY` setelah impor |
| `inaproc_realisasi_files`, `inaproc_realisasi_scopes`, `inaproc_realisasi_lines` | Realisasi INAPROC dari CSV manual atau harvest dashboard; scope `(instansi, tahun, sumber transaksi)` diganti oleh unduhan/harvest terbaru, setiap file/artefak tercatat sha256 + path arsip |
| `inaproc_harvest_scopes` | Antrean & progres harvest dashboard per `(kode instansi, tahun)`: status, jumlah halaman/baris, file hasil, error terakhir (dipakai untuk resume/`--refresh`) |
| `inaproc_realisasi_details`, `inaproc_realisasi_ekatalog_items` | Respons detail paket hasil `inaproc:harvest-details`: detail E-Katalog 6.0 (header pesanan + baris barang dengan kuantitas/harga satuan/subtotal) dan detail Tender + jadwal; `has_detail=false` menandai sumber menjawab `null` |

Prinsip yang berlaku untuk semua tabel:
- **Nilai mentah sumber disimpan apa adanya**, dan normalisasi masuk kolom terpisah.
- **Setiap baris bisa ditelusuri** ke `ingestion_runs` (sumber, waktu ambil, file arsip).
- **Nama instansi tidak pernah dicocokkan secara fuzzy.** Pemetaan manual (`method = 'manual'`) dibuat tim dengan bukti, dan tidak akan ditimpa oleh aturan otomatis.

Tabel per vertical slice ditambahkan sebagai migration baru:
- paket RUP SiRUP + cache detail (0005–0006),
- indikator buyer OCDS (0007),
- realisasi INAPROC (0008),
- antrean harvest dashboard + detail paket (0009),
- permintaan harvest on demand + progres/pratinjau scope (0010).

**Harvest dashboard INAPROC.** Job `inaproc:harvest` dan `inaproc:harvest-details` (manual, lihat `data-acquisition.md`) memanggil langsung endpoint `/dashboard-api/*` data.inaproc.id dengan `fetch` Node dan header bertanda tangan (`x-request-time`, `x-secret = base64(reverse(time))`, lihat `src/pipelines/inaproc/dashboard-session.ts`): worker pool dengan concurrency terbatas (default 20, `--concurrency=N`), paginasi satu scope tetap berurutan lewat cursor, shared `RequestGate` untuk 429, tanpa browser/Chromium/Xvfb. API/worker container tidak memanggil sumber eksternal saat melayani request, kecuali dua detail per paket yang diambil live dengan batas waktu: detail SiRUP (`GET /v1/rup/{kode}`) dan detail paket INAPROC yang belum ada (`GET /v1/realization/{kode_paket}/detail`, `src/pipelines/inaproc/live-detail.ts`: ≤ ~4 dtk, de-dup per paket, maks 4 sekaligus, jeda 60 dtk setelah gagal, satu `ingestion_runs` per pengambilan). Detail paket hasil harvest diekspos lewat `GET /v1/realization/{kode_paket}/detail`.

**Harvest on demand.** Saat pengunjung membuka instansi/paket INAPROC yang belum dimuat, web memanggil `POST /v1/realization/harvest-requests`; API hanya menulis baris ke `inaproc_harvest_requests`. Service `harvester` (`Dockerfile.harvester`: image Node biasa tanpa Chromium, perintah `node src/cli.ts harvest-daemon`) mengambil permintaan satu per satu (`for update skip locked`), menjalankan `inaproc:harvest` (`--max-pages=400`) atau `inaproc:harvest-details --kode=…`, lalu menandai `done`/`failed`. Selama scope berjalan, progres per halaman dan pratinjau halaman pertama disimpan di `inaproc_harvest_scopes`; baris resmi tetap baru ditulis setelah seluruh tabel tervalidasi. Batas: antrean maks 30, 20 permintaan baru per IP per 10 menit di proxy web, dan limit `live` per klien di API.

## Menjalankan

```bash
cd data-pipeline
cp .env.example .env          # lalu ganti password
docker compose up -d --build  # db + migrate + api + worker
docker compose exec worker node src/cli.ts jobs                       # daftar job
docker compose exec worker node src/cli.ts run lkpp:institutions lkpp:aggregates
open http://localhost:8000/docs
```

Development tanpa Docker untuk API (DB tetap dari compose):

```bash
pnpm install
pnpm migrate
pnpm dev                      # node --watch, membaca .env di folder ini
pnpm test && pnpm typecheck
```

## Deploy ke mini PC

1. Install Docker + Compose, clone repo, `cd data-pipeline`, `cp .env.example .env`, lalu isi password yang kuat.
   - Kalau port `8000`/`5433` sudah dipakai di mesin itu, set `API_PORT` / `DB_PORT` di `.env` (di mini-pc-1: `8010` dan `5434`).
   - `data/raw/` harus milik user dengan uid 1000 (user `node` di container). Folder ini ikut ter-clone (`.gitkeep`). Kalau terlanjur dibuat Docker sebagai milik root, worker gagal dengan `EACCES ... mkdir '/data/raw/...'`. Perbaiki tanpa sudo: `docker run --rm -v "$PWD/data:/d" postgis/postgis:18-3.6 chown 1000:1000 /d/raw`.
2. `docker compose up -d --build`. Semua service ber-`restart: unless-stopped`, jadi ikut menyala lagi setelah reboot (selama Docker diaktifkan saat boot).
   - **Database kosong terisi sendiri.** Saat pertama menyala, worker menjalankan bootstrap untuk tabel yang masih kosong, dengan urutan: institusi LKPP, SiRUP, agregat LKPP + alias manual, lalu OCDS. Hasil uji 17 Des 2026 pada stack baru: sekitar 7 menit (OCDS ~6,8 menit, unduhan ~180 MB). Database akhirnya sekitar 1,8 GB. Siapkan disk ≥ 5 GB.
   - Pantau dengan `docker compose logs -f worker`. Selama OCDS belum selesai, endpoint tender dan penyedia mengembalikan daftar kosong.
   - Bootstrap bisa dijalankan manual dengan `docker compose exec worker node src/cli.ts bootstrap`. Tabel yang sudah berisi dilewati.
3. Port hanya terbuka ke `127.0.0.1`. Untuk URL publik, arahkan tunnel (mis. Cloudflare Tunnel) atau reverse proxy ke web (`127.0.0.1:3000`), dan ke API (`127.0.0.1:8000`) **hanya kalau browser perlu memanggil API langsung**.
   - **Web di Docker:** compose web bergabung ke jaringan `prism` (`networks.default: { name: prism, external: true }`) dan memanggil `http://api:8000/v1`. Jalankan data-pipeline lebih dulu, karena jaringan itu dibuat olehnya.
   - **API dibuka ke publik lewat tunnel/proxy:** set `TRUST_PROXY=1` di `.env`, supaya rate limit memakai IP pengguna asli (`CF-Connecting-IP` / `X-Forwarded-For`). Tanpa itu semua request terlihat datang dari tunnel (alamat privat) dan **tidak dibatasi**. Jangan set `1` kalau port API bisa dijangkau langsung, karena header itu bisa dipalsukan.
   - Batas bawaan: `RATE_LIMIT_PER_MIN=240` per IP, `RATE_LIMIT_LIVE_PER_MIN=30` untuk detail RUP live. Request dari alamat privat (server web, container lain) tidak dibatasi.
   - Database tidak pernah dibuka ke publik. Port `5433` hanya untuk host.
   - **API key (opsional):** `API_KEYS=web-<acak>,teman-<acak>` di `.env` (buat dengan `openssl rand -hex 24`), lalu `docker compose up -d api`. Sejak itu semua `/v1/*` butuh header `X-API-Key`, dari alamat mana pun, termasuk server web dan tunnel. Satu key per orang/aplikasi supaya bisa dicabut satu per satu (hapus dari daftar, restart `api`). `/health`, `/docs`, dan `/openapi.json` tetap terbuka.
4. Backup: `docker compose exec db pg_dump -U $POSTGRES_USER $POSTGRES_DB | gzip > backup.sql.gz` terjadwal, lalu salin ke luar mini PC.

### Deploy yang sedang berjalan (17 Des 2026)

- Mesin: `mini-pc-1` (Ubuntu 26.04, 8 core, 14 GB RAM), folder `~/Documents/prism-techcomfest/data-pipeline`.
- Port host: API `127.0.0.1:8010`, DB `127.0.0.1:5434`. Port 8000 sudah dipakai project lain.
- URL publik: `https://prism-data-api.bohonpiner.site`, lewat Cloudflare Tunnel milik mini PC (service `cloudflared` di host, route `→ http://localhost:8010`). `TRUST_PROXY=1` dan `API_KEYS` aktif (`web-…` untuk server web, `teman-…` untuk laptop anggota tim).
- Update: `git pull` di root repo, lalu `docker compose up -d --build` di `data-pipeline/`.
