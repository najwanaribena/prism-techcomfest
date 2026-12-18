# PRISM Data API: gambaran untuk tim web

> **Draf v0.7, 18 Desember 2026.** Pegangan untuk tim web (dan coding agent-nya): data apa yang ada, bentuknya, fitur apa yang bisa dibangun di atasnya, dan aturan tampilannya. Bentuknya belum dikunci. Kalau UI butuh field atau endpoint lain, catat dan kabari tim data.
>
> - Spec yang selalu sesuai kode: `GET /openapi.json` (snapshot: [`api-examples/openapi.json`](api-examples/openapi.json)).
> - Contoh respons **asli** per endpoint ada di [`api-examples/`](api-examples/) dan siap dipakai sebagai fixture.

## 0. Cara memakai dokumen ini sekarang

- **API sudah online:** `https://prism-data-api.bohonpiner.site/v1`, dengan docs interaktif di `https://prism-data-api.bohonpiner.site/docs`. Berjalan di mini PC tim lewat Cloudflare Tunnel, dan membutuhkan API key (header `X-API-Key`, minta ke tim data).
- Selama menunggu, bangun UI pakai file di `api-examples/` sebagai mock. Isinya respons nyata dari API, diambil 17 Desember 2026.
- Taruh base URL di **satu env var**: `API_BASE_URL=https://prism-data-api.bohonpiner.site/v1` untuk development dari laptop. Kalau web nanti di-deploy di mini PC yang sama, ganti ke `http://api:8000/v1` (§0.2).
- **Tipe TypeScript:** interface di dokumen ini cukup untuk gambaran. Untuk tipe yang persis, generate dari `openapi.json`, misalnya:
  ```bash
  npx openapi-typescript docs/api-examples/openapi.json -o src/api-types.ts
  ```
- CORS sudah `*` untuk `GET /v1/*`, jadi browser bisa memanggil langsung tanpa proxy.
- **API key.** Kalau server dijalankan dengan `API_KEYS`, setiap request `/v1/*` wajib membawa header `X-API-Key: <key>`. Tanpa key atau dengan key salah, hasilnya `401 unauthorized`. `/health`, `/docs`, dan `/openapi.json` tetap terbuka; di `/docs` ada kolom untuk mengisi key. Minta key ke tim data, dan jangan commit key ke repo.
  ```ts
  // lib/prism.ts: satu tempat untuk semua panggilan Data API
  export async function prism<T>(path: string, init?: RequestInit & { next?: { revalidate?: number } }): Promise<T> {
    const res = await fetch(`${process.env.API_BASE_URL}${path}`, {
      ...init,
      headers: { ...init?.headers, 'X-API-Key': process.env.PRISM_API_KEY ?? '' },
    });
    if (!res.ok) throw new Error(`PRISM API ${res.status}: ${(await res.json()).error?.message}`);
    return res.json();
  }
  ```
  Di Next.js, simpan key di env **tanpa** awalan `NEXT_PUBLIC_` dan panggil API dari server (Server Components / route handlers). Key yang dipakai di browser bisa dilihat siapa saja lewat DevTools.

### 0.1 Pembagian dengan web (diputuskan 17 Des 2026)

- **Data API = backend untuk semua data pengadaan dan analisisnya.** Sifatnya publik, read-only, dan tidak tahu apa-apa tentang pengguna.
- **Web (kemungkinan Next.js) = UI + semua urusan pengguna**: signup/login, sesi, fitur per pengguna (mis. "pantau instansi"). Data pengguna disimpan di **database web sendiri** (mis. database `prism_web`), bukan di database data.
- Web **tidak boleh** membaca database data langsung atau mengimpor kode `data-pipeline`. Kalau sebuah halaman butuh data atau hitungan baru, minta endpoint baru di Data API.
- Halaman publik harus bisa dibuka **tanpa login**, karena juri harus bisa langsung mencoba aplikasinya. Login hanya untuk fitur tambahan.
- Fitur per pengguna cukup menyimpan **kunci** (kode instansi `D142`, `kode_rup`, `ocid`, id penyedia), lalu mengambil datanya dari Data API saat halaman dibuka.

### 0.2 Dua cara memanggil API dari Next.js

| Cara | Base URL | Catatan |
|---|---|---|
| **Dari server Next.js** (Server Components, route handlers, server actions). Disarankan. | `http://api:8000/v1` kalau container web ikut jaringan Docker `prism`; `http://localhost:8000/v1` kalau Next jalan di host. | Tidak kena rate limit (alamat privat), tapi tetap kirim `X-API-Key` kalau key aktif. Data API tidak perlu dibuka ke internet. |
| **Dari browser** (client components, SWR/React Query) | URL publik API, `https://prism-data-api.bohonpiner.site/v1` | Kena rate limit per IP (§4). Hanya bisa kalau API dibuka ke publik, dan key-nya ikut terlihat di browser. |

Gabungan juga boleh: halaman dirender di server, lalu fitur interaktif (pencarian ketik-langsung) memanggil dari browser.

Contoh `compose.yml` web supaya bisa memanggil `http://api:8000`:

```yaml
services:
  web:
    build: .
    environment:
      API_BASE_URL: http://api:8000/v1
      PRISM_API_KEY: ${PRISM_API_KEY}   # dari .env web, jangan di-commit
    ports: ["127.0.0.1:3000:3000"]
networks:
  default:
    name: prism        # jaringan milik data-pipeline; jalankan data-pipeline lebih dulu
    external: true
```

## 1. Aplikasinya apa, dan aturan wajib untuk UI

**PRISM (Public Resource Intelligence & Spending Monitor)** adalah lapisan analisis di atas data pengadaan pemerintah yang sudah publik. Isinya rencana (RUP), tender, pemenang, dan agregat realisasi. Aplikasi ini **bukan** marketplace dan **bukan** alat menuduh. Ini karya untuk lomba TECHCOMFEST 2027 (Web App, sub-tema Smart Governance, SDG 16). Penilaiannya:
- kesesuaian tema 25%,
- **fungsionalitas dan performa aplikasi yang di-hosting 30%**,
- **UI/UX 25%**,
- video demo 20%.

Aturan yang **wajib** diikuti UI:

1. **Jangan mengarang data.** Tidak boleh ada angka, statistik, atau KPI karangan. Kalau data tidak ada, tampilkan *empty state* yang jujur, misalnya "Data belum tersedia untuk periode ini". Data contoh atau dummy di UI wajib diberi label **DEMO / SYNTHETIC DATA** dan tidak boleh tercampur dengan data asli.
2. **Setiap grafik atau angka menyebut satuan** (Rp, jumlah paket), **periode** (tahun/TA), **sumber**, dan **cakupan**. Tampilkan isi `notes` dari respons sebagai catatan kaki atau tooltip "Tentang data ini".
3. **Bahasa netral.** Pakai "indikator", "pola tidak biasa", atau "perlu ditinjau". **Jangan pernah** memakai "korupsi", "fraud", "kecurangan", atau "mencurigakan". Indikator wajib menjelaskan metode dan keterbatasannya.
4. **Jangan mencampur jenis nilai uang** (lihat §4.1). Pagu ≠ HPS ≠ nilai award ≠ realisasi.
5. **Atribusi wajib** di halaman yang memakai data tender/pemenang: "Data tender: OCDS Indonesia oleh Indonesia Corruption Watch / opentender.net, lisensi ODbL 1.0". Halaman "Sumber data" mengambil isinya dari `GET /meta/sources`.
6. **Nama penyedia** bisa berupa nama orang (penyedia perorangan). Tampilkan apa adanya dari sumber. Jangan menambahkan profil pribadi, foto, atau data dari luar.
7. **Peta:** jangan tampilkan lokasi lebih presisi dari datanya. Paling jauh per provinsi atau kab/kota, dan belum ada geometri yang lisensinya sudah dicek.
8. Aturan lomba: **template dan website builder dilarang**. Ikon, logo, dan font harus buatan sendiri atau berlisensi jelas. Tidak boleh ada konten promosi. Tim harus bisa menjelaskan setiap baris kode saat presentasi.
9. **Performa:** semua filter dan paging dijalankan di server (pakai `limit`/`offset`), jangan unduh semua data lalu filter di browser. Detail lihat §9.

## 2. Sumber data dalam 1 menit

| Kode | Sumber | Isinya | Periode di API | Pembaruan | Status di API |
|---|---|---|---|---|---|
| S1 | **OCDS ICW** (opentender.net, ODbL) | Tender yang sudah ada pemenangnya: judul, instansi pembeli, dugaan HPS, nilai award, pemenang. Juga record rencana (pagu) 2020–2023. | **2014–2023**. 2024 sangat sedikit, 2025+ kosong. | Bulanan (sumbernya praktis statis) | Siap, 1,09 juta tender |
| S2 | **SiRUP** (LKPP) | Rencana Umum Pengadaan (RUP) paket penyedia: nama paket, pagu, instansi, satker, lokasi, metode, jadwal | **TA 2026–2027** | **Tiap jam** (paket baru). Detail paket diambil saat dibuka. | Siap, tapi cakupannya parsial (lihat §7) |
| S4 | **Portal Satu Data LKPP** | Daftar resmi K/L/PD (kode + nama), dan agregat per instansi: nilai RUP, realisasi, realisasi PDN | Agregat: **2025** | Harian | Siap |
| S3 | **Data INAPROC** | RUP dan **realisasi per paket**, termasuk e-purchasing dan nama penyedia | 2024–2026 | Manual (CSV) | **Belum**. Menunggu CSV diunduh. |
| S5 | **e-Katalog V6** | Harga produk katalog | n/a | n/a | **Belum** (menunggu S&K) |

**Bagaimana data saling terhubung** (hanya lewat kode, **tidak pernah** lewat kemiripan nama):

```
            kode instansi K/L/PD (K38, D142, L112, …)
   ┌──────────────────────┼─────────────────────────┐
Institution (S4)     Tender.buyer.id (S1)     RupPackage.institution.code (S2)
                          │                          │
                     Tender.kode_rup  ───────── RupPackage.kode_rup
                          │                     (tersambung hanya untuk 2020–2023)
                     Tender.suppliers[].id ──── Supplier.supplier_id
```

**Peta waktu.** Yang perlu dikomunikasikan di UI adalah bahwa tiap tahun punya data yang berbeda:

| Tahun | Tender + pemenang | Rencana (RUP/pagu) | Agregat realisasi per instansi |
|---|---|---|---|
| 2014–2016 | Ada, tapi banyak tanpa instansi pembeli | n/a | n/a |
| 2017–2019 | Ada | n/a | n/a |
| 2020–2023 | Ada (kategori 2020 tidak bisa diandalkan) | Ada (OCDS plan) | n/a |
| 2024 | Hampir kosong | n/a | n/a |
| 2025 | n/a | n/a | **Ada** (LKPP, per instansi); **per paket** untuk instansi yang CSV INAPROC-nya sudah diunduh |
| 2026–2027 | n/a | **Ada, live** (SiRUP, parsial) | n/a |

## 3. Katalog fitur: apa yang bisa dibangun

Status: **Siap** = endpoint sudah ada · **Sebagian** = bisa, dengan batasan · **Direncanakan** = belum ada, usulan bentuknya di §8 · **Belum bisa** = datanya tidak ada.

| # | Fitur | Endpoint | Status | Catatan |
|---|---|---|---|---|
| 0 | **Beranda**: angka utama per sumber + grafik tender per tahun + kesegaran data | `/overview` | Siap | Satu panggilan, ±5 ms. Lihat §8.1 |
| 1 | Cari instansi (autocomplete) | `/institutions?q=` | Siap | 684 instansi. `q` minimal 1 huruf; sebaiknya di-debounce. |
| 1b | **Pencarian global** (instansi, penyedia, tender, RUP sekaligus) | `/search?q=` | Siap | Kode D142, kode RUP, OCID, ID penyedia dicocokkan persis. Lihat §8.3 |
| 2 | Profil instansi: identitas + rencana vs realisasi 2025 + realisasi PDN | `/institutions/{code}` | Siap | Agregat hanya 2025. 655 dari 658 nama di data LKPP tersambung ke kode. |
| 3 | Tren tender dan nilai award per instansi | `/institutions/{code}/tender-stats?from=2017` | Siap | Mulai 2017 (lihat §5). Batang per tahun ditumpuk per kategori. |
| 4 | Penyedia teratas + indikator konsentrasi (porsi top-1, top-5, HHI) | `/institutions/{code}/top-suppliers` | Siap | Label "indikator konsentrasi", dan tampilkan metodenya. |
| 4b | **Indikator "perlu ditinjau"** per instansi, dibandingkan instansi sejenis | `/institutions/{code}/indicators` | Siap | 2 indikator, 2017–2023. Lihat §8.2 |
| 4c | **Daftar instansi per indikator** (mis. hanya yang berstatus perlu ditinjau) | `/indicators?indicator=&status=review` | Siap | Bahasa netral wajib (§1) |
| 4d | Halaman metodologi indikator | `/indicators/definitions` | Siap | Metode, input, keterbatasan |
| 5 | Explorer tender (filter instansi/tahun/kategori/penyedia/nilai, urutkan) | `/tenders` | Siap | Data 2014–2023 |
| 6 | Detail tender + jejak **RUP → tender → pemenang** | `/tenders/{ocid}`, `/rup/{kode_rup}` | Sebagian | Kode RUP hanya ada di ~19% tender (2020–2023) |
| 7 | Selisih pagu vs nilai award per tender | `/tenders/{ocid}` (`plan.budget_amount` vs `award_value`) | Sebagian | Hanya untuk tender yang punya kode RUP. Belum ada agregatnya. |
| 8 | Profil penyedia (nama-nama, tren per tahun, instansi pembeli utama) | `/suppliers/{id}`, `/tenders?supplier=` | Siap | ID penyedia dari sumber, bukan NPWP |
| 9 | Cari penyedia | `/suppliers?q=` | Siap | |
| 10 | Tren nasional tender dan nilai award per kategori | `/stats/tenders-yearly` | Siap | Tandai 2020 (kategori tidak bisa diandalkan) dan 2024 (tidak lengkap) |
| 11 | Feed **paket RUP terbaru** (rencana 2026/2027) | `/rup?sort=newest` | Siap | Tampilkan `coverage`. Bagus untuk beranda ("diperiksa tiap jam"). |
| 12 | Cari dan filter paket RUP (pagu, jenis, metode, instansi, **provinsi, kab/kota**) | `/rup` | Siap | Cakupan parsial |
| 13 | Detail paket RUP (live dari SiRUP + link ke SiRUP) | `/rup/{kode_rup}` | Siap | Bisa untuk kode RUP apa pun, termasuk yang belum terkumpul |
| 14 | Halaman "Sumber & metodologi" + status pembaruan | `/meta/sources`, `/meta/ingestion-runs` | Siap | Penting untuk nilai "transparansi" |
| 15 | **Peringkat / perbandingan antar instansi** (nilai RUP, realisasi, realisasi ÷ RUP, porsi PDN), filter jenis instansi | `/institutions/rankings` | Siap | Data 2025, 655 instansi. Bahasanya "perbandingan", bukan "skor kinerja". |
| 16 | Ringkasan RUP per instansi (pagu per jenis/metode) | `/institutions/{code}/rup-summary` | Siap | Cakupan parsial, tampilkan `coverage` |
| 17 | Opsi dropdown filter (tahun, jenis pengadaan, metode, sumber dana, provinsi, kab/kota) | `/rup/facets` | Siap | Bisa per tahun/instansi; `?provinsi=` mengisi kab/kota |
| 18 | **Peta per provinsi** (realisasi Pemprov, porsi PDN, paket RUP per lokasi) | `/regions/provinces` | Sebagian | 38 provinsi. Geometri batas wilayah disediakan web (cek lisensinya). Lihat §8.4 |
| 19 | **Realisasi per paket/pesanan** (e-Katalog, non tender, pencatatan, swakelola), penyedia, status, PDN | `/institutions/{code}/realization`, `/realization`, `/realization/coverage` | Sebagian | Hanya instansi/tahun yang CSV-nya diunduh tim atau hasil harvest dashboard sudah dimuat (cek `coverage`). Lihat §8.5 |
| 19b | **Cari barang yang dibeli** (nama barang di pesanan e-Katalog 5.0, nama paket lainnya) | `/realization?q=`, `/search` | Sebagian | Nilai baris, **bukan harga satuan** |
| 19c | Rincian barang pesanan e-Katalog 6.0 (produk, jumlah, harga satuan) + detail Tender (jadwal) | `/realization/{kode_paket}/detail` | Siap (paket yang sudah diambil) | Disimpan dari tampilan detail dashboard untuk paket yang diproses job `inaproc:harvest-details`. `null` = belum diambil. Lihat §8.5 |
| 20 | Perbandingan harga (e-Katalog / harga pasar) | n/a | Belum bisa | Tidak ada harga satuan, jumlah, dan spesifikasi yang sepadan di data publik yang kita punya |
| 21 | Ekspor CSV | n/a | Direncanakan | |

Fitur 0–18 cukup untuk alur demo yang utuh: **beranda** (`/overview` + feed RUP + pencarian global) → **peringkat instansi** / **cari instansi** → **profil instansi** (rencana vs realisasi, tren, penyedia teratas, **indikator perlu ditinjau**) → **tender** → **pemenang** → **profil penyedia**, ditambah **detail paket RUP** dan halaman **sumber data**.

## 4. Aturan umum API

| Hal | Aturan |
|---|---|
| Base URL | `{API_BASE_URL}`: publik `https://prism-data-api.bohonpiner.site/v1`, di jaringan Docker mini PC `http://api:8000/v1`, lokal `http://localhost:8000/v1`. |
| Metode | Hanya `GET` (API read-only). |
| Format | JSON, `snake_case`. Waktu dalam ISO 8601 UTC (`2026-12-17T12:55:24.546Z`); tampilkan dalam WIB. Tanggal yang ditulis sumber apa adanya (mis. `"Mei 2023"`) tetap berupa string. |
| Uang | `number` dalam **rupiah penuh**. Format di UI, misalnya `Rp1,4 M` / `Rp1,40 miliar`. **`null` berarti tidak ada di sumber, bukan 0.** |
| Daftar | `?limit=` (1–200, default 50) dan `?offset=`. Respons: `{ data: T[], meta: { total, limit, offset } }`. |
| Satu objek | `{ data: T }` |
| Error | `{ error: { code, message } }`. `400 invalid_request` untuk parameter salah, `401 unauthorized` (API key tidak ada atau salah), `404 not_found`, `429 rate_limited`, `500 internal_error`. Contoh: `api-examples/error.*.json`. |
| Rate limit | Per IP pengguna: 240 request/menit, dan 30/menit untuk `GET /rup/{kode}` (yang mengambil langsung dari SiRUP). Header `RateLimit-Remaining`; saat `429` ada `Retry-After` (detik). Request dari server web / jaringan Docker tidak dibatasi. |
| Cache | Respons sukses punya `Cache-Control`: OCDS/LKPP `max-age=300`, RUP `max-age=60`, `/meta/*` 30 detik, error `no-store`. Respons dikompres gzip. Di Next.js, `fetch(url, { next: { revalidate: 60 } })` cocok. |
| Asal data | Record punya `provenance` (sumber + kapan diambil pipeline kita). Respons statistik punya `notes: string[]`. |

```ts
interface Page<T> { data: T[]; meta: { total: number; limit: number; offset: number } }
interface One<T> { data: T }
interface ApiError { error: { code: 'invalid_request' | 'unauthorized' | 'not_found' | 'rate_limited' | 'internal_error' | string; message: string } }

interface Provenance {
  source_id: 'lkpp_portal' | 'ocds_icw' | 'sirup' | 'inaproc';
  ingestion_run_id: number | null;
  fetched_at: string | null; // kapan pipeline kita mengambil data
}
```

### 4.1 Jenis nilai uang: jangan dicampur

| Field | Label yang disarankan di UI | Arti | Sumber |
|---|---|---|---|
| `pagu`, `total_pagu`, `plan.budget_amount` | "Pagu (rencana)" | Batas anggaran yang direncanakan | SiRUP, OCDS plan |
| `tender_min_value` | "Perkiraan HPS*" | **Dugaan** HPS. Penerbit tidak mengonfirmasinya, dan 819 award melebihi nilai ini. | OCDS |
| `award_value` | "Nilai penetapan pemenang" | Hasil pemilihan. **Bukan** nilai kontrak atau pembayaran. | OCDS |
| `harga_satuan` / `subtotal` (detail E-Katalog 6.0) | "Harga satuan" / "Subtotal" | Nilai transaksi per barang dari halaman detail pesanan; **bukan** harga tayang katalog | INAPROC (detail) |
| `rup_value_idr` | "Nilai RUP 2025" | Total rencana instansi | LKPP |
| `realization_value_idr` | "Realisasi 2025" | Total realisasi instansi | LKPP |
| `pdn_realization_value_idr` | "Realisasi produk dalam negeri 2025" | Bagian realisasi untuk PDN | LKPP |

Perbandingan yang **boleh**: realisasi ÷ RUP untuk instansi dan tahun yang sama (keduanya dari LKPP), PDN ÷ realisasi, dan nilai award vs pagu untuk paket yang sama (kode RUP sama). Perbandingan yang **tidak boleh**: menjumlahkan pagu SiRUP dengan nilai award OCDS, atau membandingkan tahun yang berbeda seolah-olah satu deret waktu.

## 5. Instansi (K/L/PD)

Kode instansi (`K38`, `D142`, `L112`, …) adalah **kunci utama** yang menghubungkan semua sumber. Pakai kode ini di URL web, misalnya `/instansi/D142`.

Prefix kode:
- `K` = kementerian
- `L` = lembaga
- `D` = pemerintah daerah (provinsi, kabupaten, atau kota; lihat `kind`)
- `I`, `P`, `N` = lainnya

```ts
type InstitutionKind = 'kementerian' | 'lembaga' | 'provinsi' | 'kabupaten' | 'kota' | 'lainnya';

interface Institution {
  code: string;           // "D142"
  name: string;           // "Pemerintah Daerah Kabupaten Tegal"
  kind: InstitutionKind | null;
  code_prefix: string;
  provenance: Provenance; // 'lkpp_portal'; 'sirup' untuk 21 K/L baru yang belum ada di daftar LKPP
}

interface InstitutionDetail extends Institution {
  aliases: { source_id: string; alias: string; method: 'exact' | 'rule' | 'manual' | 'unmatched'; evidence: string | null }[];
  aggregates: {
    dataset: string;
    year: number;                         // saat ini hanya 2025
    metric: 'rup_value_idr' | 'realization_value_idr' | 'pdn_realization_value_idr' | string;
    value: number | null;
    name_in_source: string;
    provenance: Provenance;
  }[];                                    // bisa kosong: tampilkan empty state
}

interface InstitutionRanking {
  data: {
    rank: number | null;               // posisi dalam filter yang dipakai; null = tidak punya nilai metrik
    code: string; name: string; kind: InstitutionKind | null;
    rup_value: number | null;          // Nilai RUP (rencana)
    realization_value: number | null;  // Realisasi
    realization_ratio: number | null;  // realisasi ÷ RUP; median ±0,4, bisa > 1 (K73 = 1,57); null kalau RUP 0
    pdn_value: number | null;          // Realisasi PDN
    pdn_share: number | null;          // PDN ÷ realisasi (0–1)
  }[];
  meta: { total: number; limit: number; offset: number };
  coverage: {
    year: number | null;
    available_years: number[];         // saat ini [2025]
    institutions_in_source: number;    // 658
    linked: number;                    // 622 → yang bisa diperingkat
    not_linked: number;                // 36 nama belum punya kode terverifikasi (tidak ikut)
    fetched_at: string | null;
  };
  notes: string[];
}

interface TenderYearStat {
  year: number;
  main_category: 'goods' | 'works' | 'services' | null;
  tenders: number;
  tenders_with_buyer?: number;            // hanya di /stats/tenders-yearly
  award_value: number | null;
  tender_min_value: number | null;
}

interface TopSuppliers {
  data: { supplier_id: string; name: string | null; awards: number; award_value: number; share: number /* 0–1 */ }[];
  concentration: {
    total_award_value: number;
    suppliers: number;
    top1_share: number | null;            // 0–1
    top5_share: number | null;
    hhi: number | null;                   // 0–1; makin tinggi makin terkonsentrasi
  };
  notes: string[];
}
```

| Endpoint | Parameter | Hasil | Contoh |
|---|---|---|---|
| `GET /institutions` | `q`, `kind`, `limit`, `offset` | `Page<Institution>` | `institutions.list.json` |
| `GET /institutions/rankings` | `year` (default tahun terbaru), `metric` = `realization_ratio` \| `rup_value` \| `realization_value` \| `pdn_value` \| `pdn_share` (default `realization_ratio`), `order` = `desc` \| `asc`, `kind`, `min_rup_value`, `limit`, `offset` | `InstitutionRanking` | `institutions.rankings.json` |
| `GET /institutions/{code}` | | `One<InstitutionDetail>`, 404 kalau tidak ada | `institutions.detail.json` |
| `GET /institutions/{code}/tender-stats` | `from`, `to` (tahun) | `{ data: TenderYearStat[]; notes }` | `institutions.tender-stats.json` |
| `GET /institutions/{code}/top-suppliers` | `from`, `to`, `limit` (≤100, default 10) | `TopSuppliers` | `institutions.top-suppliers.json` |

**Catatan UI:**
- Grafik per instansi sebaiknya dibuka dengan `from=2017`. Data 2014–2016 banyak yang tanpa instansi pembeli (75%, 53%, dan 32% per tahun), jadi angka instansi untuk tahun-tahun itu terlalu rendah.
- **Peringkat:** sebut sebagai "perbandingan realisasi terhadap rencana 2025", **bukan** "kinerja terbaik/terburuk". Instansi berbeda ukuran, mandat, dan waktu belanjanya, dan angka LKPP bisa masih diperbarui.
  - Untuk peringkat rasio, sarankan filter `kind` dan `min_rup_value` (mis. ≥ Rp100 miliar) supaya instansi dengan anggaran sangat kecil tidak mendominasi.
  - Rasio 0 berarti realisasi tercatat 0. Rasio > 1 berarti realisasi melebihi RUP; contohnya Kementerian PU 2025 dengan rasio 1,57, dan sumbernya tidak menjelaskan sebabnya. Tampilkan keduanya apa adanya dengan catatan, tanpa tafsiran.
  - Kalau ada pemilih tahun, ambil daftarnya dari `coverage.available_years`.
- **Konsentrasi:** tulis sebagai "X% nilai award 2017–2023 dimenangkan oleh 5 penyedia teratas". Kalau mau memberi kategori HHI, sebutkan ambangnya di UI.

## 6. Tender & pemenang (OCDS ICW, 2014–2023)

```ts
type Category = 'goods' | 'works' | 'services';

interface Tender {
  ocid: string;                         // "ocds-20h3g7-10000065" → ID di URL web
  tender_id: string;
  title: string | null;
  release_date: string | null;
  date_quality: 'ok' | 'implausible' | 'missing';
  main_category: Category | null;
  item_classification: string | null;   // jenis pengadaan versi sumber ("kgr_nama" = placeholder sumber)
  buyer: {
    id: string | null;                  // kode instansi; null untuk banyak data 2014–2016
    name: string | null;
    unit_name: string | null;           // satker
    institution_code: string | null;    // terisi → boleh dijadikan link ke profil instansi
  };
  procuring_entity_name: string | null; // LPSE pelaksana, BUKAN pembeli
  tender_min_value: number | null;      // perkiraan HPS*
  award_value: number | null;
  award_date: string | null;
  suppliers: { id: string; name: string | null }[]; // >1 = KSO / konsorsium
  kode_rup: string | null;              // terisi → link ke /rup/{kode_rup}
  provenance: Provenance;
}

interface TenderDetail extends Tender {
  status: string | null;
  status_details: string | null;
  date_published: string | null;
  buyer_classification: string | null;
  plan: { ocid: string; budget_amount: number | null; budget_source: string | null; budget_year: number | null } | null;
  links: { sirup: string | null };
  notes: string[];
}

interface Supplier {
  supplier_id: string;   // "298064-1" → ID di URL web
  name: string | null;   // ejaan yang paling sering muncul
  name_variants: number;
  awards: number;
  award_value: number | null;
  buyers: number;        // jumlah instansi pembeli
  first_year: number | null;
  last_year: number | null;
}

interface SupplierDetail extends Supplier {
  names: { name: string | null; awards: number }[];
  by_year: { year: number; awards: number; award_value: number | null }[];
  top_buyers: { buyer_id: string | null; institution_name: string | null; awards: number; award_value: number | null }[];
  notes: string[];
}
```

| Endpoint | Parameter | Hasil | Contoh |
|---|---|---|---|
| `GET /tenders` | `institution`, `year`, `category`, `supplier`, `kode_rup`, `q` (judul, ≥2 huruf), `min_award`, `max_award`, `sort` = `date_desc` \| `date_asc` \| `award_desc`, `limit`, `offset` | `Page<Tender>` | `tenders.list.json` |
| `GET /tenders/{ocid}` | | `One<TenderDetail>` | `tenders.detail.json` |
| `GET /suppliers` | `q`, `limit`, `offset` (urut nilai award terbesar) | `Page<Supplier>` | `suppliers.list.json` |
| `GET /suppliers/{id}` | | `One<SupplierDetail>` | `suppliers.detail.json` |
| `GET /stats/tenders-yearly` | | `{ data: TenderYearStat[]; notes }` | `stats.tenders-yearly.json` |

**Catatan UI:**
- Tren nasional yang layak ditampilkan: **2014–2023**. Untuk tahun-tahun ini:
  - 2013 ke bawah dan 2025 hanya beberapa baris, jadi sembunyikan atau tandai.
  - 2024 tandai "data tidak lengkap".
  - Grafik per kategori: tandai 2020 karena kategorinya tidak bisa diandalkan.
- Kalau tender tidak punya instansi pembeli, tampilkan "Instansi pembeli tidak tercatat di sumber". **Jangan** isi dengan nama LPSE.

## 7. Rencana pengadaan / RUP (SiRUP, TA 2026–2027, live)

```ts
interface RupPackage {
  kode_rup: string;               // "69436151" → ID di URL web
  tahun_anggaran: number;
  nama_paket: string | null;
  pagu: number | null;
  institution: { code: string | null; name: string | null; known: boolean };
  satker: { id: string | null; name: string | null };
  lokasi: string | null;          // teks mentah; bisa berisi banyak lokasi dipisah " | "
  lokasi_provinsi: string | null; // hanya terisi kalau lokasinya tepat satu
  lokasi_kabkota: string | null;
  jenis_pengadaan: string | null;
  metode: string | null;
  sumber_dana: string | null;     // mentah, dipisah koma per baris anggaran, mis. "APBD, APBD, APBDP"
  pemilihan_month: string | null; // "2026-01-01" = rencana bulan pemilihan
  is_pdn: boolean | null;
  is_umk: boolean | null;
  provenance: Provenance;
}

type RupCoverage = {
  tahun_anggaran: number;
  packages_stored: number;      // yang sudah kita punya
  source_total: number | null;  // total menurut SiRUP
  collecting_since: string | null;
  last_success_at: string | null;
}[];

interface RupList extends Page<RupPackage> {
  coverage: RupCoverage;
  notes: string[];
}

// GET /rup/facets?year=&institution= → isi dropdown filter (dihitung dari paket yang terkumpul)
interface RupFacets {
  data: {
    tahun_anggaran: { value: number; count: number }[];
    jenis_pengadaan: { value: string; count: number }[];
    metode: { value: string; count: number }[];
    sumber_dana: { value: string; count: number }[]; // sudah dipecah per koma; satu paket dihitung sekali per nilai
    provinsi: { value: string; count: number }[];    // hanya paket dengan tepat satu lokasi
    kabkota: { value: string; count: number }[];     // terisi kalau ?provinsi= diberikan
  };
  coverage: RupCoverage;
}

// GET /institutions/{code}/rup-summary?year= → pagu per jenis & metode (cakupan parsial!)
interface RupSummary {
  data: {
    packages: number;
    pagu: number | null; // jumlah pagu paket yang terkumpul, BUKAN total RUP instansi
    by_jenis_metode: { jenis_pengadaan: string | null; metode: string | null; packages: number; pagu: number | null }[];
  };
  coverage: RupCoverage;
  notes: string[];
}

type DetailStatus = 'fresh' | 'cached' | 'stale' | 'not_found' | 'unavailable';

interface RupDetailResponse {
  kode_rup: string;
  package: RupPackage | null;     // null kalau belum terkumpul (detail tetap bisa ada)
  detail_status: DetailStatus;
  detail: {
    nama_paket: string | null; kldi_name: string | null; satker_name: string | null; tahun_anggaran: number | null;
    lokasi: { provinsi: string | null; kabupaten_kota: string | null; detail: string | null }[];
    volume: string | null; uraian: string | null; spesifikasi: string | null; // spesifikasi berisi \n
    is_pdn: boolean | null; is_umk: boolean | null; pra_dipa: boolean | null;
    sumber_dana: { sumber_dana: string | null; tahun_anggaran: string | null; klpd: string | null; mak: string | null; pagu: number | null }[];
    jenis_pengadaan: { jenis: string | null; pagu: number | null }[];
    total_pagu: number | null;
    metode_pemilihan: string | null;
    pemanfaatan: { mulai: string | null; akhir: string | null } | null;      // "Desember 2023"
    jadwal_kontrak: { mulai: string | null; akhir: string | null } | null;
    jadwal_pemilihan: { mulai: string | null; akhir: string | null } | null;
    tanggal_umumkan: string | null; // "17 Desember 2026 01:20" (WIB, teks mentah)
    fetched_at: string;
    source_url: string;
  } | null;
  ocds: {                           // terisi untuk paket 2020–2023 yang ada di OCDS
    plan: { ocid: string; budget_amount: number | null; budget_year: number | null } | null;
    tenders: { ocid: string; title: string | null; award_value: number | null }[];
  };
  links: { sirup: string };         // tombol "Lihat di SiRUP"
  notes: string[];
}
```

| Endpoint | Parameter | Hasil | Contoh |
|---|---|---|---|
| `GET /rup` | `institution`, `year`, `q`, `jenis_pengadaan`, `metode`, `provinsi`, `kabkota`, `min_pagu`, `max_pagu`, `sort` = `newest` \| `pagu_desc`, `limit`, `offset` | `RupList` | `rup.list.json` |
| `GET /rup/{kode_rup}` | kode angka saja | `One<RupDetailResponse>`, selalu 200, dalam ≤ ~3 detik | `rup.detail-with-ocds.json`, `rup.detail-new.json`, `rup.detail-not-found.json` |
| `GET /rup/facets` | `year`, `institution`, `provinsi` | `RupFacets` | `rup.facets.json` |
| `GET /institutions/{code}/rup-summary` | `year` | `RupSummary` | `institutions.rup-summary.json` |

**Nilai yang ada di data per 17 Des 2026** (isi dropdown sebaiknya dari `/rup/facets`; daftar ini hanya gambaran, diurutkan dari yang paling sering):
- `jenis_pengadaan`: `Barang`, `Jasa Lainnya`, `Jasa Konsultansi`, `Pekerjaan Konstruksi`, `Terintegrasi`.
- `metode`: `Pengadaan Langsung`, `E-Purchasing`, `Dikecualikan`, `Penunjukan Langsung`, `Tender`, `Seleksi`, `Tender Cepat`.
- `sumber_dana` berupa daftar mentah yang dipisah koma, satu entri per baris anggaran, misalnya `"APBN,"` atau `"APBD, APBD, APBDP"`. Untuk ditampilkan, pecah per koma lalu buang duplikat, sehingga hasilnya `APBD`, `APBDP`. Nilai yang ada: `APBN`, `APBD`, `APBDP`, `BLUD`, `Lainnya`.

**Cara menampilkan `detail_status`:**
- `cached` / `fresh`: tampilkan detail seperti biasa.
- `stale`: tampilkan detail dengan label "detail terakhir diambil {fetched_at}".
- `unavailable`: tampilkan data dari `package` saja, dengan label "Detail SiRUP belum tersedia, coba lagi sebentar". Request berikutnya biasanya sudah berhasil.
- `not_found`: tampilkan "Paket tidak ditemukan di SiRUP".

**Cakupan.** Data ini **bukan** semua RUP. Isinya 5.000 paket terbaru per tahun anggaran saat mulai dikumpulkan (17 Des 2026), ditambah semua paket baru sesudahnya. Tampilkan `coverage`, misalnya "5.000 dari 3.720.803 paket TA 2026 · diperiksa tiap jam · terakhir 19.55 WIB". Indeks pencarian SiRUP tampaknya baru bertambah sekitar sekali sehari, jadi jangan tulis "diperbarui tiap jam".
- Jangan menyajikan total pagu dari endpoint ini sebagai "total RUP instansi". Untuk total resmi tahun 2025, pakai agregat LKPP.
- Paket berkode ~965 juta selalu muncul paling atas di urutan `newest`. Ini keanehan sumber, bukan bug.

## 8. Beranda, indikator, pencarian, dan wilayah

### 8.1 `GET /overview`: angka utama untuk beranda

```ts
interface Overview {
  data: {
    tenders: {                       // OCDS ICW (ODbL), hanya tender berpemenang
      source_id: 'ocds_icw';
      tenders: number;               // 1.084.798
      tenders_with_institution: number;
      award_value: number | null;    // rupiah, jumlah nilai penetapan pemenang
      suppliers: number;
      institutions: number;          // K/L/PD dengan ≥ 1 tender
      years: { from: number | null; to: number | null };   // 2014–2023
      by_year: { year: number; tenders: number; award_value: number | null }[]; // untuk grafik kecil
      last_success_at: string | null;
    };
    plans: {                         // SiRUP
      source_id: 'sirup';
      packages_stored: number;
      coverage: RupCoverage;         // lihat §7
      last_checked_at: string | null;
    };
    realization: {                   // LKPP, jumlah nasional semua K/L/PD
      source_id: 'lkpp_portal';
      year: number;                  // 2025
      institutions_in_source: number; institutions_linked: number;
      rup_value: number | null; realization_value: number | null; realization_ratio: number | null;
      pdn_realization_value: number | null; pdn_share: number | null;
      fetched_at: string | null;
    } | null;
    realization_packages: {          // Data INAPROC, hanya instansi/tahun yang CSV-nya sudah diunduh
      source_id: 'inaproc'; institutions: number; years: number[];
      orders: number; lines: number; total_nilai: number | null; last_download_at: string | null;
    };
    institutions: { total: number; by_kind: { kind: string | null; count: number }[] };
    sources: { id: string; name: string; license: string | null; last_success_at: string | null }[];
  };
  generated_at: string;
  notes: string[];
}
```

Setiap blok berasal dari sumber dan periode yang berbeda. **Jangan menjumlahkan atau membandingkan nilai rupiah antarblok** (mis. award OCDS 2014–2023 dengan realisasi LKPP 2025). Tampilkan sumber dan periodenya di setiap kartu angka.

### 8.2 Indikator "perlu ditinjau"

Dua indikator dari tender berpemenang OCDS 2017–2023:

| `id` | Label | Arti |
|---|---|---|
| `award_near_hps` | Nilai pemenang sangat dekat dengan HPS | Porsi tender dengan nilai award ≥ 99% perkiraan HPS |
| `top_supplier_share` | Porsi pemenang terbesar | Bagian nilai award instansi yang dimenangkan satu penyedia teratas (plus HHI) |

Setiap instansi dibandingkan dengan **instansi sejenis** (kabupaten dengan kabupaten, dst.). Status `review` = nilai instansi berada di 10% teratas kelompoknya, di atas median, dengan minimal 20 data.

```ts
type IndicatorStatus = 'review' | 'typical' | 'insufficient_data';
interface IndicatorValue {
  id: 'award_near_hps' | 'top_supplier_share';
  label: string;                 // sudah berbahasa Indonesia, siap tampil
  value: number | null;          // rasio 0–1 → tampilkan sebagai persen
  numerator: number | null; denominator: number;   // "30 dari 805 tender"
  peer_median: number | null; peer_p90: number | null;
  percentile: number | null;     // 0–1, porsi instansi sejenis yang nilainya lebih rendah
  status: IndicatorStatus;
}

// GET /institutions/{code}/indicators
interface InstitutionIndicators {
  data: {
    institution: { code: string; name: string; kind: string | null };
    peer_group: string; peer_count: number;     // mis. "kabupaten", 383
    tenders: number; award_value: number | null; suppliers: number | null; hhi: number | null;
    indicators: IndicatorValue[];
    review_count: number;
  };
  period: { from: 2017; to: 2023 };
  rules: { min_observations: number; review_percentile: number; min_peer_group: number };
  notes: string[];
}

// GET /indicators?indicator=award_near_hps&kind=kabupaten&status=review&order=desc&limit=&offset=
interface IndicatorRanking extends Page<{
  institution: { code: string; name: string; kind: string | null };
  peer_group: string; tenders: number; indicator: IndicatorValue;
}> {
  definition: IndicatorDefinition; period: { from: number; to: number }; notes: string[];
}

// GET /indicators/definitions → untuk halaman metodologi
interface IndicatorDefinition { id: string; label: string; description: string; method: string; inputs: string[]; limitations: string[] }
```

**Aturan tampilan (wajib):**
- Status `review` ditulis **"Perlu ditinjau"**, bukan "mencurigakan", "berisiko korupsi", atau sejenisnya. `typical` ditulis "Dalam rentang umum", dan `insufficient_data` ditulis "Data belum cukup".
- Tampilkan pembandingnya: nilai instansi, median kelompok, dan jumlah data ("30 dari 805 tender").
- Selalu sediakan tautan ke metodologi (`/indicators/definitions`), dan tampilkan `limitations`-nya.
- Instansi tanpa tender di OCDS (mis. kementerian baru) tetap mendapat 200, dengan semua indikator `insufficient_data`.

Indikator yang **sengaja tidak dibuat**: "nilai award melebihi pagu" (hampir semua kasusnya tender konsolidasi, sehingga yang terukur adalah penggabungan paket, bukan penggelembungan) dan "durasi tender" (tanggal award di OCDS sama dengan tanggal rilis data). Detailnya ada di `data-coverage.md`.

### 8.3 `GET /search?q=&limit=5`: pencarian global

```ts
interface SearchGroup<T> { items: T[]; has_more: boolean; list_endpoint: string } // list_endpoint → tombol "Lihat semua"
interface SearchResponse {
  data: {
    institutions: SearchGroup<{ code: string; name: string; kind: string | null }>;
    suppliers: SearchGroup<{ id: string; name: string | null; awards: number; award_value: number | null }>;
    tenders: SearchGroup<{ ocid: string; title: string | null; year: number | null;
                           institution: { code: string | null; name: string | null }; award_value: number | null }>;
    rup: SearchGroup<{ kode_rup: string; nama_paket: string | null; tahun_anggaran: number; pagu: number | null;
                       institution: { code: string | null; name: string | null } }>;
    realization: SearchGroup<{ id: number; kode_paket: string; nama: string; year: number; sumber_transaksi: string;
                               supplier_name: string | null; total_nilai: number | null;
                               institution: { code: string | null; name: string | null } }>;
  };
  q: string;
}
```

`q` minimal 2 huruf. Kode instansi (`D142`), kode RUP atau ID tender (angka), OCID, dan ID penyedia (`298064-1`) dicocokkan persis. Waktu respons 5–100 ms; tetap debounce sekitar 300 ms.

### 8.4 `GET /regions/provinces?rup_year=`: data peta

```ts
interface ProvinceRow {
  province: string;              // "Jawa Tengah", "DI Yogyakarta" (ejaan SiRUP)
  province_key: string;          // "jawatengah": kunci stabil untuk dicocokkan dengan nama di GeoJSON
  institution: { code: string; name: string } | null;      // Pemprov, mis. "Pemerintah Daerah Provinsi Jawa Tengah"
  provincial_government: {       // LKPP: HANYA pemerintah provinsinya, bukan seluruh wilayah
    year: number; rup_value: number | null; realization_value: number | null; realization_ratio: number | null;
    pdn_realization_value: number | null; pdn_share: number | null;
  } | null;
  rup_by_location: { packages: number; pagu: number | null };  // SiRUP: paket berlokasi di provinsi itu (pembeli mana pun)
}
interface Provinces { data: ProvinceRow[]; lkpp: { year: number | null; fetched_at: string | null }; coverage: RupCoverage; notes: string[] }
```

- 38 provinsi, semuanya punya data Pemprov dan paket RUP.
- Data batas wilayah (GeoJSON) **tidak** disediakan API. Web harus memakai sumber yang lisensinya jelas, cantumkan atribusinya, lalu cocokkan namanya dengan `province_key`. Cara yang mudah: terapkan aturan yang sama pada nama provinsi di GeoJSON (huruf kecil, hapus awalan "Provinsi", ganti "Kep." jadi "Kepulauan", buang titik dan spasi).
- Judul legenda harus jelas, misalnya "Realisasi ÷ RUP **Pemerintah Provinsi** 2025", bukan "realisasi provinsi". Kabupaten/kota di dalam provinsi itu tidak ikut dihitung.

### 8.5 Realisasi per paket/pesanan (Data INAPROC)

Datanya berasal dari tabel "Realisasi" di data.inaproc.id, yang **diunduh tim per instansi per tahun** (CSV manual) atau **dihasilkan job harvest dashboard** (`inaproc:harvest`, baris yang sama, lihat `data-acquisition.md`). Jadi cakupannya hanya instansi/tahun yang sudah dimuat, dan selalu tampilkan cakupan itu (`/realization/coverage`, atau `coverage` di ringkasan instansi).

```ts
interface RealizationLine {
  id: number;
  institution: { code: string | null; name_in_source: string };  // "KAB. TEGAL" → D142
  satker: { name: string; code: string | null };
  kode_paket: string;               // ID paket/pesanan di INAPROC
  kode_rups: string[];              // penghubung ke /rup/{kode_rup}
  year: number;
  sumber_transaksi: string;         // "E-Katalog Versi 5.0" | "E-Katalog Versi 6.0" | "Non Tender" | "Tender" | "Pencatatan Non Tender" | "Pencatatan Swakelola" | ...
  sumber_dana: string | null;
  supplier_name: string | null;     // nama saja, tanpa ID penyedia
  metode_pengadaan: string | null;
  jenis_pengadaan: string | null;
  nama: string;                     // nama paket, ATAU nama barang untuk baris pesanan e-Katalog 5.0
  line: { no: number; of: number }; // "baris 2 dari 12" pada pesanan multi-barang; 1 dari 1 = paket biasa
  status_paket: string | null;      // teks mentah dari sistem asal
  tahapan_pengadaan: string | null;
  nilai_pagu: number | null;        // rencana; sering 0 pada baris katalog
  total_nilai: number | null;       // nilai tercatat paket/baris, BUKAN harga satuan
  nilai_pdn: number | null;
  nilai_umk: number | null;
  is_tahun_jamak: boolean | null;
  informasi_tahun_jamak: string | null;
  inaproc_url: string | null;       // halaman paket di data.inaproc.id (rincian barang e-Katalog 6.0 ada di sana)
  provenance: { source_id: 'inaproc'; file_name: string; downloaded_at: string | null; ingestion_run_id: number };
}

// GET /realization
// Filter sama dengan dashboard data.inaproc.id/realisasi; parameter multi menerima nilai dipisah koma.
//   institution=D142, tahun=2025, jenis_instansi=4 (atau kind: kabupaten), satker=<kode>,
//   sumber_transaksi=E-Katalog Versi 6.0, sumber_dana=APBD, metode_pengadaan=E-Purchasing,
//   status_paket=PAKET SELESAI (alias lama: status), jenis_pengadaan=Barang, tahapan_pengadaan=Kontrak,
//   is_tahun_jamak=Ya|No|true|false,
//   q/search_paket=<kata nama paket>, search_kode=<kode paket persis>, search_kode_rup=<kode RUP persis, pisah koma>,
//   search_penyedia/supplier=<bagian nama penyedia>, kode_paket=, kode_rup=, min_nilai=, max_nilai=,
//   sort_by=nama_paket|total_nilai|nilai_pdn|nilai_umk|nilai_pagu, sort_dir=asc|desc,
//   order=nilai_desc|nilai_asc (alias lama untuk total_nilai), limit=, offset=
// Catatan: eselon dan kd_penyedia tidak tersedia di ekspor CSV INAPROC (tidak ada di skema kita).
type RealizationList = Page<RealizationLine> & { notes: string[] };

// GET /realization/facets?year=&jenis_instansi=&institution=&sumber_transaksi=
// Opsi dropdown + jumlah baris (count) dari data yang sudah dimuat. satker hanya diisi bila institution diberikan;
// status_paket bisa dipersempit dengan sumber_transaksi; eselon selalu [] (tidak ada di CSV).
interface RealizationFacets {
  data: {
    tahun: { value: number; count: number }[];
    jenis_instansi: { value: string; kind: string; label: string; count: number }[]; // value: 1..5
    instansi: { value: string; label: string; name_in_source: string | null; count: number }[];
    satker: { value: string; label: string; count: number }[];
    sumber_transaksi: { value: string; count: number }[];
    sumber_dana: { value: string; count: number }[];
    metode_pengadaan: { value: string; count: number }[];
    jenis_pengadaan: { value: string; count: number }[];
    status_paket: { value: string; count: number }[];
    tahun_jamak: { value: 'Ya' | 'No'; label: string; count: number }[];
    eselon: { value: string; label: string; count: number }[];
  };
  notes: string[];
}

// GET /realization/summary?<filter yang sama dengan /realization>
// Total baris/paket/nilai untuk kartu ringkasan di atas tabel.
interface RealizationSummary {
  data: {
    rows: number;                    // jumlah baris cocok (sama dengan meta.total di /realization)
    orders: number;                  // distinct (sumber_transaksi, kode_paket)
    total_nilai: number | null;
    nilai_pdn: number | null;
    nilai_umk: number | null;
    nilai_pagu: number | null;
  };
  notes: string[];
}

interface RealizationGroup { value: string | null; orders: number; lines: number; total_nilai: number | null }
// GET /institutions/{code}/realization?year=   (year default: tahun terbaru yang dimuat)
interface InstitutionRealization {
  data: {
    institution: { code: string; name: string };
    loaded: boolean;                 // false → tampilkan "Data realisasi per paket belum dimuat untuk instansi ini"
    year: number | null; available_years: number[];
    orders: number; lines: number;
    total_nilai: number | null; nilai_pdn: number | null; pdn_share: number | null; nilai_umk: number | null;
    by_sumber_transaksi: RealizationGroup[];
    by_status: RealizationGroup[];
    by_jenis_pengadaan: RealizationGroup[];
    top_suppliers: { name: string; orders: number; total_nilai: number | null; share: number | null }[];
    lkpp_comparison: { year: number; lkpp_realization_value: number | null; loaded_share: number | null } | null;
  };
  coverage: RealizationCoverageRow[];
  notes: string[];
}

// GET /realization/live  (on the fly dari dashboard data.inaproc.id/realisasi; default year = tahun berjalan WIB)
// Menerima filter yang sama dengan /realization: year, jenis_instansi (1..5 atau kind), institution, satker,
// sumber_transaksi (kode atau nama), sumber_dana, metode_pengadaan, status_paket, is_tahun_jamak (Ya|No),
// search_paket/q, search_penyedia/supplier, search_kode/kode_paket, search_kode_rup/kode_rup,
// sort_by, sort_dir, limit (20|50|100), page, cursor (cursor pagination dari INAPROC).
//
// GET /realization/live/summary?<filter yang sama> → { data: { jumlah_paket, total_nilai, year, last_update }, provenance, notes }
// GET /realization/live/facets?year=&jenis_instansi=&institution=&sumber_transaksi= → opsi dropdown langsung dari INAPROC
//   ({ default_year, tahun, jenis_instansi, instansi, satker, sumber_transaksi, sumber_dana, metode_pengadaan, status_paket, tahun_jamak, last_update })

// GET /realization/coverage
interface RealizationCoverageRow {
  institution: { code: string | null; name: string | null; name_in_source: string };
  year: number; sumber_transaksi: string; rows: number; total_nilai: number | null; downloaded_at: string | null;
}
```

**Ide tampilan:**
- **Tab "Realisasi" di profil instansi:**
  - komposisi per sumber transaksi (donut atau bar);
  - status paket;
  - penyedia teratas, diberi catatan "dikelompokkan berdasarkan nama";
  - tabel paket dengan filter;
  - kartu "cocok X% dengan angka realisasi LKPP" dari `lkpp_comparison`, sebagai bukti datanya utuh.
- **Pencarian barang:** `/realization?q=` atau grup `realization` di `/search`.
- **Pesanan multi-barang e-Katalog 5.0:** ambil semua barisnya dengan `kode_paket=`, lalu tampilkan sebagai daftar barang.
- **Tombol "Lihat rincian di INAPROC"** kalau `inaproc_url` ada.

**Detail per paket (opsional, hasil `inaproc:harvest-details`):**

```ts
// GET /realization/{kode_paket}/detail?year=&sumber_transaksi= → selalu 200; ekatalog/tender null = belum ditangkap.
// Detail yang belum ada (paket E-Katalog 6.0/Tender) diambil live dari INAPROC saat request ini dijawab
// (biasanya < 1 dtk, maks ~4 dtk; rate limit `live`). Kirim year & sumber_transaksi untuk paket dari /realization/live
// yang belum tersimpan di inaproc_realisasi_lines. Kalau masih null, coba lagi sebentar atau antrekan lewat harvest-requests.
type DetailProvenance = { source_id: 'inaproc'; source_url: string; fetched_at: string; ingestion_run_id: number };
interface EkatalogItemDetail {
  line_no: number; order_id: string | null; kode_produk: string | null; nama_produk: string | null;
  kode_kategori: string | null; nama_kategori: string | null;
  harga_asli: number | null; harga_satuan: number | null; kuantitas: number | null; subtotal: number | null;
  is_inovasi: boolean | null; tahun_anggaran: number | null;
}
interface RealizationDetail {
  data: {
    kode_paket: string;
    ekatalog: {
      has_detail: boolean; sumber_transaksi: string | null; year: number | null; institution_code: string | null;
      provenance: DetailProvenance;
      pesanan: {
        order_id: string | null; jenis_klpd: string | null; nama_klpd: string | null; nama_satker: string | null;
        nama_paket: string | null; jenis_pengadaan: string | null; metode_pengadaan: string | null;
        lokasi: Record<string, unknown>[] | null; data_rup: Record<string, unknown>[];
      } | null;
      items: EkatalogItemDetail[];
    } | null;
    tender: {
      has_detail: boolean; sumber_transaksi: string | null; year: number | null; institution_code: string | null;
      provenance: DetailProvenance;
      detail: Record<string, unknown> | null;   // field sumber, mis. nama_tender, nilai_hps, nilai_pagu, kode_tender, tanggal_tender, ...
      jadwal: Record<string, unknown>[] | null; // [{ tahapan, mulai, akhir }, ...]
    } | null;
  };
  notes: string[];
}
```

- `ekatalog` terisi untuk pesanan **E-Katalog 6.0** yang sudah diproses; `tender` untuk sumber **Tender** (`Tender`, `Tender Versi 5`, dsb.). E-Katalog 5.0 dan Non Tender mengembalikan `detail=null` di sumber, jadi tidak diambil.
- `has_detail: false` berarti detail sudah dicoba tetapi sumber menjawab `null`; `null` pada `ekatalog`/`tender` berarti belum pernah dicoba. UI bisa memakai `inaproc_url` sebagai tombol "Lihat di INAPROC" tetap.
- Harga dan jumlah di `items` adalah nilai transaksi dari detail pesanan; jangan menyebutnya harga tayang katalog. Untuk ringkasan per paket, `total_nilai` di daftar realisasi tetap "nilai tercatat".

**Aturan tampilan:**
- `total_nilai` ditulis "nilai tercatat". Jangan menyebutnya harga satuan atau nilai kontrak.
- Selalu tampilkan sumber ("Data INAPROC, diunduh {downloaded_at}") dan cakupannya.
- Jangan menjumlahkan angka ini dengan nilai award OCDS atau pagu SiRUP.

### 8.6 Ambil data INAPROC yang belum ada (on demand)

Kalau halaman membuka instansi yang realisasinya belum dimuat (`loaded: false`) atau paket E-Katalog 6.0/Tender yang detailnya belum ditangkap (`ekatalog`/`tender` = `null`), UI meminta data itu diambil:

| Method | Path | Isi |
|---|---|---|
| `POST` | `/realization/harvest-requests` | body `{ "institution": "D265", "year"?: 2025 }` (tabel realisasi satu instansi; default tahun = tahun terbaru yang sudah dimuat) **atau** `{ "kode_paket": "..." }` (detail satu paket). `202` = masuk antrean, `200` = sudah ada / sudah antre / baru gagal. `404` instansi/paket tidak dikenal, `422` tahun di luar rentang atau sumber transaksi tidak punya detail, `503` antrean penuh. |
| `GET` | `/realization/harvest-requests/{id}` | status permintaan (`no-store`). |
| `GET` | `/realization/harvest-requests/{id}/rows?offset=&limit=` | baris yang **sudah** terambil oleh harvest tabel yang sedang berjalan, urutan dashboard, `limit` ≤ 100 (`no-store`). `meta.loaded` = jumlah baris yang bisa dipaginasi sejauh ini, `meta.rows_total` = total tabel di dashboard. Sementara & belum divalidasi; kosong bila permintaan bukan scope yang sedang `running`. Setelah `done`, baca tabel resmi dari `/realization`. |

```ts
interface HarvestRequest {
  id: number | null;                 // null = tidak ada yang diantrekan (data sudah ada)
  kind: 'scope' | 'detail';
  institution_code: string | null; year: number | null;
  kode_paket: string | null; detail_kind: 'ekatalog' | 'tender' | null;
  status: 'queued' | 'running' | 'done' | 'failed';
  queue_position: number | null;     // 1 = sedang/berikutnya diproses
  progress: { rows_captured: number; rows_total: number | null; pages: number } | null; // scope yang sedang berjalan
  preview: Record<string, unknown>[] | null; // halaman pertama (≤100 baris) sebelum validasi; SEMENTARA
  requested_at: string | null; started_at: string | null; finished_at: string | null;
  message: string | null;            // ringkasan job atau error terakhir
}
// Respons: { data: HarvestRequest, notes: string[] }
```

- API hanya **mencatat** permintaan. Proses terpisah (`harvester`, klien HTTP fetch bertanda tangan tanpa browser) memprosesnya satu per satu, terlama dulu, dengan jeda sopan yang sama seperti `inaproc:harvest`. Halaman tidak pernah menunggu sumber: tampilkan status, poll tiap ±3 detik, lalu muat ulang data saat `status = done`.
- Pengukuran lokal 18 Des 2026: detail satu paket ±5–6 detik; tabel instansi 2.329 baris (24 halaman) ±35 detik.
- `preview` hanya untuk ditampilkan dengan label **sementara, belum lengkap dan belum divalidasi**. Data resmi baru masuk ke `/realization` setelah seluruh tabel terambil dan jumlah barisnya cocok dengan total dashboard.
- Target yang gagal dijawab `failed` selama 15 menit sebelum bisa diantrekan lagi. Tabel lebih dari 400 halaman (40.000 baris) ditolak untuk permintaan on demand (`message` diawali `table too large`); muat lewat job manual.
- Respons `/institutions/{code}/realization` dengan `loaded: false` dan `/realization/{kode_paket}/detail` tanpa detail dikirim `Cache-Control: no-store`, supaya hasil harvest langsung terlihat.

## 9. Performa & tips implementasi

| Panggilan | Waktu (lokal) |
|---|---|
| Detail (`/tenders/{ocid}`, `/suppliers/{id}`, `/institutions/{code}`, `/realization/{kode_paket}/detail`), statistik | 5–20 ms |
| `/tenders` dengan filter instansi atau penyedia | 10–20 ms |
| `/tenders` tanpa filter, urut nilai, atau pencarian judul `q` | 100–400 ms |
| `/rup` | 10–50 ms |
| `/rup/{kode}` pertama kali (ambil langsung dari SiRUP) | 0,5–3 detik; berikutnya ~5 ms |
| `/realization/{kode_paket}/detail` yang detailnya belum ada (ambil langsung dari INAPROC) | ~0,5 detik, maks ~4 detik; berikutnya 5–20 ms |

- Kotak pencarian: debounce sekitar 300 ms. `/tenders`, `/suppliers`, dan `/rup` menolak `q` yang kurang dari 2 huruf (400). `/institutions` menerima 1 huruf.
- Halaman detail RUP: tampilkan skeleton saat loading. Request pertama bisa memakan sampai 3 detik.
- Pakai paging dari server (`limit` 20–50). Jangan minta `limit=200` hanya untuk menghitung total, karena `meta.total` sudah ada.
- Data OCDS dan LKPP jarang berubah, jadi aman di-cache (Next.js `revalidate: 300`, atau SWR/React Query `staleTime` beberapa menit). Data RUP diperiksa tiap jam; `revalidate: 60` cukup.
- Tangani `429`: tunggu sesuai `Retry-After`, jangan langsung mengulang dalam loop.
- Format angka dan tanggal pakai locale `id-ID` dan zona waktu `Asia/Jakarta`.

## 10. Glosarium singkat

| Istilah | Arti |
|---|---|
| K/L/PD | Kementerian / Lembaga / Perangkat Daerah, yaitu instansi pembeli |
| Satker | Satuan kerja, unit di bawah instansi |
| RUP / kode RUP | Rencana Umum Pengadaan, dan ID paketnya di SiRUP |
| TA | Tahun anggaran |
| Pagu | Batas anggaran yang direncanakan untuk paket |
| HPS | Harga Perkiraan Sendiri, perkiraan harga oleh pembeli sebelum tender |
| Award / penetapan pemenang | Hasil pemilihan penyedia |
| LPSE | Layanan Pengadaan Secara Elektronik, unit yang menjalankan tender, bukan pembeli |
| PDN / UMK | Produk Dalam Negeri / Usaha Mikro dan Kecil |
| E-Purchasing | Pembelian lewat katalog elektronik |
| KSO | Kerja sama operasi: satu award dimenangkan beberapa penyedia |
| OCID | ID proses tender dalam standar OCDS |
| HHI | Herfindahl-Hirschman Index, ukuran konsentrasi (0–1) |

## 11. Isi folder `api-examples/`

Respons asli dari API lokal, 17 Desember 2026. Data OCDS di dalamnya berlisensi ODbL (atribusi: ICW / opentender.net).

| File | Dari |
|---|---|
| `institutions.list.json` | `/institutions?q=tegal&limit=3` |
| `institutions.detail.json` | `/institutions/D142` |
| `institutions.rankings.json` | `/institutions/rankings?metric=realization_ratio&kind=kabupaten&min_rup_value=100000000000&limit=5` |
| `institutions.tender-stats.json` | `/institutions/D142/tender-stats?from=2017` |
| `institutions.top-suppliers.json` | `/institutions/D142/top-suppliers?from=2017&to=2023&limit=5` |
| `tenders.list.json` | `/tenders?institution=D142&year=2022&sort=award_desc&limit=3` |
| `tenders.detail.json` | `/tenders/ocds-20h3g7-10000065` |
| `suppliers.list.json` | `/suppliers?q=andalan&limit=3` |
| `suppliers.detail.json` | `/suppliers/298064-1` |
| `stats.tenders-yearly.json` | `/stats/tenders-yearly` |
| `rup.list.json` | `/rup?year=2027&sort=pagu_desc&limit=3` |
| `rup.detail-with-ocds.json` | `/rup/43480353` (paket 2023 yang tersambung ke OCDS) |
| `rup.detail-new.json` | `/rup/69436151` (paket TA 2027) |
| `rup.detail-not-found.json` | `/rup/1` |
| `rup.facets.json` | `/rup/facets?year=2026` |
| `overview.json` | `/overview` |
| `institutions.indicators.json` | `/institutions/D142/indicators` |
| `indicators.ranking.json` | `/indicators?indicator=top_supplier_share&status=review&limit=3` |
| `indicators.definitions.json` | `/indicators/definitions` |
| `search.json` | `/search?q=tegal&limit=3` |
| `regions.provinces.json` | `/regions/provinces` |
| `realization.list.json` | `/realization?institution=D142&q=beton&limit=3` |
| `realization.order-lines.json` | `/realization?kode_paket=12058691&limit=5` (pesanan e-Katalog 5.0 multi-barang) |
| `institutions.realization.json` | `/institutions/D142/realization` |
| `realization.coverage.json` | `/realization/coverage` |
| `institutions.rup-summary.json` | `/institutions/K73/rup-summary?year=2027` |
| `error.invalid-request.json`, `error.not-found.json`, `error.unauthorized.json` | `/rup/abc`, `/institutions/D99999`, request tanpa `X-API-Key` |
| `meta.sources.json`, `meta.ingestion-runs.json` | `/meta/sources`, `/meta/ingestion-runs?limit=3` |
| `openapi.json` | `/openapi.json` (spec lengkap) |
