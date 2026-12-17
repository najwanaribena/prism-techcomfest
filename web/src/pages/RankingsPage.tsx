import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Info } from 'lucide-react';
import { getInstitutionRankings } from '../services/apiClient';
import { useApiQuery } from '../hooks/useApi';
import {
  formatCompactRupiah,
  formatDateWib,
  formatInstitutionKind,
  formatNumber,
  formatRatioPercent,
  formatRupiah,
} from '../services/formatters';
import { navigateTo } from '../services/router';
import {
  INSTITUTION_KIND_OPTIONS,
  type InstitutionKind,
  type RankingMetric,
} from '../types/api';
import {
  DataNotes,
  EmptyState,
  ErrorPanel,
  PaginationBar,
  SkeletonRows,
  Tag,
} from '../components/ui';

export function RankingsPage({ params }: { params: URLSearchParams }) {
  const [year, setYear] = useState<number>(2025);
  const [kind, setKind] = useState<InstitutionKind | ''>(
    (params.get('kind') as InstitutionKind | null) ?? ''
  );
  const [metric, setMetric] = useState<RankingMetric>(
    params.get('metric') === 'pdn_share' ? 'pdn_share' : 'realization_ratio'
  );
  const [order, setOrder] = useState<'desc' | 'asc'>(
    params.get('order') === 'asc' ? 'asc' : 'desc'
  );
  const [offset, setOffset] = useState(0);
  const limit = 20;

  const query = useApiQuery(
    () => getInstitutionRankings({ year, kind, metric, order, limit, offset }),
    [year, kind, metric, order, offset]
  );

  const isEndpointMissing = query.error?.status === 404 || query.error?.code === 'not_found';
  const rows = query.data?.data ?? [];

  const chartData = useMemo(() => {
    return rows.slice(0, 10).map((r) => {
      const ratio = r[metric];
      const pct = ratio !== null ? Number((ratio * 100).toFixed(1)) : 0;
      const shortName = r.name.length > 32 ? `${r.name.slice(0, 30)}…` : r.name;
      return {
        code: r.code,
        name: shortName,
        fullName: r.name,
        pct,
        hasValue: ratio !== null,
      };
    });
  }, [rows, metric]);

  const metricLabel =
    metric === 'realization_ratio'
      ? 'Rasio Realisasi ÷ RUP (%)'
      : 'Porsi PDN ÷ Realisasi (%)';

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Peringkat Instansi (K/L/PD)
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Perbandingan agregat rencana, realisasi, dan penggunaan produk dalam negeri (PDN) dari
          Portal Satu Data LKPP. Saring jenis instansi agar perbandingan dilakukan antar kelompok
          yang setara.
        </p>
      </div>

      {query.data?._fixturePartial && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
          <div>
            <strong>Data parsial (17 Des 2026):</strong> Menampilkan 5 contoh kabupaten dari berkas
            data lokal (<code className="font-mono">institutions.rankings.json</code>). Atur{' '}
            <code className="font-mono">VITE_API_BASE_URL</code> untuk memuat peringkat lengkap
            seluruh instansi.
          </div>
        </div>
      )}

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5" role="group">
          <button
            type="button"
            onClick={() => {
              setMetric('realization_ratio');
              setOffset(0);
            }}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              metric === 'realization_ratio'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Rasio Realisasi ÷ RUP
          </button>
          <button
            type="button"
            onClick={() => {
              setMetric('pdn_share');
              setOffset(0);
            }}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              metric === 'pdn_share'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Porsi PDN ÷ Realisasi
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as InstitutionKind | '');
              setOffset(0);
            }}
            aria-label="Filter jenis instansi"
            className="control-input px-2.5 text-xs"
          >
            <option value="">Semua Jenis</option>
            {INSTITUTION_KIND_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <select
            value={order}
            onChange={(e) => {
              setOrder(e.target.value as 'desc' | 'asc');
              setOffset(0);
            }}
            aria-label="Urutan peringkat"
            className="control-input px-2.5 text-xs"
          >
            <option value="desc">Tertinggi lebih dulu</option>
            <option value="asc">Terendah lebih dulu</option>
          </select>
          <select
            value={year}
            onChange={(e) => {
              setYear(Number(e.target.value));
              setOffset(0);
            }}
            aria-label="Tahun agregat"
            className="control-input px-2.5 text-xs"
          >
            <option value={2025}>Tahun 2025</option>
          </select>
        </div>
      </div>

      {isEndpointMissing ? (
        <div className="panel">
          <EmptyState
            title="Endpoint peringkat belum aktif di server API"
            description={
              <>
                Halaman ini sudah siap memanggil{' '}
                <code className="font-mono text-xs">GET /v1/institutions/rankings</code> sesuai
                rancangan. Data akan tampil otomatis begitu endpoint tersebut diaktifkan oleh tim
                data.
              </>
            }
            action={
              <button
                type="button"
                onClick={query.reload}
                className="rounded-md bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700"
              >
                Periksa ulang
              </button>
            }
          />
        </div>
      ) : query.error ? (
        <ErrorPanel error={query.error} onRetry={query.reload} />
      ) : query.loading ? (
        <div className="panel">
          <SkeletonRows rows={6} />
        </div>
      ) : rows.length === 0 ? (
        <div className="panel">
          <EmptyState
            title="Belum ada data peringkat untuk filter ini"
            description="Coba ubah jenis instansi atau pilih Semua Jenis."
            action={
              kind ? (
                <button
                  type="button"
                  onClick={() => setKind('')}
                  className="rounded-md bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700"
                >
                  Tampilkan semua jenis
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <>
          {/* Horizontal bar comparison */}
          <section className="panel p-5 space-y-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {order === 'desc' ? 'Tertinggi' : 'Terendah'} — {metricLabel} ({year})
              </h2>
              <p className="text-xs text-slate-500">
                Menampilkan hingga {chartData.length} instansi teratas pada halaman aktif. Klik
                batang untuk membuka profil instansi.
              </p>
            </div>
            <div style={{ height: Math.max(110, chartData.length * 40 + 36) }} className="w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartData}
                  layout="vertical"
                  margin={{ top: 4, right: 24, left: 10, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#E2E8F0" />
                  <XAxis
                    type="number"
                    domain={[0, (max: number) => Math.max(100, Math.ceil(max / 20) * 20)]}
                    tickFormatter={(v: number) => `${v}%`}
                    tick={{ fontSize: 12, fill: '#64748B' }}
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={210}
                    tick={{ fontSize: 12, fill: '#334155' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(v: number) => [`${String(v).replace('.', ',')}%`, metricLabel]}
                    labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName ?? ''}
                    contentStyle={{ borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }}
                  />
                  <Bar
                    dataKey="pct"
                    radius={[0, 5, 5, 0]}
                    maxBarSize={26}
                    isAnimationActive={false}
                    className="cursor-pointer"
                    onClick={(entry) => {
                      if (entry && typeof entry.code === 'string') {
                        navigateTo('instansi', entry.code);
                      }
                    }}
                  >
                    {chartData.map((d) => (
                      <Cell
                        key={d.code}
                        fill={metric === 'pdn_share' ? '#059669' : '#2563EB'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Ranked table */}
          <div className="panel overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 whitespace-nowrap">
                    <th className="px-4 py-3 w-12 text-right">#</th>
                    <th className="px-3.5 py-3 w-20">Kode</th>
                    <th className="px-3.5 py-3 min-w-[240px]">Nama Instansi</th>
                    <th className="px-3.5 py-3">Jenis</th>
                    <th className="px-3.5 py-3 text-right">Nilai RUP {year}</th>
                    <th className="px-3.5 py-3 text-right">Realisasi {year}</th>
                    <th className="px-3.5 py-3 text-right">Realisasi ÷ RUP</th>
                    <th className="px-3.5 py-3 text-right">PDN {year}</th>
                    <th className="px-4 py-3 text-right">Porsi PDN</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r) => (
                    <tr
                      key={r.code}
                      onClick={() => navigateTo('instansi', r.code)}
                      className="cursor-pointer hover:bg-blue-50/40 transition-colors"
                    >
                      <td className="px-4 py-3.5 text-right text-xs font-semibold text-slate-500 tabular-nums">
                        {r.rank ?? '—'}
                      </td>
                      <td className="px-3.5 py-3.5 font-mono text-xs font-semibold text-blue-700">
                        {r.code}
                      </td>
                      <td className="px-3.5 py-3.5 font-medium text-slate-900">{r.name}</td>
                      <td className="px-3.5 py-3.5 whitespace-nowrap">
                        <Tag>{formatInstitutionKind(r.kind)}</Tag>
                      </td>
                      <td
                        className="px-3.5 py-3.5 text-right text-xs text-slate-700 tabular-nums whitespace-nowrap"
                        title={formatRupiah(r.rup_value)}
                      >
                        {formatCompactRupiah(r.rup_value)}
                      </td>
                      <td
                        className="px-3.5 py-3.5 text-right text-xs text-slate-900 font-medium tabular-nums whitespace-nowrap"
                        title={formatRupiah(r.realization_value)}
                      >
                        {formatCompactRupiah(r.realization_value)}
                      </td>
                      <td
                        className={`px-3.5 py-3.5 text-right text-xs tabular-nums whitespace-nowrap ${
                          metric === 'realization_ratio'
                            ? 'font-bold text-blue-700'
                            : 'text-slate-700'
                        }`}
                      >
                        {formatRatioPercent(r.realization_ratio)}
                      </td>
                      <td
                        className="px-3.5 py-3.5 text-right text-xs text-slate-700 tabular-nums whitespace-nowrap"
                        title={formatRupiah(r.pdn_value)}
                      >
                        {formatCompactRupiah(r.pdn_value)}
                      </td>
                      <td
                        className={`px-4 py-3.5 text-right text-xs tabular-nums whitespace-nowrap ${
                          metric === 'pdn_share'
                            ? 'font-bold text-emerald-700'
                            : 'text-slate-700'
                        }`}
                      >
                        {formatRatioPercent(r.pdn_share)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PaginationBar
              total={query.data!.meta.total}
              limit={limit}
              offset={offset}
              onChangeOffset={setOffset}
            />
          </div>
        </>
      )}

      <p className="text-xs text-slate-500">
        {query.data?.coverage ? (
          <>
            Cakupan {query.data.coverage.year}:{' '}
            <strong>{formatNumber(query.data.coverage.linked)}</strong> dari{' '}
            {formatNumber(query.data.coverage.institutions_in_source)} instansi tersambung ke kode
            K/L/PD
            {query.data.coverage.fetched_at
              ? ` (diambil ${formatDateWib(query.data.coverage.fetched_at, true)})`
              : ''}
            .{' '}
          </>
        ) : null}
        Rasio realisasi ÷ RUP dan porsi PDN adalah perbandingan deskriptif (bukan skor kinerja) dan
        dapat melampaui 100% akibat perubahan anggaran atau waktu pencatatan. Sumber: Portal Satu
        Data LKPP.
      </p>
      <DataNotes notes={query.data?.notes} />
    </div>
  );
}
