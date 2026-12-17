import { useState } from 'react';
import { ArrowLeft, FileText, MessageSquare, Search } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  FIXTURE_SAMPLE_LINKS,
  getSupplierDetail,
  getSuppliers,
} from '../services/apiClient';
import { useApiQuery, useDebouncedValue } from '../hooks/useApi';
import {
  formatCompactRupiah,
  formatNumber,
  formatPercent,
  formatRupiah,
} from '../services/formatters';
import { navigateTo } from '../services/router';
import {
  DataNotes,
  EmptyState,
  ErrorPanel,
  FixturePartialBanner,
  OcdsAttribution,
  PaginationBar,
  SkeletonRows,
  Tag,
} from '../components/ui';

export function SuppliersPage({ id }: { id: string | null }) {
  if (id) return <SupplierDetailView id={id} />;
  return <SupplierListView />;
}

function SupplierListView() {
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const limit = 20;
  const debouncedQ = useDebouncedValue(q, 300);
  const qTooShort = debouncedQ.trim().length === 1;

  const listQuery = useApiQuery(
    () => getSuppliers({ q: qTooShort ? undefined : debouncedQ, limit, offset }),
    [debouncedQ, qTooShort, offset]
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Penyedia</h1>
        <p className="mt-1 text-sm text-slate-600">
          Daftar penyedia pemenang tender dari OCDS ICW (2014–2023), diurutkan menurut nilai
          penetapan pemenang terbesar. Nama ditampilkan apa adanya dari sumber; ID penyedia adalah
          ID sumber, bukan NPWP.
        </p>
      </div>

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOffset(0);
          }}
          placeholder="Cari nama penyedia (min. 2 huruf, mis. andalan)..."
          aria-label="Cari penyedia"
          className="control-input w-full pl-9 pr-3"
        />
      </div>

      {qTooShort && (
        <p className="text-xs text-amber-700">Ketik minimal 2 karakter untuk mencari penyedia.</p>
      )}

      <div className="panel overflow-hidden">
        {listQuery.loading ? (
          <SkeletonRows rows={6} />
        ) : listQuery.error ? (
          <div className="p-5">
            <ErrorPanel error={listQuery.error} onRetry={listQuery.reload} />
          </div>
        ) : (listQuery.data?.data.length ?? 0) === 0 ? (
          <EmptyState
            title="Penyedia tidak ditemukan"
            description="Coba kata kunci lain."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 whitespace-nowrap">
                    <th className="px-4 py-3">Nama Penyedia</th>
                    <th className="px-4 py-3 text-right">Jumlah Award</th>
                    <th className="px-4 py-3 text-right">Instansi Pembeli</th>
                    <th className="px-4 py-3">Periode</th>
                    <th className="px-4 py-3 text-right">Nilai Penetapan Pemenang</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {listQuery.data!.data.map((s) => (
                    <tr
                      key={s.supplier_id}
                      onClick={() => navigateTo('penyedia', s.supplier_id)}
                      className="cursor-pointer hover:bg-blue-50/40 transition-colors"
                    >
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-slate-900">
                          {s.name ?? 'Nama tidak tercatat'}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          ID: {s.supplier_id}
                          {s.name_variants > 1 ? ` · ${s.name_variants} variasi nama` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-slate-900">
                        {formatNumber(s.awards)}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-slate-700">
                        {formatNumber(s.buyers)}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {s.first_year && s.last_year ? `${s.first_year}–${s.last_year}` : '—'}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatCompactRupiah(s.award_value)}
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
            />
          </>
        )}
      </div>

      <OcdsAttribution />
    </div>
  );
}

function SupplierDetailView({ id }: { id: string }) {
  const detailQuery = useApiQuery(() => getSupplierDetail(id), [id]);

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
          onClick={() => navigateTo('penyedia')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke daftar penyedia
        </button>
        <ErrorPanel error={detailQuery.error!} onRetry={detailQuery.reload} />
      </div>
    );
  }

  const s = detailQuery.data;
  const topBuyer = s.top_buyers[0];
  const topBuyerShare =
    s.award_value && s.award_value > 0 && topBuyer?.award_value
      ? (topBuyer.award_value / s.award_value) * 100
      : null;

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={() => navigateTo('penyedia')}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke daftar penyedia
      </button>

      {s._fixturePartial && (
        <FixturePartialBanner
          sampleHint={
            <button
              type="button"
              onClick={() => navigateTo('penyedia', FIXTURE_SAMPLE_LINKS.supplierId)}
              className="underline font-semibold"
            >
              Lihat contoh lengkap: {FIXTURE_SAMPLE_LINKS.supplierId}
            </button>
          }
        />
      )}

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-slate-700 bg-slate-100 px-2 py-0.5 rounded">
              ID: {s.supplier_id}
            </span>
            <Tag>ID sumber (bukan NPWP)</Tag>
            {s.name_variants > 1 && <Tag tone="amber">{s.name_variants} variasi nama</Tag>}
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {s.name ?? 'Nama tidak tercatat'}
          </h1>
          <p className="text-xs text-slate-500">
            Nama ditampilkan apa adanya dari sumber OCDS ICW (dapat berupa penyedia perorangan).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              navigateTo('forum', null, {
                new: '1',
                entity_type: 'penyedia',
                entity_id: s.supplier_id,
                entity_label: s.name ?? s.supplier_id,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <MessageSquare className="h-3.5 w-3.5" /> Diskusikan
          </button>
          <button
            type="button"
            onClick={() => navigateTo('tender', null, { supplier: s.supplier_id })}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700"
          >
            <FileText className="h-3.5 w-3.5" /> Lihat semua tender penyedia ini
          </button>
        </div>
      </div>

      {/* KPIs */}
      <dl className="panel grid grid-cols-2 divide-x divide-slate-200 lg:grid-cols-4">
        <div className="p-5">
          <dt className="text-xs text-slate-500">Total award</dt>
          <dd className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
            {formatNumber(s.awards)}
          </dd>
        </div>
        <div className="p-5">
          <dt className="text-xs text-slate-500">Total nilai penetapan pemenang</dt>
          <dd
            className="mt-1 text-2xl font-bold text-blue-700 tabular-nums"
            title={formatRupiah(s.award_value)}
          >
            {formatCompactRupiah(s.award_value)}
          </dd>
        </div>
        <div className="p-5 border-t lg:border-t-0 border-slate-200">
          <dt className="text-xs text-slate-500">Instansi pembeli berbeda</dt>
          <dd className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
            {formatNumber(s.buyers)}
          </dd>
        </div>
        <div className="p-5 border-t lg:border-t-0 border-slate-200">
          <dt className="text-xs text-slate-500">Periode tercatat</dt>
          <dd className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
            {s.first_year && s.last_year ? `${s.first_year}–${s.last_year}` : '—'}
          </dd>
        </div>
      </dl>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
        {/* Yearly trend */}
        <section className="panel p-5 lg:col-span-6 space-y-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Nilai penetapan pemenang per tahun
            </h2>
            <p className="text-xs text-slate-500">Satuan: rupiah · Sumber: OCDS ICW</p>
          </div>
          {s.by_year.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Data tren tahunan belum tersedia.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={s.by_year} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis
                    dataKey="year"
                    tick={{ fontSize: 12, fill: '#475569' }}
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(v: number) => `${(v / 1_000_000_000).toFixed(0)} M`}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    width={46}
                  />
                  <Tooltip
                    formatter={(v: number) => [formatCompactRupiah(v), 'Nilai penetapan pemenang']}
                    contentStyle={{ borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }}
                  />
                  <Bar dataKey="award_value" fill="#2563EB" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* Top buyers */}
        <section className="panel overflow-hidden lg:col-span-6">
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-4">
            <h2 className="text-base font-semibold text-slate-900">Instansi pembeli utama</h2>
            {topBuyerShare !== null && topBuyer && (
              <p className="mt-0.5 text-xs text-slate-600">
                Indikator ketergantungan pembeli: <strong>{formatPercent(topBuyerShare)}</strong>{' '}
                nilai berasal dari pembeli teratas (
                {topBuyer.institution_name ?? topBuyer.buyer_id ?? 'tidak tercatat'}).
              </p>
            )}
          </div>
          {s.top_buyers.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-slate-500">
              Data instansi pembeli belum tersedia.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {s.top_buyers.map((b, i) => {
                const share =
                  s.award_value && s.award_value > 0 && b.award_value
                    ? (b.award_value / s.award_value) * 100
                    : null;
                return (
                  <div
                    key={`${b.buyer_id ?? 'null'}-${i}`}
                    className="flex items-center justify-between gap-3 px-5 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      {b.buyer_id ? (
                        <button
                          type="button"
                          onClick={() => navigateTo('instansi', b.buyer_id)}
                          className="truncate font-semibold text-blue-700 hover:underline text-left block max-w-full"
                        >
                          {b.institution_name ?? `Kode ${b.buyer_id}`}
                        </button>
                      ) : (
                        <span className="italic text-slate-400">
                          Instansi pembeli tidak tercatat di sumber
                        </span>
                      )}
                      <div className="text-slate-500 tabular-nums">
                        {formatNumber(b.awards)} award{b.buyer_id ? ` · ${b.buyer_id}` : ''}
                      </div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <div className="font-semibold text-slate-900">
                        {formatCompactRupiah(b.award_value)}
                      </div>
                      {share !== null && (
                        <div className="text-slate-500">{formatPercent(share)}</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {s.names.length > 0 && (
        <details className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
          <summary className="cursor-pointer font-medium text-slate-800">
            Variasi penulisan nama di sumber ({s.names.length})
          </summary>
          <ul className="mt-2 divide-y divide-slate-100">
            {s.names.map((n, i) => (
              <li key={i} className="flex justify-between py-1.5">
                <span className="text-slate-900">{n.name ?? '—'}</span>
                <span className="tabular-nums text-slate-500">{formatNumber(n.awards)} award</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <DataNotes notes={s.notes} />
      <OcdsAttribution />
    </div>
  );
}
