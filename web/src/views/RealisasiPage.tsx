import { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  MessageSquare,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  getInstitutionDetail,
  getInstitutions,
  getRealizationDetail,
  getRealizationList,
  getRealizationLiveFacets,
  getRealizationLiveList,
  getRealizationLiveSummary,
  invalidateApiCache,
  type LiveRealizationSortBy,
} from '../services/apiClient';
import { useApiQuery, useDebouncedValue } from '../hooks/useApi';
import {
  formatCompactRupiah,
  formatDateWib,
  formatInstitutionKind,
  formatNumber,
  formatPercent,
  formatRupiah,
  sumberTransaksiTone,
} from '../services/formatters';
import { navigateTo } from '../services/router';
import type {
  LiveRealizationLine,
  RealizationDetailResponse,
  RealizationLine,
} from '../types/api';
import {
  AboutData,
  Button,
  EmptyState,
  ErrorPanel,
  Input,
  PageHeader,
  PageSkeleton,
  Section,
  SkeletonRows,
  Stat,
  StatGrid,
  Tag,
} from '../components/ui';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../components/ui/collapsible';
import { MarketplaceCompare, isMarketplaceComparable } from '../components/MarketplaceCompare';
import { HarvestStatusPanel, useHarvestRequest } from '../components/InaprocHarvestStatus';
import { MultiSelectFilter, type MultiSelectOption } from '../components/MultiSelectFilter';

/** Sources whose package detail can be captured from data.inaproc.id (same list as the Data API). */
const EKATALOG_DETAIL_SOURCES = ['E-Katalog Versi 6.0'];
const TENDER_DETAIL_SOURCES = ['Tender', 'Tender Versi 5', 'Tender v5', 'SPSE ICB'];
const ALL = 'all';

function currentJakartaYear(): number {
  try {
    const y = Number(
      new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jakarta', year: 'numeric' }).format(new Date())
    );
    if (Number.isInteger(y) && y >= 2022) return y;
  } catch {
    // fall through
  }
  return new Date().getFullYear();
}

function splitParam(raw: string | null): string[] {
  if (!raw) return [];
  return [...new Set(raw.split(',').map((s) => s.trim()).filter(Boolean))];
}

export function RealisasiPage({ kodePaket, params }: { kodePaket: string | null; params: URLSearchParams }) {
  if (kodePaket) {
    const yearParam = params.get('year') ?? params.get('tahun') ?? '';
    const sumberParam = params.get('sumber') ?? params.get('sumber_transaksi') ?? '';
    return <PackageDetailView kodePaket={kodePaket} hintYear={yearParam} hintSumber={sumberParam} />;
  }
  return <RealizationListView initialParams={params} />;
}

/* ------------------------------------------------------------------------------------------ */
/* List (on the fly from INAPROC, default current year)                                       */
/* ------------------------------------------------------------------------------------------ */

const DEFAULT_JENIS_OPTIONS: MultiSelectOption[] = [
  { value: '1', label: 'KEMENTERIAN' },
  { value: '2', label: 'LEMBAGA' },
  { value: '3', label: 'PROVINSI' },
  { value: '4', label: 'KABUPATEN' },
  { value: '5', label: 'KOTA' },
];

function RealizationListView({ initialParams }: { initialParams: URLSearchParams }) {
  const defaultYear = useMemo(() => currentJakartaYear(), []);
  const initYearRaw = initialParams.get('year') ?? initialParams.get('tahun') ?? '';
  const initYear = /^\d{4}$/.test(initYearRaw) ? initYearRaw : String(defaultYear);

  const [year, setYear] = useState(initYear);
  const [jenisInstansi, setJenisInstansi] = useState<string[]>(() =>
    splitParam(initialParams.get('jenis_instansi') ?? initialParams.get('jenis'))
  );
  const [instansi, setInstansi] = useState<string[]>(() =>
    splitParam(initialParams.get('institution') ?? initialParams.get('instansi'))
  );
  const [satker, setSatker] = useState<string[]>(() => splitParam(initialParams.get('satker')));
  const [sumberTransaksi, setSumberTransaksi] = useState<string[]>(() =>
    splitParam(initialParams.get('sumber_transaksi') ?? initialParams.get('sumber'))
  );
  const [sumberDana, setSumberDana] = useState<string[]>(() => splitParam(initialParams.get('sumber_dana')));
  const [metodePengadaan, setMetodePengadaan] = useState<string[]>(() =>
    splitParam(initialParams.get('metode_pengadaan'))
  );
  const [statusPaket, setStatusPaket] = useState<string[]>(() =>
    splitParam(initialParams.get('status_paket') ?? initialParams.get('status'))
  );
  const [tahunJamak, setTahunJamak] = useState<string>(
    () => initialParams.get('is_tahun_jamak') ?? initialParams.get('tahun_jamak') ?? ALL
  );

  // Pencarian paket
  const [searchPenyedia, setSearchPenyedia] = useState(
    () => initialParams.get('search_penyedia') ?? initialParams.get('supplier') ?? ''
  );
  const [searchPaket, setSearchPaket] = useState(
    () => initialParams.get('search_paket') ?? initialParams.get('q') ?? ''
  );
  const [searchKode, setSearchKode] = useState(
    () => initialParams.get('search_kode') ?? initialParams.get('kode_paket') ?? ''
  );
  const [searchKodeRup, setSearchKodeRup] = useState(
    () => initialParams.get('search_kode_rup') ?? initialParams.get('kode_rup') ?? ''
  );

  const [moreFiltersOpen, setMoreFiltersOpen] = useState(() =>
    Boolean(
      initialParams.get('jenis_instansi') ||
        initialParams.get('jenis') ||
        initialParams.get('satker') ||
        initialParams.get('sumber_dana') ||
        initialParams.get('metode_pengadaan') ||
        initialParams.get('status_paket') ||
        initialParams.get('status') ||
        initialParams.get('is_tahun_jamak') ||
        initialParams.get('search_kode') ||
        initialParams.get('search_kode_rup') ||
        initialParams.get('kode_rup')
    )
  );

  // Sort & cursor pagination
  const [sortBy, setSortBy] = useState<LiveRealizationSortBy>('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [limit, setLimit] = useState<number>(20);
  const [cursorStack, setCursorStack] = useState<Array<string | null>>([null]);

  // Remote search for Instansi when Jenis Instansi is not selected yet (so users can still pick any K/L/PD)
  const [instSearch, setInstSearch] = useState('');
  const debouncedInstSearch = useDebouncedValue(instSearch, 250);
  const [remoteInstOptions, setRemoteInstOptions] = useState<MultiSelectOption[]>([]);
  const [remoteInstLoading, setRemoteInstLoading] = useState(false);
  const [knownInstLabels, setKnownInstLabels] = useState<Map<string, string>>(() => new Map());

  const debouncedPenyedia = useDebouncedValue(searchPenyedia, 400);
  const debouncedPaket = useDebouncedValue(searchPaket, 400);
  const debouncedKode = useDebouncedValue(searchKode, 400);
  const debouncedKodeRup = useDebouncedValue(searchKodeRup, 400);

  const resetPaging = () => setCursorStack([null]);

  const jenisCsv = jenisInstansi.join(',');
  const instCsv = instansi.join(',');
  const satkerCsv = satker.join(',');
  const sumberCsv = sumberTransaksi.join(',');
  const danaCsv = sumberDana.join(',');
  const metodeCsv = metodePengadaan.join(',');
  const statusCsv = statusPaket.join(',');
  const jamakVal = tahunJamak === ALL ? '' : tahunJamak;

  const page = cursorStack.length;
  const cursor = cursorStack[cursorStack.length - 1] ?? null;

  // Resolve display labels for any pre-selected institution codes (e.g. from /instansi/D142 -> "Semua paket")
  useEffect(() => {
    const missing = instansi.filter((code) => !knownInstLabels.has(code));
    if (missing.length === 0) return;
    let cancelled = false;
    void Promise.all(
      missing.map(async (code) => {
        try {
          const detail = await getInstitutionDetail(code);
          return [code, detail.name] as const;
        } catch {
          return null;
        }
      })
    ).then((pairs) => {
      if (cancelled) return;
      const updates = pairs.filter((p): p is readonly [string, string] => p !== null);
      if (updates.length === 0) return;
      setKnownInstLabels((prev) => {
        const next = new Map(prev);
        for (const [k, v] of updates) next.set(k, v);
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [instansi, knownInstLabels]);

  // Remote institution search when Jenis Instansi is empty
  useEffect(() => {
    if (jenisInstansi.length > 0) return;
    const term = debouncedInstSearch.trim();
    if (!term) {
      setRemoteInstOptions([]);
      setRemoteInstLoading(false);
      return;
    }
    let cancelled = false;
    setRemoteInstLoading(true);
    getInstitutions({ q: term, limit: 25 })
      .then((res) => {
        if (cancelled) return;
        const opts = res.data.map((i) => ({
          value: i.code,
          label: i.name,
          hint: `${i.code} · ${formatInstitutionKind(i.kind)}`,
        }));
        setRemoteInstOptions(opts);
        setKnownInstLabels((prev) => {
          const next = new Map(prev);
          for (const i of res.data) next.set(i.code, i.name);
          return next;
        });
      })
      .catch(() => {
        if (!cancelled) setRemoteInstOptions([]);
      })
      .finally(() => {
        if (!cancelled) setRemoteInstLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedInstSearch, jenisInstansi.length]);

  const facetsQuery = useApiQuery(
    () =>
      getRealizationLiveFacets({
        year,
        jenis_instansi: jenisCsv,
        institution: instCsv,
        sumber_transaksi: sumberCsv,
      }),
    [year, jenisCsv, instCsv, sumberCsv]
  );

  const filterParams = useMemo(
    () => ({
      year,
      jenis_instansi: jenisCsv,
      institution: instCsv,
      satker: satkerCsv,
      sumber_transaksi: sumberCsv,
      sumber_dana: danaCsv,
      metode_pengadaan: metodeCsv,
      status_paket: statusCsv,
      is_tahun_jamak: jamakVal,
      search_penyedia: debouncedPenyedia,
      search_paket: debouncedPaket,
      search_kode: debouncedKode,
      search_kode_rup: debouncedKodeRup,
    }),
    [
      year,
      jenisCsv,
      instCsv,
      satkerCsv,
      sumberCsv,
      danaCsv,
      metodeCsv,
      statusCsv,
      jamakVal,
      debouncedPenyedia,
      debouncedPaket,
      debouncedKode,
      debouncedKodeRup,
    ]
  );

  const summaryQuery = useApiQuery(
    () => getRealizationLiveSummary(filterParams),
    [filterParams]
  );

  const listQuery = useApiQuery(
    () =>
      getRealizationLiveList({
        ...filterParams,
        sort_by: sortBy,
        sort_dir: sortDir,
        limit,
        page,
        cursor,
      }),
    [filterParams, sortBy, sortDir, limit, page, cursor]
  );

  const facets = facetsQuery.data?.data;
  const yearOptions = useMemo(() => {
    const base = facets?.tahun ?? [defaultYear + 1, defaultYear, defaultYear - 1, defaultYear - 2, defaultYear - 3, 2022];
    const numYear = Number(year);
    const set = new Set<number>(base);
    if (Number.isInteger(numYear)) set.add(numYear);
    return [...set].sort((a, b) => b - a);
  }, [facets?.tahun, defaultYear, year]);

  const jenisOptions: MultiSelectOption[] = useMemo(
    () => facets?.jenis_instansi.map((j) => ({ value: j.value, label: j.label })) ?? DEFAULT_JENIS_OPTIONS,
    [facets?.jenis_instansi]
  );

  const instansiOptions: MultiSelectOption[] = useMemo(() => {
    if (jenisInstansi.length > 0) {
      return (facets?.instansi ?? []).map((o) => ({ value: o.value, label: o.label, hint: o.value }));
    }
    return remoteInstOptions;
  }, [jenisInstansi.length, facets?.instansi, remoteInstOptions]);

  const instansiLabelMap = useMemo(() => {
    const map = new Map(knownInstLabels);
    for (const o of facets?.instansi ?? []) map.set(o.value, o.label);
    return map;
  }, [knownInstLabels, facets?.instansi]);

  const extraFilterCount =
    jenisInstansi.length +
    satker.length +
    sumberDana.length +
    metodePengadaan.length +
    statusPaket.length +
    (tahunJamak !== ALL ? 1 : 0) +
    (searchPenyedia.trim() ? 1 : 0) +
    (searchKode.trim() ? 1 : 0) +
    (searchKodeRup.trim() ? 1 : 0);

  const hasFilters =
    year !== String(defaultYear) ||
    instansi.length > 0 ||
    sumberTransaksi.length > 0 ||
    !!searchPaket.trim() ||
    extraFilterCount > 0;

  const resetAllFilters = () => {
    setYear(String(defaultYear));
    setJenisInstansi([]);
    setInstansi([]);
    setSatker([]);
    setSumberTransaksi([]);
    setSumberDana([]);
    setMetodePengadaan([]);
    setStatusPaket([]);
    setTahunJamak(ALL);
    setSearchPenyedia('');
    setSearchPaket('');
    setSearchKode('');
    setSearchKodeRup('');
    setInstSearch('');
    setSortBy('');
    setSortDir('desc');
    resetPaging();
  };

  const sortSelectValue = sortBy ? `${sortBy}:${sortDir}` : 'default';
  const handleSortSelect = (value: string) => {
    resetPaging();
    if (value === 'default') {
      setSortBy('');
      setSortDir('desc');
      return;
    }
    const [col, dir] = value.split(':') as [LiveRealizationSortBy, 'asc' | 'desc'];
    setSortBy(col);
    setSortDir(dir ?? 'desc');
  };

  const rows = listQuery.data?.data ?? [];
  const meta = listQuery.data?.meta;
  const summary = summaryQuery.data?.data;
  const totalRows = meta?.total ?? summary?.jumlah_paket ?? 0;
  const startRow = totalRows === 0 ? 0 : (page - 1) * limit + 1;
  const endRow = totalRows === 0 ? 0 : Math.min(startRow + rows.length - 1, totalRows);

  return (
    <div>
      <PageHeader title="Realisasi" description="Belanja barang dan jasa pemerintah dari INAPROC." />

      <StatGrid className="mb-6 sm:grid-cols-2">
        <Stat label="Jumlah paket" value={formatNumber(summary?.jumlah_paket ?? meta?.total)} loading={summaryQuery.loading && !summary} />
        <Stat
          label="Total nilai"
          value={formatCompactRupiah(summary?.total_nilai ?? null)}
          tone="primary"
          loading={summaryQuery.loading && !summary}
          hint={
            summary?.total_nilai !== null && summary?.total_nilai !== undefined
              ? formatRupiah(summary.total_nilai)
              : undefined
          }
          info="Nilai paket atau pesanan yang tercatat di INAPROC. Bukan harga satuan dan bukan nilai kontrak."
        />
      </StatGrid>

      {/* Baris filter utama */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative max-w-xs min-w-[200px] flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={searchPaket}
            onChange={(e) => {
              setSearchPaket(e.target.value);
              resetPaging();
            }}
            placeholder="Cari paket atau barang"
            aria-label="Cari paket atau barang"
            className="bg-background pl-9"
          />
        </div>

        <Select
          value={year}
          onValueChange={(v) => {
            setYear(v);
            resetPaging();
          }}
        >
          <SelectTrigger className="w-24 bg-background" aria-label="Tahun anggaran">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {yearOptions.map((y) => (
              <SelectItem key={y} value={String(y)}>
                {y}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <MultiSelectFilter
          hideLabel
          className="w-52"
          label="Instansi"
          placeholder="Semua instansi"
          options={instansiOptions}
          selected={instansi}
          loading={jenisInstansi.length > 0 ? facetsQuery.loading : remoteInstLoading}
          searchable
          searchQuery={jenisInstansi.length === 0 ? instSearch : undefined}
          onSearchQueryChange={jenisInstansi.length === 0 ? setInstSearch : undefined}
          searchPlaceholder="Cari instansi…"
          emptyText={jenisInstansi.length > 0 ? 'Tidak ditemukan.' : 'Ketik nama instansi untuk mencari.'}
          labelMap={instansiLabelMap}
          onChange={(next) => {
            setInstansi(next);
            setSatker([]);
            resetPaging();
          }}
        />

        <MultiSelectFilter
          hideLabel
          className="w-48"
          label="Sumber transaksi"
          placeholder="Semua sumber"
          options={facets?.sumber_transaksi ?? []}
          selected={sumberTransaksi}
          loading={facetsQuery.loading && !facets}
          searchPlaceholder="Cari sumber…"
          onChange={(next) => {
            setSumberTransaksi(next);
            setStatusPaket([]);
            resetPaging();
          }}
        />

        <Button
          variant="outline"
          className="bg-background"
          onClick={() => setMoreFiltersOpen((v) => !v)}
          aria-expanded={moreFiltersOpen}
        >
          <SlidersHorizontal />
          Filter lain
          {extraFilterCount > 0 && (
            <span className="rounded-full bg-primary px-1.5 text-[11px] text-primary-foreground tabular-nums">
              {extraFilterCount}
            </span>
          )}
        </Button>

        <Select value={sortSelectValue} onValueChange={handleSortSelect}>
          <SelectTrigger className="w-40 bg-background" aria-label="Urutan">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="default">Urutan bawaan</SelectItem>
            <SelectItem value="total_nilai:desc">Nilai terbesar</SelectItem>
            <SelectItem value="total_nilai:asc">Nilai terkecil</SelectItem>
            <SelectItem value="nilai_pagu:desc">Pagu terbesar</SelectItem>
            <SelectItem value="nilai_pdn:desc">PDN terbesar</SelectItem>
            <SelectItem value="nilai_umk:desc">UMK terbesar</SelectItem>
            <SelectItem value="nama_paket:asc">Nama A–Z</SelectItem>
          </SelectContent>
        </Select>

        {searchPenyedia && !moreFiltersOpen && (
          <Tag tone="blue" className="h-8 px-2.5">
            Penyedia: {searchPenyedia}
            <button
              type="button"
              onClick={() => {
                setSearchPenyedia('');
                resetPaging();
              }}
              aria-label="Hapus filter penyedia"
            >
              <X className="size-3.5" />
            </button>
          </Tag>
        )}

        {hasFilters && (
          <Button variant="ghost" size="sm" onClick={resetAllFilters}>
            Hapus filter
          </Button>
        )}
      </div>

      {/* Panel filter lanjutan (buka jika dibutuhkan) */}
      {moreFiltersOpen && (
        <div className="mb-4 rounded-xl border bg-card p-4 shadow-xs">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <MultiSelectFilter
              label="Jenis instansi"
              placeholder="Semua jenis"
              options={jenisOptions}
              selected={jenisInstansi}
              searchable={false}
              onChange={(next) => {
                setJenisInstansi(next);
                setSatker([]);
                resetPaging();
              }}
            />
            <MultiSelectFilter
              label="Satuan kerja"
              placeholder={instansi.length === 0 ? 'Pilih instansi dahulu' : 'Semua satuan kerja'}
              options={facets?.satker ?? []}
              selected={satker}
              disabled={instansi.length === 0}
              loading={instansi.length > 0 && facetsQuery.loading}
              searchPlaceholder="Cari satuan kerja…"
              onChange={(next) => {
                setSatker(next);
                resetPaging();
              }}
            />
            <MultiSelectFilter
              label="Sumber dana"
              placeholder="Semua sumber dana"
              options={facets?.sumber_dana ?? []}
              selected={sumberDana}
              loading={facetsQuery.loading && !facets}
              onChange={(next) => {
                setSumberDana(next);
                resetPaging();
              }}
            />
            <MultiSelectFilter
              label="Metode pengadaan"
              placeholder="Semua metode"
              options={facets?.metode_pengadaan ?? []}
              selected={metodePengadaan}
              loading={facetsQuery.loading && !facets}
              onChange={(next) => {
                setMetodePengadaan(next);
                resetPaging();
              }}
            />
            <MultiSelectFilter
              label="Status paket"
              placeholder={sumberTransaksi.length === 0 ? 'Pilih sumber dahulu' : 'Semua status'}
              options={facets?.status_paket ?? []}
              selected={statusPaket}
              disabled={sumberTransaksi.length === 0}
              loading={sumberTransaksi.length > 0 && facetsQuery.loading}
              onChange={(next) => {
                setStatusPaket(next);
                resetPaging();
              }}
            />
            <div className="min-w-0 space-y-1.5">
              <span className="block text-xs font-medium text-muted-foreground">Tahun jamak</span>
              <Select
                value={tahunJamak}
                onValueChange={(v) => {
                  setTahunJamak(v);
                  resetPaging();
                }}
              >
                <SelectTrigger className="w-full bg-background" aria-label="Tahun jamak">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Semua</SelectItem>
                  <SelectItem value="Ya">Ya</SelectItem>
                  <SelectItem value="No">Tidak</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <SearchField
              label="Penyedia"
              value={searchPenyedia}
              onChange={(v) => {
                setSearchPenyedia(v);
                resetPaging();
              }}
              placeholder="Nama penyedia"
            />
            <SearchField
              label="Kode paket"
              value={searchKode}
              onChange={(v) => {
                setSearchKode(v);
                resetPaging();
              }}
              placeholder="Kode paket"
            />
            <SearchField
              label="Kode RUP"
              value={searchKodeRup}
              onChange={(v) => {
                setSearchKodeRup(v);
                resetPaging();
              }}
              placeholder="Kode RUP"
            />
          </div>
        </div>
      )}

      {/* Tabel */}
      <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
        {listQuery.loading ? (
          <SkeletonRows rows={8} />
        ) : listQuery.error ? (
          <div className="p-5">
            <ErrorPanel error={listQuery.error} onRetry={listQuery.reload} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            title="Tidak ada paket yang cocok"
            description="Coba kata kunci lain atau ubah filter."
            action={
              hasFilters ? (
                <Button variant="outline" size="sm" onClick={resetAllFilters}>
                  Hapus filter
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Paket / barang</TableHead>
                  <TableHead className="hidden sm:table-cell">Sumber</TableHead>
                  <TableHead className="hidden text-right lg:table-cell">Pagu</TableHead>
                  <TableHead className="pr-5 text-right">Nilai tercatat</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <LiveRealizationRowItem key={row.id} row={row} />
                ))}
              </TableBody>
            </Table>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3 text-xs text-muted-foreground">
              <div className="tabular-nums">
                {formatNumber(startRow)}–{formatNumber(endRow)} dari {formatNumber(totalRows)}
              </div>
              <div className="flex items-center gap-2">
                <Select
                  value={String(limit)}
                  onValueChange={(v) => {
                    setLimit(Number(v));
                    resetPaging();
                  }}
                >
                  <SelectTrigger size="sm" className="w-24 bg-background text-xs" aria-label="Baris per halaman">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="20">20 / hal</SelectItem>
                    <SelectItem value="50">50 / hal</SelectItem>
                    <SelectItem value="100">100 / hal</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setCursorStack((s) => (s.length > 1 ? s.slice(0, -1) : s))}
                >
                  <ChevronLeft />
                  Sebelumnya
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!meta?.has_more || !meta?.next_cursor}
                  onClick={() => {
                    if (meta?.has_more && meta.next_cursor) {
                      setCursorStack((s) => [...s, meta.next_cursor]);
                    }
                  }}
                >
                  Berikutnya
                  <ChevronRight />
                </Button>
              </div>
            </div>
          </>
        )}
      </div>

      <AboutData className="mt-4" notes={listQuery.data?.notes ?? summaryQuery.data?.notes}>
        <p>
          Sumber: data.inaproc.id. Nilai tercatat bukan harga satuan dan bukan nilai kontrak; nilai pagu adalah rencana
          anggaran dan sering 0 pada baris katalog.
        </p>
      </AboutData>
    </div>
  );
}

function SearchField({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <span className="block text-xs font-medium text-muted-foreground">{label}</span>
      <div className="relative">
        <Input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-label={label}
          className="h-9 bg-background pr-7 text-sm"
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label={`Hapus ${label}`}
            className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

function LiveRealizationRowItem({ row }: { row: LiveRealizationLine }) {
  return (
    <TableRow
      className="cursor-pointer"
      onClick={() =>
        navigateTo('realisasi', row.kode_paket, {
          year: row.year,
          sumber: row.sumber_transaksi,
        })
      }
    >
      <TableCell className="max-w-0 pl-5 whitespace-normal">
        <div className="line-clamp-1 font-medium">{row.nama}</div>
        <div className="line-clamp-1 text-xs text-muted-foreground">
          {row.supplier_name ?? 'Penyedia tidak tercatat'} · {row.institution.name_in_source}
        </div>
      </TableCell>
      <TableCell className="hidden w-48 whitespace-normal sm:table-cell">
        <Tag tone={sumberTransaksiTone(row.sumber_transaksi)}>{row.sumber_transaksi}</Tag>
      </TableCell>
      <TableCell
        className="hidden w-32 text-right text-xs text-muted-foreground tabular-nums lg:table-cell"
        title={formatRupiah(row.nilai_pagu)}
      >
        {row.nilai_pagu && row.nilai_pagu > 0 ? formatCompactRupiah(row.nilai_pagu) : '-'}
      </TableCell>
      <TableCell
        className="w-28 pr-5 text-right font-medium tabular-nums sm:w-36"
        title={formatRupiah(row.total_nilai)}
      >
        {formatCompactRupiah(row.total_nilai)}
      </TableCell>
    </TableRow>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Package detail (works for both stored DB rows and on-the-fly INAPROC packages)             */
/* ------------------------------------------------------------------------------------------ */

type AnyRealizationLine = (RealizationLine | LiveRealizationLine) & {
  provenance?: RealizationLine['provenance'];
};

function sumOf(lines: AnyRealizationLine[], pick: (l: AnyRealizationLine) => number | null): number | null {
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

async function fetchPackageLinesWithLiveFallback(
  kodePaket: string,
  hintYear: string
): Promise<{
  lines: AnyRealizationLine[];
  mode: 'stored' | 'live';
  fetchedAt: string | null;
  notes: string[];
}> {
  // 1. Check local DB first (instant & includes multi-line stored orders).
  const stored = await getRealizationList({ kode_paket: kodePaket, limit: 100, order: 'nilai_desc' });
  if (stored.data.length > 0) {
    return {
      lines: stored.data,
      mode: 'stored',
      fetchedAt: stored.data[0]?.provenance.downloaded_at ?? null,
      notes: stored.notes,
    };
  }

  // 2. Fallback: fetch on the fly from INAPROC by kode_paket.
  const curYear = currentJakartaYear();
  const yearsToTry = /^\d{4}$/.test(hintYear)
    ? [Number(hintYear)]
    : [curYear, curYear - 1, curYear - 2];

  let lastNotes: string[] = [];
  for (const y of yearsToTry) {
    const live = await getRealizationLiveList({ year: y, search_kode: kodePaket, limit: 100 });
    lastNotes = live.notes;
    const exact = live.data.filter((r) => r.kode_paket === kodePaket);
    if (exact.length > 0) {
      return {
        lines: exact,
        mode: 'live',
        fetchedAt: live.provenance.fetched_at,
        notes: live.notes,
      };
    }
  }
  return { lines: [], mode: 'live', fetchedAt: null, notes: lastNotes };
}

function PackageDetailView({
  kodePaket,
  hintYear,
  hintSumber,
}: {
  kodePaket: string;
  hintYear: string;
  hintSumber: string;
}) {
  const linesQuery = useApiQuery(
    () => fetchPackageLinesWithLiveFallback(kodePaket, hintYear),
    [kodePaket, hintYear]
  );

  const firstLine = linesQuery.data?.lines[0] ?? null;
  const resolvedYear = firstLine?.year ?? (/^\d{4}$/.test(hintYear) ? Number(hintYear) : undefined);
  const resolvedSumber = firstLine?.sumber_transaksi ?? (hintSumber || undefined);

  const detailQuery = useApiQuery(
    () => getRealizationDetail(kodePaket, { year: resolvedYear, sumber_transaksi: resolvedSumber }),
    [kodePaket, resolvedYear, resolvedSumber]
  );

  // Queue fallback only applies when the package is stored in DB and live detail fetch couldn't complete.
  const capturedDetail = detailQuery.data?.data ?? null;
  const isStored = linesQuery.data?.mode === 'stored';
  const detailMissing =
    isStored &&
    !!resolvedSumber &&
    !!capturedDetail &&
    ((EKATALOG_DETAIL_SOURCES.includes(resolvedSumber) && !capturedDetail.ekatalog) ||
      (TENDER_DETAIL_SOURCES.includes(resolvedSumber) && !capturedDetail.tender));
  const detailHarvest = useHarvestRequest(detailMissing ? { kode_paket: kodePaket } : null, () => {
    invalidateApiCache(`/realization/${encodeURIComponent(kodePaket)}/detail`);
    detailQuery.reload();
  });

  const back = { label: 'Daftar realisasi', onClick: () => navigateTo('realisasi') };

  if (linesQuery.loading) return <PageSkeleton />;
  if (linesQuery.error) {
    return (
      <div>
        <PageHeader title="Paket" back={back} />
        <ErrorPanel error={linesQuery.error} onRetry={linesQuery.reload} />
      </div>
    );
  }

  const lines = [...(linesQuery.data?.lines ?? [])].sort((a, b) => a.line.no - b.line.no);
  if (lines.length === 0) {
    return (
      <div>
        <PageHeader title="Paket tidak ditemukan" back={back} />
        <Section>
          <EmptyState
            title={`Paket ${kodePaket} tidak ditemukan`}
            description="Pastikan kode paket dan tahun anggaran sesuai dengan data di INAPROC."
          />
        </Section>
      </div>
    );
  }

  const first = lines[0]!;
  const multiLine = first.line.of > 1;
  const totalNilai = sumOf(lines, (l) => l.total_nilai);
  const totalPdn = sumOf(lines, (l) => l.nilai_pdn);
  const totalUmk = sumOf(lines, (l) => l.nilai_umk);
  const totalPagu = sumOf(lines, (l) => l.nilai_pagu);
  const pdnShare = totalNilai && totalPdn !== null ? (totalPdn / totalNilai) * 100 : null;
  const kodeRups = [...new Set(lines.flatMap((l) => l.kode_rups))];
  const title = multiLine ? `Pesanan ${first.sumber_transaksi} · ${first.line.of} barang` : first.nama;
  const detail = detailQuery.data?.data ?? null;
  const harvesting = !['idle', 'done', 'unavailable'].includes(detailHarvest.state.kind);
  const expectsDetail =
    EKATALOG_DETAIL_SOURCES.includes(first.sumber_transaksi) || TENDER_DETAIL_SOURCES.includes(first.sumber_transaksi);

  return (
    <div className="space-y-6">
      <PageHeader
        back={back}
        eyebrow={
          <>
            <Tag tone={sumberTransaksiTone(first.sumber_transaksi)}>{first.sumber_transaksi}</Tag>
            <Tag>{first.year}</Tag>
            {first.is_tahun_jamak && <Tag tone="amber">Tahun jamak</Tag>}
          </>
        }
        title={title}
        description={`${first.satker.name} · ${first.institution.name_in_source}`}
        actions={
          <>
            {first.institution.code && (
              <Button variant="outline" size="sm" onClick={() => navigateTo('instansi', first.institution.code)}>
                <Building2 />
                Instansi
              </Button>
            )}
            {first.inaproc_url && (
              <Button variant="outline" size="sm" asChild>
                <a href={first.inaproc_url} target="_blank" rel="noreferrer">
                  INAPROC
                  <ExternalLink />
                </a>
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                navigateTo('forum', null, {
                  new: '1',
                  entity_type: 'rup',
                  entity_id: kodeRups[0] ?? first.kode_paket,
                  entity_label: title,
                })
              }
            >
              <MessageSquare />
              Diskusikan
            </Button>
          </>
        }
      />

      <StatGrid className="lg:grid-cols-3">
        <Stat
          label="Nilai tercatat"
          value={formatCompactRupiah(totalNilai)}
          tone="primary"
          hint={formatRupiah(totalNilai)}
          info="Nilai paket/pesanan yang tercatat di INAPROC. Bukan harga satuan dan bukan nilai kontrak."
        />
        <Stat label="Produk dalam negeri" value={formatPercent(pdnShare)} tone="good" hint={formatCompactRupiah(totalPdn)} />
        <Stat
          label="Penyedia"
          value={<span className="line-clamp-1 text-base">{first.supplier_name ?? 'Tidak tercatat'}</span>}
          hint={first.metode_pengadaan ?? undefined}
        />
      </StatGrid>

      {/* The API fetches a missing detail live (usually < 1 s); the queue is only a fallback. */}
      {detailQuery.loading && expectsDetail && (
        <Section title={EKATALOG_DETAIL_SOURCES.includes(first.sumber_transaksi) ? 'Rincian barang' : 'Detail tender'}>
          <SkeletonRows rows={3} />
        </Section>
      )}
      {harvesting && <HarvestStatusPanel state={detailHarvest.state} onRetry={detailHarvest.retry} kind="detail" />}

      <EkatalogItemsSection detail={detail} />
      <TenderDetailSection detail={detail} />

      {multiLine && (
        <Section
          title={`Barang dalam pesanan (${formatNumber(lines.length)})`}
          info="Ekspor INAPROC mencatat satu baris per barang dengan nilai baris, tanpa jumlah dan harga satuan."
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12 pl-5">#</TableHead>
                <TableHead>Barang</TableHead>
                <TableHead className="pr-5 text-right">Nilai baris</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.map((l) => (
                <TableRow key={String(l.id)}>
                  <TableCell className="pl-5 text-xs text-muted-foreground tabular-nums">{l.line.no}</TableCell>
                  <TableCell className="whitespace-normal">{l.nama}</TableCell>
                  <TableCell className="pr-5 text-right tabular-nums">{formatRupiah(l.total_nilai)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>
      )}

      <Section title="Informasi paket" bodyClassName="px-5 pb-5">
        <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <InfoItem label="Satuan kerja" value={first.satker.name} />
          <InfoItem label="Jenis pengadaan" value={first.jenis_pengadaan} />
          <div>
            <dt className="text-xs text-muted-foreground">Kode RUP</dt>
            <dd className="mt-0.5 flex flex-wrap gap-2">
              {kodeRups.length === 0
                ? '-'
                : kodeRups.map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => navigateTo('rup', k)}
                      className="font-mono text-[13px] text-primary hover:underline"
                    >
                      {k}
                    </button>
                  ))}
            </dd>
          </div>
        </dl>
        <MoreInfo>
          <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <InfoItem label="Status paket" value={first.status_paket} />
            <InfoItem label="Tahapan" value={first.tahapan_pengadaan} />
            <InfoItem label="Sumber dana" value={first.sumber_dana} />
            <InfoItem label="Pagu di baris realisasi" value={totalPagu ? formatRupiah(totalPagu) : null} />
            <InfoItem label="Nilai UMK" value={totalUmk ? formatRupiah(totalUmk) : null} />
            <InfoItem
              label="Tahun jamak"
              value={
                first.is_tahun_jamak === null || first.is_tahun_jamak === undefined
                  ? null
                  : first.is_tahun_jamak
                    ? `Ya${first.informasi_tahun_jamak ? ` (${first.informasi_tahun_jamak})` : ''}`
                    : 'Tidak'
              }
            />
            <InfoItem label="Nama instansi di sumber" value={first.institution.name_in_source} />
            <InfoItem label="Kode paket" value={first.kode_paket} />
          </dl>
        </MoreInfo>
      </Section>

      <AboutData notes={[...(linesQuery.data?.notes ?? []), ...(detailQuery.data?.notes ?? [])]}>
        <p>
          Sumber: tabel Realisasi data.inaproc.id
          {linesQuery.data?.fetchedAt ? `, diambil ${formatDateWib(linesQuery.data.fetchedAt, true)}` : ''}.
          {first.provenance?.file_name && (
            <>
              {' '}
              Berkas <span className="font-mono">{first.provenance.file_name}</span>.
            </>
          )}
        </p>
      </AboutData>
    </div>
  );
}

function MoreInfo({ children, label = 'Info lainnya' }: { children: React.ReactNode; label?: string }) {
  return (
    <Collapsible className="group/more mt-4 border-t pt-3">
      <CollapsibleTrigger className="inline-flex items-center gap-1 text-[13px] font-medium text-muted-foreground hover:text-foreground">
        {label}
        <ChevronDown className="size-4 transition-transform group-data-[state=open]/more:rotate-180" aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-3 data-[state=open]:animate-fade-up">{children}</CollapsibleContent>
    </Collapsible>
  );
}

function InfoItem({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words">{value && value.trim() ? value : '-'}</dd>
    </div>
  );
}

function EkatalogItemsSection({ detail }: { detail: RealizationDetailResponse['data'] | null }) {
  const [showAll, setShowAll] = useState(false);
  const ek = detail?.ekatalog;
  if (!ek || !ek.has_detail || ek.items.length === 0) return null;
  const total = ek.items.reduce((s, it) => s + (it.subtotal ?? 0), 0);
  return (
    <Section
      title={`Barang yang dipesan (${formatNumber(ek.items.length)})`}
      description="Tekan Cari harga untuk membuka pencarian barang serupa di Google dan marketplace."
      info="Dari halaman detail pesanan e-Katalog 6.0. Harga adalah harga transaksi pesanan ini, bukan harga tayang katalog. Harga di toko daring hanya pembanding kasar."
    >
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-5">Produk</TableHead>
            <TableHead className="text-right">Jumlah</TableHead>
            <TableHead className="text-right">Harga satuan</TableHead>
            <TableHead className="text-right">Subtotal</TableHead>
            <TableHead className="pr-5">
              <span className="sr-only">Cari harga</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {(showAll ? ek.items : ek.items.slice(0, 10)).map((it) => {
            const rowKey = `${it.line_no}-${it.kode_produk ?? ''}`;
            const comparable = isMarketplaceComparable(it.nama_kategori, it.harga_satuan) && !!it.nama_produk;
            return (
              <TableRow key={rowKey}>
                <TableCell className="max-w-0 pl-5 whitespace-normal">
                  <div className="line-clamp-2">{it.nama_produk ?? '-'}</div>
                  <div className="line-clamp-1 text-xs text-muted-foreground">{it.nama_kategori ?? ''}</div>
                </TableCell>
                <TableCell className="w-20 text-right tabular-nums">{formatNumber(it.kuantitas)}</TableCell>
                <TableCell className="w-36 text-right tabular-nums">
                  {formatRupiah(it.harga_satuan)}
                  {it.harga_asli !== null && it.harga_satuan !== null && it.harga_asli !== it.harga_satuan && (
                    <div className="text-xs text-muted-foreground line-through" title="Harga sebelum negosiasi">
                      {formatRupiah(it.harga_asli)}
                    </div>
                  )}
                </TableCell>
                <TableCell className="w-36 text-right font-medium tabular-nums">{formatRupiah(it.subtotal)}</TableCell>
                <TableCell className="w-36 pr-5 text-right">
                  {comparable ? (
                    <MarketplaceCompare productName={it.nama_produk!} />
                  ) : (
                    <span className="text-xs text-muted-foreground" title="Jasa atau barang tanpa harga satuan tidak dibandingkan.">
                      —
                    </span>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
        <TableFooter>
          {ek.items.length > 10 && (
            <TableRow className="bg-background hover:bg-background">
              <TableCell colSpan={5} className="pl-3 font-normal">
                <Button variant="ghost" size="sm" onClick={() => setShowAll((v) => !v)}>
                  {showAll ? 'Tampilkan 10 pertama' : `Tampilkan semua ${formatNumber(ek.items.length)} barang`}
                  <ChevronDown className={showAll ? 'rotate-180' : ''} />
                </Button>
              </TableCell>
            </TableRow>
          )}
          <TableRow>
            <TableCell colSpan={3} className="pl-5">
              Total
            </TableCell>
            <TableCell className="text-right tabular-nums">{formatRupiah(total)}</TableCell>
            <TableCell />
          </TableRow>
        </TableFooter>
      </Table>
    </Section>
  );
}

const TENDER_MAIN: Array<[key: string, label: string, kind?: 'rupiah']> = [
  ['nilai_pagu', 'Pagu', 'rupiah'],
  ['nilai_hps', 'HPS', 'rupiah'],
  ['metode_tender', 'Metode'],
  ['tanggal_tender', 'Periode tender'],
  ['lokasi_pekerjaan', 'Lokasi'],
  ['kategori', 'Kategori'],
];
const TENDER_MORE: Array<[key: string, label: string, kind?: 'rupiah']> = [
  ['nama_tender', 'Nama tender'],
  ['kode_tender', 'Kode tender'],
  ['metode_evaluasi', 'Metode evaluasi'],
  ['cara_pembayaran', 'Cara pembayaran'],
  ['kualifikasi_usaha', 'Kualifikasi usaha'],
  ['sumber_dana', 'Sumber dana'],
];

function TenderDetailSection({ detail }: { detail: RealizationDetailResponse['data'] | null }) {
  const t = detail?.tender;
  if (!t || !t.has_detail || !t.detail) return null;
  const d = t.detail;
  const present = (fields: typeof TENDER_MAIN) =>
    fields.filter(([key]) => d[key] !== undefined && d[key] !== null && d[key] !== '');
  const jadwal = (t.jadwal ?? []) as Array<{ tahapan?: string; mulai?: string; akhir?: string }>;
  return (
    <Section
      title="Detail tender"
      info="Pagu adalah rencana, HPS adalah perkiraan harga. Keduanya berbeda dari nilai tercatat realisasi."
      bodyClassName="px-5 pb-5"
    >
      <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {present(TENDER_MAIN).map(([key, label, kind]) => (
          <InfoItem key={key} label={label} value={kind === 'rupiah' ? formatRupiah(Number(d[key])) : String(d[key])} />
        ))}
      </dl>
      {jadwal.length > 0 && (
        <MoreInfo label={`Jadwal (${formatNumber(jadwal.length)} tahap)`}>
          <ol className="relative space-y-3 border-l pl-5">
            {jadwal.map((j, i) => (
              <li key={i} className="relative text-sm">
                <span className="absolute top-1.5 -left-[23px] size-2 rounded-full bg-primary/70" aria-hidden="true" />
                <div>{j.tahapan ?? '-'}</div>
                <div className="text-xs text-muted-foreground tabular-nums">
                  {j.mulai ?? '?'} – {j.akhir ?? '?'}
                </div>
              </li>
            ))}
          </ol>
        </MoreInfo>
      )}
      <MoreInfo>
        <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {present(TENDER_MORE).map(([key, label]) => (
            <InfoItem key={key} label={label} value={String(d[key])} />
          ))}
        </dl>
      </MoreInfo>
    </Section>
  );
}
