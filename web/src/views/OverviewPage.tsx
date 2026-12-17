import { useMemo, useState } from 'react';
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
import {
  DataNotes,
  ErrorPanel,
  OcdsAttribution,
  RupCoverageStrip,
  SkeletonRows,
  Tag,
} from '../components/ui';

export function OverviewPage() {
  const [metric, setMetric] = useState<'award' | 'tenders'>('award');
  const [include2024, setInclude2024] = useState(false);
  const [pickingInst, setPickingInst] = useState(false);

  const handleRandomInstitution = async () => {
    setPickingInst(true);
    try {
      const code = await getRandomInstitutionCode();
      navigateTo('instansi', code);
    } finally {
      setPickingInst(false);
    }
  };

  const statsQuery = useApiQuery(() => getYearlyTenderStats(), []);
  const rupQuery = useApiQuery(() => getRupList({ sort: 'newest', limit: 6 }), []);

  const { chartData, totalTenders, totalAward, totalWithBuyer } = useMemo(() => {
    const rows = statsQuery.data?.data ?? [];
    const maxYear = include2024 ? 2024 : 2023;
    const byYear = new Map<
      number,
      {
        year: number;
        label: string;
        goods: number;
        works: number;
        services: number;
        total: number;
      }
    >();
    let tenders2014_23 = 0;
    let award2014_23 = 0;
    let buyer2014_23 = 0;

    for (const r of rows) {
      if (r.year >= 2014 && r.year <= 2023) {
        tenders2014_23 += r.tenders;
        award2014_23 += r.award_value ?? 0;
        buyer2014_23 += r.tenders_with_buyer ?? 0;
      }
      if (r.year < 2014 || r.year > maxYear) continue;
      const label =
        r.year === 2020 ? '2020*' : r.year === 2024 ? '2024†' : String(r.year);
      const curr = byYear.get(r.year) ?? {
        year: r.year,
        label,
        goods: 0,
        works: 0,
        services: 0,
        total: 0,
      };
      const val = metric === 'award' ? (r.award_value ?? 0) : r.tenders;
      if (r.main_category === 'goods') curr.goods += val;
      else if (r.main_category === 'works') curr.works += val;
      else curr.services += val;
      curr.total += val;
      byYear.set(r.year, curr);
    }

    return {
      chartData: Array.from(byYear.values()).sort((a, b) => a.year - b.year),
      totalTenders: tenders2014_23,
      totalAward: award2014_23,
      totalWithBuyer: buyer2014_23,
    };
  }, [statsQuery.data, metric, include2024]);

  const cov2026 = rupQuery.data?.coverage.find((c) => c.tahun_anggaran === 2026);
  const cov2027 = rupQuery.data?.coverage.find((c) => c.tahun_anggaran === 2027);
  const buyerShare =
    totalTenders > 0 ? ((totalWithBuyer / totalTenders) * 100).toFixed(1).replace('.', ',') : '—';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Ringkasan Nasional</h1>
          <p className="mt-1 text-sm text-slate-600">
            Gambaran agregat tender historis (OCDS ICW 2014–2023) dan cakupan rencana paket terbaru
            (SiRUP TA 2026–2027).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            disabled={pickingInst}
            onClick={handleRandomInstitution}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            {pickingInst ? 'Memilih…' : 'Profil Instansi'}
          </button>
          <button
            type="button"
            onClick={() => navigateTo('tender', FIXTURE_SAMPLE_LINKS.tenderOcid)}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
          >
            Contoh Jejak RUP→Tender
          </button>
        </div>
      </div>

      {/* 4 strictly separated KPIs (never summing pagu + award) */}
      <dl className="panel grid grid-cols-1 divide-y divide-slate-200 overflow-hidden sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
        <div className="p-5 sm:border-b sm:border-r lg:border-b-0 border-slate-200">
          <dt className="text-xs font-medium text-slate-500">Tender 2014–2023 (OCDS ICW)</dt>
          <dd className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
            {statsQuery.loading ? '…' : formatNumber(totalTenders)}
          </dd>
          <dd className="mt-1 text-xs text-slate-500 tabular-nums">
            {buyerShare}% tercatat instansi pembelinya
          </dd>
        </div>
        <div className="p-5 sm:border-b lg:border-b-0 lg:border-r border-slate-200">
          <dt className="text-xs font-medium text-slate-500">
            Nilai penetapan pemenang (2014–2023)
          </dt>
          <dd className="mt-1.5 text-2xl font-bold tracking-tight text-blue-700 tabular-nums">
            {statsQuery.loading ? '…' : formatCompactRupiah(totalAward)}
          </dd>
          <dd className="mt-1 text-xs text-slate-500">Bukan nilai kontrak atau pembayaran</dd>
        </div>
        <div className="p-5 sm:border-r border-slate-200">
          <dt className="text-xs font-medium text-slate-500">RUP tersimpan TA 2026 (SiRUP)</dt>
          <dd className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
            {cov2026 ? formatNumber(cov2026.packages_stored) : '—'}
          </dd>
          <dd className="mt-1 text-xs text-slate-500 tabular-nums">
            {cov2026?.source_total
              ? `Dari ${formatNumber(cov2026.source_total)} paket di SiRUP`
              : 'Cakupan parsial'}
          </dd>
        </div>
        <div className="p-5">
          <dt className="text-xs font-medium text-slate-500">RUP tersimpan TA 2027 (SiRUP)</dt>
          <dd className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
            {cov2027 ? formatNumber(cov2027.packages_stored) : '—'}
          </dd>
          <dd className="mt-1 text-xs text-slate-500 tabular-nums">
            {cov2027?.source_total
              ? `Dari ${formatNumber(cov2027.source_total)} paket di SiRUP`
              : 'Cakupan parsial'}
          </dd>
        </div>
      </dl>

      {/* Stacked bar chart: national yearly trends */}
      <section className="panel p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Tren nasional tender per kategori (2014–{include2024 ? '2024' : '2023'})
            </h2>
            <p className="text-xs text-slate-500">
              Satuan: {metric === 'award' ? 'rupiah penuh (nilai penetapan pemenang)' : 'jumlah tender'} ·
              Sumber: OCDS ICW / opentender.net (ODbL 1.0)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 select-none">
              <input
                type="checkbox"
                checked={include2024}
                onChange={(e) => setInclude2024(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              Sertakan 2024 (tidak lengkap)
            </label>
            <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setMetric('award')}
                className={`rounded px-2.5 py-1 text-xs font-medium ${
                  metric === 'award' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Nilai (Rp)
              </button>
              <button
                type="button"
                onClick={() => setMetric('tenders')}
                className={`rounded px-2.5 py-1 text-xs font-medium ${
                  metric === 'tenders' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Jumlah Tender
              </button>
            </div>
          </div>
        </div>

        {statsQuery.error ? (
          <ErrorPanel error={statsQuery.error} onRetry={statsQuery.reload} />
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 12, fill: '#475569' }}
                  axisLine={{ stroke: '#E2E8F0' }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v: number) =>
                    metric === 'award'
                      ? `${(v / 1_000_000_000_000).toFixed(0)} T`
                      : `${(v / 1_000).toFixed(0)} rb`
                  }
                  tick={{ fontSize: 12, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  width={54}
                />
                <Tooltip
                  formatter={(v: number, name: string) => [
                    metric === 'award' ? formatCompactRupiah(v) : `${formatNumber(v)} tender`,
                    name,
                  ]}
                  contentStyle={{ borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="works" name="Konstruksi" stackId="a" fill="#2563EB" isAnimationActive={false} />
                <Bar dataKey="goods" name="Barang" stackId="a" fill="#0284C7" isAnimationActive={false} />
                <Bar
                  dataKey="services"
                  name="Jasa"
                  stackId="a"
                  fill="#0D9488"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            *2020: kategori sumber tidak dapat diandalkan (69.300 dari 75.768 tender berlabel
            placeholder &quot;kgr_nama&quot;).{' '}
            {include2024 ? '†2024: data sangat terbatas/tidak lengkap. ' : ''}
            Data ≤2013 dan 2025 disembunyikan karena hanya beberapa baris.
          </span>
        </div>

        <DataNotes notes={statsQuery.data?.notes} />
      </section>

      {/* Latest RUP feed */}
      <section className="panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Paket RUP terbaru (SiRUP)</h2>
            <p className="text-xs text-slate-500">
              Pagu adalah batas anggaran rencana (bukan realisasi belanja). Diperbarui tiap jam.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigateTo('rup')}
            className="text-xs font-medium text-blue-600 hover:text-blue-700"
          >
            Buka explorer RUP
          </button>
        </div>

        {rupQuery.data?.coverage && (
          <div className="border-b border-slate-200 px-5 py-3">
            <RupCoverageStrip coverage={rupQuery.data.coverage} />
          </div>
        )}

        {rupQuery.loading ? (
          <SkeletonRows rows={4} />
        ) : rupQuery.error ? (
          <div className="p-5">
            <ErrorPanel error={rupQuery.error} onRetry={rupQuery.reload} />
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {(rupQuery.data?.data ?? []).map((pkg) => (
              <button
                key={pkg.kode_rup}
                type="button"
                onClick={() => navigateTo('rup', pkg.kode_rup)}
                className="flex w-full flex-col gap-2 px-5 py-3.5 text-left hover:bg-slate-50 transition-colors sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-slate-500">{pkg.kode_rup}</span>
                    <Tag tone="blue">TA {pkg.tahun_anggaran}</Tag>
                    {pkg.metode && <Tag>{pkg.metode}</Tag>}
                    {parseSumberDana(pkg.sumber_dana).map((sd) => (
                      <Tag key={sd} tone="sky">
                        {sd}
                      </Tag>
                    ))}
                  </div>
                  <div className="mt-1 truncate text-sm font-medium text-slate-900">
                    {pkg.nama_paket ?? `Paket ${pkg.kode_rup}`}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-slate-500">
                    {pkg.institution.name ?? 'Instansi tidak tercatat'}
                    {pkg.satker.name ? ` · ${pkg.satker.name}` : ''}
                    {pkg.lokasi ? ` · ${pkg.lokasi}` : ''}
                  </div>
                </div>
                <div className="shrink-0 sm:text-right">
                  <div className="text-sm font-semibold text-slate-900 tabular-nums">
                    {formatCompactRupiah(pkg.pagu)}
                  </div>
                  <div className="text-[11px] text-slate-500">Pagu (rencana)</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      <OcdsAttribution />
    </div>
  );
}
