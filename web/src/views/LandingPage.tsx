import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart2,
  BookA,
  CalendarClock,
  FileText,
  Loader2,
  Map as MapIcon,
  MessageSquare,
  Receipt,
  Shuffle,
  Tag as TagIcon,
} from 'lucide-react';
import {
  getRandomInstitutionCode,
  getRealizationCoverage,
  getRupList,
  getYearlyTenderStats,
} from '../services/apiClient';
import { useApiQuery } from '../hooks/useApi';
import { formatCompactRupiah, formatNumber } from '../services/formatters';
import { goToAuth, navigateTo, type SectionName } from '../services/router';
import { useAuth } from '../hooks/useAuth';
import { Brand, Button, OcdsAttribution, Skeleton } from '../components/ui';
import { InstitutionLogo } from '../components/InstitutionLogo';
import { ThemeToggle } from '../components/ThemeToggle';
import { QuickSearch } from '../components/DashboardLayout';

interface Stage {
  step: number;
  icon: typeof CalendarClock;
  title: string;
  what: string;
  period: string;
  source: string;
  route: SectionName;
  figure: string | null;
  figureLabel: string;
}

const FEATURED_INSTITUTIONS = [
  { code: 'K10', label: 'Kemenkeu', name: 'Kementerian Keuangan' },
  { code: 'K73', label: 'Kementerian PU', name: 'Kementerian Pekerjaan Umum' },
  { code: 'D122', label: 'Pemprov Jateng', name: 'Pemerintah Daerah Provinsi Jawa Tengah' },
  { code: 'D142', label: 'Kab. Tegal', name: 'Pemerintah Daerah Kabupaten Tegal' },
  { code: 'PT4', label: 'UNDIP', name: 'Universitas Diponegoro' },
] as const;

const HIGHLIGHTS: Array<{
  icon: typeof MapIcon;
  title: string;
  desc: string;
  cta: string;
  route: SectionName;
}> = [
  {
    icon: MapIcon,
    title: 'Peta 38 Provinsi',
    desc: 'Lihat serapan realisasi, porsi produk dalam negeri, dan indikator tiap pemerintah provinsi di satu peta.',
    cta: 'Buka peta',
    route: 'peta',
  },
  {
    icon: TagIcon,
    title: 'Bandingkan Harga e-Katalog',
    desc: 'Telusuri transaksi realisasi INAPROC sampai per barang, lalu cek perbandingan harganya ke marketplace.',
    cta: 'Lihat realisasi',
    route: 'realisasi',
  },
  {
    icon: BarChart2,
    title: 'Indikator Pola Pengadaan',
    desc: 'Bandingkan rasio realisasi, konsentrasi penyedia (HHI), dan penanda perlu ditinjau antar instansi sejenis.',
    cta: 'Lihat peringkat',
    route: 'peringkat',
  },
  {
    icon: MessageSquare,
    title: 'Forum Diskusi & Kamus',
    desc: 'Bahas temuan data secara terbuka di forum publik, lengkap dengan kamus istilah pengadaan.',
    cta: 'Buka forum',
    route: 'forum',
  },
];

function StageCard({ stage, loading }: { stage: Stage; loading: boolean }) {
  const Icon = stage.icon;
  return (
    <button
      type="button"
      onClick={() => navigateTo(stage.route)}
      className="group relative flex flex-col rounded-xl border bg-card p-5 text-left shadow-xs transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
    >
      <div className="flex items-center justify-between">
        <div className="flex size-10 items-center justify-center rounded-lg bg-blue-50 text-primary dark:bg-blue-950/60">
          <Icon className="size-5" aria-hidden="true" />
        </div>
        <span className="text-xs font-medium text-muted-foreground">Tahap {stage.step}</span>
      </div>
      <h3 className="mt-4 text-base font-semibold">{stage.title}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{stage.what}</p>
      <div className="mt-4 border-t pt-3">
        {loading ? (
          <Skeleton className="h-6 w-24" />
        ) : (
          <div className="text-lg font-semibold tabular-nums">{stage.figure ?? '-'}</div>
        )}
        <div className="text-xs text-muted-foreground">
          {stage.figureLabel} · {stage.period}
        </div>
      </div>
      <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary">
        Lihat
        <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </span>
    </button>
  );
}

export function LandingPage() {
  const { user } = useAuth();
  const [picking, setPicking] = useState(false);
  const statsQuery = useApiQuery(() => getYearlyTenderStats(), []);
  const rupQuery = useApiQuery(() => getRupList({ sort: 'newest', limit: 1 }), []);
  const realQuery = useApiQuery(() => getRealizationCoverage(), []);

  const tenderTotal = useMemo(() => {
    const rows = statsQuery.data?.data ?? [];
    return rows.filter((r) => r.year >= 2014 && r.year <= 2023).reduce((a, r) => a + r.tenders, 0);
  }, [statsQuery.data]);
  const rupStored = (rupQuery.data?.coverage ?? []).reduce((a, c) => a + c.packages_stored, 0);
  const realTotal = realQuery.data?.totals.total_nilai ?? null;

  const stages: Stage[] = [
    {
      step: 1,
      icon: CalendarClock,
      title: 'Rencana',
      what: 'Paket yang direncanakan instansi beserta pagunya.',
      period: 'TA 2026-2027',
      source: 'SiRUP',
      route: 'rup',
      figure: rupQuery.data ? formatNumber(rupStored) : null,
      figureLabel: 'paket RUP',
    },
    {
      step: 2,
      icon: FileText,
      title: 'Tender',
      what: 'Siapa yang ikut, siapa yang menang, dan nilainya.',
      period: '2014-2023',
      source: 'OCDS ICW',
      route: 'tender',
      figure: statsQuery.data ? formatNumber(tenderTotal) : null,
      figureLabel: 'tender',
    },
    {
      step: 3,
      icon: Receipt,
      title: 'Realisasi',
      what: 'Pesanan yang benar-benar terjadi, sampai harga per barang.',
      period: '2025',
      source: 'INAPROC',
      route: 'realisasi',
      figure: realTotal !== null ? formatCompactRupiah(realTotal) : null,
      figureLabel: 'nilai tercatat',
    },
  ];

  const randomInstitution = async () => {
    setPicking(true);
    try {
      navigateTo('instansi', await getRandomInstitutionCode());
    } finally {
      setPicking(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Brand onClick={() => navigateTo('landing')} />
          <nav className="hidden items-center gap-1 md:flex">
            {(
              [
                ['peta', 'Peta'],
                ['instansi', 'Instansi'],
                ['realisasi', 'Realisasi'],
                ['forum', 'Forum'],
                ['kamus', 'Kamus'],
              ] as const
            ).map(([id, label]) => (
              <Button key={id} variant="ghost" size="sm" className="text-muted-foreground" onClick={() => navigateTo(id)}>
                {label}
              </Button>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            {!user && (
              <Button variant="ghost" size="sm" onClick={() => goToAuth('masuk')}>
                Masuk
              </Button>
            )}
            <Button size="sm" onClick={() => navigateTo('dashboard')}>
              Buka aplikasi
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div
            className="pointer-events-none absolute inset-0 -z-10 [background-image:radial-gradient(var(--color-border)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_70%)]"
            aria-hidden="true"
          />
          <div className="mx-auto flex max-w-3xl flex-col items-center px-4 pt-14 pb-12 text-center sm:px-6 sm:pt-20">
            <span className="rounded-full border bg-background px-3 py-1 text-xs text-muted-foreground">
              Data terbuka pengadaan pemerintah Indonesia
            </span>
            <h1 className="mt-5 text-4xl font-semibold tracking-tight sm:text-5xl sm:leading-[1.1]">
              Ke mana uang pengadaan pemerintah dibelanjakan?
            </h1>
            <p className="mt-4 max-w-xl text-base text-muted-foreground sm:text-lg">
              Cari instansi untuk melihat rencana, tender, dan realisasi belanjanya.
            </p>
            <div className="mt-8 flex w-full justify-center">
              <QuickSearch size="lg" />
            </div>

            {/* Quick institution chips with local logos */}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
              <span className="mr-1 text-xs text-muted-foreground">Coba lihat:</span>
              {FEATURED_INSTITUTIONS.map((inst) => (
                <button
                  key={inst.code}
                  type="button"
                  onClick={() => navigateTo('instansi', inst.code)}
                  className="inline-flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs font-medium text-foreground shadow-2xs transition hover:border-primary/40 hover:bg-accent"
                >
                  <InstitutionLogo code={inst.code} name={inst.name} size="xs" className="size-4 border-0" />
                  <span>{inst.label}</span>
                </button>
              ))}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <Button variant="outline" size="sm" onClick={() => navigateTo('peta')}>
                <MapIcon />
                Lihat peta
              </Button>
              <Button variant="outline" size="sm" onClick={randomInstitution} disabled={picking}>
                {picking ? <Loader2 className="animate-spin" /> : <Shuffle />}
                Instansi acak
              </Button>
            </div>
          </div>
        </section>

        {/* Procurement flow: plan -> tender -> realisation */}
        <section className="border-t bg-page">
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
            <div className="text-center">
              <h2 className="text-2xl font-semibold tracking-tight">Satu paket, tiga tahap</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Setiap tahap punya sumber dan periode data sendiri. Nilainya tidak dijumlahkan.
              </p>
            </div>
            <div className="relative mt-10 grid gap-4 md:grid-cols-3">
              <div
                className="pointer-events-none absolute top-10 right-[16%] left-[16%] hidden h-px border-t border-dashed border-primary/30 md:block"
                aria-hidden="true"
              />
              {stages.map((s) => (
                <StageCard
                  key={s.step}
                  stage={s}
                  loading={
                    s.step === 1 ? rupQuery.loading : s.step === 2 ? statsQuery.loading : realQuery.loading
                  }
                />
              ))}
            </div>
            <p className="mt-6 text-center text-xs text-muted-foreground">
              Sumber: SiRUP LKPP, OCDS Indonesia (ICW), dan dashboard data.inaproc.id.{' '}
              <button type="button" onClick={() => navigateTo('sumber')} className="underline underline-offset-2 hover:text-foreground">
                Detail sumber
              </button>
            </p>
          </div>
        </section>

        {/* Key features */}
        <section className="border-t bg-background">
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-2xl font-semibold tracking-tight">Yang bisa kamu cek di PRISM</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Semua data publik terbuka dibaca tanpa login.
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => navigateTo('kamus')}>
                <BookA />
                Buka kamus istilah
              </Button>
            </div>
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              {HIGHLIGHTS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => navigateTo(item.route)}
                    className="group flex items-start gap-4 rounded-xl border bg-card p-5 text-left shadow-xs transition hover:border-primary/40 hover:shadow-md"
                  >
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-primary dark:bg-blue-950/60">
                      <Icon className="size-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-base font-semibold">{item.title}</h3>
                      <p className="mt-1 text-sm text-muted-foreground">{item.desc}</p>
                      <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary">
                        {item.cta}
                        <ArrowRight
                          className="size-3.5 transition-transform group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t bg-page">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-medium text-foreground">PRISM</span>
            <button type="button" onClick={() => navigateTo('sumber')} className="hover:text-foreground">
              Sumber data
            </button>
            <button type="button" onClick={() => navigateTo('kamus')} className="hover:text-foreground">
              Kamus
            </button>
            <a href="/privasi" className="hover:text-foreground">
              Privasi
            </a>
            <a href="/ketentuan" className="hover:text-foreground">
              Ketentuan
            </a>
          </div>
          <OcdsAttribution />
        </div>
      </footer>
    </div>
  );
}
