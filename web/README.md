# PRISM Web (`web/`)

Aplikasi web full-stack **PRISM** (*Public Resource Intelligence & Spending Monitor*) menggunakan **Next.js 15 App Router + React 19 + TypeScript + Tailwind CSS + Recharts + PostgreSQL (`postgres`)**.

> PRISM adalah lapisan analisis di atas data publik, bukan marketplace dan bukan alat menuduh. Seluruh halaman data pengadaan dan bacaan forum tetap terbuka tanpa login.

## Arsitektur

- **Proxy Data API (`/api/prism/[...path]`):** meneruskan request `GET` ke PRISM Data API (`../data-pipeline`) dari sisi server dengan menyisipkan header `X-API-Key`. `PRISM_API_KEY` tidak pernah dikirim ke browser.
- **Database web terpisah (`prism_web`):** hanya menyimpan akun (`users`), sesi (`sessions`), dan forum diskusi (`forum_topics`, `forum_comments`). Web tidak pernah membaca database `data-pipeline` secara langsung; topik forum yang terkait data hanya menyimpan kunci resmi (`code`, `ocid`, `kode_rup`, `supplier_id`).
- **Autentikasi (`/api/auth/*`):** hash kata sandi memakai `crypto.scrypt` bawaan Node + verifikasi `timingSafeEqual`, dan sesi memakai token acak (di-hash SHA-256) di PostgreSQL dengan cookie `HttpOnly; SameSite=Lax` (tanpa Redis).

## Menjalankan Secara Lokal

```bash
cd web
cp .env.example .env
# Isi API_BASE_URL, PRISM_API_KEY, dan DATABASE_URL (Postgres lokal / Neon / Supabase)
npm install
npm run db:migrate
npm run dev
```

Buka `http://localhost:3000`. *(Jika `DATABASE_URL` belum diisi, seluruh halaman data pengadaan publik tetap dapat dibuka; hanya login/signup dan forum yang memerlukan `DATABASE_URL`.)*

## Menjalankan dengan Docker Compose (Mini PC)

Pastikan `data-pipeline/` sudah berjalan lebih dulu (agar jaringan Docker `prism` sudah dibuat):

```bash
cd web
cp .env.example .env   # isi WEB_DB_PASSWORD dan PRISM_API_KEY (API_BASE_URL default http://api:8000/v1)
docker compose up -d --build
```

Web berjalan di `http://127.0.0.1:3000` (`web-db` Postgres di `127.0.0.1:5435`).

## Endpoint Backend Web (`/api/*`)

| Endpoint | Akses | Fungsi |
| --- | --- | --- |
| `GET /api/prism/[...path]` | Publik | Proxy read-only ke PRISM Data API (`X-API-Key` di server) |
| `POST /api/auth/signup` | Publik | Registrasi akun baru (`name`, `email`, `password` min. 8 karakter) |
| `POST /api/auth/login` | Publik | Masuk dengan email & kata sandi |
| `POST /api/auth/logout` | Sesi | Keluar dan hapus sesi |
| `GET /api/auth/me` | Publik | Cek pengguna yang sedang masuk |
| `GET /api/forum/topics` | Publik | Daftar topik diskusi (filter `category`, `entity_type`, `entity_id`, `q`, paging) |
| `POST /api/forum/topics` | Login | Buat topik baru (opsional ditautkan ke kode instansi/tender/RUP/penyedia) |
| `GET /api/forum/topics/[id]` | Publik | Detail topik beserta komentar |
| `DELETE /api/forum/topics/[id]` | Pemilik | Hapus topik milik sendiri |
| `POST /api/forum/topics/[id]/comments` | Login | Tambah komentar pada topik |
| `DELETE /api/forum/topics/[id]/comments/[commentId]` | Pemilik | Hapus komentar milik sendiri |

## Atribusi

Data tender: OCDS Indonesia oleh Indonesia Corruption Watch / opentender.net, lisensi [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
