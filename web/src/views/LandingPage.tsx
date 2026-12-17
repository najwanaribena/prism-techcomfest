import { useMemo, useState } from 'react';
import {
  Building2,
  CalendarClock,
  FileText,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  getRandomInstitutionCode,
  getRupList,
  getYearlyTenderStats,
} from '../services/apiClient';
import { useApiQuery } from '../hooks/useApi';
import {
  formatCompactRupiah,
  formatNumber,
  parseSumberDana,
} from '../services/formatters';
import { navigateTo } from '../services/router';
import { ApiModeBadge, BrandMark, OcdsAttribution, Tag } from '../components/ui';

export function LandingPage() {
  const [pickingInst, setPickingInst] = useState(false);
  const statsQuery = useApiQuery(() => getYearlyTenderStats(), []);
  const rupQuery = useApiQuery(() => getRupList({ sort: 'newest', limit: 3 }), []);

  const handleRandomInstitution = async () => {
    setPickingInst(true);
    try {
      const code = await getRandomInstitutionCode();
      navigateTo('instansi', code);
    } finally {
      setPickingInst(false);
    }
  };

  const { chart2014to2023, totalTenders, totalAward } = useMemo(() => {
    const rows = statsQuery.data?.data ?? [];
    const byYear = new Map<number, { year: string; tenders: number; award: number }>();
    let tendersSum = 0;
    let awardSum = 0;
    for (const r of rows) {
      if (r.year < 2014 || r.year > 2023) continue;
      const curr = byYear.get(r.year) ?? { year: String(r.year), tenders: 0, award: 0 };
      curr.tenders += r.tenders;
      curr.award += r.award_value ?? 0;
      byYear.set(r.year, curr);
      tendersSum += r.tenders;
      awardSum += r.award_value ?? 0;
    }
    return {
      chart2014to2023: Array.from(byYear.values()).sort((a, b) => a.year.localeCompare(b.year)),
      totalTenders: tendersSum,
      totalAward: awardSum,
    };
  }, [statsQuery.data]);

  const rupPackages = rupQuery.data?.data ?? [];
  const cov2026 = rupQuery.data?.coverage.find((c) => c.tahun_anggaran === 2026);
  const cov2027 = rupQuery.data?.coverage.find((c) => c.tahun_anggaran === 2027);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <BrandMark />
            <span className="text-base font-bold tracking-tight text-slate-900">
              PRISM
            </span>
          </div>
          <nav className="hidden md:flex items-center gap-6 text-sm text-slate-600">
            <button type="button" onClick={() => navigateTo('instansi')} className="hover:text-slate-900">
              Instansi
            </button>
            <button type="button" onClick={() => navigateTo('tender')} className="hover:text-slate-900">
              Tender
            </button>
            <button type="button" onClick={() => navigateTo('rup')} className="hover:text-slate-900">
              Rencana RUP
            </button>
            <button type="button" onClick={() => navigateTo('forum')} className="hover:text-slate-900">
              Forum
            </button>
            <button type="button" onClick={() => navigateTo('sumber')} className="hover:text-slate-900">
              Sumber Data
            </button>
          </nav>
          <div className="flex items-center gap-3">
            <div className="hidden sm:block">
              <ApiModeBadge />
            </div>
            <button
              type="button"
              onClick={() => navigateTo('dashboard')}
              className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
            >
              Buka Dashboard
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="border-b border-slate-200 bg-white">
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 py-14 sm:px-6 lg:grid-cols-12 lg:items-center lg:gap-12 lg:px-8">
            <div className="lg:col-span-6 space-y-6">
              <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl lg:text-[42px] lg:leading-[1.14]">
                PRISM: Public Resource Intelligence &amp; Spending Monitor
              </h1>
              <p className="max-w-xl text-base leading-relaxed text-slate-600">
                PRISM adalah aplikasi web untuk menjelajahi dan menganalisis data pengadaan
                barang/jasa pemerintah Indonesia yang sudah terbuka untuk publik — meliputi rencana
                (RUP), tender dan pemenangnya, serta agregat realisasi per instansi.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => navigateTo('dashboard')}
                  className="rounded-md bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
                >
                  Buka Dashboard Nasional
                </button>
                <button
                  type="button"
                  disabled={pickingInst}
                  onClick={handleRandomInstitution}
                  className="rounded-md border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-60"
                >
                  {pickingInst ? 'Memilih instansi…' : 'Profil Instansi'}
                </button>
              </div>
              <OcdsAttribution />
            </div>

            {/* Real API preview card */}
            <div className="lg:col-span-6">
              <div className="panel overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
                  <span className="text-xs font-semibold text-slate-700">
                    Tender & penetapan pemenang (2014–2023)
                  </span>
                  <span className="text-xs text-slate-500">OCDS ICW</span>
                </div>

                <dl className="grid grid-cols-2 divide-x divide-slate-200 border-b border-slate-200">
                  <div className="px-4 py-3.5 sm:px-5">
                    <dt className="text-xs text-slate-500">Jumlah tender (2014–2023)</dt>
                    <dd className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums sm:text-xl">
                      {statsQuery.loading ? '…' : formatNumber(totalTenders)}
                    </dd>
                  </div>
                  <div className="px-4 py-3.5 sm:px-5">
                    <dt className="text-xs text-slate-500">Total nilai penetapan pemenang</dt>
                    <dd className="mt-0.5 text-lg font-bold text-blue-700 tabular-nums sm:text-xl">
                      {statsQuery.loading ? '…' : formatCompactRupiah(totalAward)}
                    </dd>
                  </div>
                </dl>

                <div className="px-4 pt-4 pb-2 border-b border-slate-200">
                  <div className="h-36 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chart2014to2023} margin={{ top: 4, right: 4, left: -12, bottom: 0 }}>
                        <XAxis
                          dataKey="year"
                          tick={{ fontSize: 11, fill: '#64748B' }}
                          axisLine={{ stroke: '#E2E8F0' }}
                          tickLine={false}
                        />
                        <YAxis
                          tickFormatter={(v: number) => `${(v / 1_000_000_000_000).toFixed(0)}T`}
                          tick={{ fontSize: 10, fill: '#94A3B8' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          formatter={(v: number) => [formatCompactRupiah(v), 'Nilai penetapan pemenang']}
                          labelFormatter={(l) => `Tahun ${l}`}
                          contentStyle={{ borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }}
                        />
                        <Bar dataKey="award" fill="#2563EB" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Nilai penetapan pemenang (bukan nilai kontrak/pembayaran). Satuan: rupiah.
                  </p>
                </div>

                {/* Live RUP teaser */}
                <div className="bg-slate-50 px-5 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">
                    Contoh paket RUP terbaru (SiRUP)
                  </span>
                  <button
                    type="button"
                    onClick={() => navigateTo('rup')}
                    className="text-xs font-medium text-blue-600 hover:text-blue-700"
                  >
                    Lihat semua
                  </button>
                </div>
                <div className="divide-y divide-slate-100">
                  {rupPackages.map((pkg) => (
                    <button
                      key={pkg.kode_rup}
                      type="button"
                      onClick={() => navigateTo('rup', pkg.kode_rup)}
                      className="flex w-full items-start justify-between gap-3 px-5 py-3 text-left hover:bg-slate-50 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-slate-900">
                          {pkg.nama_paket ?? `Paket ${pkg.kode_rup}`}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-500">
                          TA {pkg.tahun_anggaran} · {pkg.institution.name ?? 'Instansi tidak tercatat'}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-xs font-semibold text-slate-900 tabular-nums">
                          {formatCompactRupiah(pkg.pagu)}
                        </div>
                        <div className="mt-0.5 flex justify-end gap-1">
                          {parseSumberDana(pkg.sumber_dana)
                            .slice(0, 1)
                            .map((sd) => (
                              <span key={sd} className="text-[10px] text-slate-500">
                                {sd}
                              </span>
                            ))}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Peta waktu ketersediaan data */}
        <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <h2 className="text-xl font-bold tracking-tight text-slate-900">
              Peta waktu ketersediaan data
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Setiap periode berasal dari sumber yang berbeda. Jenis nilai uang (pagu, perkiraan
              HPS, nilai penetapan pemenang, dan realisasi) selalu dipisahkan dan tidak dijumlahkan.
            </p>
          </div>
          <div className="mt-6 panel overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-5 py-3">Periode</th>
                  <th className="px-5 py-3">Jenis Data & Sumber</th>
                  <th className="px-5 py-3">Cakupan & Catatan</th>
                  <th className="px-5 py-3 text-right">Akses</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                <tr>
                  <td className="px-5 py-3.5 font-semibold text-slate-900 whitespace-nowrap">2014–2023</td>
                  <td className="px-5 py-3.5">
                    Tender & pemenang <span className="text-slate-500">(OCDS ICW, ODbL 1.0)</span>
                  </td>
                  <td className="px-5 py-3.5 text-slate-600">
                    2014–2016 banyak tanpa kode pembeli; kategori 2020 tidak andal; 2024 tidak lengkap.
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => navigateTo('tender')}
                      className="text-xs font-medium text-blue-600 hover:text-blue-700"
                    >
                      Buka Tender
                    </button>
                  </td>
                </tr>
                <tr>
                  <td className="px-5 py-3.5 font-semibold text-slate-900 whitespace-nowrap">2025</td>
                  <td className="px-5 py-3.5">
                    Agregat RUP, realisasi & PDN{' '}
                    <span className="text-slate-500">(Portal Satu Data LKPP)</span>
                  </td>
                  <td className="px-5 py-3.5 text-slate-600">
                    Tingkat instansi (602 dari 658 baris tersambung ke kode K/L/PD).
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => navigateTo('instansi')}
                      className="text-xs font-medium text-blue-600 hover:text-blue-700"
                    >
                      Cari Instansi
                    </button>
                  </td>
                </tr>
                <tr>
                  <td className="px-5 py-3.5 font-semibold text-slate-900 whitespace-nowrap">2026–2027</td>
                  <td className="px-5 py-3.5">
                    Rencana paket penyedia / RUP{' '}
                    <span className="text-slate-500">(SiRUP LKPP, tiap jam)</span>
                  </td>
                  <td className="px-5 py-3.5 text-slate-600 tabular-nums">
                    Parsial:{' '}
                    {cov2026
                      ? `${formatNumber(cov2026.packages_stored)} / ${formatNumber(cov2026.source_total)} (TA 2026)`
                      : 'TA 2026'}
                    {cov2027
                      ? `, ${formatNumber(cov2027.packages_stored)} / ${formatNumber(cov2027.source_total)} (TA 2027)`
                      : ''}
                    . Detail diambil langsung saat dibuka.
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => navigateTo('rup')}
                      className="text-xs font-medium text-blue-600 hover:text-blue-700"
                    >
                      Buka RUP
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* Four main entry routes */}
        <section className="border-t border-slate-200 bg-white">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
            <h2 className="text-xl font-bold tracking-tight text-slate-900">
              Mulai eksplorasi
            </h2>
            <div className="mt-6 panel divide-y divide-slate-200 overflow-hidden">
              {[
                {
                  icon: Building2,
                  title: 'Profil Instansi (K/L/PD)',
                  desc: 'Cari kementerian, lembaga, atau pemda. Lihat perbandingan RUP vs realisasi & PDN 2025, tren tender sejak 2017, serta penyedia teratas dengan indikator konsentrasi (top-1, top-5, HHI).',
                  cta: 'Cari Instansi',
                  tag: 'Siap',
                  onClick: () => navigateTo('instansi'),
                },
                {
                  icon: FileText,
                  title: 'Explorer Tender & Pemenang',
                  desc: 'Saring 1,09 juta+ tender 2014–2023 menurut instansi, tahun, kategori, penyedia, dan nilai. Buka detail untuk melihat jejak RUP → tender → pemenang (termasuk selisih pagu vs award bila tersedia).',
                  cta: 'Jelajahi Tender',
                  tag: 'Siap',
                  onClick: () => navigateTo('tender'),
                },
                {
                  icon: CalendarClock,
                  title: 'Rencana Pengadaan (RUP SiRUP)',
                  desc: 'Pantau paket penyedia terbaru TA 2026–2027 atau cari langsung kode RUP mana pun untuk mengambil rincian spesifikasi, lokasi, jadwal, dan tautan ke data OCDS.',
                  cta: 'Buka RUP',
                  tag: 'Diperbarui tiap jam',
                  onClick: () => navigateTo('rup'),
                },
                {
                  icon: Users,
                  title: 'Direktori & Profil Penyedia',
                  desc: 'Cari penyedia berdasarkan nama atau ID sumber, lihat tren nilai penetapan pemenang per tahun, variasi penulisan nama, dan daftar instansi pembeli utama.',
                  cta: 'Cari Penyedia',
                  tag: 'Siap',
                  onClick: () => navigateTo('penyedia'),
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="flex flex-col gap-4 px-6 py-5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-start gap-4 max-w-2xl">
                      <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 border border-blue-100">
                        <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-slate-900 sm:text-base">
                            {item.title}
                          </h3>
                          <Tag tone="blue">{item.tag}</Tag>
                        </div>
                        <p className="mt-1 text-sm text-slate-600 leading-relaxed">{item.desc}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={item.onClick}
                      className="shrink-0 self-start sm:self-center rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {item.cta}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-slate-50">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <OcdsAttribution />
          <span>PRISM — Public Resource Intelligence &amp; Spending Monitor · Bukan alat menuduh.</span>
        </div>
      </footer>
    </div>
  );
}
