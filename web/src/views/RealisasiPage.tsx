import { Fragment, useMemo, useState } from 'react';
import { Building2, ChevronDown, ExternalLink, MessageSquare, Search, ShoppingBag, X } from 'lucide-react';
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
import type { RealizationCoverageRow, RealizationDetailResponse, RealizationLine } from '../types/api';
import {
  AboutData,
  Button,
  EmptyState,
  ErrorPanel,
  Input,
  PageHeader,
  PageSkeleton,
  PaginationBar,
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

/** Sources whose package detail can be captured from data.inaproc.id (same list as the Data API). */
const EKATALOG_DETAIL_SOURCES = ['E-Katalog Versi 6.0'];
const TENDER_DETAIL_SOURCES = ['Tender', 'Tender Versi 5', 'Tender v5', 'SPSE ICB'];
const ALL = 'all';

export function RealisasiPage({ kodePaket, params }: { kodePaket: string | null; params: URLSearchParams }) {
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

/* ------------------------------------------------------------------------------------------ */
/* List                                                                                       */
/* ------------------------------------------------------------------------------------------ */

function institutionOptionsOf(rows: RealizationCoverageRow[]) {
  const map = new Map<string, { name: string; total: number }>();
  for (const r of rows) {
    const code = r.institution.code ?? r.institution.name_in_source;
    const cur = map.get(code) ?? { name: r.institution.name ?? r.institution.name_in_source, total: 0 };
    cur.total += r.total_nilai ?? 0;
    map.set(code, cur);
  }
  return [...map.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name));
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
  const [institution, setInstitution] = useState(initialInstitution || ALL);
  const [sumber, setSumber] = useState(ALL);
  const [q, setQ] = useState(initialQuery);
  const [supplier, setSupplier] = useState(initialSupplier);
  const [order, setOrder] = useState<'nilai_desc' | 'nilai_asc'>('nilai_desc');
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(20);
  const year = initialYear;
  const debouncedQ = useDebouncedValue(q, 350);
  const debouncedSupplier = useDebouncedValue(supplier, 350);

  const coverageQuery = useApiQuery(() => getRealizationCoverage(), []);
  const listQuery = useApiQuery(
    () =>
      getRealizationList({
        institution: institution === ALL ? '' : institution,
        year,
        sumber_transaksi: sumber === ALL ? '' : sumber,
        q: debouncedQ,
        supplier: debouncedSupplier,
        order,
        limit,
        offset,
      }),
    [institution, year, sumber, debouncedQ, debouncedSupplier, order, limit, offset]
  );

  const institutions = useMemo(() => institutionOptionsOf(coverageQuery.data?.data ?? []), [coverageQuery.data]);
  const sumberOptions = useMemo(
    () => [...new Set((coverageQuery.data?.data ?? []).map((r) => r.sumber_transaksi))].sort(),
    [coverageQuery.data]
  );
  const reset = () => setOffset(0);
  const hasFilters = institution !== ALL || sumber !== ALL || !!q || !!supplier;
  const rows = listQuery.data?.data ?? [];
  const totals = coverageQuery.data?.totals;

  return (
    <div>
      <PageHeader
        title="Realisasi"
        description="Pesanan dan paket yang benar-benar terjadi, dari dashboard INAPROC."
      />

      <StatGrid className="mb-6 lg:grid-cols-3">
        <Stat label="Instansi tersedia" value={formatNumber(totals?.institutions)} loading={coverageQuery.loading} />
        <Stat label="Baris pesanan" value={formatNumber(totals?.rows)} loading={coverageQuery.loading} />
        <Stat
          label="Nilai tercatat"
          value={formatCompactRupiah(totals?.total_nilai ?? null)}
          tone="primary"
          loading={coverageQuery.loading}
          info="Nilai paket atau baris pesanan yang tercatat di INAPROC. Bukan harga satuan dan bukan nilai kontrak."
        />
      </StatGrid>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative max-w-xs min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              reset();
            }}
            placeholder="Cari paket atau barang"
            aria-label="Cari paket atau barang"
            className="bg-background pl-9"
          />
        </div>
        <Select
          value={institution}
          onValueChange={(v) => {
            setInstitution(v);
            reset();
          }}
        >
          <SelectTrigger className="w-56 bg-background" aria-label="Instansi">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Semua instansi</SelectItem>
            {institutions.map(([code, v]) => (
              <SelectItem key={code} value={code}>
                {v.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={sumber}
          onValueChange={(v) => {
            setSumber(v);
            reset();
          }}
        >
          <SelectTrigger className="w-48 bg-background" aria-label="Sumber transaksi">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Semua sumber</SelectItem>
            {sumberOptions.map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={order}
          onValueChange={(v) => {
            setOrder(v as 'nilai_desc' | 'nilai_asc');
            reset();
          }}
        >
          <SelectTrigger className="w-40 bg-background" aria-label="Urutan">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="nilai_desc">Nilai terbesar</SelectItem>
            <SelectItem value="nilai_asc">Nilai terkecil</SelectItem>
          </SelectContent>
        </Select>
        {supplier && (
          <Tag tone="blue" className="h-8 px-2.5">
            Penyedia: {supplier}
            <button type="button" onClick={() => setSupplier('')} aria-label="Hapus filter penyedia">
              <X className="size-3.5" />
            </button>
          </Tag>
        )}
        {hasFilters && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setInstitution(ALL);
              setSumber(ALL);
              setQ('');
              setSupplier('');
              reset();
            }}
          >
            Hapus filter
          </Button>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
        {listQuery.loading ? (
          <SkeletonRows rows={8} />
        ) : listQuery.error ? (
          <div className="p-5">
            <ErrorPanel error={listQuery.error} onRetry={listQuery.reload} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState title="Tidak ada paket yang cocok" description="Coba kata kunci lain atau hapus filter." />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Paket / barang</TableHead>
                  <TableHead className="hidden sm:table-cell">Sumber</TableHead>
                  <TableHead className="pr-5 text-right">Nilai tercatat</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <RealizationRow key={row.id} row={row} />
                ))}
              </TableBody>
            </Table>
            <PaginationBar
              total={listQuery.data!.meta.total}
              limit={limit}
              offset={offset}
              onChangeOffset={setOffset}
              onChangeLimit={(next) => {
                setLimit(next);
                reset();
              }}
            />
          </>
        )}
      </div>

      <AboutData className="mt-4" notes={listQuery.data?.notes ?? coverageQuery.data?.notes}>
        <p>
          Realisasi dimuat per instansi per tahun. Paket yang tidak muncul berarti instansinya belum dimuat, bukan tidak ada
          belanja. Buka profil instansi lain untuk mengambil datanya dari INAPROC.
        </p>
      </AboutData>
    </div>
  );
}

function RealizationRow({ row }: { row: RealizationLine }) {
  return (
    <TableRow className="cursor-pointer" onClick={() => navigateTo('realisasi', row.kode_paket)}>
      <TableCell className="max-w-0 pl-5 whitespace-normal">
        <div className="line-clamp-1 font-medium">{row.nama}</div>
        <div className="line-clamp-1 text-xs text-muted-foreground">
          {row.supplier_name ?? 'Penyedia tidak tercatat'} · {row.institution.name_in_source}
        </div>
      </TableCell>
      <TableCell className="hidden w-44 sm:table-cell">
        <Tag tone={sumberTransaksiTone(row.sumber_transaksi)}>{row.sumber_transaksi}</Tag>
      </TableCell>
      <TableCell className="w-28 pr-5 text-right font-medium tabular-nums sm:w-36" title={formatRupiah(row.total_nilai)}>
        {formatCompactRupiah(row.total_nilai)}
      </TableCell>
    </TableRow>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Package detail                                                                             */
/* ------------------------------------------------------------------------------------------ */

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

  const lines = [...(linesQuery.data?.data ?? [])].sort((a, b) => a.line.no - b.line.no);
  if (lines.length === 0) {
    return (
      <div>
        <PageHeader title="Paket tidak ditemukan" back={back} />
        <Section>
          <EmptyState title={`Paket ${kodePaket} belum ada di PRISM`} />
        </Section>
      </div>
    );
  }

  const first = lines[0]!;
  const multiLine = first.line.of > 1;
  const totalNilai = sumOf(lines, (l) => l.total_nilai);
  const totalPdn = sumOf(lines, (l) => l.nilai_pdn);
  const totalPagu = sumOf(lines, (l) => l.nilai_pagu);
  const pdnShare = totalNilai && totalPdn !== null ? (totalPdn / totalNilai) * 100 : null;
  const kodeRups = [...new Set(lines.flatMap((l) => l.kode_rups))];
  const title = multiLine ? `Pesanan ${first.sumber_transaksi} · ${first.line.of} barang` : first.nama;
  const detail = detailQuery.data?.data ?? null;
  const harvesting = !['idle', 'done', 'unavailable'].includes(detailHarvest.state.kind);

  return (
    <div className="space-y-6">
      <PageHeader
        back={back}
        eyebrow={
          <>
            <Tag tone={sumberTransaksiTone(first.sumber_transaksi)}>{first.sumber_transaksi}</Tag>
            <Tag>{first.year}</Tag>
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
        <Stat label="Penyedia" value={<span className="line-clamp-1 text-base">{first.supplier_name ?? 'Tidak tercatat'}</span>} hint={first.metode_pengadaan ?? undefined} />
      </StatGrid>

      {harvesting && (
        <HarvestStatusPanel state={detailHarvest.state} onRetry={detailHarvest.retry} kind="detail" />
      )}

      <EkatalogItemsSection detail={detail} />
      <TenderDetailSection detail={detail} />

      {multiLine && (
        <Section title={`Barang dalam pesanan (${formatNumber(lines.length)})`} info="Ekspor INAPROC mencatat satu baris per barang dengan nilai baris, tanpa jumlah dan harga satuan.">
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
                <TableRow key={l.id}>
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
                    <button key={k} type="button" onClick={() => navigateTo('rup', k)} className="font-mono text-[13px] text-primary hover:underline">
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
            <InfoItem label="Nama instansi di sumber" value={first.institution.name_in_source} />
            <InfoItem label="Kode paket" value={first.kode_paket} />
          </dl>
        </MoreInfo>
      </Section>

      <AboutData notes={[...(linesQuery.data?.notes ?? []), ...(detailQuery.data?.notes ?? [])]}>
        <p>
          Sumber: tabel Realisasi data.inaproc.id
          {first.provenance.downloaded_at ? `, diambil ${formatDateWib(first.provenance.downloaded_at, true)}` : ''}. Berkas{' '}
          <span className="font-mono">{first.provenance.file_name}</span>.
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
  const [compareKey, setCompareKey] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const ek = detail?.ekatalog;
  if (!ek || !ek.has_detail || ek.items.length === 0) return null;
  const total = ek.items.reduce((s, it) => s + (it.subtotal ?? 0), 0);
  return (
    <Section
      title={`Barang yang dipesan (${formatNumber(ek.items.length)})`}
      description="Tekan Bandingkan untuk melihat harga barang serupa di Shopee."
      info="Dari halaman detail pesanan e-Katalog 6.0. Harga adalah harga transaksi pesanan ini, bukan harga tayang katalog. Harga Shopee hanya indikatif."
    >
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-5">Produk</TableHead>
            <TableHead className="text-right">Jumlah</TableHead>
            <TableHead className="text-right">Harga satuan</TableHead>
            <TableHead className="text-right">Subtotal</TableHead>
            <TableHead className="pr-5">
              <span className="sr-only">Bandingkan</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {(showAll ? ek.items : ek.items.slice(0, 10)).map((it) => {
            const rowKey = `${it.line_no}-${it.kode_produk ?? ''}`;
            const comparable = isMarketplaceComparable(it.nama_kategori, it.harga_satuan) && !!it.nama_produk;
            const open = compareKey === rowKey;
            return (
              <Fragment key={rowKey}>
                <TableRow data-state={open ? 'selected' : undefined}>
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
                  <TableCell className="w-32 pr-5 text-right">
                    {comparable ? (
                      <Button
                        size="sm"
                        variant={open ? 'secondary' : 'outline'}
                        aria-expanded={open}
                        onClick={() => setCompareKey(open ? null : rowKey)}
                      >
                        <ShoppingBag />
                        Bandingkan
                      </Button>
                    ) : (
                      <span className="text-xs text-muted-foreground" title="Jasa atau barang tanpa harga satuan tidak dibandingkan.">
                        —
                      </span>
                    )}
                  </TableCell>
                </TableRow>
                {open && comparable && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={5} className="bg-muted/40 px-5 py-4 whitespace-normal">
                      <MarketplaceCompare productName={it.nama_produk!} unitPrice={it.harga_satuan!} />
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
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
