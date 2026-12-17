import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ExternalLink,
  MessageSquare,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  FIXTURE_SAMPLE_LINKS,
  getRupDetail,
  getRupFacets,
  getRupList,
} from '../services/apiClient';
import { useApiQuery, useDebouncedValue } from '../hooks/useApi';
import {
  formatCompactRupiah,
  formatDateWib,
  formatMonthYear,
  formatNumber,
  formatRupiah,
  parseSumberDana,
} from '../services/formatters';
import { navigateTo } from '../services/router';
import { RUP_JENIS_OPTIONS, RUP_METODE_OPTIONS } from '../types/api';
import {
  DataNotes,
  EmptyState,
  ErrorPanel,
  FixturePartialBanner,
  PaginationBar,
  ProvenanceLine,
  RupCoverageStrip,
  SkeletonRows,
  Tag,
} from '../components/ui';

export function RupPage({
  kodeRup,
  params,
}: {
  kodeRup: string | null;
  params: URLSearchParams;
}) {
  if (kodeRup) return <RupDetailView kodeRup={kodeRup} />;
  return <RupListView params={params} />;
}

function RupListView({ params }: { params: URLSearchParams }) {
  const [q, setQ] = useState(params.get('q') ?? '');
  const [institution, setInstitution] = useState(params.get('institution') ?? '');
  const [year, setYear] = useState(params.get('year') ?? '');
  const [jenis, setJenis] = useState(params.get('jenis_pengadaan') ?? '');
  const [metode, setMetode] = useState(params.get('metode') ?? '');
  const [sumberDana, setSumberDana] = useState(params.get('sumber_dana') ?? '');
  const [sort, setSort] = useState<'newest' | 'pagu_desc'>('newest');
  const [directKode, setDirectKode] = useState('');
  const [offset, setOffset] = useState(0);
  const limit = 20;

  const debouncedQ = useDebouncedValue(q, 300);
  const debouncedInst = useDebouncedValue(institution, 300);
  const qTooShort = debouncedQ.trim().length === 1;

  const facetsQuery = useApiQuery(
    () => getRupFacets({ year, institution: debouncedInst }),
    [year, debouncedInst]
  );
  const facets = facetsQuery.data?.data;

  const listQuery = useApiQuery(
    () =>
      getRupList({
        q: qTooShort ? undefined : debouncedQ,
        institution: debouncedInst,
        year,
        jenis_pengadaan: jenis,
        metode,
        sumber_dana: sumberDana,
        sort,
        limit,
        offset,
      }),
    [debouncedQ, qTooShort, debouncedInst, year, jenis, metode, sumberDana, sort, offset]
  );

  const handleDirectLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const digits = directKode.replace(/\D/g, '');
    if (digits.length > 0) {
      navigateTo('rup', digits);
    }
  };

  const reset = () => {
    setQ('');
    setInstitution('');
    setYear('');
    setJenis('');
    setMetode('');
    setSumberDana('');
    setSort('newest');
    setOffset(0);
    navigateTo('rup');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Rencana Pengadaan / RUP (SiRUP)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Paket penyedia TA 2026–2027 yang diperbarui tiap jam. Pagu adalah batas anggaran
            rencana, bukan realisasi belanja.
          </p>
        </div>

        <form onSubmit={handleDirectLookup} className="flex items-center gap-2">
          <input
            type="text"
            inputMode="numeric"
            value={directKode}
            onChange={(e) => setDirectKode(e.target.value)}
            placeholder="Buka kode RUP (mis. 43480353)"
            aria-label="Buka langsung kode RUP"
            className="control-input w-56 px-3 text-xs"
          />
          <button
            type="submit"
            className="h-9 rounded-md bg-blue-600 px-3.5 text-xs font-medium text-white hover:bg-blue-700"
          >
            Cek Detail
          </button>
        </form>
      </div>

      {listQuery.data?.coverage && <RupCoverageStrip coverage={listQuery.data.coverage} />}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[210px] max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOffset(0);
            }}
            placeholder="Cari nama paket (min. 2 huruf)..."
            aria-label="Cari paket RUP"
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
          placeholder="Kode instansi (K73)"
          aria-label="Filter kode instansi"
          className="control-input w-36 px-3"
        />
        <select
          value={year}
          onChange={(e) => {
            setYear(e.target.value);
            setOffset(0);
          }}
          aria-label="Filter tahun anggaran"
          className="control-input px-2.5"
        >
          <option value="">Semua TA</option>
          <option value="2027">TA 2027</option>
          <option value="2026">TA 2026</option>
        </select>
        <select
          value={jenis}
          onChange={(e) => {
            setJenis(e.target.value);
            setOffset(0);
          }}
          aria-label="Filter jenis pengadaan"
          className="control-input px-2.5"
        >
          <option value="">Semua Jenis</option>
          {facets && facets.jenis_pengadaan.length > 0
            ? facets.jenis_pengadaan.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.value} ({formatNumber(opt.count)})
                </option>
              ))
            : RUP_JENIS_OPTIONS.map((j) => (
                <option key={j} value={j}>
                  {j}
                </option>
              ))}
        </select>
        <select
          value={metode}
          onChange={(e) => {
            setMetode(e.target.value);
            setOffset(0);
          }}
          aria-label="Filter metode pemilihan"
          className="control-input px-2.5"
        >
          <option value="">Semua Metode</option>
          {facets && facets.metode.length > 0
            ? facets.metode.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.value} ({formatNumber(opt.count)})
                </option>
              ))
            : RUP_METODE_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
        </select>
        {facets && facets.sumber_dana.length > 0 && (
          <select
            value={sumberDana}
            onChange={(e) => {
              setSumberDana(e.target.value);
              setOffset(0);
            }}
            aria-label="Filter sumber dana"
            className="control-input px-2.5"
          >
            <option value="">Semua Sumber Dana</option>
            {facets.sumber_dana.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.value} ({formatNumber(opt.count)})
              </option>
            ))}
          </select>
        )}
        <select
          value={sort}
          onChange={(e) => {
            setSort(e.target.value as 'newest' | 'pagu_desc');
            setOffset(0);
          }}
          aria-label="Urutkan"
          className="control-input px-2.5"
        >
          <option value="newest">Terbaru (kode RUP)</option>
          <option value="pagu_desc">Pagu terbesar</option>
        </select>
        {(q || institution || year || jenis || metode || sumberDana) && (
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
        <p className="text-xs text-amber-700">Ketik minimal 2 karakter untuk mencari nama paket.</p>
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
            title="Paket RUP tidak ditemukan"
            description="Cakupan RUP di API bersifat parsial. Gunakan kotak 'Buka kode RUP' di kanan atas untuk mengecek kode RUP langsung ke SiRUP."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 whitespace-nowrap">
                    <th className="px-4 py-3 min-w-[270px]">Paket RUP</th>
                    <th className="px-3.5 py-3">Instansi & Satker</th>
                    <th className="px-3.5 py-3">Jenis & Metode</th>
                    <th className="px-3.5 py-3">Lokasi</th>
                    <th className="px-3.5 py-3">Dana</th>
                    <th className="px-4 py-3 text-right">Pagu (Rencana)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {listQuery.data!.data.map((pkg) => (
                    <tr
                      key={pkg.kode_rup}
                      onClick={() => navigateTo('rup', pkg.kode_rup)}
                      className="cursor-pointer hover:bg-blue-50/40 transition-colors"
                    >
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-slate-900 line-clamp-2">
                          {pkg.nama_paket ?? `Paket ${pkg.kode_rup}`}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span className="font-mono">{pkg.kode_rup}</span>
                          <span>· TA {pkg.tahun_anggaran}</span>
                          {pkg.pemilihan_month && (
                            <span>· Pemilihan {formatMonthYear(pkg.pemilihan_month)}</span>
                          )}
                        </div>
                      </td>
                      <td className="px-3.5 py-3.5 text-xs">
                        <div className="font-medium text-slate-900">
                          {pkg.institution.name ?? 'Tidak tercatat'}
                        </div>
                        {pkg.satker.name && (
                          <div className="text-slate-500 line-clamp-1">{pkg.satker.name}</div>
                        )}
                      </td>
                      <td className="px-3.5 py-3.5 text-xs whitespace-nowrap">
                        <div className="text-slate-800 font-medium">{pkg.jenis_pengadaan ?? '—'}</div>
                        <div className="text-slate-500">{pkg.metode ?? '—'}</div>
                      </td>
                      <td className="px-3.5 py-3.5 text-xs text-slate-600 max-w-[180px]">
                        <div className="line-clamp-2">
                          {pkg.lokasi_provinsi
                            ? `${pkg.lokasi_provinsi}${pkg.lokasi_kabkota ? `, ${pkg.lokasi_kabkota}` : ''}`
                            : (pkg.lokasi ?? '—')}
                        </div>
                      </td>
                      <td className="px-3.5 py-3.5">
                        <div className="flex flex-wrap gap-1">
                          {parseSumberDana(pkg.sumber_dana).map((sd) => (
                            <Tag key={sd} tone="sky">
                              {sd}
                            </Tag>
                          ))}
                          {pkg.is_pdn && <Tag tone="emerald">PDN</Tag>}
                          {pkg.is_umk && <Tag tone="blue">UMK</Tag>}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatCompactRupiah(pkg.pagu)}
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
        Catatan: data RUP tidak dijumlahkan sebagai total RUP resmi instansi karena cakupannya
        parsial (untuk total resmi 2025, buka halaman Profil Instansi). Pada urutan &quot;Terbaru&quot;,
        sekelompok paket berkode ~965 juta selalu berada di urutan teratas karena penomoran sumber
        SiRUP.
      </p>
      <DataNotes notes={listQuery.data?.notes} />
    </div>
  );
}

function RupDetailView({ kodeRup }: { kodeRup: string }) {
  const detailQuery = useApiQuery(() => getRupDetail(kodeRup), [kodeRup]);

  if (detailQuery.loading) {
    return (
      <div className="space-y-4">
        <div className="text-xs text-slate-500">
          Mengambil detail RUP {kodeRup} (permintaan pertama ke SiRUP dapat memakan waktu hingga ~3
          detik)...
        </div>
        <div className="panel">
          <SkeletonRows rows={6} />
        </div>
      </div>
    );
  }

  if (detailQuery.error || !detailQuery.data) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => navigateTo('rup')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke daftar RUP
        </button>
        <ErrorPanel error={detailQuery.error!} onRetry={detailQuery.reload} />
      </div>
    );
  }

  const res = detailQuery.data;
  const d = res.detail;
  const pkg = res.package;

  if (res.detail_status === 'not_found' && !pkg) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => navigateTo('rup')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke daftar RUP
        </button>
        <div className="panel">
          <EmptyState
            title={`Paket RUP ${res.kode_rup} tidak ditemukan di SiRUP`}
            description="Pastikan kode RUP benar (angka saja), atau coba contoh yang tersedia pada data 17 Des 2026."
            action={
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => navigateTo('rup', FIXTURE_SAMPLE_LINKS.rupWithOcds)}
                  className="rounded-md bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700"
                >
                  Contoh 43480353 (terhubung OCDS)
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('rup', FIXTURE_SAMPLE_LINKS.rupNew)}
                  className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Contoh 69436151 (TA 2027)
                </button>
              </div>
            }
          />
        </div>
      </div>
    );
  }

  const title = d?.nama_paket ?? pkg?.nama_paket ?? `Paket RUP ${res.kode_rup}`;
  const totalPagu = d?.total_pagu ?? pkg?.pagu ?? null;
  const ta = d?.tahun_anggaran ?? pkg?.tahun_anggaran ?? null;

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={() => navigateTo('rup')}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke daftar RUP
      </button>

      {res._fixturePartial && (
        <FixturePartialBanner
          sampleHint={
            <>
              Coba contoh lengkap:{' '}
              <button
                type="button"
                onClick={() => navigateTo('rup', FIXTURE_SAMPLE_LINKS.rupWithOcds)}
                className="underline font-semibold"
              >
                43480353 (terhubung OCDS)
              </button>{' '}
              atau{' '}
              <button
                type="button"
                onClick={() => navigateTo('rup', FIXTURE_SAMPLE_LINKS.rupNew)}
                className="underline font-semibold"
              >
                69436151 (TA 2027)
              </button>
              .
            </>
          }
        />
      )}

      {res.detail_status === 'stale' && d?.fetched_at && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
          Detail terakhir diambil {formatDateWib(d.fetched_at, true)}.
        </div>
      )}

      {res.detail_status === 'unavailable' && !res._fixturePartial && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <span>Detail SiRUP belum tersedia saat ini; menampilkan ringkasan tersimpan.</span>
          <button
            type="button"
            onClick={detailQuery.reload}
            className="font-semibold underline shrink-0"
          >
            Coba lagi
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-semibold text-slate-700 bg-slate-100 px-2 py-0.5 rounded">
              RUP {res.kode_rup}
            </span>
            {ta && <Tag tone="blue">TA {ta}</Tag>}
            {(d?.is_pdn ?? pkg?.is_pdn) && <Tag tone="emerald">PDN</Tag>}
            {(d?.is_umk ?? pkg?.is_umk) && <Tag tone="blue">UMK</Tag>}
            {d?.pra_dipa && <Tag tone="amber">Pra-DIPA</Tag>}
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
          <ProvenanceLine provenance={pkg?.provenance} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              navigateTo('forum', null, {
                new: '1',
                entity_type: 'rup',
                entity_id: res.kode_rup,
                entity_label: title,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <MessageSquare className="h-3.5 w-3.5" /> Diskusikan
          </button>
          <a
            href={res.links.sirup}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700"
          >
            Lihat di SiRUP <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {/* Key figures */}
      <dl className="panel grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="p-5">
          <dt className="text-xs text-slate-500">Total Pagu (rencana)</dt>
          <dd
            className="mt-1 text-xl font-bold text-slate-900 tabular-nums"
            title={formatRupiah(totalPagu)}
          >
            {formatCompactRupiah(totalPagu)}
          </dd>
          <dd className="mt-0.5 text-xs text-slate-500">Bukan nilai kontrak atau realisasi</dd>
        </div>
        <div className="p-5">
          <dt className="text-xs text-slate-500">Metode Pemilihan</dt>
          <dd className="mt-1 text-base font-semibold text-slate-900">
            {d?.metode_pemilihan ?? pkg?.metode ?? '—'}
          </dd>
          <dd className="mt-0.5 text-xs text-slate-500">Volume: {d?.volume ?? '—'}</dd>
        </div>
        <div className="p-5">
          <dt className="text-xs text-slate-500">Tanggal Diumumkan</dt>
          <dd className="mt-1 text-base font-semibold text-slate-900">
            {d?.tanggal_umumkan ?? '—'}
          </dd>
          <dd className="mt-0.5 text-xs text-slate-500">
            {d?.fetched_at ? `Diambil ${formatDateWib(d.fetched_at, true)}` : ''}
          </dd>
        </div>
      </dl>

      {/* OCDS cross-link when available */}
      {(res.ocds.plan || res.ocds.tenders.length > 0) && (
        <section className="panel overflow-hidden">
          <div className="border-b border-slate-200 bg-blue-50/60 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-slate-900">
              Tautan ke data Tender (OCDS ICW)
            </h2>
            <p className="text-xs text-slate-600">
              Paket RUP ini terhubung melalui kode RUP resmi ke data tender historis.
            </p>
          </div>
          <div className="divide-y divide-slate-100">
            {res.ocds.tenders.map((t) => (
              <button
                key={t.ocid}
                type="button"
                onClick={() => navigateTo('tender', t.ocid)}
                className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-slate-50"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-blue-700 hover:underline">
                    {t.title ?? t.ocid}
                  </div>
                  <div className="font-mono text-xs text-slate-500">{t.ocid}</div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-sm font-semibold text-slate-900 tabular-nums">
                    {formatCompactRupiah(t.award_value)}
                  </div>
                  <div className="text-[11px] text-slate-500">Nilai penetapan pemenang</div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Detailed specs & schedules */}
      {d && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
          <section className="panel p-5 space-y-5 lg:col-span-7">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Uraian Pekerjaan</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
                {d.uraian ?? 'Tidak ada uraian.'}
              </p>
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Spesifikasi</h2>
              <pre className="mt-1.5 whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-700">
                {d.spesifikasi ?? 'Tidak ada spesifikasi.'}
              </pre>
            </div>
            {d.sumber_dana.length > 0 && (
              <div>
                <h2 className="text-sm font-semibold text-slate-900 mb-2">Rincian Sumber Dana</h2>
                <div className="overflow-x-auto border border-slate-200 rounded-md">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="px-3 py-2">Sumber & MAK</th>
                        <th className="px-3 py-2">TA</th>
                        <th className="px-3 py-2 text-right">Pagu</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {d.sumber_dana.map((sd, i) => (
                        <tr key={i}>
                          <td className="px-3 py-2">
                            <div className="font-medium text-slate-900">{sd.sumber_dana ?? '—'}</div>
                            {sd.mak && <div className="font-mono text-[11px] text-slate-500">{sd.mak}</div>}
                          </td>
                          <td className="px-3 py-2">{sd.tahun_anggaran ?? '—'}</td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">
                            {formatRupiah(sd.pagu)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>

          <aside className="panel p-5 space-y-5 lg:col-span-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Instansi & Satker</h2>
              <dl className="mt-2 space-y-2 text-xs">
                <div>
                  <dt className="text-slate-500">K/L/PD</dt>
                  <dd className="font-medium text-slate-900 text-sm">
                    {pkg?.institution.code ? (
                      <button
                        type="button"
                        onClick={() => navigateTo('instansi', pkg.institution.code)}
                        className="text-blue-700 hover:underline text-left"
                      >
                        {d.kldi_name ?? pkg.institution.name} ({pkg.institution.code})
                      </button>
                    ) : (
                      (d.kldi_name ?? '—')
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Satuan Kerja</dt>
                  <dd className="text-slate-800">{d.satker_name ?? pkg?.satker.name ?? '—'}</dd>
                </div>
              </dl>
            </div>

            <div>
              <h2 className="text-sm font-semibold text-slate-900">Lokasi</h2>
              {d.lokasi.length === 0 ? (
                <p className="mt-1 text-xs text-slate-500">—</p>
              ) : (
                <ul className="mt-2 space-y-2 text-xs text-slate-700">
                  {d.lokasi.map((loc, i) => (
                    <li key={i} className="rounded-md bg-slate-50 border border-slate-200 p-2.5">
                      <div className="font-medium text-slate-900">
                        {[loc.provinsi, loc.kabupaten_kota].filter(Boolean).join(', ') || '—'}
                      </div>
                      {loc.detail && <div className="mt-0.5 text-slate-600">{loc.detail}</div>}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h2 className="text-sm font-semibold text-slate-900">Jadwal Rencana</h2>
              <dl className="mt-2 divide-y divide-slate-100 text-xs">
                {[
                  ['Pemilihan', d.jadwal_pemilihan],
                  ['Pelaksanaan kontrak', d.jadwal_kontrak],
                  ['Pemanfaatan barang/jasa', d.pemanfaatan],
                ].map(([label, range]) => {
                  const r = range as { mulai: string | null; akhir: string | null } | null;
                  return (
                    <div key={String(label)} className="flex justify-between gap-2 py-2">
                      <dt className="text-slate-500">{String(label)}</dt>
                      <dd className="font-medium text-slate-900 text-right">
                        {r?.mulai || r?.akhir
                          ? `${r.mulai ?? '—'} s.d. ${r.akhir ?? '—'}`
                          : '—'}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </div>
          </aside>
        </div>
      )}

      <DataNotes notes={res.notes} />
    </div>
  );
}
