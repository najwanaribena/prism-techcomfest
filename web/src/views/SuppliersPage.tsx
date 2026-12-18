import { useState } from 'react';
import { FileText, MessageSquare, Search } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { FIXTURE_SAMPLE_LINKS, getSupplierDetail, getSuppliers } from '../services/apiClient';
import { useApiQuery, useDebouncedValue } from '../hooks/useApi';
import { formatCompactRupiah, formatNumber, formatRupiah } from '../services/formatters';
import { navigateTo } from '../services/router';
import {
  AboutData,
  Button,
  EmptyState,
  ErrorPanel,
  FixturePartialBanner,
  Input,
  OcdsAttribution,
  PageHeader,
  PageSkeleton,
  PaginationBar,
  Section,
  SkeletonRows,
  Stat,
  StatGrid,
  Tag,
} from '../components/ui';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { ChartTooltip, GRID_STROKE, SERIES, ShareBars, axisProps, axisRupiah } from '../components/charts';

export function SuppliersPage({ id }: { id: string | null }) {
  if (id) return <SupplierDetailView id={id} />;
  return <SupplierListView />;
}

function SupplierListView() {
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(20);
  const debouncedQ = useDebouncedValue(q, 300);
  const qParam = debouncedQ.trim().length >= 2 ? debouncedQ.trim() : undefined;

  const listQuery = useApiQuery(() => getSuppliers({ q: qParam, limit, offset }), [qParam, limit, offset]);
  const rows = listQuery.data?.data ?? [];

  return (
    <div>
      <PageHeader title="Penyedia" description="Perusahaan yang memenangkan tender, 2014–2023." />

      <div className="relative mb-4 max-w-sm">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOffset(0);
          }}
          placeholder="Nama penyedia"
          aria-label="Cari penyedia"
          className="bg-background pl-9"
        />
      </div>

      <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
        {listQuery.loading ? (
          <SkeletonRows rows={8} />
        ) : listQuery.error ? (
          <div className="p-5">
            <ErrorPanel error={listQuery.error} onRetry={listQuery.reload} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState title="Penyedia tidak ditemukan" description="Coba kata kunci lain." />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Penyedia</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Tender dimenangkan</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Instansi</TableHead>
                  <TableHead className="pr-5 text-right">Nilai pemenang</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((s) => (
                  <TableRow key={s.supplier_id} className="cursor-pointer" onClick={() => navigateTo('penyedia', s.supplier_id)}>
                    <TableCell className="max-w-0 pl-5 whitespace-normal">
                      <div className="line-clamp-1 font-medium">{s.name ?? 'Nama tidak tercatat'}</div>
                      <div className="text-xs text-muted-foreground tabular-nums">
                        {s.first_year && s.last_year ? `${s.first_year}–${s.last_year}` : '-'}
                      </div>
                    </TableCell>
                    <TableCell className="hidden w-40 text-right tabular-nums sm:table-cell">{formatNumber(s.awards)}</TableCell>
                    <TableCell className="hidden w-28 text-right tabular-nums text-muted-foreground md:table-cell">{formatNumber(s.buyers)}</TableCell>
                    <TableCell className="w-36 pr-5 text-right font-medium tabular-nums">{formatCompactRupiah(s.award_value)}</TableCell>
                  </TableRow>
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
                setOffset(0);
              }}
            />
          </>
        )}
      </div>

      <AboutData className="mt-4">
        <p>Nama penyedia ditampilkan apa adanya dari sumber, bisa berupa perorangan. Nilai pemenang bukan nilai kontrak.</p>
        <OcdsAttribution />
      </AboutData>
    </div>
  );
}

function SupplierDetailView({ id }: { id: string }) {
  const detailQuery = useApiQuery(() => getSupplierDetail(id), [id]);
  const [showAllBuyers, setShowAllBuyers] = useState(false);
  const back = { label: 'Daftar penyedia', onClick: () => navigateTo('penyedia') };

  if (detailQuery.loading) return <PageSkeleton />;
  if (detailQuery.error || !detailQuery.data) {
    return (
      <div>
        <PageHeader title="Penyedia" back={back} />
        <ErrorPanel error={detailQuery.error!} onRetry={detailQuery.reload} />
      </div>
    );
  }

  const s = detailQuery.data;
  const total = s.award_value ?? 0;
  const topShare = total > 0 && s.top_buyers[0]?.award_value ? s.top_buyers[0].award_value / total : null;
  const buyers = showAllBuyers ? s.top_buyers : s.top_buyers.slice(0, 6);

  return (
    <div className="space-y-6">
      <PageHeader
        back={back}
        eyebrow={s.name_variants > 1 ? <Tag tone="amber">{s.name_variants} variasi nama</Tag> : undefined}
        title={s.name ?? 'Nama tidak tercatat'}
        actions={
          <>
            <Button size="sm" onClick={() => navigateTo('tender', null, { supplier: s.supplier_id })}>
              <FileText />
              Semua tender
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                navigateTo('forum', null, { new: '1', entity_type: 'penyedia', entity_id: s.supplier_id, entity_label: s.name ?? s.supplier_id })
              }
            >
              <MessageSquare />
              Diskusikan
            </Button>
          </>
        }
      />

      {s._fixturePartial && (
        <FixturePartialBanner
          sampleHint={
            <button type="button" onClick={() => navigateTo('penyedia', FIXTURE_SAMPLE_LINKS.supplierId)} className="font-medium underline">
              Lihat contoh lengkap
            </button>
          }
        />
      )}

      <StatGrid>
        <Stat label="Tender dimenangkan" value={formatNumber(s.awards)} />
        <Stat
          label="Nilai pemenang"
          value={formatCompactRupiah(s.award_value)}
          tone="primary"
          hint={formatRupiah(s.award_value)}
          info="Jumlah nilai saat penetapan pemenang. Bukan nilai kontrak atau pembayaran."
        />
        <Stat label="Instansi pembeli" value={formatNumber(s.buyers)} />
        <Stat label="Periode" value={s.first_year && s.last_year ? `${s.first_year}–${s.last_year}` : '-'} />
      </StatGrid>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section title="Nilai pemenang per tahun" description="Rupiah, OCDS">
          {s.by_year.length === 0 ? (
            <EmptyState title="Belum ada data tahunan" />
          ) : (
            <div className="h-64 px-3 pb-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={s.by_year} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={GRID_STROKE} />
                  <XAxis dataKey="year" {...axisProps} />
                  <YAxis {...axisProps} width={48} tickFormatter={axisRupiah} />
                  <Tooltip
                    cursor={{ fill: 'rgba(0,0,0,0.04)' }}
                    content={<ChartTooltip format={(v) => formatCompactRupiah(v)} title={(l) => `Tahun ${l}`} />}
                  />
                  <Bar dataKey="award_value" name="Nilai pemenang" fill={SERIES[0]} radius={[4, 4, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Section>

        <Section
          title="Instansi pembeli utama"
          description={
            topShare !== null
              ? `${Math.round(topShare * 100)}% nilai berasal dari satu instansi teratas`
              : undefined
          }
          bodyClassName="px-5 pb-5"
        >
          {s.top_buyers.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada data instansi pembeli.</p>
          ) : (
            <>
              <ShareBars
                rows={buyers.map((b, i) => ({
                  key: b.buyer_id ?? `null-${i}`,
                  label: b.institution_name ?? (b.buyer_id ? `Kode ${b.buyer_id}` : 'Tidak tercatat'),
                  value: b.award_value ?? 0,
                  share: total > 0 && b.award_value ? b.award_value / total : null,
                }))}
                format={(v) => formatCompactRupiah(v)}
                onSelect={(key) => {
                  if (!key.startsWith('null-')) navigateTo('instansi', key);
                }}
              />
              {s.top_buyers.length > 6 && (
                <Button variant="ghost" size="sm" className="mt-3 -ml-2" onClick={() => setShowAllBuyers((v) => !v)}>
                  {showAllBuyers ? 'Tampilkan lebih sedikit' : `Tampilkan semua (${s.top_buyers.length})`}
                </Button>
              )}
            </>
          )}
        </Section>
      </div>

      <AboutData notes={s.notes}>
        {s.names.length > 0 && (
          <div>
            <div className="mb-1 font-medium text-foreground">Variasi penulisan nama di sumber</div>
            <ul className="space-y-1">
              {s.names.map((n, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span>{n.name ?? '-'}</span>
                  <span className="tabular-nums">{formatNumber(n.awards)} tender</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <OcdsAttribution />
      </AboutData>
    </div>
  );
}
