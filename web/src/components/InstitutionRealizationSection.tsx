import { useEffect, useState, type ReactNode } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import {
  getHarvestRequestRows,
  getInstitutionRealization,
  getRealizationList,
  getRealizationLiveList,
  getRealizationLiveSummary,
  invalidateApiCache,
} from '../services/apiClient';
import { useApiQuery } from '../hooks/useApi';
import {
  formatCompactRupiah,
  formatDateWib,
  formatNumber,
  formatRatioPercent,
  formatRupiah,
  sumberTransaksiTone,
} from '../services/formatters';
import { navigateTo } from '../services/router';
import type { HarvestProvisionalRow, HarvestRequest, RealizationGroup } from '../types/api';
import { AboutData, Button, EmptyState, ErrorPanel, PaginationBar, Section, Skeleton, SkeletonRows, Tag } from './ui';
import { Progress } from './ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';
import { ShareBars, SERIES } from './charts';
import { HarvestStatusPanel, useHarvestRequest } from './InaprocHarvestStatus';

function toBars(groups: RealizationGroup[], total: number | null, withTag: boolean) {
  return [...groups]
    .sort((a, b) => (b.total_nilai ?? 0) - (a.total_nilai ?? 0))
    .map((g) => {
      const label = g.value ?? 'Tidak tercatat';
      return {
        key: label,
        label: withTag ? <Tag tone={sumberTransaksiTone(g.value)}>{label}</Tag> : label,
        value: g.total_nilai ?? 0,
        share: total && total > 0 ? (g.total_nilai ?? 0) / total : null,
        hint: `${formatNumber(g.orders)} paket`,
      };
    });
}

/** "Realisasi" tab of an institution profile (Data INAPROC, §8.5 of the API contract). */
export function InstitutionRealizationSection({ code }: { code: string }) {
  const [year, setYear] = useState('');
  const query = useApiQuery(() => getInstitutionRealization(code, { year }), [code, year]);
  // Not loaded yet: queue an on-demand harvest of this institution's table right away and reload
  // when it is done.
  const notLoaded = query.data ? !query.data.data.loaded : false;
  const harvest = useHarvestRequest(
    notLoaded ? (year ? { institution: code, year: Number(year) } : { institution: code }) : null,
    () => {
      invalidateApiCache(`/institutions/${code}/realization`);
      invalidateApiCache('/realization');
      query.reload();
    }
  );

  if (query.loading) {
    return (
      <div className="space-y-4">
        <SummarySkeleton />
        <StatsBlocksSkeleton />
        <Section title="Daftar paket">
          <SkeletonRows rows={5} />
        </Section>
      </div>
    );
  }
  if (query.error) return <ErrorPanel error={query.error} onRetry={query.reload} />;

  const d = query.data!.data;
  if (!d.loaded) {
    if (harvest.state.kind === 'too_large') {
      return <LiveInstitutionRealization code={code} initialYear={year ? Number(year) : harvest.state.year} />;
    }
    if (harvest.state.kind === 'failed') return <HarvestStatusPanel state={harvest.state} onRetry={harvest.retry} kind="scope" />;
    if (harvest.state.kind === 'done') {
      return (
        <Section>
          <EmptyState
            title="Tidak ada data realisasi di INAPROC"
            description="Instansi ini belum memiliki catatan paket di tabel Realisasi INAPROC untuk tahun yang diminta."
            action={
              <Button variant="outline" size="sm" onClick={() => navigateTo('realisasi')}>
                Lihat semua realisasi
              </Button>
            }
          />
        </Section>
      );
    }
    if (harvest.state.kind === 'idle' || harvest.state.kind === 'unavailable') {
      return (
        <Section>
          <EmptyState
            title="Realisasi instansi ini belum tersedia"
            action={
              <Button variant="outline" size="sm" onClick={() => navigateTo('realisasi')}>
                Lihat semua realisasi
              </Button>
            }
          />
        </Section>
      );
    }
    // Loading from INAPROC: the table pages through rows captured so far; stats wait for the
    // complete, validated table.
    const request = harvest.state.kind === 'waiting' ? harvest.state.request : null;
    return (
      <div className="space-y-4">
        <HarvestSummary request={request} />
        <StatsBlocksSkeleton />
        <ProvisionalTable request={request} />
      </div>
    );
  }

  const downloadedAt = query.data!.coverage.reduce<string | null>(
    (latest, c) => (c.downloaded_at && (!latest || c.downloaded_at > latest) ? c.downloaded_at : latest),
    null
  );
  const cmp = d.lkpp_comparison;
  const yearValue = year || String(d.year ?? '');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <div>
            <span className="text-2xl font-semibold tabular-nums text-primary">{formatCompactRupiah(d.total_nilai)}</span>
            <span className="ml-2 text-sm text-muted-foreground">
              tercatat dari {formatNumber(d.orders)} paket{d.year ? ` · ${d.year}` : ''}
            </span>
          </div>
          {cmp && (
            <span className="text-sm text-muted-foreground">
              <span className="font-medium text-foreground tabular-nums">{formatRatioPercent(cmp.loaded_share)}</span> dari
              angka resmi LKPP
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {d.available_years.length > 1 && (
            <Select value={yearValue} onValueChange={setYear}>
              <SelectTrigger size="sm" className="w-24 bg-background text-xs" aria-label="Tahun">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {d.available_years.map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Button size="sm" onClick={() => navigateTo('realisasi', null, { institution: d.institution.code, year: d.year ?? undefined })}>
            Semua paket
            <ArrowRight />
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Sumber transaksi" bodyClassName="px-5 pb-5">
          <ShareBars rows={toBars(d.by_sumber_transaksi, d.total_nilai, true)} format={formatCompactRupiah} color={SERIES[0]} />
        </Section>
        <Section title="Jenis pengadaan" bodyClassName="px-5 pb-5">
          <ShareBars rows={toBars(d.by_jenis_pengadaan, d.total_nilai, false)} format={formatCompactRupiah} color={SERIES[0]} />
        </Section>
      </div>

      {d.top_suppliers.length > 0 && (
        <Section
          title="Penyedia terbesar"
          info="Dikelompokkan menurut nama di sumber (INAPROC tidak memberi ID penyedia), jadi satu badan usaha bisa muncul dengan ejaan berbeda."
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Penyedia</TableHead>
                <TableHead className="text-right">Paket</TableHead>
                <TableHead className="text-right">Nilai</TableHead>
                <TableHead className="pr-5 text-right">Porsi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {d.top_suppliers.slice(0, 8).map((s) => (
                <TableRow
                  key={s.name}
                  className="cursor-pointer"
                  onClick={() =>
                    navigateTo('realisasi', null, { institution: d.institution.code, year: d.year ?? undefined, supplier: s.name })
                  }
                >
                  <TableCell className="max-w-[320px] truncate pl-5 font-medium">{s.name}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(s.orders)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCompactRupiah(s.total_nilai)}</TableCell>
                  <TableCell className="pr-5 text-right tabular-nums text-muted-foreground">{formatRatioPercent(s.share, 1)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>
      )}

      <PackagesTable key={`${code}-${d.year}`} code={code} year={d.year} />

      <AboutData notes={query.data!.notes}>
        <p>
          Sumber: tabel Realisasi di dashboard data.inaproc.id
          {downloadedAt ? `, diambil ${formatDateWib(downloadedAt, true)}` : ''}. Nilai tercatat bukan nilai kontrak.
          {cmp && ` Angka resmi LKPP ${cmp.year}: ${formatCompactRupiah(cmp.lkpp_realization_value)}; persentasenya menunjukkan kelengkapan data.`}
        </p>
        {d.pdn_share !== null && <p>Porsi produk dalam negeri di data ini: {formatRatioPercent(d.pdn_share)}.</p>}
      </AboutData>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------- */
/* Live fallback for very large institutions (too many rows to pre-harvest on demand)          */
/* ------------------------------------------------------------------------------------------- */

function currentJakartaYear(): number {
  try {
    const y = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jakarta', year: 'numeric' }).format(new Date()));
    if (Number.isInteger(y) && y >= 2022) return y;
  } catch {
    // ignore
  }
  return new Date().getFullYear();
}

function LiveInstitutionRealization({ code, initialYear }: { code: string; initialYear: number | null }) {
  const curYear = currentJakartaYear();
  const [year, setYear] = useState<string>(String(initialYear ?? curYear));
  const [limit, setLimit] = useState(20);
  const [cursorStack, setCursorStack] = useState<Array<string | null>>([null]);

  const page = cursorStack.length;
  const cursor = cursorStack[cursorStack.length - 1] ?? null;
  const resetPaging = () => setCursorStack([null]);

  const years = Array.from({ length: curYear - 2022 + 2 }, (_, i) => curYear + 1 - i);

  const summaryQuery = useApiQuery(
    () => getRealizationLiveSummary({ institution: code, year }),
    [code, year]
  );
  const listQuery = useApiQuery(
    () =>
      getRealizationLiveList({
        institution: code,
        year,
        sort_by: 'total_nilai',
        sort_dir: 'desc',
        limit,
        page,
        cursor,
      }),
    [code, year, limit, page, cursor]
  );

  const summary = summaryQuery.data?.data;
  const rows = listQuery.data?.data ?? [];
  const meta = listQuery.data?.meta;
  const totalRows = meta?.total ?? summary?.jumlah_paket ?? 0;
  const startRow = totalRows === 0 ? 0 : (page - 1) * limit + 1;
  const endRow = totalRows === 0 ? 0 : Math.min(startRow + rows.length - 1, totalRows);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {summaryQuery.loading && !summary ? (
          <SummarySkeleton />
        ) : (
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
            <div>
              <span className="text-2xl font-semibold text-primary tabular-nums">
                {formatCompactRupiah(summary?.total_nilai ?? null)}
              </span>
              <span className="ml-2 text-sm text-muted-foreground">
                tercatat dari {formatNumber(summary?.jumlah_paket ?? meta?.total)} paket · {year}
              </span>
            </div>
          </div>
        )}
        <div className="flex items-center gap-2">
          <Select
            value={year}
            onValueChange={(v) => {
              setYear(v);
              resetPaging();
            }}
          >
            <SelectTrigger size="sm" className="w-24 bg-background text-xs" aria-label="Tahun">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {years.map((y) => (
                <SelectItem key={y} value={String(y)}>
                  {y}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button size="sm" onClick={() => navigateTo('realisasi', null, { institution: code, year })}>
            Semua paket
            <ArrowRight />
          </Button>
        </div>
      </div>

      <Section
        title="Daftar paket"
        description={totalRows > 0 ? `${formatNumber(totalRows)} baris, nilai terbesar dulu` : undefined}
      >
        {listQuery.loading ? (
          <SkeletonRows rows={6} />
        ) : listQuery.error ? (
          <div className="px-5 pb-5">
            <ErrorPanel error={listQuery.error} onRetry={listQuery.reload} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState title={`Tidak ada paket di INAPROC untuk tahun ${year}`} />
        ) : (
          <>
            <PackageRows
              rows={rows.map((r) => ({
                key: r.id,
                nama: r.nama,
                sub: [r.supplier_name ?? 'Penyedia tidak tercatat', r.satker.name].filter(Boolean).join(' · '),
                sumber: r.sumber_transaksi,
                nilai: r.total_nilai,
                onClick: () =>
                  navigateTo('realisasi', r.kode_paket, { year: r.year, sumber: r.sumber_transaksi }),
              }))}
            />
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
      </Section>

      <AboutData notes={listQuery.data?.notes ?? summaryQuery.data?.notes}>
        <p>
          Sumber: data.inaproc.id (diambil langsung karena jumlah baris instansi ini besar). Nilai tercatat bukan nilai
          kontrak.
        </p>
      </AboutData>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------- */

function SummarySkeleton({ children }: { children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-baseline gap-3">
        <Skeleton className="h-7 w-36" />
        <Skeleton className="h-4 w-52" />
      </div>
      {children}
    </div>
  );
}

/** Summary row while the table is fetched: skeleton figures plus a small percentage bar. */
function HarvestSummary({ request }: { request: HarvestRequest | null }) {
  const progress = request?.progress ?? null;
  const share = progress?.rows_total ? Math.min(progress.rows_captured / progress.rows_total, 1) : null;
  const queued = request?.status === 'queued' && (request.queue_position ?? 0) > 1;
  return (
    <SummarySkeleton>
      <div className="w-full max-w-xs space-y-1.5 sm:w-64" role="status" aria-live="polite">
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden="true" />
            {queued ? `Antrean ke-${formatNumber(request!.queue_position!)}` : 'Memuat dari INAPROC'}
          </span>
          {share !== null && <span className="font-medium text-foreground tabular-nums">{Math.floor(share * 100)}%</span>}
        </div>
        <Progress value={share === null ? 0 : share * 100} className="h-1.5" />
      </div>
    </SummarySkeleton>
  );
}

function StatsBlocksSkeleton() {
  const bars = (n: number) => (
    <div className="space-y-4 px-5 pb-5">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="space-y-2">
          <div className="flex justify-between gap-4">
            <Skeleton className="h-3.5" style={{ width: `${40 - i * 6}%` }} />
            <Skeleton className="h-3.5 w-20" />
          </div>
          <Skeleton className="h-1.5" style={{ width: `${90 - i * 22}%` }} />
        </div>
      ))}
    </div>
  );
  return (
    <div className="grid gap-4 lg:grid-cols-2" aria-busy="true">
      <Section title="Sumber transaksi">{bars(3)}</Section>
      <Section title="Jenis pengadaan">{bars(3)}</Section>
    </div>
  );
}

function PackageRows({
  rows,
}: {
  rows: Array<{ key: string; nama: string; sub: string; sumber: string | null; nilai: number | null; onClick?: () => void }>;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="pl-5">Paket / barang</TableHead>
          <TableHead className="hidden sm:table-cell">Sumber</TableHead>
          <TableHead className="pr-5 text-right">Nilai tercatat</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.key} className={r.onClick ? 'cursor-pointer' : undefined} onClick={r.onClick}>
            <TableCell className="max-w-0 pl-5 whitespace-normal">
              <div className="line-clamp-1 font-medium">{r.nama}</div>
              <div className="line-clamp-1 text-xs text-muted-foreground">{r.sub}</div>
            </TableCell>
            <TableCell className="hidden w-44 sm:table-cell">
              {r.sumber ? <Tag tone={sumberTransaksiTone(r.sumber)}>{r.sumber}</Tag> : '-'}
            </TableCell>
            <TableCell className="w-28 pr-5 text-right font-medium tabular-nums sm:w-36" title={formatRupiah(r.nilai)}>
              {formatCompactRupiah(r.nilai)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Rows captured so far by the running harvest; paging stops at the last loaded row. */
function ProvisionalTable({ request }: { request: HarvestRequest | null }) {
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(20);
  const [rows, setRows] = useState<HarvestProvisionalRow[] | null>(null);
  const id = request?.id ?? null;
  const loaded = request?.progress?.rows_captured ?? 0;
  const total = request?.progress?.rows_total ?? null;
  // Refetch when the page changes, or when the current page was still filling up.
  const onPage = Math.max(0, Math.min(loaded - offset, limit));

  useEffect(() => {
    if (id === null || onPage === 0) return;
    let cancelled = false;
    getHarvestRequestRows(id, { offset, limit })
      .then((res) => {
        if (!cancelled && res.data.length > 0) setRows(res.data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [id, offset, limit, onPage]);

  return (
    <Section
      title="Daftar paket"
      description={
        loaded > 0
          ? `${formatNumber(loaded)}${total ? ` dari ${formatNumber(total)}` : ''} baris sudah termuat · sementara, belum divalidasi`
          : undefined
      }
    >
      {rows === null || loaded === 0 ? (
        <SkeletonRows rows={5} />
      ) : (
        <>
          <PackageRows
            rows={rows.map((r, i) => ({
              key: `${r.kode_paket ?? ''}-${offset + i}`,
              nama: r.nama_paket ?? '-',
              sub: [r.nama_penyedia, r.nama_satuan_kerja].filter(Boolean).join(' · ') || 'Penyedia tidak tercatat',
              sumber: r.sumber_transaksi ?? null,
              nilai: typeof r.total_nilai === 'number' ? r.total_nilai : null,
            }))}
          />
          <PaginationBar
            total={loaded}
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
    </Section>
  );
}

/** Packages of the loaded table (official rows). */
function PackagesTable({ code, year }: { code: string; year: number | null }) {
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(20);
  const list = useApiQuery(
    () => getRealizationList({ institution: code, year: year ?? undefined, limit, offset }),
    [code, year, limit, offset]
  );
  const rows = list.data?.data ?? [];
  return (
    <Section title="Daftar paket" description={list.data ? `${formatNumber(list.data.meta.total)} baris, nilai terbesar dulu` : undefined}>
      {list.loading ? (
        <SkeletonRows rows={5} />
      ) : list.error ? (
        <div className="px-5 pb-5">
          <ErrorPanel error={list.error} onRetry={list.reload} />
        </div>
      ) : rows.length === 0 ? (
        <EmptyState title="Tidak ada paket" />
      ) : (
        <>
          <PackageRows
            rows={rows.map((r) => ({
              key: String(r.id),
              nama: r.nama,
              sub: [r.supplier_name ?? 'Penyedia tidak tercatat', r.satker.name].filter(Boolean).join(' · '),
              sumber: r.sumber_transaksi,
              nilai: r.total_nilai,
              onClick: () => navigateTo('realisasi', r.kode_paket),
            }))}
          />
          <PaginationBar
            total={list.data!.meta.total}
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
    </Section>
  );
}
