'use client';

import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { EmptyState, Input, PageHeader, Tag } from '../components/ui';

type GlossaryCategory = 'anggaran' | 'dokumen' | 'pelaku' | 'indikator';

interface GlossaryItem {
  term: string;
  fullName?: string;
  category: GlossaryCategory;
  definition: string;
  note?: string;
}

const CATEGORY_LABELS: Record<GlossaryCategory, string> = {
  anggaran: 'Anggaran & Nilai',
  dokumen: 'Sistem & Dokumen',
  pelaku: 'Metode & Pelaku',
  indikator: 'Indikator & Analisis',
};

const GLOSSARY_ITEMS: GlossaryItem[] = [
  {
    term: 'Pagu',
    category: 'anggaran',
    definition:
      'Batas atas anggaran yang direncanakan untuk satu paket pengadaan sebelum proses pemilihan penyedia dimulai.',
    note: 'Pagu adalah rencana, bukan nilai kontrak atau uang yang sudah dibayarkan.',
  },
  {
    term: 'HPS',
    fullName: 'Harga Perkiraan Sendiri',
    category: 'anggaran',
    definition:
      'Perkiraan harga barang atau jasa yang disusun instansi sebagai acuan kewajaran harga penawaran saat tender.',
    note: 'Di tabel tender OCDS, nilai ini ditandai perkiraan (*) karena belum dikonfirmasi penerbit.',
  },
  {
    term: 'Nilai Penetapan Pemenang',
    fullName: 'Award Value',
    category: 'anggaran',
    definition:
      'Nilai penawaran dari penyedia yang ditetapkan sebagai pemenang tender. Nilainya bisa berbeda dengan nilai kontrak final atau realisasi pembayaran.',
  },
  {
    term: 'Realisasi',
    category: 'anggaran',
    definition:
      'Nilai transaksi belanja pengadaan yang sudah terlaksana dan tercatat di sistem pelaporan resmi seperti Portal Satu Data LKPP atau INAPROC.',
  },
  {
    term: 'PDN',
    fullName: 'Produk Dalam Negeri',
    category: 'anggaran',
    definition:
      'Barang atau jasa yang diproduksi atau dikerjakan oleh pelaku usaha di Indonesia. Porsi PDN menunjukkan persentase realisasi belanja yang memakai produk lokal.',
  },
  {
    term: 'UMK',
    fullName: 'Usaha Mikro dan Kecil',
    category: 'anggaran',
    definition:
      'Penanda pada paket RUP yang diperuntukkan atau terbuka bagi pelaku usaha skala mikro dan kecil.',
  },
  {
    term: 'Sumber Dana (APBN / APBD / BLUD)',
    category: 'anggaran',
    definition:
      'Asal pembiayaan paket pengadaan: APBN dari anggaran pemerintah pusat, APBD dari anggaran pemerintah daerah, dan BLUD dari badan layanan umum daerah seperti rumah sakit daerah.',
  },
  {
    term: 'TA',
    fullName: 'Tahun Anggaran',
    category: 'anggaran',
    definition:
      'Periode satu tahun pelaksanaan anggaran pemerintah (1 Januari sampai 31 Desember) yang menjadi acuan paket RUP maupun realisasi.',
  },
  {
    term: 'RUP',
    fullName: 'Rencana Umum Pengadaan',
    category: 'dokumen',
    definition:
      'Daftar rencana kebutuhan belanja barang dan jasa suatu instansi pemerintah untuk satu tahun anggaran sebelum tender atau pembelian dilakukan.',
  },
  {
    term: 'SiRUP',
    fullName: 'Sistem Informasi Rencana Umum Pengadaan',
    category: 'dokumen',
    definition:
      'Portal resmi milik LKPP tempat instansi pemerintah mengumumkan paket RUP kepada publik.',
  },
  {
    term: 'INAPROC',
    category: 'dokumen',
    definition:
      'Platform pengadaan digital nasional milik LKPP yang memuat data realisasi transaksi belanja pemerintah, termasuk e-Katalog, non tender, dan swakelola.',
  },
  {
    term: 'E-Katalog (v5 & v6)',
    category: 'dokumen',
    definition:
      'Sistem katalog elektronik pemerintah tempat instansi dapat membeli barang atau jasa langsung dari daftar produk yang sudah tayang tanpa tender konvensional.',
  },
  {
    term: 'OCDS',
    fullName: 'Open Contracting Data Standard',
    category: 'dokumen',
    definition:
      'Standar terbuka internasional untuk mempublikasikan data pengadaan dari tahap rencana, tender, hingga penetapan pemenang. Data tender 2014-2023 di PRISM berasal dari OCDS Indonesia (ICW / opentender.net, lisensi ODbL 1.0).',
  },
  {
    term: 'Pra-DIPA',
    category: 'dokumen',
    definition:
      'Paket RUP yang diumumkan sebelum dokumen anggaran resmi (DIPA/DPA) disahkan, agar proses pengadaan bisa dimulai lebih awal.',
  },
  {
    term: 'K/L/PD',
    fullName: 'Kementerian, Lembaga, dan Pemerintah Daerah',
    category: 'pelaku',
    definition:
      'Instansi pemerintah pusat maupun daerah (provinsi, kabupaten, kota) yang menjadi pembeli dalam pengadaan publik.',
  },
  {
    term: 'Satker',
    fullName: 'Satuan Kerja',
    category: 'pelaku',
    definition:
      'Unit kerja atau dinas di bawah suatu instansi (K/L/PD) yang mengelola anggaran dan melaksanakan paket pengadaan secara langsung.',
  },
  {
    term: 'LPSE',
    fullName: 'Layanan Pengadaan Secara Elektronik',
    category: 'pelaku',
    definition:
      'Unit penyelenggara sistem elektronik untuk pelaksanaan tender. LPSE adalah pengelola sistem, bukan instansi pemilik anggaran atau pembeli.',
  },
  {
    term: 'LKPP',
    fullName: 'Lembaga Kebijakan Pengadaan Barang/Jasa Pemerintah',
    category: 'pelaku',
    definition:
      'Lembaga pemerintah yang merumuskan kebijakan serta mengelola sistem pengadaan publik nasional seperti SiRUP, e-Katalog, dan INAPROC.',
  },
  {
    term: 'Penyedia',
    category: 'pelaku',
    definition:
      'Perusahaan, badan usaha, atau perorangan yang menyediakan barang atau jasa dan memenangkan paket pengadaan.',
  },
  {
    term: 'KSO',
    fullName: 'Kerja Sama Operasi',
    category: 'pelaku',
    definition:
      'Gabungan dua atau lebih penyedia (konsorsium) yang bekerja sama untuk mengikuti dan mengerjakan satu paket tender bersama.',
  },
  {
    term: 'Non Tender',
    category: 'pelaku',
    definition:
      'Pengadaan barang atau jasa di luar mekanisme tender terbuka, misalnya pengadaan langsung atau penunjukan langsung untuk nilai atau kondisi tertentu sesuai aturan.',
  },
  {
    term: 'Swakelola',
    category: 'pelaku',
    definition:
      'Pengadaan barang atau jasa yang direncanakan, dikerjakan, atau diawasi sendiri oleh instansi pemerintah, instansi lain, atau kelompok masyarakat.',
  },
  {
    term: 'Indeks HHI',
    fullName: 'Herfindahl-Hirschman Index',
    category: 'indikator',
    definition:
      'Ukuran konsentrasi pemenang tender bernilai 0 sampai 1. Makin tinggi nilainya, makin terpusat nilai tender pada sedikit penyedia. Acuan umum: rendah di bawah 0,15, sedang 0,15-0,25, dan tinggi di atas 0,25.',
  },
  {
    term: 'Top-1 / Top-5 Share',
    category: 'indikator',
    definition:
      'Persentase total nilai penetapan pemenang di suatu instansi yang dimenangkan oleh 1 penyedia teratas (Top-1) atau 5 penyedia teratas (Top-5).',
  },
  {
    term: 'Status "Perlu Ditinjau"',
    category: 'indikator',
    definition:
      'Penanda statistik ketika nilai indikator suatu instansi berada di 10% teratas dibanding kelompok instansi sejenis (dengan minimal 20 data).',
    note: 'Status ini hanya informasi awal untuk ditelaah lebih lanjut, bukan temuan atau tuduhan pelanggaran.',
  },
];

export function GlossaryPage() {
  const [q, setQ] = useState('');
  const [category, setCategory] = useState<GlossaryCategory | ''>('');

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return GLOSSARY_ITEMS.filter((item) => {
      if (category && item.category !== category) return false;
      if (!query) return true;
      return (
        item.term.toLowerCase().includes(query) ||
        (item.fullName?.toLowerCase().includes(query) ?? false) ||
        item.definition.toLowerCase().includes(query) ||
        (item.note?.toLowerCase().includes(query) ?? false)
      );
    });
  }, [q, category]);

  return (
    <div className="space-y-5">
      <PageHeader title="Kamus" />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group">
          <button
            type="button"
            onClick={() => setCategory('')}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
              category === ''
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground'
            }`}
          >
            Semua ({GLOSSARY_ITEMS.length})
          </button>
          {(Object.keys(CATEGORY_LABELS) as GlossaryCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                category === cat
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground'
              }`}
            >
              {CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>

        <div className="relative min-w-[220px] flex-1 max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari istilah (mis. Pagu, KSO, HHI)..."
            aria-label="Cari istilah di kamus"
            className="pl-9 text-xs"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
          <EmptyState
            title="Istilah tidak ditemukan"
            description="Coba kata kunci lain atau pilih kategori Semua."
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((item) => (
            <article key={item.term} className="rounded-xl border bg-card p-5 shadow-xs space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-foreground">{item.term}</h2>
                  {item.fullName && (
                    <p className="text-xs text-muted-foreground">{item.fullName}</p>
                  )}
                </div>
                <Tag tone="slate">{CATEGORY_LABELS[item.category]}</Tag>
              </div>
              <p className="text-sm leading-relaxed text-foreground/90">{item.definition}</p>
              {item.note && (
                <p className="text-xs leading-relaxed text-muted-foreground">{item.note}</p>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
