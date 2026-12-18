import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CalendarClock, FileText, Loader2, Map as MapIcon, Receipt, Shuffle } from 'lucide-react';
import {
  getRandomInstitutionCode,
  getRealizationLiveSummary,
  getRupList,
  getYearlyTenderStats,
} from '../services/apiClient';
import { useApiQuery } from '../hooks/useApi';
import { formatCompactRupiah, formatNumber } from '../services/formatters';
import { goToAuth, navigateTo, type SectionName } from '../services/router';
import { useAuth } from '../hooks/useAuth';
import { Brand, Button, OcdsAttribution, Skeleton } from '../components/ui';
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

function StageCard({ stage, loading }: { stage: Stage; loading: boolean }) {
  const Icon = stage.icon;
  return (
    <button
      type="button"
      onClick={() => navigateTo(stage.route)}
      className="group relative flex flex-col rounded-xl border bg-card p-5 text-left shadow-xs transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
    >
      {/* Big outlined step number floating over the top-right corner. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-6 right-4 text-7xl leading-none font-bold text-card transition-all duration-200 select-none [-webkit-text-stroke-width:1.5px] [-webkit-text-stroke-color:#d4d4d8] [paint-order:stroke_fill] group-hover:[-webkit-text-stroke-color:var(--primary)] dark:[-webkit-text-stroke-color:#52525b]"
      >
        {stage.step}
      </span>
      <span className="sr-only">Tahap {stage.step}</span>
      <div className="flex size-10 items-center justify-center rounded-lg bg-blue-50 text-primary">
        <Icon className="size-5" aria-hidden="true" />
      </div>
      <h3 className="mt-4 text-base font-semibold">{stage.title}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{stage.what}</p>
      <div className="mt-4 border-t pt-3">
        {loading ? (
          <Skeleton className="h-6 w-24" />
        ) : (
          <div className="text-lg font-semibold tabular-nums">{stage.figure ?? '–'}</div>
        )}
        <div className="text-xs text-muted-foreground">
          {stage.figureLabel}
          {stage.period && (
            <>
              {' · '}
              <span className="whitespace-nowrap">{stage.period}</span>
            </>
          )}
        </div>
      </div>
      <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary">
        Lihat
        <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </span>
    </button>
  );
}

/** "2026–2027" for consecutive years, "2025" for one, "" for none. */
function yearRange(years: number[]): string {
  const uniq = [...new Set(years)].sort((a, b) => a - b);
  if (uniq.length === 0) return '';
  return uniq.length === 1 ? String(uniq[0]) : `${uniq[0]}–${uniq[uniq.length - 1]}`;
}

export function LandingPage() {
  const { user } = useAuth();
  const [picking, setPicking] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  // Header is transparent at the top; it gets a background and bottom border once the page scrolls.
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const statsQuery = useApiQuery(() => getYearlyTenderStats(), []);
  const rupQuery = useApiQuery(() => getRupList({ sort: 'newest', limit: 1 }), []);
  // National, current-year figure straight from the INAPROC dashboard (all K/L/PD), not our loaded subset.
  const realQuery = useApiQuery(() => getRealizationLiveSummary(), []);

  const tenderTotal = useMemo(() => {
    const rows = statsQuery.data?.data ?? [];
    return rows.filter((r) => r.year >= 2014 && r.year <= 2023).reduce((a, r) => a + r.tenders, 0);
  }, [statsQuery.data]);
  // Every label below is derived from the API response, so it stays true when coverage grows.
  const rupCoverage = rupQuery.data?.coverage ?? [];
  const rupStored = rupCoverage.reduce((a, c) => a + c.packages_stored, 0);
  const rupSourceTotal = rupCoverage.every((c) => c.source_total != null)
    ? rupCoverage.reduce((a, c) => a + (c.source_total ?? 0), 0)
    : null;
  const rupYears = yearRange(rupCoverage.map((c) => c.tahun_anggaran));
  const realLive = realQuery.data?.data ?? null;
  const realTotal = realLive?.total_nilai ?? null;

  const stages: Stage[] = [
    {
      step: 1,
      icon: CalendarClock,
      title: 'Rencana',
      what: 'Paket pengadaan yang direncanakan instansi.',
      period: rupYears ? `TA ${rupYears}` : '',
      source: 'SiRUP',
      route: 'rup',
      figure: rupQuery.data ? formatNumber(rupStored) : null,
      figureLabel: rupSourceTotal
        ? `paket tersimpan dari ${formatNumber(rupSourceTotal)} di SiRUP`
        : 'paket tersimpan',
    },
    {
      step: 2,
      icon: FileText,
      title: 'Tender',
      what: 'Tender yang sudah ada pemenangnya.',
      period: '2014–2023',
      source: 'OCDS ICW',
      route: 'tender',
      figure: statsQuery.data ? formatNumber(tenderTotal) : null,
      figureLabel: 'tender berpemenang',
    },
    {
      step: 3,
      icon: Receipt,
      title: 'Realisasi',
      what: 'Semua transaksi K/L/PD yang tercatat di INAPROC.',
      period: realLive ? `TA ${realLive.year}` : '',
      source: 'INAPROC',
      route: 'realisasi',
      figure: realTotal !== null ? formatCompactRupiah(realTotal) : null,
      figureLabel: realLive ? `nilai tercatat dari ${formatNumber(realLive.jumlah_paket)} paket` : 'nilai tercatat',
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
      <header
        className={`sticky top-0 z-30 border-b transition-colors duration-200 ${
          scrolled ? 'border-border bg-background/90 backdrop-blur' : 'border-transparent bg-transparent'
        }`}
      >
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Brand onClick={() => navigateTo('landing')} />
          <div className="flex items-center gap-2">
            {!user && (
              <Button
                variant="ghost"
                size="sm"
                // Over the hero aura a grey hover looks muddy; use a light accent tint until the header turns solid.
                className={scrolled ? undefined : 'hover:bg-primary/10 hover:text-primary dark:hover:bg-primary/15'}
                onClick={() => goToAuth('masuk')}
              >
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
        <section className="relative isolate -mt-14 overflow-hidden">
          {/* Accent aura: soft blurred blue glows behind the hero. */}
          <div className="pointer-events-none absolute inset-0 -z-20" aria-hidden="true">
            <div className="absolute -top-40 left-1/2 h-[420px] w-[720px] -translate-x-1/2 rounded-full bg-primary/20 blur-[120px]" />
            <div className="absolute top-24 -left-24 h-[280px] w-[380px] rounded-full bg-primary/10 blur-[100px]" />
            <div className="absolute top-32 -right-24 h-[280px] w-[380px] rounded-full bg-primary/10 blur-[100px]" />
          </div>
          <div
            className="pointer-events-none absolute inset-0 -z-10 [background-image:radial-gradient(var(--color-border)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_70%)]"
            aria-hidden="true"
          />
          <div className="mx-auto flex max-w-3xl flex-col items-center px-4 pt-28 pb-12 text-center sm:px-6 sm:pt-34">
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
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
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
        <section>
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
            <div className="text-center">
              <h2 className="text-2xl font-semibold tracking-tight">Rencana, tender, realisasi</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Sumber dan periodenya beda, jadi angkanya tidak dijumlahkan.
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
      </main>

      <footer>
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>PRISM · Public Resource Intelligence &amp; Spending Monitor</span>
          <OcdsAttribution />
        </div>
      </footer>
    </div>
  );
}
