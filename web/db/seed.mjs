// Seed dummy diskusi forum untuk pengembangan lokal (bukan data produksi).
// Memakai tautan entitas nyata di PRISM; semua akun demo berdomain @demo.prism.local
// dan bisa dibersihkan kapan saja dengan: node db/seed.mjs --clear
import { randomBytes, scryptSync } from 'node:crypto';
import postgres from 'postgres';

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) {
  console.error('DATABASE_URL belum diatur. Jalankan dengan: set -a && source .env && set +a && npm run db:seed');
  process.exit(1);
}

const clearOnly = process.argv.includes('--clear');
const sql = postgres(databaseUrl, { max: 1 });

function hashPassword(pw) {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${scryptSync(pw, salt, 64).toString('hex')}`;
}

const DEMO_USERS = [
  { id: '11111111-1111-4111-8111-111111111101', name: 'Nadia Pratama', email: 'nadia@demo.prism.local' },
  { id: '11111111-1111-4111-8111-111111111102', name: 'Raka Wibowo', email: 'raka@demo.prism.local' },
  { id: '11111111-1111-4111-8111-111111111103', name: 'Siti Rahmawati', email: 'siti@demo.prism.local' },
  { id: '11111111-1111-4111-8111-111111111104', name: 'Dimas Santoso', email: 'dimas@demo.prism.local' },
  { id: '11111111-1111-4111-8111-111111111105', name: 'Ayu Lestari', email: 'ayu@demo.prism.local' },
];

const hoursAgo = (h) => new Date(Date.now() - h * 3600_000).toISOString();

const DEMO_TOPICS = [
  {
    id: '22222222-2222-4222-8222-222222222201',
    authorId: DEMO_USERS[0].id,
    category: 'instansi',
    entityType: 'instansi',
    entityId: 'D142',
    entityLabel: 'Pemerintah Daerah Kabupaten Tegal',
    title: 'Komposisi belanja e-Katalog di Kab. Tegal makin dominan dibanding tender konvensional',
    body: [
      'Baru cek profil realisasi **Kabupaten Tegal**. Porsi transaksi lewat **E-Katalog Versi 5.0 & 6.0** sekarang jauh lebih besar dibanding tender biasa.',
      '',
      '/instansi/D142',
      '',
      'Menariknya, angka realisasi per paket di INAPROC juga cocok dengan total agregat resmi LKPP. Ada yang sudah bandingkan dengan kabupaten tetangga?',
    ].join('\n'),
    createdAt: hoursAgo(2),
    votes: [0, 1, 2, 3, 4],
    comments: [
      {
        id: '33333333-3333-4333-8333-333333333301',
        parentId: null,
        authorId: DEMO_USERS[1].id,
        body: 'Setuju, trennya memang banyak pindah ke e-Purchasing sejak katalog lokal aktif. Enaknya di E-Katalog 6.0 rincian item dan harga satuannya bisa langsung dicek per produk.',
        createdAt: hoursAgo(1.5),
        votes: [0, 2, 3],
      },
      {
        id: '33333333-3333-4333-8333-333333333302',
        parentId: '33333333-3333-4333-8333-333333333301',
        authorId: DEMO_USERS[0].id,
        body: 'Betul! Tombol **Cari harga** di halaman detail paket E-Katalog 6.0 lumayan membantu buat cek kisaran harga pasar secara cepat.',
        createdAt: hoursAgo(1.1),
        votes: [1, 4],
      },
      {
        id: '33333333-3333-4333-8333-333333333303',
        parentId: '33333333-3333-4333-8333-333333333302',
        authorId: DEMO_USERS[2].id,
        body: 'Tetap perlu ingat ya, harga katalog biasanya sudah termasuk pajak, ongkir instansi, dan syarat garansi/TKDN, jadi bukan perbandingan 1:1 dengan marketplace ritel.',
        createdAt: hoursAgo(0.7),
        votes: [0, 1, 3, 4],
      },
    ],
  },
  {
    id: '22222222-2222-4222-8222-222222222202',
    authorId: DEMO_USERS[2].id,
    category: 'realisasi',
    entityType: 'realisasi',
    entityId: '01K9AC32YAE6WPQGCA3HV1T2AF',
    entityLabel: 'Pengadaan Alat Dapur',
    title: 'Cara membaca rincian barang pada pesanan E-Katalog 6.0',
    body: [
      'Buat teman-teman yang baru eksplor halaman **Realisasi**, kalau buka paket E-Katalog 6.0 seperti contoh ini:',
      '',
      '/realisasi/01K9AC32YAE6WPQGCA3HV1T2AF?year=2025',
      '',
      '- Tabel utama hanya menampilkan **total nilai paket** (bukan harga satuan).\n- Setelah paket dibuka, rincian item, kuantitas, dan harga satuan per barang baru muncul dari detail pesanan INAPROC.',
    ].join('\n'),
    createdAt: hoursAgo(6),
    votes: [0, 1, 2, 4],
    comments: [
      {
        id: '33333333-3333-4333-8333-333333333304',
        parentId: null,
        authorId: DEMO_USERS[3].id,
        body: 'Info berguna! Tadi sempat bingung kenapa nilai di daftar utama berbeda dengan harga satuan, ternyata yang di tabel adalah nilai total pesanan.',
        createdAt: hoursAgo(4.5),
        votes: [2],
      },
    ],
  },
  {
    id: '22222222-2222-4222-8222-222222222203',
    authorId: DEMO_USERS[1].id,
    category: 'tender',
    entityType: 'tender',
    entityId: 'ocds-20h3g7-10000065',
    entityLabel: 'Tender OCDS 10000065',
    title: 'Membandingkan pagu rencana, HPS, dan nilai pemenang di arsip tender OCDS',
    body: [
      'Di data historis OCDS (2014–2023), kita bisa lihat tiga angka secara terpisah: **pagu (rencana)**, **perkiraan HPS**, dan **nilai pemenang**.',
      '',
      '/tender/ocds-20h3g7-10000065',
      '',
      '> Penting: nilai penetapan pemenang bukan selalu sama dengan nilai kontrak akhir atau realisasi pembayaran.',
    ].join('\n'),
    createdAt: hoursAgo(14),
    votes: [0, 1, 3],
    comments: [
      {
        id: '33333333-3333-4333-8333-333333333305',
        parentId: null,
        authorId: DEMO_USERS[4].id,
        body: 'Kalau lihat indikator *nilai pemenang dekat HPS*, kadang itu memang wajar untuk pekerjaan dengan spesifikasi standar atau peserta terbatas, jadi bagus kalau dibaca bareng konteks paketnya.',
        createdAt: hoursAgo(11),
        votes: [0, 1],
      },
    ],
  },
  {
    id: '22222222-2222-4222-8222-222222222204',
    authorId: DEMO_USERS[3].id,
    category: 'rup',
    entityType: 'rup',
    entityId: '43480353',
    entityLabel: 'Paket RUP 43480353',
    title: 'Menelusuri kode RUP dari rencana SiRUP sampai ke tender terkait',
    body: [
      'Salah satu fitur yang paling enak dipakai di sini: satu **Kode RUP** bisa langsung menghubungkan data rencana di SiRUP dengan tender OCDS-nya.',
      '',
      '/rup/43480353',
      '',
      'Ada yang punya tips filter cepat untuk memantau paket RUP baru tahun anggaran berjalan?',
    ].join('\n'),
    createdAt: hoursAgo(26),
    votes: [0, 2],
    comments: [
      {
        id: '33333333-3333-4333-8333-333333333306',
        parentId: null,
        authorId: DEMO_USERS[0].id,
        body: 'Biasanya saya filter di halaman **Rencana (RUP)** berdasarkan instansi + urutkan `Pagu terbesar`, lalu cek sumber dananya (APBN/APBD).',
        createdAt: hoursAgo(22),
        votes: [3],
      },
      {
        id: '33333333-3333-4333-8333-333333333307',
        parentId: '33333333-3333-4333-8333-333333333306',
        authorId: DEMO_USERS[3].id,
        body: 'Siap, terima kasih tipsnya! Langsung dicoba.',
        createdAt: hoursAgo(20),
        votes: [],
      },
    ],
  },
  {
    id: '22222222-2222-4222-8222-222222222205',
    authorId: DEMO_USERS[4].id,
    category: 'umum',
    entityType: null,
    entityId: null,
    entityLabel: null,
    title: 'Panduan singkat: bedanya Pagu, HPS, Award, dan Nilai Realisasi',
    body: [
      'Ringkasan cepat supaya tidak tertukar saat membaca grafik atau berdiskusi di forum:',
      '',
      '1. **Pagu (RUP)**: plafon anggaran di tahap perencanaan (SiRUP).\n2. **HPS**: harga perkiraan sendiri yang disusun PPK sebelum pemilihan.\n3. **Nilai Award**: nilai penetapan pemenang tender (OCDS).\n4. **Nilai Tercatat Realisasi**: nilai paket/pesanan yang tercatat di INAPROC.',
      '',
      'Keempatnya berasal dari tahap berbeda, jadi jangan dijumlahkan jadi satu angka. Detail istilah lainnya ada di halaman `/kamus`.',
    ].join('\n'),
    createdAt: hoursAgo(40),
    votes: [0, 1, 2, 3, 4],
    comments: [],
  },
];

try {
  if (clearOnly) {
    const removed = await sql`
      DELETE FROM users WHERE email LIKE '%@demo.prism.local' RETURNING email
    `;
    console.log(`Dibersihkan: ${removed.length} akun demo beserta topik/komentar/vote terkait.`);
    process.exit(0);
  }

  const passwordHash = hashPassword('DemoPrism123!');

  for (const u of DEMO_USERS) {
    await sql`
      INSERT INTO users (id, name, email, password_hash, email_verified_at)
      VALUES (${u.id}::uuid, ${u.name}, ${u.email}, ${passwordHash}, now())
      ON CONFLICT (email) DO NOTHING
    `;
  }

  // Re-fetch actual user IDs in case email existed before
  const userRows = await sql`SELECT id, email FROM users WHERE email LIKE '%@demo.prism.local'`;
  const userIdByEmail = new Map(userRows.map((r) => [r.email, r.id]));
  const uid = (idx) => userIdByEmail.get(DEMO_USERS[idx].email);

  let insertedTopics = 0;
  let insertedComments = 0;

  for (const t of DEMO_TOPICS) {
    const authorId = userIdByEmail.get(DEMO_USERS.find((u) => u.id === t.authorId).email);
    const lastActivity = t.comments.length ? t.comments[t.comments.length - 1].createdAt : t.createdAt;
    const res = await sql`
      INSERT INTO forum_topics (
        id, author_id, title, body, category, entity_type, entity_id, entity_label, created_at, updated_at
      )
      VALUES (
        ${t.id}::uuid, ${authorId}::uuid, ${t.title}, ${t.body}, ${t.category},
        ${t.entityType}, ${t.entityId}, ${t.entityLabel}, ${t.createdAt}, ${lastActivity}
      )
      ON CONFLICT (id) DO NOTHING
      RETURNING id
    `;
    if (res.length > 0) insertedTopics++;

    for (const voterIdx of t.votes) {
      const voterId = uid(voterIdx);
      if (!voterId) continue;
      await sql`
        INSERT INTO forum_topic_votes (topic_id, user_id)
        VALUES (${t.id}::uuid, ${voterId}::uuid)
        ON CONFLICT DO NOTHING
      `;
    }

    for (const c of t.comments) {
      const cAuthorId = userIdByEmail.get(DEMO_USERS.find((u) => u.id === c.authorId).email);
      const cRes = await sql`
        INSERT INTO forum_comments (id, topic_id, parent_id, author_id, body, created_at)
        VALUES (${c.id}::uuid, ${t.id}::uuid, ${c.parentId}::uuid, ${cAuthorId}::uuid, ${c.body}, ${c.createdAt})
        ON CONFLICT (id) DO NOTHING
        RETURNING id
      `;
      if (cRes.length > 0) insertedComments++;

      for (const voterIdx of c.votes) {
        const voterId = uid(voterIdx);
        if (!voterId) continue;
        await sql`
          INSERT INTO forum_comment_votes (comment_id, user_id)
          VALUES (${c.id}::uuid, ${voterId}::uuid)
          ON CONFLICT DO NOTHING
        `;
      }
    }
  }

  console.log(`Seed lokal selesai: +${insertedTopics} topik, +${insertedComments} komentar (idempoten).`);
  console.log('Hapus data seed kapan saja: node db/seed.mjs --clear');
} finally {
  await sql.end();
}
