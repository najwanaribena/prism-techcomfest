import { useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  MessageSquare,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  FIXTURE_SAMPLE_LINKS,
  getTenderDetail,
  getTenders,
} from '../services/apiClient';
import { useApiQuery, useDebouncedValue } from '../hooks/useApi';
import {
  formatCategoryLabel,
  formatCompactRupiah,
  formatDateWib,
  formatRupiah,
  formatSignedPercent,
} from '../services/formatters';
import { navigateTo } from '../services/router';
import { TENDER_CATEGORY_LABELS, type TenderCategory } from '../types/api';
import {
  DataNotes,
  DateQualityBadge,
  EmptyState,
  ErrorPanel,
  FixturePartialBanner,
  OcdsAttribution,
  PaginationBar,
  ProvenanceLine,
  SkeletonRows,
  Tag,
} from '../components/ui';

const YEARS = [2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016, 2015, 2014];

export function TendersPage({
  ocid,
  params,
}: {
  ocid: string | null;
  params: URLSearchParams;
}) {
  if (ocid) return <TenderDetailView ocid={ocid} />;
  return <TenderListView params={params} />;
}

function TenderListView({ params }: { params: URLSearchParams }) {
  const [q, setQ] = useState(params.get('q') ?? '');
  const [institution, setInstitution] = useState(params.get('institution') ?? '');
  const [supplier, setSupplier] = useState(params.get('supplier') ?? '');
  const [year, setYear] = useState(params.get('year') ?? '');
  const [category, setCategory] = useState<TenderCategory | ''>(
    (params.get('category') as TenderCategory | null) ?? ''
  );
  const [sort, setSort] = useState<'date_desc' | 'date_asc' | 'award_desc'>('date_desc');
  const [offset, setOffset] = useState(0);
  const limit = 20;

  const debouncedQ = useDebouncedValue(q, 300);
  const debouncedInst = useDebouncedValue(institution, 300);
  const qTooShort = debouncedQ.trim().length === 1;

  const listQuery = useApiQuery(
    () =>
      getTenders({
        q: qTooShort ? undefined : debouncedQ,
        institution: debouncedInst,
        supplier,
        year,
        category,
        sort,
        limit,
        offset,
      }),
    [debouncedQ, qTooShort, debouncedInst, supplier, year, category, sort, offset]
  );

  const reset = () => {
    setQ('');
    setInstitution('');
    setSupplier('');
    setYear('');
    setCategory('');
    setSort('date_desc');
    setOffset(0);
    navigateTo('tender');
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Tender & Pemenang</h1>
        <p className="mt-1 text-sm text-slate-600">
          Riwayat tender yang telah mencapai penetapan pemenang (2014–2023). Klik baris untuk
          melihat detail dan jejak RUP → tender → pemenang.
        </p>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOffset(0);
            }}
            placeholder="Cari judul tender (min. 2 huruf)..."
            aria-label="Cari judul tender"
            className="control-input w-full pl-9 pr-3"
          />
        </div>
        <input
          type="text"
          value={institution}
          onChange={(e) => {
            setInstitution(e.target.value);
            setOffset(0);
          }}
          placeholder="Kode instansi (D142)"
          aria-label="Filter kode instansi"
          className="control-input w-40 px-3"
        />
        <select
          value={year}
          onChange={(e) => {
            setYear(e.target.value);
            setOffset(0);
          }}
          aria-label="Filter tahun"
          className="control-input px-2.5"
        >
          <option value="">Semua Tahun</option>
          {YEARS.map((y) => (
            <option key={y} value={y}>
              {y === 2024 ? '2024 (tidak lengkap)' : y === 2020 ? '2020 (kategori*)' : y}
            </option>
          ))}
        </select>
        <select
          value={category}
          onChange={(e) => {
            setCategory(e.target.value as TenderCategory | '');
            setOffset(0);
          }}
          aria-label="Filter kategori"
          className="control-input px-2.5"
        >
          <option value="">Semua Kategori</option>
          {(Object.keys(TENDER_CATEGORY_LABELS) as TenderCategory[]).map((k) => (
            <option key={k} value={k}>
              {TENDER_CATEGORY_LABELS[k]}
            </option>
          ))}
        </select>
        <select
          value={sort}
          onChange={(e) => {
            setSort(e.target.value as 'date_desc' | 'date_asc' | 'award_desc');
            setOffset(0);
          }}
          aria-label="Urutkan"
          className="control-input px-2.5"
        >
          <option value="date_desc">Terbaru</option>
          <option value="award_desc">Nilai terbesar</option>
          <option value="date_asc">Terlama</option>
        </select>
        {(q || institution || supplier || year || category) && (
          <button
            type="button"
            onClick={reset}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Atur ulang
          </button>
        )}
      </div>

      {qTooShort && (
        <p className="text-xs text-amber-700">Ketik minimal 2 karakter untuk mencari judul tender.</p>
      )}
      {supplier && (
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <span>
            Menyaring penyedia ID: <strong className="font-mono text-slate-900">{supplier}</strong>
          </span>
          <button
            type="button"
            onClick={() => setSupplier('')}
            className="text-blue-600 underline"
          >
            Hapus filter
          </button>
        </div>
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
            title="Tidak ada tender ditemukan"
            description="Ubah filter pencarian atau pilih tahun 2014–2023."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 whitespace-nowrap">
                    <th className="px-4 py-3 min-w-[280px]">Judul Tender</th>
                    <th className="px-3.5 py-3">Instansi Pembeli</th>
                    <th className="px-3.5 py-3">Kategori</th>
                    <th className="px-3.5 py-3 text-right">Perkiraan HPS*</th>
                    <th className="px-3.5 py-3 text-right">Nilai Penetapan Pemenang</th>
                    <th className="px-3.5 py-3">Pemenang</th>
                    <th className="px-4 py-3 text-right">Tanggal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {listQuery.data!.data.map((t) => (
                    <tr
                      key={t.ocid}
                      onClick={() => navigateTo('tender', t.ocid)}
                      className="cursor-pointer hover:bg-blue-50/40 transition-colors"
                    >
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-slate-900 line-clamp-2">
                          {t.title ?? 'Tanpa judul'}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span className="font-mono">{t.ocid}</span>
                          {t.kode_rup && <span>· RUP {t.kode_rup}</span>}
                          <DateQualityBadge quality={t.date_quality} />
                        </div>
                      </td>
                      <td className="px-3.5 py-3.5 text-xs">
                        {t.buyer.name ? (
                          <div>
                            <div className="font-medium text-slate-900">{t.buyer.name}</div>
                            {t.buyer.unit_name && (
                              <div className="text-slate-500 line-clamp-1">{t.buyer.unit_name}</div>
                            )}
                          </div>
                        ) : (
                          <span className="italic text-slate-400">
                            Instansi pembeli tidak tercatat di sumber
                          </span>
                        )}
                      </td>
                      <td className="px-3.5 py-3.5 whitespace-nowrap">
                        <Tag>{formatCategoryLabel(t.main_category)}</Tag>
                      </td>
                      <td className="px-3.5 py-3.5 text-right text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatCompactRupiah(t.tender_min_value)}
                      </td>
                      <td className="px-3.5 py-3.5 text-right text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatCompactRupiah(t.award_value)}
                      </td>
                      <td className="px-3.5 py-3.5 text-xs">
                        {t.suppliers.length === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="text-slate-800 line-clamp-1">
                              {t.suppliers[0].name ?? t.suppliers[0].id}
                            </span>
                            {t.suppliers.length > 1 && (
                              <Tag tone="blue">KSO ({t.suppliers.length})</Tag>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDateWib(t.award_date ?? t.release_date)}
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

      <p className="text-xs text-slate-500">
        *Perkiraan HPS (<code className="font-mono">tender_min_value</code>) adalah dugaan HPS yang
        belum dikonfirmasi penerbit. Nilai penetapan pemenang bukan nilai kontrak atau pembayaran.
      </p>
      <OcdsAttribution />
    </div>
  );
}

function TenderDetailView({ ocid }: { ocid: string }) {
  const detailQuery = useApiQuery(() => getTenderDetail(ocid), [ocid]);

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
          onClick={() => navigateTo('tender')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke daftar tender
        </button>
        <ErrorPanel error={detailQuery.error!} onRetry={detailQuery.reload} />
      </div>
    );
  }

  const t = detailQuery.data;
  const planBudget = t.plan?.budget_amount ?? null;
  const awardVsPaguPct =
    planBudget && planBudget > 0 && t.award_value !== null
      ? ((t.award_value - planBudget) / planBudget) * 100
      : null;

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={() => navigateTo('tender')}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke daftar tender
      </button>

      {t._fixturePartial && (
        <FixturePartialBanner
          sampleHint={
            <button
              type="button"
              onClick={() => navigateTo('tender', FIXTURE_SAMPLE_LINKS.tenderOcid)}
              className="underline font-semibold"
            >
              Lihat contoh lengkap dengan RUP: {FIXTURE_SAMPLE_LINKS.tenderOcid}
            </button>
          }
        />
      )}

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
              {t.ocid}
            </span>
            <Tag tone="blue">{formatCategoryLabel(t.main_category)}</Tag>
            {t.status && <Tag>{t.status}</Tag>}
            <DateQualityBadge quality={t.date_quality} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {t.title ?? 'Tanpa judul'}
          </h1>
          <ProvenanceLine provenance={t.provenance} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              navigateTo('forum', null, {
                new: '1',
                entity_type: 'tender',
                entity_id: t.ocid,
                entity_label: t.title ?? t.ocid,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <MessageSquare className="h-3.5 w-3.5" /> Diskusikan
          </button>
          {t.links.sirup && (
            <a
              href={t.links.sirup}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Lihat di SiRUP <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      </div>

      {/* Jejak RUP -> Tender -> Pemenang */}
      <section className="panel overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Jejak RUP → Tender → Penetapan Pemenang
          </h2>
          <p className="text-xs text-slate-500">
            Tiga jenis nilai uang ditampilkan terpisah sesuai sumbernya.
          </p>
        </div>
        <div className="grid grid-cols-1 divide-y divide-slate-200 md:grid-cols-3 md:divide-x md:divide-y-0">
          <div className="p-5 space-y-1.5">
            <div className="text-xs font-semibold text-slate-500">1. Rencana / Pagu (RUP)</div>
            <div className="text-lg font-bold text-slate-900 tabular-nums" title={formatRupiah(planBudget)}>
              {formatCompactRupiah(planBudget)}
            </div>
            <div className="text-xs text-slate-600">
              {t.plan
                ? `${t.plan.budget_source ?? 'Sumber dana —'} · TA ${t.plan.budget_year ?? '—'}`
                : 'Record rencana OCDS tidak tersedia'}
            </div>
            {t.kode_rup && (
              <button
                type="button"
                onClick={() => navigateTo('rup', t.kode_rup)}
                className="mt-1 inline-block text-xs font-medium text-blue-600 hover:underline"
              >
                Buka detail RUP {t.kode_rup}
              </button>
            )}
          </div>

          <div className="p-5 space-y-1.5">
            <div className="text-xs font-semibold text-slate-500">2. Perkiraan HPS*</div>
            <div
              className="text-lg font-bold text-slate-900 tabular-nums"
              title={formatRupiah(t.tender_min_value)}
            >
              {formatCompactRupiah(t.tender_min_value)}
            </div>
            <div className="text-xs text-slate-600">
              Diumumkan: {formatDateWib(t.date_published ?? t.release_date)}
            </div>
            <div className="text-[11px] text-slate-500">
              *Dugaan HPS (belum dikonfirmasi penerbit)
            </div>
          </div>

          <div className="p-5 space-y-1.5">
            <div className="text-xs font-semibold text-slate-500">3. Nilai Penetapan Pemenang</div>
            <div
              className="text-lg font-bold text-blue-700 tabular-nums"
              title={formatRupiah(t.award_value)}
            >
              {formatCompactRupiah(t.award_value)}
            </div>
            <div className="text-xs text-slate-600">
              Tanggal award: {formatDateWib(t.award_date)}
            </div>
            {awardVsPaguPct !== null && (
              <div className="text-xs text-slate-700 tabular-nums">
                Selisih vs pagu RUP:{' '}
                <strong className={awardVsPaguPct > 0 ? 'text-amber-700' : 'text-emerald-700'}>
                  {formatSignedPercent(awardVsPaguPct)}
                </strong>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Metadata & stakeholders (buyer vs LPSE vs suppliers) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="panel p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Pihak Terkait</h2>
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Instansi Pembeli (Buyer)</dt>
              <dd className="mt-0.5">
                {t.buyer.name ? (
                  t.buyer.institution_code ? (
                    <button
                      type="button"
                      onClick={() => navigateTo('instansi', t.buyer.institution_code)}
                      className="font-semibold text-blue-700 hover:underline text-left"
                    >
                      {t.buyer.name} ({t.buyer.institution_code})
                    </button>
                  ) : (
                    <span className="font-medium text-slate-900">{t.buyer.name}</span>
                  )
                ) : (
                  <span className="italic text-slate-400">
                    Instansi pembeli tidak tercatat di sumber
                  </span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Satuan Kerja (Satker)</dt>
              <dd className="mt-0.5 text-slate-900">{t.buyer.unit_name ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">
                LPSE Pelaksana (bukan instansi pembeli)
              </dt>
              <dd className="mt-0.5 text-slate-700">{t.procuring_entity_name ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Klasifikasi Jenis Pengadaan (sumber)</dt>
              <dd className="mt-0.5 text-slate-700">
                {t.item_classification === 'kgr_nama'
                  ? 'kgr_nama (placeholder sumber — tidak dapat diandalkan)'
                  : (t.item_classification ?? '—')}
              </dd>
            </div>
          </dl>
        </section>

        <section className="panel p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Penyedia Pemenang ({t.suppliers.length})
            </h2>
            {t.suppliers.length > 1 && <Tag tone="blue">KSO / Konsorsium</Tag>}
          </div>
          {t.suppliers.length === 0 ? (
            <p className="text-sm text-slate-500">Tidak ada data penyedia tercatat.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {t.suppliers.map((s) => (
                <li key={s.id} className="py-2.5 first:pt-0 last:pb-0">
                  <button
                    type="button"
                    onClick={() => navigateTo('penyedia', s.id)}
                    className="flex w-full items-center justify-between gap-2 text-left hover:bg-slate-50 rounded p-1.5 -m-1.5"
                  >
                    <div>
                      <div className="text-sm font-semibold text-blue-700 hover:underline">
                        {s.name ?? 'Nama tidak tercatat'}
                      </div>
                      <div className="font-mono text-xs text-slate-500">
                        ID sumber: {s.id} (bukan NPWP)
                      </div>
                    </div>
                    <span className="text-xs text-slate-400">Lihat profil</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <DataNotes notes={t.notes} />
      <OcdsAttribution />
    </div>
  );
}
