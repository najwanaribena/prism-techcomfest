import { useMemo, useState } from 'react';
import { ArrowLeft, CalendarClock, FileText, MessageSquare, Search } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  FIXTURE_SAMPLE_LINKS,
  getInstitutionDetail,
  getInstitutionIndicators,
  getInstitutionRupSummary,
  getInstitutions,
  getInstitutionTenderStats,
  getInstitutionTopSuppliers,
} from '../services/apiClient';
import { useApiQuery, useDebouncedValue } from '../hooks/useApi';
import {
  classifyHhi,
  formatCompactRupiah,
  formatInstitutionKind,
  formatNumber,
  formatPercent,
  formatRatioPercent,
  formatRupiah,
} from '../services/formatters';
import { navigateTo } from '../services/router';
import { INSTITUTION_KIND_OPTIONS, type IndicatorStatus, type InstitutionKind } from '../types/api';
import {
  Button,
  DataNotes,
  EmptyState,
  ErrorPanel,
  FixturePartialBanner,
  OcdsAttribution,
  PaginationBar,
  ProvenanceLine,
  RupCoverageStrip,
  SkeletonRows,
  Tag,
} from '../components/ui';
import { InstitutionRealizationSection } from '../components/InstitutionRealizationSection';

export function InstitutionsPage({
  code,
  initialQuery,
}: {
  code: string | null;
  initialQuery: string;
}) {
  if (code) return <InstitutionDetailView code={code} />;
  return <InstitutionListView initialQuery={initialQuery} />;
}

function InstitutionListView({ initialQuery }: { initialQuery: string }) {
  const [q, setQ] = useState(initialQuery);
  const [kind, setKind] = useState<InstitutionKind | ''>('');
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(20);
  const debouncedQ = useDebouncedValue(q, 300);

  const listQuery = useApiQuery(
    () => getInstitutions({ q: debouncedQ, kind, limit, offset }),
    [debouncedQ, kind, limit, offset]
  );

  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-bold tracking-tight text-foreground">Instansi</h1>

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOffset(0);
            }}
            placeholder="Cari nama instansi (mis. Tegal)..."
            aria-label="Cari instansi"
            className="control-input w-full pl-9 pr-3"
          />
        </div>
        <select
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as InstitutionKind | '');
            setOffset(0);
          }}
          aria-label="Filter jenis instansi"
          className="control-input px-3"
        >
          <option value="">Semua Jenis</option>
          {INSTITUTION_KIND_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      <div className="panel overflow-hidden">
        {listQuery.loading ? (
          <SkeletonRows rows={6} />
        ) : listQuery.error ? (
          <div className="p-5">
            <ErrorPanel error={listQuery.error} onRetry={listQuery.reload} />
          </div>
        ) : (listQuery.data?.data.length ?? 0) === 0 ? (
          <EmptyState
            title="Instansi tidak ditemukan"
            description="Coba kata kunci atau jenis instansi lain."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="px-4 py-3">Nama Instansi</th>
                    <th className="px-4 py-3">Jenis</th>
                    <th className="px-4 py-3">Sumber Daftar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {listQuery.data!.data.map((inst) => (
                    <tr
                      key={inst.code}
                      onClick={() => navigateTo('instansi', inst.code)}
                      className="cursor-pointer hover:bg-blue-50/40 transition-colors"
                    >
                      <td className="px-4 py-3.5 font-medium text-slate-900">{inst.name}</td>
                      <td className="px-4 py-3.5">
                        <Tag>{formatInstitutionKind(inst.kind)}</Tag>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-500">
                        {inst.provenance.source_id === 'sirup'
                          ? 'SiRUP (K/L baru)'
                          : 'Portal Satu Data LKPP'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PaginationBar
              total={listQuery.data!.meta.total}
              limit={limit}
              offset={offset}
              onChangeOffset={setOffset}
              onChangeLimit={(next) => {
                setLimit(next);
                setOffset(0);
              }}
            />
          </>
        )}
      </div>
    </div>
  );
}

function InstitutionDetailView({ code }: { code: string }) {
  const [fromYear, setFromYear] = useState<number>(2017);
  const [statMetric, setStatMetric] = useState<'award' | 'tenders'>('award');
  const [rupYear, setRupYear] = useState<string>('');
  const [rupMetric, setRupMetric] = useState<'pagu' | 'packages'>('pagu');
  const [suppliersLimit, setSuppliersLimit] = useState<number>(10);

  const detailQuery = useApiQuery(() => getInstitutionDetail(code), [code]);
  const indicatorsQuery = useApiQuery(() => getInstitutionIndicators(code), [code]);
  const statsQuery = useApiQuery(
    () => getInstitutionTenderStats(code, { from: fromYear, to: 2023 }),
    [code, fromYear]
  );
  const suppliersQuery = useApiQuery(
    () => getInstitutionTopSuppliers(code, { from: 2017, to: 2023, limit: suppliersLimit }),
    [code, suppliersLimit]
  );
  const rupSummaryQuery = useApiQuery(
    () => getInstitutionRupSummary(code, { year: rupYear }),
    [code, rupYear]
  );

  const chartData = useMemo(() => {
    const rows = statsQuery.data?.data ?? [];
    const byYear = new Map<
      number,
      { year: number; label: string; goods: number; works: number; services: number }
    >();
    for (const r of rows) {
      if (r.year > 2023) continue;
      const curr = byYear.get(r.year) ?? {
        year: r.year,
        label: r.year === 2020 ? '2020*' : String(r.year),
        goods: 0,
        works: 0,
        services: 0,
      };
      const val = statMetric === 'award' ? (r.award_value ?? 0) : r.tenders;
      if (r.main_category === 'goods') curr.goods += val;
      else if (r.main_category === 'works') curr.works += val;
      else curr.services += val;
      byYear.set(r.year, curr);
    }
    return Array.from(byYear.values()).sort((a, b) => a.year - b.year);
  }, [statsQuery.data, statMetric]);

  const { rupByJenis, rupByMetode, rupTotalMetric, rupTotalPackages } = useMemo(() => {
    const summary = rupSummaryQuery.data?.data;
    const rows = summary?.by_jenis_metode ?? [];
    const jMap = new Map<string, { label: string; pagu: number; packages: number }>();
    const mMap = new Map<string, { label: string; pagu: number; packages: number }>();
    let totalPagu = summary?.pagu ?? 0;
    const totalPkg = summary?.packages ?? 0;
    for (const r of rows) {
      const j = r.jenis_pengadaan ?? 'Tidak tercatat';
      const m = r.metode ?? 'Tidak tercatat';
      const pagu = r.pagu ?? 0;
      const jc = jMap.get(j) ?? { label: j, pagu: 0, packages: 0 };
      jc.pagu += pagu;
      jc.packages += r.packages;
      jMap.set(j, jc);

      const mc = mMap.get(m) ?? { label: m, pagu: 0, packages: 0 };
      mc.pagu += pagu;
      mc.packages += r.packages;
      mMap.set(m, mc);
    }
    if (!summary?.pagu && rows.length > 0) {
      totalPagu = rows.reduce((s, r) => s + (r.pagu ?? 0), 0);
    }
    const sortFn = (
      a: { pagu: number; packages: number },
      b: { pagu: number; packages: number }
    ) => b[rupMetric] - a[rupMetric];
    return {
      rupByJenis: Array.from(jMap.values()).sort(sortFn),
      rupByMetode: Array.from(mMap.values()).sort(sortFn),
      rupTotalMetric: rupMetric === 'pagu' ? totalPagu : totalPkg,
      rupTotalPackages: totalPkg,
    };
  }, [rupSummaryQuery.data, rupMetric]);

  if (detailQuery.loading) {
    return (
      <div className="panel">
        <SkeletonRows rows={6} />
      </div>
    );
  }
  if (detailQuery.error || !detailQuery.data) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => navigateTo('instansi')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke daftar instansi
        </button>
        <ErrorPanel
          error={detailQuery.error!}
          onRetry={detailQuery.reload}
          title={`Instansi ${code} tidak ditemukan`}
        />
      </div>
    );
  }

  const inst = detailQuery.data;
  const agg2025 = inst.aggregates.filter((a) => a.year === 2025);
  const rup2025 = agg2025.find((a) => a.metric === 'rup_value_idr')?.value ?? null;
  const real2025 = agg2025.find((a) => a.metric === 'realization_value_idr')?.value ?? null;
  const pdn2025 = agg2025.find((a) => a.metric === 'pdn_realization_value_idr')?.value ?? null;
  const realRatio = rup2025 && real2025 !== null ? (real2025 / rup2025) * 100 : null;
  const pdnShare = real2025 && pdn2025 !== null ? (pdn2025 / real2025) * 100 : null;

  const conc = suppliersQuery.data?.concentration;
  const hhiInfo = classifyHhi(conc?.hhi ?? null);
  const indData = indicatorsQuery.data?.data ?? null;

  const indicatorBadge = (status: IndicatorStatus): { text: string; tone: 'red' | 'emerald' | 'slate' } => {
    if (status === 'review') return { text: 'Perlu ditinjau', tone: 'red' };
    if (status === 'typical') return { text: 'Dalam rentang umum', tone: 'emerald' };
    return { text: 'Data belum cukup', tone: 'slate' };
  };

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={() => navigateTo('instansi')}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke daftar instansi
      </button>

      {inst._fixturePartial && (
        <FixturePartialBanner
          sampleHint={
            <button
              type="button"
              onClick={() => navigateTo('instansi', FIXTURE_SAMPLE_LINKS.institutionCode)}
              className="underline font-semibold"
            >
              Lihat contoh lengkap: D142 (Kab. Tegal)
            </button>
          }
        />
      )}

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Tag>{formatInstitutionKind(inst.kind)}</Tag>
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">{inst.name}</h1>
          <ProvenanceLine provenance={inst.provenance} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigateTo('tender', null, { institution: inst.code })}
          >
            <FileText className="h-3.5 w-3.5" /> Lihat tender
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              navigateTo('forum', null, {
                new: '1',
                entity_type: 'instansi',
                entity_id: inst.code,
                entity_label: inst.name,
              })
            }
          >
            <MessageSquare className="h-3.5 w-3.5" /> Diskusikan
          </Button>
          <Button
            size="sm"
            onClick={() => navigateTo('rup', null, { institution: inst.code })}
          >
            <CalendarClock className="h-3.5 w-3.5" /> Lihat paket RUP
          </Button>
        </div>
      </div>

      {/* 2025 LKPP aggregates */}
      <section className="panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Rencana vs realisasi & PDN (Tahun 2025)
            </h2>
            <p className="text-xs text-slate-500">
              Sumber: Portal Satu Data LKPP · Agregat resmi tingkat instansi
            </p>
          </div>
          {agg2025.length > 0 && (
            <button
              type="button"
              onClick={() => navigateTo('peringkat', null, { kind: inst.kind ?? '' })}
              className="text-xs font-medium text-blue-600 hover:underline"
            >
              Bandingkan di Peringkat
            </button>
          )}
        </div>
        {agg2025.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-500">
            Data agregat RUP & realisasi 2025 belum tersedia untuk instansi ini.
          </div>
        ) : (
          <dl className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <div className="p-5">
              <dt className="text-xs text-slate-500">Nilai RUP 2025 (rencana)</dt>
              <dd
                className="mt-1 text-xl font-bold text-slate-900 tabular-nums"
                title={formatRupiah(rup2025)}
              >
                {formatCompactRupiah(rup2025)}
              </dd>
              <dd className="mt-1 text-xs text-slate-500">Total rencana belanja instansi</dd>
            </div>
            <div className="p-5">
              <dt className="text-xs text-slate-500">Realisasi 2025</dt>
              <dd
                className="mt-1 text-xl font-bold text-blue-700 tabular-nums"
                title={formatRupiah(real2025)}
              >
                {formatCompactRupiah(real2025)}
              </dd>
              <dd className="mt-1 text-xs text-slate-600 tabular-nums">
                Rasio realisasi ÷ RUP: <strong>{formatPercent(realRatio)}</strong>
              </dd>
            </div>
            <div className="p-5">
              <dt className="text-xs text-slate-500">Realisasi produk dalam negeri (PDN) 2025</dt>
              <dd
                className="mt-1 text-xl font-bold text-emerald-700 tabular-nums"
                title={formatRupiah(pdn2025)}
              >
                {formatCompactRupiah(pdn2025)}
              </dd>
              <dd className="mt-1 text-xs text-slate-600 tabular-nums">
                Porsi PDN ÷ realisasi: <strong>{formatPercent(pdnShare)}</strong>
              </dd>
            </div>
          </dl>
        )}
      </section>

      {/* Realisasi per paket (Data INAPROC) */}
      <InstitutionRealizationSection code={inst.code} />

      {/* Indikator pola pengadaan (OCDS 2017-2023) */}
      {indData && indData.indicators.length > 0 && (
        <section className="panel overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-foreground">
              Indikator Pola Pengadaan ({indicatorsQuery.data?.period.from ?? 2017}-
              {indicatorsQuery.data?.period.to ?? 2023})
            </h2>
            <Tag tone={indData.review_count > 0 ? 'red' : 'emerald'}>
              {indData.review_count > 0
                ? `${indData.review_count} perlu ditinjau`
                : 'Dalam rentang umum'}
            </Tag>
          </div>
          <div className="grid grid-cols-1 divide-y divide-border md:grid-cols-2 md:divide-x md:divide-y-0">
            {indData.indicators.map((ind) => {
              const badge = indicatorBadge(ind.status);
              return (
                <div key={ind.id} className="p-5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-semibold text-foreground">{ind.label}</span>
                    <Tag tone={badge.tone}>{badge.text}</Tag>
                  </div>
                  <div className="text-2xl font-bold text-foreground tabular-nums">
                    {formatRatioPercent(ind.value)}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
                    <span>
                      Observasi:{' '}
                      <strong className="text-foreground">
                        {ind.numerator !== null
                          ? `${formatNumber(ind.numerator)} / ${formatNumber(ind.denominator)}`
                          : `${formatNumber(ind.denominator)} tender`}
                      </strong>
                    </span>
                    <span>
                      Median {formatInstitutionKind(indData.peer_group).toLowerCase()}:{' '}
                      <strong className="text-foreground">
                        {formatRatioPercent(ind.peer_median)}
                      </strong>
                    </span>
                    {ind.peer_p90 !== null && (
                      <span>
                        Batas 90%:{' '}
                        <strong className="text-foreground">
                          {formatRatioPercent(ind.peer_p90)}
                        </strong>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="border-t border-border bg-muted/30 px-5 py-2.5 text-xs text-muted-foreground">
            Dibandingkan dengan {formatNumber(indData.peer_count)} instansi sejenis. Status
            &quot;Perlu ditinjau&quot; berarti berada di 10% teratas kelompoknya, bukan temuan
            pelanggaran.
          </div>
        </section>
      )}

      {/* Tender trend */}
      <section className="panel p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              Tren tender &amp; penetapan pemenang ({fromYear}-2023)
            </h2>
            <p className="text-xs text-muted-foreground">
              Sumber: OCDS ICW. Mulai 2017 secara default karena data 2014-2016 banyak tanpa kode
              pembeli.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={fromYear === 2014}
                onChange={(e) => setFromYear(e.target.checked ? 2014 : 2017)}
                className="rounded border-slate-300 text-blue-600"
              />
              Sertakan 2014-2016 (tidak lengkap)
            </label>
            <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setStatMetric('award')}
                className={`rounded px-2.5 py-1 text-xs font-medium ${
                  statMetric === 'award' ? 'bg-blue-600 text-white' : 'text-slate-600'
                }`}
              >
                Nilai (Rp)
              </button>
              <button
                type="button"
                onClick={() => setStatMetric('tenders')}
                className={`rounded px-2.5 py-1 text-xs font-medium ${
                  statMetric === 'tenders' ? 'bg-blue-600 text-white' : 'text-slate-600'
                }`}
              >
                Jumlah Tender
              </button>
            </div>
          </div>
        </div>

        {chartData.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500">
            Data statistik tender tidak tersedia untuk periode ini.
          </div>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 6, right: 8, left: 4, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 12, fill: '#475569' }}
                  axisLine={{ stroke: '#E2E8F0' }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v: number) =>
                    statMetric === 'award' ? `${(v / 1_000_000_000).toFixed(0)} M` : String(v)
                  }
                  tick={{ fontSize: 12, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  width={54}
                />
                <Tooltip
                  formatter={(v: number, name: string) => [
                    statMetric === 'award' ? formatCompactRupiah(v) : `${formatNumber(v)} tender`,
                    name,
                  ]}
                  contentStyle={{ borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="works" name="Konstruksi" stackId="a" fill="#2563EB" isAnimationActive={false} />
                <Bar dataKey="goods" name="Barang" stackId="a" fill="#0284C7" isAnimationActive={false} />
                <Bar dataKey="services" name="Jasa" stackId="a" fill="#0D9488" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
        <p className="text-xs text-slate-500">
          *2020: kategori sumber tidak dapat diandalkan. Nilai adalah penetapan pemenang, bukan
          kontrak atau pembayaran.
        </p>
      </section>

      {/* Top suppliers + concentration indicator */}
      <section className="panel overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                Penyedia teratas &amp; konsentrasi (2017-2023)
              </h2>
              <p className="text-xs text-slate-500">
                Indikator konsentrasi mengukur sebaran nilai penetapan pemenang antar penyedia;
                nilai tinggi tidak serta-merta menunjukkan penyimpangan.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {conc && conc.hhi !== null && <Tag tone={hhiInfo.tone}>{hhiInfo.label}</Tag>}
              <select
                value={suppliersLimit}
                onChange={(e) => setSuppliersLimit(Math.min(100, Number(e.target.value)))}
                aria-label="Jumlah penyedia ditampilkan"
                className="control-input h-8 px-2 text-xs"
              >
                <option value={10}>10 baris</option>
                <option value={20}>20 baris</option>
                <option value={50}>50 baris</option>
                <option value={100}>100 baris</option>
              </select>
            </div>
          </div>
        </div>

        {conc && conc.suppliers > 0 ? (
          <>
            <dl className="grid grid-cols-2 divide-x divide-slate-200 border-b border-slate-200 lg:grid-cols-4">
              <div className="p-4">
                <dt className="text-xs text-slate-500">Total penyedia pemenang</dt>
                <dd className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
                  {formatNumber(conc.suppliers)}
                </dd>
              </div>
              <div className="p-4">
                <dt className="text-xs text-slate-500">Porsi penyedia teratas (Top-1)</dt>
                <dd className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
                  {formatRatioPercent(conc.top1_share)}
                </dd>
              </div>
              <div className="p-4 border-t lg:border-t-0 border-slate-200">
                <dt className="text-xs text-slate-500">Porsi 5 penyedia teratas (Top-5)</dt>
                <dd className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
                  {formatRatioPercent(conc.top5_share)}
                </dd>
              </div>
              <div className="p-4 border-t lg:border-t-0 border-slate-200">
                <dt className="text-xs text-slate-500">Indeks HHI (0-1)</dt>
                <dd className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
                  {conc.hhi !== null ? conc.hhi.toFixed(4).replace('.', ',') : '-'}
                </dd>
              </div>
            </dl>
            <div className="border-b border-slate-200 bg-slate-50/50 px-5 py-2.5 text-xs text-slate-600">
              <strong>{formatRatioPercent(conc.top5_share)}</strong> dari total nilai penetapan
              pemenang 2017-2023 ({formatCompactRupiah(conc.total_award_value)}) dimenangkan oleh 5
              penyedia teratas. Acuan HHI: rendah &lt; 0,15, sedang 0,15-0,25, tinggi &gt; 0,25.
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="px-4 py-3">Penyedia</th>
                    <th className="px-4 py-3 text-right">Jumlah Award</th>
                    <th className="px-4 py-3 text-right">Nilai Penetapan Pemenang</th>
                    <th className="px-4 py-3 text-right">Porsi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {suppliersQuery.data!.data.map((row) => (
                    <tr
                      key={row.supplier_id}
                      onClick={() => navigateTo('penyedia', row.supplier_id)}
                      className="cursor-pointer hover:bg-blue-50/40 transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">
                          {row.name ?? 'Nama tidak tercatat'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-900">
                        {formatNumber(row.awards)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                        {formatCompactRupiah(row.award_value)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                        {formatRatioPercent(row.share, 2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="px-5 py-8 text-center text-sm text-slate-500">
            Data penyedia teratas belum tersedia untuk periode ini.
          </div>
        )}
      </section>

      {/* Ringkasan RUP per instansi (§8) */}
      <section className="panel overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Ringkasan rencana RUP tersimpan (parsial)
            </h2>
            <p className="text-xs text-slate-500">
              Sumber: SiRUP (TA 2026-2027). Bukan total resmi RUP instansi karena cakupan parsial.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={rupYear}
              onChange={(e) => setRupYear(e.target.value)}
              aria-label="Filter tahun anggaran ringkasan RUP"
              className="control-input h-8 px-2.5 text-xs"
            >
              <option value="">Semua TA</option>
              <option value="2027">TA 2027</option>
              <option value="2026">TA 2026</option>
            </select>
            <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setRupMetric('pagu')}
                className={`rounded px-2.5 py-1 text-xs font-medium ${
                  rupMetric === 'pagu' ? 'bg-blue-600 text-white' : 'text-slate-600'
                }`}
              >
                Pagu (Rp)
              </button>
              <button
                type="button"
                onClick={() => setRupMetric('packages')}
                className={`rounded px-2.5 py-1 text-xs font-medium ${
                  rupMetric === 'packages' ? 'bg-blue-600 text-white' : 'text-slate-600'
                }`}
              >
                Paket
              </button>
            </div>
          </div>
        </div>

        {rupSummaryQuery.error?.status === 404 || rupSummaryQuery.error?.code === 'not_found' ? (
          <div className="px-5 py-8 text-center text-xs text-slate-500">
            Endpoint <code className="font-mono">/v1/institutions/{inst.code}/rup-summary</code>{' '}
            belum aktif di server API. Bagian ini akan terisi otomatis saat diaktifkan.
          </div>
        ) : rupSummaryQuery.error ? (
          <div className="p-5">
            <ErrorPanel error={rupSummaryQuery.error} onRetry={rupSummaryQuery.reload} />
          </div>
        ) : rupSummaryQuery.loading ? (
          <SkeletonRows rows={3} />
        ) : rupTotalPackages === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-500">
            Belum ada paket RUP tersimpan untuk instansi ini pada filter tahun tersebut.
            {rupSummaryQuery.data?._fixturePartial && (
              <span className="block mt-1 text-xs">
                Pada data contoh lokal, ringkasan RUP tersedia untuk{' '}
                <button
                  type="button"
                  onClick={() => navigateTo('instansi', 'K73')}
                  className="text-blue-600 underline font-medium"
                >
                  K73 (Kementerian PU)
                </button>
                .
              </span>
            )}
          </div>
        ) : (
          <div className="p-5 space-y-5">
            {rupSummaryQuery.data?.coverage && (
              <RupCoverageStrip coverage={rupSummaryQuery.data.coverage} />
            )}
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              {[
                { title: 'Menurut jenis pengadaan', items: rupByJenis, color: '#2563EB' },
                { title: 'Menurut metode pemilihan', items: rupByMetode, color: '#0284C7' },
              ].map((group) => (
                <div key={group.title} className="space-y-3">
                  <h3 className="text-xs font-semibold text-slate-700">{group.title}</h3>
                  <div className="space-y-3">
                    {group.items.map((item) => {
                      const val = item[rupMetric];
                      const share = rupTotalMetric > 0 ? (val / rupTotalMetric) * 100 : 0;
                      return (
                        <div key={item.label} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-slate-800 truncate">
                              {item.label}
                            </span>
                            <span className="shrink-0 text-slate-600 tabular-nums">
                              <strong className="text-slate-900">
                                {rupMetric === 'pagu'
                                  ? formatCompactRupiah(val)
                                  : `${formatNumber(val)} paket`}
                              </strong>{' '}
                              · {formatPercent(share)}
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.max(share, 3)}%`,
                                backgroundColor: group.color,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            <p className="text-xs text-slate-500">
              Dihitung dari {formatNumber(rupTotalPackages)} paket tersimpan pada cakupan parsial
              SiRUP (bukan total RUP resmi instansi).
            </p>
          </div>
        )}
      </section>

      {inst.aliases.length > 0 && (
        <details className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
          <summary className="cursor-pointer font-medium text-slate-800">
            Alias & pencocokan nama di sumber ({inst.aliases.length})
          </summary>
          <ul className="mt-2.5 divide-y divide-slate-100">
            {inst.aliases.map((al, i) => (
              <li key={i} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong className="text-slate-900">{al.alias}</strong> ({al.source_id})
                  {al.evidence ? ` (${al.evidence})` : ''}
                </span>
                <Tag>{al.method}</Tag>
              </li>
            ))}
          </ul>
        </details>
      )}

      <DataNotes notes={statsQuery.data?.notes} />
      <OcdsAttribution />
    </div>
  );
}
