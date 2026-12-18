import { Fragment, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Info,
  MessageSquare,
  Search,
  ShoppingBag,
} from 'lucide-react';
import {
  getRealizationCoverage,
  getRealizationDetail,
  getRealizationList,
  invalidateApiCache,
} from '../services/apiClient';
import { useApiQuery, useDebouncedValue } from '../hooks/useApi';
import {
  formatCompactRupiah,
  formatDateWib,
  formatNumber,
  formatPercent,
  formatRupiah,
  sumberTransaksiTone,
} from '../services/formatters';
import { navigateTo } from '../services/router';
import type {
  RealizationCoverageRow,
  RealizationDetailResponse,
  RealizationLine,
} from '../types/api';
import {
  Button,
  DataNotes,
  EmptyState,
  ErrorPanel,
  PaginationBar,
  SkeletonRows,
  Tag,
} from '../components/ui';
import { MarketplaceCompare, isMarketplaceComparable } from '../components/MarketplaceCompare';
import { HarvestStatusPanel, useHarvestRequest } from '../components/InaprocHarvestStatus';

/** Sources whose package detail can be captured from data.inaproc.id (same list as the Data API). */
const EKATALOG_DETAIL_SOURCES = ['E-Katalog Versi 6.0'];
const TENDER_DETAIL_SOURCES = ['Tender', 'Tender Versi 5', 'Tender v5', 'SPSE ICB'];

/** Short, neutral source line used on every realisation view. */
export function InaprocAttribution({ downloadedAt }: { downloadedAt?: string | null }) {
  return (
    <p className="text-xs text-muted-foreground">
      Sumber: Data INAPROC (LKPP), tabel Realisasi
      {downloadedAt ? `, diambil ${formatDateWib(downloadedAt, true)}` : ''}. Hanya instansi dan
      tahun yang sudah dimuat; paket yang tidak muncul berarti belum dimuat, bukan tidak ada belanja.
    </p>
  );
}

export function RealisasiPage({
  kodePaket,
  params,
}: {
  kodePaket: string | null;
  params: URLSearchParams;
}) {
  if (kodePaket) return <PackageDetailView kodePaket={kodePaket} />;
  return (
    <RealizationListView
      initialInstitution={params.get('institution') ?? ''}
      initialYear={params.get('year') ?? ''}
      initialQuery={params.get('q') ?? ''}
      initialSupplier={params.get('supplier') ?? ''}
    />
  );
}

// ---------------------------------------------------------------------------
// Daftar realisasi + cakupan
// ---------------------------------------------------------------------------

interface CoverageScope {
  code: string;
  name: string;
  year: number;
  rows: number;
  total: number;
  downloadedAt: string | null;
  sumber: RealizationCoverageRow[];
}

function groupCoverage(rows: RealizationCoverageRow[]): CoverageScope[] {
  const map = new Map<string, CoverageScope>();
  for (const r of rows) {
    const code = r.institution.code ?? r.institution.name_in_source;
    const key = `${code}|${r.year}`;
    const scope = map.get(key) ?? {
      code,
      name: r.institution.name ?? r.institution.name_in_source,
      year: r.year,
      rows: 0,
      total: 0,
      downloadedAt: null,
      sumber: [],
    };
    scope.rows += r.rows;
    scope.total += r.total_nilai ?? 0;
    if (r.downloaded_at && (!scope.downloadedAt || r.downloaded_at > scope.downloadedAt)) {
      scope.downloadedAt = r.downloaded_at;
    }
    scope.sumber.push(r);
    map.set(key, scope);
  }
  return Array.from(map.values()).sort((a, b) => b.year - a.year || a.name.localeCompare(b.name));
}

function RealizationListView({
  initialInstitution,
  initialYear,
  initialQuery,
  initialSupplier,
}: {
  initialInstitution: string;
  initialYear: string;
  initialQuery: string;
  initialSupplier: string;
}) {
  const [institution, setInstitution] = useState(initialInstitution);
  const [year, setYear] = useState(initialYear);
  const [sumber, setSumber] = useState('');
  const [q, setQ] = useState(initialQuery);
  const [supplier, setSupplier] = useState(initialSupplier);
  const [order, setOrder] = useState<'nilai_desc' | 'nilai_asc'>('nilai_desc');
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(20);
  const debouncedQ = useDebouncedValue(q, 350);
  const debouncedSupplier = useDebouncedValue(supplier, 350);

  const coverageQuery = useApiQuery(() => getRealizationCoverage(), []);
  const listQuery = useApiQuery(
    () =>
      getRealizationList({
        institution,
        year,
        sumber_transaksi: sumber,
        q: debouncedQ,
        supplier: debouncedSupplier,
        order,
        limit,
        offset,
      }),
    [institution, year, sumber, debouncedQ, debouncedSupplier, order, limit, offset]
  );

  const scopes = useMemo(() => groupCoverage(coverageQuery.data?.data ?? []), [coverageQuery.data]);
  const institutionOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const s of scopes) if (!seen.has(s.code)) seen.set(s.code, s.name);
    return Array.from(seen.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [scopes]);
  const yearOptions = useMemo(
    () => Array.from(new Set(scopes.map((s) => s.year))).sort((a, b) => b - a),
    [scopes]
  );
  const sumberOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of coverageQuery.data?.data ?? []) set.add(r.sumber_transaksi);
    return Array.from(set).sort();
  }, [coverageQuery.data]);

  const resetPage = () => setOffset(0);
  const hasFilters = Boolean(institution || year || sumber || q || supplier);

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-3xl font-bold tracking-tight text-foreground">Realisasi per Paket</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Paket dan pesanan yang tercatat terealisasi di INAPROC: e-Katalog (e-purchasing), tender,
          non tender, pencatatan, dan swakelola. Nilai yang ditampilkan adalah{' '}
          <strong className="text-foreground">nilai tercatat</strong> paket atau baris pesanan,
          bukan harga satuan dan bukan nilai kontrak.
        </p>
      </div>

      {/* Cakupan data yang sudah dimuat */}
      <section className="panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Cakupan data yang sudah dimuat</h2>
            <p className="text-xs text-muted-foreground">
              Realisasi INAPROC dimuat per instansi per tahun. Instansi lain belum tersedia di PRISM.
            </p>
          </div>
          {coverageQuery.data && (
            <div className="flex flex-wrap gap-2">
              <Tag tone="blue">{formatNumber(coverageQuery.data.totals.institutions)} instansi</Tag>
              <Tag>{formatNumber(coverageQuery.data.totals.rows)} baris</Tag>
              <Tag tone="emerald" title={formatRupiah(coverageQuery.data.totals.total_nilai)}>
                {formatCompactRupiah(coverageQuery.data.totals.total_nilai)} tercatat
              </Tag>
            </div>
          )}
        </div>
        {coverageQuery.loading ? (
          <SkeletonRows rows={2} />
        ) : coverageQuery.error ? (
          <div className="p-5">
            <ErrorPanel error={coverageQuery.error} onRetry={coverageQuery.reload} />
          </div>
        ) : scopes.length === 0 ? (
          <EmptyState
            title="Belum ada data realisasi yang dimuat"
            description="Data realisasi per paket akan muncul setelah tim memuat data INAPROC untuk suatu instansi dan tahun."
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 p-4 md:grid-cols-2 xl:grid-cols-3">
            {scopes.map((s) => {
              const active = institution === s.code && year === String(s.year);
              return (
                <button
                  key={`${s.code}-${s.year}`}
                  type="button"
                  onClick={() => {
                    if (active) {
                      setInstitution('');
                      setYear('');
                    } else {
                      setInstitution(s.code);
                      setYear(String(s.year));
                    }
                    resetPage();
                  }}
                  aria-pressed={active}
                  className={`rounded-lg border px-4 py-3 text-left transition-colors ${
                    active
                      ? 'border-blue-400 bg-blue-50/70 ring-1 ring-blue-300'
                      : 'border-border bg-white hover:border-blue-300 hover:bg-blue-50/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-semibold text-foreground">{s.name}</span>
                    <Tag>{s.year}</Tag>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                    <span>
                      <strong className="text-foreground">{formatNumber(s.rows)}</strong> baris
                    </span>
                    <span title={formatRupiah(s.total)}>
                      <strong className="text-foreground">{formatCompactRupiah(s.total)}</strong>{' '}
                      tercatat
                    </span>
                    <span>{s.sumber.length} sumber transaksi</span>
                  </div>
                  {s.downloadedAt && (
                    <div className="mt-1 text-[11px] text-muted-foreground">
                      Diambil {formatDateWib(s.downloadedAt, true)}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Filter */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              resetPage();
            }}
            placeholder="Cari nama paket / barang (mis. beton)"
            aria-label="Cari nama paket atau barang"
            className="control-input w-full pl-9 pr-3"
          />
        </div>
        <input
          type="search"
          value={supplier}
          onChange={(e) => {
            setSupplier(e.target.value);
            resetPage();
          }}
          placeholder="Nama penyedia"
          aria-label="Filter nama penyedia"
          className="control-input w-44 px-3"
        />
        <select
          value={institution}
          onChange={(e) => {
            setInstitution(e.target.value);
            resetPage();
          }}
          aria-label="Filter instansi"
          className="control-input max-w-[16rem] px-3"
        >
          <option value="">Semua instansi dimuat</option>
          {institutionOptions.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
        <select
          value={year}
          onChange={(e) => {
            setYear(e.target.value);
            resetPage();
          }}
          aria-label="Filter tahun"
          className="control-input px-3"
        >
          <option value="">Semua tahun</option>
          {yearOptions.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <select
          value={sumber}
          onChange={(e) => {
            setSumber(e.target.value);
            resetPage();
          }}
          aria-label="Filter sumber transaksi"
          className="control-input px-3"
        >
          <option value="">Semua sumber transaksi</option>
          {sumberOptions.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select
          value={order}
          onChange={(e) => {
            setOrder(e.target.value as 'nilai_desc' | 'nilai_asc');
            resetPage();
          }}
          aria-label="Urutkan"
          className="control-input px-3"
        >
          <option value="nilai_desc">Nilai terbesar</option>
          <option value="nilai_asc">Nilai terkecil</option>
        </select>
        {hasFilters && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setInstitution('');
              setYear('');
              setSumber('');
              setQ('');
              setSupplier('');
              resetPage();
            }}
          >
            Hapus filter
          </Button>
        )}
      </div>

      {/* Tabel */}
      <div className="panel overflow-hidden">
        {listQuery.loading ? (
          <SkeletonRows rows={8} />
        ) : listQuery.error ? (
          <div className="p-5">
            <ErrorPanel error={listQuery.error} onRetry={listQuery.reload} />
          </div>
        ) : (listQuery.data?.data.length ?? 0) === 0 ? (
          <EmptyState
            title="Tidak ada paket yang cocok"
            description="Coba kata kunci lain atau hapus filter. Pencarian hanya mencakup instansi dan tahun yang sudah dimuat."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="px-4 py-3">Paket / barang</th>
                    <th className="px-4 py-3">Sumber transaksi</th>
                    <th className="px-4 py-3">Penyedia</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="whitespace-nowrap px-4 py-3 text-right">Nilai tercatat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {listQuery.data!.data.map((row) => (
                    <RealizationRow key={row.id} row={row} />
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
                resetPage();
              }}
            />
          </>
        )}
      </div>

      <DataNotes notes={listQuery.data?.notes ?? coverageQuery.data?.notes} />
      <InaprocAttribution />
    </div>
  );
}

function RealizationRow({ row }: { row: RealizationLine }) {
  return (
    <tr
      onClick={() => navigateTo('realisasi', row.kode_paket)}
      className="cursor-pointer align-top transition-colors hover:bg-blue-50/40"
    >
      <td className="px-4 py-3">
        <div className="font-medium text-slate-900 line-clamp-2">{row.nama}</div>
        <div className="mt-0.5 text-xs text-slate-500">
          {row.satker.name} · {row.institution.name_in_source} · {row.year}
        </div>
        {row.line.of > 1 && (
          <div className="mt-0.5 text-[11px] text-slate-500">
            Baris {row.line.no} dari {row.line.of} pada pesanan {row.kode_paket}
          </div>
        )}
      </td>
      <td className="px-4 py-3">
        <Tag tone={sumberTransaksiTone(row.sumber_transaksi)}>{row.sumber_transaksi}</Tag>
      </td>
      <td className="px-4 py-3 text-xs text-slate-700">{row.supplier_name ?? 'Tidak tercatat'}</td>
      <td className="px-4 py-3 text-xs text-slate-600">{row.status_paket ?? '-'}</td>
      <td
        className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-slate-900"
        title={formatRupiah(row.total_nilai)}
      >
        {formatCompactRupiah(row.total_nilai)}
      </td>
    </tr>
  );
}

// ---------------------------------------------------------------------------
// Detail paket / pesanan
// ---------------------------------------------------------------------------

function sumOf(lines: RealizationLine[], pick: (l: RealizationLine) => number | null): number | null {
  let total = 0;
  let any = false;
  for (const l of lines) {
    const v = pick(l);
    if (v !== null) {
      total += v;
      any = true;
    }
  }
  return any ? total : null;
}

function PackageDetailView({ kodePaket }: { kodePaket: string }) {
  const linesQuery = useApiQuery(
    () => getRealizationList({ kode_paket: kodePaket, limit: 100, order: 'nilai_desc' }),
    [kodePaket]
  );
  const detailQuery = useApiQuery(() => getRealizationDetail(kodePaket), [kodePaket]);

  // Detail not captured yet for a source that has one: fetch it from INAPROC right away.
  const sumberForDetail = linesQuery.data?.data[0]?.sumber_transaksi ?? null;
  const capturedDetail = detailQuery.data?.data ?? null;
  const detailMissing =
    !!sumberForDetail &&
    !!capturedDetail &&
    ((EKATALOG_DETAIL_SOURCES.includes(sumberForDetail) && !capturedDetail.ekatalog) ||
      (TENDER_DETAIL_SOURCES.includes(sumberForDetail) && !capturedDetail.tender));
  const detailHarvest = useHarvestRequest(detailMissing ? { kode_paket: kodePaket } : null, () => {
    invalidateApiCache(`/realization/${encodeURIComponent(kodePaket)}/detail`);
    detailQuery.reload();
  });

  const back = (
    <button
      type="button"
      onClick={() => navigateTo('realisasi')}
      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
    >
      <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke daftar realisasi
    </button>
  );

  if (linesQuery.loading) {
    return (
      <div className="space-y-4">
        {back}
        <div className="panel">
          <SkeletonRows rows={6} />
        </div>
      </div>
    );
  }
  if (linesQuery.error) {
    return (
      <div className="space-y-4">
        {back}
        <ErrorPanel error={linesQuery.error} onRetry={linesQuery.reload} />
      </div>
    );
  }

  const lines = [...(linesQuery.data?.data ?? [])].sort((a, b) => a.line.no - b.line.no);
  if (lines.length === 0) {
    return (
      <div className="space-y-4">
        {back}
        <div className="panel">
          <EmptyState
            title={`Paket ${kodePaket} tidak ditemukan`}
            description="Paket ini belum ada di data realisasi yang dimuat PRISM."
          />
        </div>
      </div>
    );
  }

  const first = lines[0]!;
  const multiLine = first.line.of > 1;
  const totalNilai = sumOf(lines, (l) => l.total_nilai);
  const totalPdn = sumOf(lines, (l) => l.nilai_pdn);
  const totalPagu = sumOf(lines, (l) => l.nilai_pagu);
  const pdnShare = totalNilai && totalPdn !== null ? (totalPdn / totalNilai) * 100 : null;
  const kodeRups = Array.from(new Set(lines.flatMap((l) => l.kode_rups)));
  const title = multiLine
    ? `Pesanan ${first.sumber_transaksi} · ${first.line.of} barang`
    : first.nama;
  const detail = detailQuery.data?.data ?? null;

  return (
    <div className="space-y-6">
      {back}

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Tag tone={sumberTransaksiTone(first.sumber_transaksi)}>{first.sumber_transaksi}</Tag>
            <Tag>{first.year}</Tag>
            <span className="font-mono text-xs text-muted-foreground">Kode paket {first.kode_paket}</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground md:text-3xl">{title}</h1>
          <p className="text-sm text-muted-foreground">
            {first.satker.name} · {first.institution.name_in_source}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {first.institution.code && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigateTo('instansi', first.institution.code)}
            >
              <Building2 className="h-3.5 w-3.5" /> Profil instansi
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              navigateTo('forum', null, {
                new: '1',
                entity_type: 'rup',
                entity_id: kodeRups[0] ?? first.kode_paket,
                entity_label: multiLine ? title : first.nama,
              })
            }
          >
            <MessageSquare className="h-3.5 w-3.5" /> Diskusikan
          </Button>
          {first.inaproc_url && (
            <a
              href={first.inaproc_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:opacity-90"
            >
              Lihat di INAPROC <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      </div>

      {/* Angka utama */}
      <section className="panel overflow-hidden">
        <dl className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="p-5">
            <dt className="text-xs text-slate-500">
              Nilai tercatat{multiLine ? ` (jumlah ${lines.length} baris)` : ''}
            </dt>
            <dd className="mt-1 text-xl font-bold text-blue-700 tabular-nums" title={formatRupiah(totalNilai)}>
              {formatRupiah(totalNilai)}
            </dd>
            <dd className="mt-1 text-xs text-slate-500">Bukan harga satuan dan bukan nilai kontrak</dd>
          </div>
          <div className="p-5">
            <dt className="text-xs text-slate-500">Nilai produk dalam negeri (PDN)</dt>
            <dd className="mt-1 text-xl font-bold text-emerald-700 tabular-nums" title={formatRupiah(totalPdn)}>
              {formatRupiah(totalPdn)}
            </dd>
            <dd className="mt-1 text-xs text-slate-600 tabular-nums">
              Porsi PDN: <strong>{formatPercent(pdnShare)}</strong>
            </dd>
          </div>
          <div className="p-5">
            <dt className="text-xs text-slate-500">Pagu tercatat di baris realisasi</dt>
            <dd className="mt-1 text-xl font-bold text-slate-900 tabular-nums" title={formatRupiah(totalPagu)}>
              {totalPagu ? formatRupiah(totalPagu) : '-'}
            </dd>
            <dd className="mt-1 text-xs text-slate-500">Rencana; sering 0 pada baris e-Katalog</dd>
          </div>
        </dl>
      </section>

      {/* Info paket */}
      <section className="panel overflow-hidden">
        <div className="border-b border-border bg-muted/40 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-foreground">Informasi paket</h2>
        </div>
        <dl className="grid grid-cols-1 gap-x-8 gap-y-3 p-5 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <InfoItem label="Penyedia" value={first.supplier_name ?? 'Tidak tercatat'} />
          <InfoItem label="Status paket" value={first.status_paket} />
          <InfoItem label="Tahapan" value={first.tahapan_pengadaan} />
          <InfoItem label="Metode pengadaan" value={first.metode_pengadaan} />
          <InfoItem label="Jenis pengadaan" value={first.jenis_pengadaan} />
          <InfoItem label="Sumber dana" value={first.sumber_dana} />
          <InfoItem label="Satuan kerja" value={first.satker.name} />
          <InfoItem label="Instansi (nama di sumber)" value={first.institution.name_in_source} />
          <div>
            <dt className="text-xs text-slate-500">Kode RUP terkait</dt>
            <dd className="mt-0.5 flex flex-wrap gap-1.5">
              {kodeRups.length === 0 ? (
                <span className="text-slate-500">-</span>
              ) : (
                kodeRups.map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => navigateTo('rup', k)}
                    className="font-mono text-xs font-medium text-blue-600 hover:underline"
                  >
                    {k}
                  </button>
                ))
              )}
            </dd>
          </div>
        </dl>
      </section>

      {/* Rincian barang: e-Katalog 6.0 (detail) atau baris e-Katalog 5.0 */}
      {detailHarvest.state.kind !== 'idle' &&
        detailHarvest.state.kind !== 'done' &&
        detailHarvest.state.kind !== 'unavailable' && (
          <section className="panel overflow-hidden">
            <div className="border-b border-border bg-muted/40 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-foreground">
                {sumberForDetail && TENDER_DETAIL_SOURCES.includes(sumberForDetail)
                  ? 'Detail tender'
                  : 'Rincian barang pesanan'}
              </h2>
            </div>
            <div className="p-5">
              <HarvestStatusPanel
                state={detailHarvest.state}
                onRetry={detailHarvest.retry}
                what="rincian paket ini"
              />
            </div>
          </section>
        )}

      <EkatalogItemsSection detail={detail} detailLoading={detailQuery.loading} />

      {multiLine && (
        <section className="panel overflow-hidden">
          <div className="border-b border-border bg-muted/40 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-foreground">
              Baris pesanan ({formatNumber(lines.length)} barang)
            </h2>
            <p className="text-xs text-muted-foreground">
              Ekspor INAPROC mencatat satu baris per barang dengan nilai baris, tanpa jumlah dan harga
              satuan.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-2.5 w-12">#</th>
                  <th className="px-4 py-2.5">Barang</th>
                  <th className="px-4 py-2.5 text-right">Nilai baris</th>
                  <th className="px-4 py-2.5 text-right">PDN</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2.5 text-xs text-slate-500 tabular-nums">{l.line.no}</td>
                    <td className="px-4 py-2.5 text-slate-900">{l.nama}</td>
                    <td className="px-4 py-2.5 text-right font-medium tabular-nums">
                      {formatRupiah(l.total_nilai)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-xs tabular-nums text-slate-600">
                      {formatRupiah(l.nilai_pdn)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <TenderDetailSection detail={detail} />

      <div className="space-y-2 text-xs text-muted-foreground">
        <p>
          Berkas: <span className="font-mono">{first.provenance.file_name}</span> · Batch #
          {first.provenance.ingestion_run_id}
        </p>
        <InaprocAttribution downloadedAt={first.provenance.downloaded_at} />
      </div>
      <DataNotes notes={[...(linesQuery.data?.notes ?? []), ...(detailQuery.data?.notes ?? [])]} />
    </div>
  );
}

function InfoItem({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-slate-900">{value && value.trim() ? value : '-'}</dd>
    </div>
  );
}

function EkatalogItemsSection({
  detail,
  detailLoading,
}: {
  detail: RealizationDetailResponse['data'] | null;
  detailLoading: boolean;
}) {
  const [compareKey, setCompareKey] = useState<string | null>(null);
  if (detailLoading) return null;
  const ek = detail?.ekatalog;
  if (!ek || !ek.has_detail || ek.items.length === 0) return null;
  const total = ek.items.reduce((s, it) => s + (it.subtotal ?? 0), 0);
  return (
    <section className="panel overflow-hidden">
      <div className="border-b border-border bg-muted/40 px-5 py-3.5">
        <h2 className="text-sm font-semibold text-foreground">
          Rincian barang pesanan ({formatNumber(ek.items.length)} produk)
        </h2>
        <p className="text-xs text-muted-foreground">
          Dari halaman detail pesanan e-Katalog 6.0. Harga di bawah adalah harga transaksi pesanan
          ini, bukan harga tayang katalog. Tekan “Bandingkan” untuk melihat harga eceran barang
          serupa di Shopee (indikatif).
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <th className="px-4 py-2.5">Produk</th>
              <th className="px-4 py-2.5">Kategori</th>
              <th className="px-4 py-2.5 text-right">Jumlah</th>
              <th className="px-4 py-2.5 text-right">Harga satuan</th>
              <th className="px-4 py-2.5 text-right">Subtotal</th>
              <th className="px-4 py-2.5 text-right">
                <span className="sr-only">Pembanding marketplace</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {ek.items.map((it) => {
              const rowKey = `${it.line_no}-${it.kode_produk ?? ''}`;
              const comparable =
                isMarketplaceComparable(it.nama_kategori, it.harga_satuan) && !!it.nama_produk;
              const open = compareKey === rowKey;
              return (
                <Fragment key={rowKey}>
                  <tr>
                    <td className="px-4 py-2.5 text-slate-900">
                      {it.nama_produk ?? '-'}
                      {it.is_inovasi && (
                        <span className="ml-2">
                          <Tag tone="emerald">Produk inovasi</Tag>
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">{it.nama_kategori ?? '-'}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{formatNumber(it.kuantitas)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {formatRupiah(it.harga_satuan)}
                      {it.harga_asli !== null &&
                        it.harga_satuan !== null &&
                        it.harga_asli !== it.harga_satuan && (
                          <div
                            className="text-[11px] text-slate-500"
                            title="Harga sebelum negosiasi/penyesuaian pada pesanan"
                          >
                            semula {formatRupiah(it.harga_asli)}
                          </div>
                        )}
                    </td>
                    <td className="px-4 py-2.5 text-right font-medium tabular-nums">
                      {formatRupiah(it.subtotal)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {comparable ? (
                        <Button
                          size="sm"
                          variant={open ? 'secondary' : 'outline'}
                          aria-expanded={open}
                          onClick={() => setCompareKey(open ? null : rowKey)}
                        >
                          <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                          Bandingkan
                          {open ? (
                            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </Button>
                      ) : (
                        <span
                          className="text-[11px] text-slate-400"
                          title="Jasa atau barang tanpa harga satuan tidak dibandingkan dengan harga eceran."
                        >
                          Tidak dibandingkan
                        </span>
                      )}
                    </td>
                  </tr>
                  {open && comparable && (
                    <tr>
                      <td colSpan={6} className="bg-slate-50/60 px-4 py-4">
                        <MarketplaceCompare productName={it.nama_produk!} unitPrice={it.harga_satuan!} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-slate-200 bg-slate-50 text-sm">
              <td className="px-4 py-2.5 font-semibold" colSpan={4}>
                Jumlah subtotal
              </td>
              <td className="px-4 py-2.5 text-right font-bold tabular-nums">{formatRupiah(total)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="border-t border-border px-5 py-2.5 text-[11px] text-muted-foreground">
        Diambil {formatDateWib(ek.provenance.fetched_at, true)} · Batch #{ek.provenance.ingestion_run_id}
      </div>
    </section>
  );
}

const TENDER_FIELDS: Array<[key: string, label: string, kind?: 'rupiah']> = [
  ['nama_tender', 'Nama tender'],
  ['kode_tender', 'Kode tender'],
  ['kategori', 'Kategori'],
  ['metode_tender', 'Metode'],
  ['metode_evaluasi', 'Metode evaluasi'],
  ['nilai_pagu', 'Pagu', 'rupiah'],
  ['nilai_hps', 'HPS', 'rupiah'],
  ['tanggal_tender', 'Periode tender'],
  ['cara_pembayaran', 'Cara pembayaran'],
  ['kualifikasi_usaha', 'Kualifikasi usaha'],
  ['lokasi_pekerjaan', 'Lokasi pekerjaan'],
  ['sumber_dana', 'Sumber dana'],
];

function TenderDetailSection({ detail }: { detail: RealizationDetailResponse['data'] | null }) {
  const t = detail?.tender;
  if (!t || !t.has_detail || !t.detail) return null;
  const d = t.detail;
  const fields = TENDER_FIELDS.filter(([key]) => d[key] !== undefined && d[key] !== null && d[key] !== '');
  const jadwal = (t.jadwal ?? []) as Array<{ tahapan?: string; mulai?: string; akhir?: string }>;
  return (
    <section className="panel overflow-hidden">
      <div className="border-b border-border bg-muted/40 px-5 py-3.5">
        <h2 className="text-sm font-semibold text-foreground">Detail tender</h2>
        <p className="text-xs text-muted-foreground">
          Pagu adalah rencana, HPS adalah perkiraan harga; keduanya berbeda dari nilai tercatat
          realisasi.
        </p>
      </div>
      <dl className="grid grid-cols-1 gap-x-8 gap-y-3 p-5 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {fields.map(([key, label, kind]) => (
          <InfoItem
            key={key}
            label={label}
            value={kind === 'rupiah' ? formatRupiah(Number(d[key])) : String(d[key])}
          />
        ))}
      </dl>
      {jadwal.length > 0 && (
        <div className="border-t border-border">
          <div className="px-5 pt-4 text-xs font-semibold text-slate-700">
            Jadwal ({formatNumber(jadwal.length)} tahap)
          </div>
          <ol className="divide-y divide-slate-100 px-5 pb-3">
            {jadwal.map((j, i) => (
              <li key={i} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm">
                <span className="text-slate-900">
                  <span className="mr-2 text-xs tabular-nums text-slate-400">{i + 1}.</span>
                  {j.tahapan ?? '-'}
                </span>
                <span className="text-xs tabular-nums text-slate-500">
                  {j.mulai ?? '?'} s/d {j.akhir ?? '?'}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
      <div className="flex items-center gap-1.5 border-t border-border px-5 py-2.5 text-[11px] text-muted-foreground">
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
        Diambil {formatDateWib(t.provenance.fetched_at, true)} · Batch #{t.provenance.ingestion_run_id}
      </div>
    </section>
  );
}
