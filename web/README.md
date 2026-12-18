# PRISM Web

Aplikasi web PRISM: tampilan, akun, dan forum.

Stack: Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, shadcn/ui, Recharts, PostgreSQL.

## Cara kerja

- **Data pengadaan** hanya diambil lewat Data API ([`../data-pipeline`](../data-pipeline)), melalui proxy `/api/prism/*`. API key tetap di server dan tidak pernah dikirim ke browser.
- **Database sendiri** (`prism_web`) khusus untuk akun, sesi, dan forum. Web tidak pernah membaca database Data API.
- **Halaman publik** bisa dibuka tanpa login. Login hanya dibutuhkan untuk menulis di forum.

## Menjalankan

**Dengan Docker** (jalankan `data-pipeline` lebih dulu):

```bash
cp .env.example .env            # isi WEB_DB_PASSWORD dan PRISM_API_KEY
docker compose up -d --build    # http://localhost:3000
```

**Tanpa Docker:**

```bash
cp .env.example .env            # isi API_BASE_URL, PRISM_API_KEY, DATABASE_URL
npm install
npm run db:migrate
npm run dev                     # http://localhost:3000
```

Tanpa `DATABASE_URL`, halaman data tetap jalan. Hanya login dan forum yang mati.

Opsional di `.env`:

- `GOOGLE_CLIENT_ID` dan `GOOGLE_CLIENT_SECRET`: tombol "Masuk dengan Google".
- `RESEND_API_KEY`: mengirim kode verifikasi email. Kalau kosong, kode dicetak di log server.

## Perintah

| Perintah | Fungsi |
|---|---|
| `npm run dev` | Server development |
| `npm run build` | Build produksi |
| `npm run typecheck` | Cek tipe TypeScript |
| `npm run db:migrate` | Jalankan migrasi database (`db/migrations/`) |
| `npm run db:seed` | Isi forum dengan diskusi contoh, berlabel "Contoh" |
| `node db/seed.mjs --clear` | Hapus semua diskusi contoh |

## Endpoint

| Endpoint | Fungsi |
|---|---|
| `/api/prism/*` | Proxy ke Data API |
| `/api/auth/signup`, `login`, `logout`, `me` | Daftar, masuk, keluar, cek sesi |
| `/api/auth/verify-email`, `resend-verification` | Verifikasi email dengan kode 6 digit |
| `/api/auth/google/start`, `callback` | Masuk dengan Google |
| `/api/auth/account` | Ubah atau hapus akun |
| `/api/forum/topics` | Daftar dan buat topik |
| `/api/forum/topics/[id]` | Detail dan hapus topik |
| `/api/forum/topics/[id]/comments` | Balas topik |
| `/api/forum/topics/[id]/vote`, `.../comments/[commentId]/vote` | Vote topik dan balasan |
| `/api/forum/images` | Unggah gambar forum |
| `/api/geo/provinces`, `/api/geo/kabkota/[provinceKey]` | Batas wilayah untuk peta |

## Atribusi

Data tender dari OCDS Indonesia oleh Indonesia Corruption Watch / opentender.net, berlisensi [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
