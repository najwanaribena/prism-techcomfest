import { useMemo, useState } from 'react';
import { CalendarClock, ChevronRight, FileText, MessageSquare, Search } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  FIXTURE_SAMPLE_LINKS,
  getInstitutionDetail,
  getInstitutionIndicators,
  getInstitutionRupSummary,
  getInstitutions,
  getInstitutionTenderStats,
  getInstitutionTopSuppliers,
} from '../services/apiClient';
import { useApiQuery, useDebouncedValue } from '../hooks/useApi';
import {
  classifyHhi,
  formatCompactRupiah,
  formatInstitutionKind,
  formatNumber,
  formatPercent,
  formatRatioPercent,
} from '../services/formatters';
import { navigateTo } from '../services/router';
import { INSTITUTION_KIND_OPTIONS, type IndicatorStatus, type InstitutionKind } from '../types/api';
import {
  AboutData,
  Button,
  ChartSkeleton,
  EmptyState,
  ErrorPanel,
  FixturePartialBanner,
  Input,
  OcdsAttribution,
  PageHeader,
  PageSkeleton,
  PaginationBar,
  RupCoverageStrip,
  Section,
  SkeletonRows,
  Stat,
  StatGrid,
  Tag,
} from '../components/ui';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '../components/ui/toggle-group';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { ChartLegend, ChartTooltip, GRID_STROKE, SERIES, ShareBars, axisProps } from '../components/charts';
import { InstitutionLogo } from '../components/InstitutionLogo';
import { InstitutionRealizationSection } from '../components/InstitutionRealizationSection';

export function InstitutionsPage({ code, initialQuery }: { code: string | null; initialQuery: string }) {
  if (code) return <InstitutionDetailView code={code} />;
  return <InstitutionListView initialQuery={initialQuery} />;
}

/* ------------------------------------------------------------------------------------------ */
/* List                                                                                       */
/* ------------------------------------------------------------------------------------------ */

function InstitutionListView({ initialQuery }: { initialQuery: string }) {
  const [q, setQ] = useState(initialQuery);
  const [kind, setKind] = useState<InstitutionKind | 'all'>('all');
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(20);
  const debouncedQ = useDebouncedValue(q, 300);

  const listQuery = useApiQuery(
    () => getInstitutions({ q: debouncedQ, kind: kind === 'all' ? '' : kind, limit, offset }),
    [debouncedQ, kind, limit, offset]
  );
  const rows = listQuery.data?.data ?? [];

  return (
    <div>
      <PageHeader title="Instansi" description="Kementerian, lembaga, dan pemerintah daerah." />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative max-w-sm min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOffset(0);
            }}
            placeholder="Cari nama, mis. Tegal"
            aria-label="Cari instansi"
            className="bg-background pl-9"
          />
        </div>
        <Select
          value={kind}
          onValueChange={(v) => {
            setKind(v as InstitutionKind | 'all');
            setOffset(0);
          }}
        >
          <SelectTrigger className="w-44 bg-background" aria-label="Jenis instansi">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua jenis</SelectItem>
            {INSTITUTION_KIND_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
        {listQuery.loading ? (
          <SkeletonRows rows={8} />
        ) : listQuery.error ? (
          <div className="p-5">
            <ErrorPanel error={listQuery.error} onRetry={listQuery.reload} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState title="Instansi tidak ditemukan" description="Coba kata kunci atau jenis lain." />
        ) : (
          <>
            <ul className="divide-y">
              {rows.map((inst) => (
                <li key={inst.code}>
                  <button
                    type="button"
                    onClick={() => navigateTo('instansi', inst.code)}
                    className="group flex w-full items-center justify-between gap-4 px-5 py-3 text-left transition-colors hover:bg-muted/50"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <InstitutionLogo code={inst.code} name={inst.name} size="md" />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{inst.name}</div>
                        <div className="text-xs text-muted-foreground">{formatInstitutionKind(inst.kind)}</div>
                      </div>
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground/60 group-hover:text-foreground" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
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
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Detail                                                                                     */
/* ------------------------------------------------------------------------------------------ */

const CATEGORIES = [
  { key: 'works', label: 'Konstruksi', color: SERIES[0] },
  { key: 'goods', label: 'Barang', color: SERIES[1] },
  { key: 'services', label: 'Jasa', color: SERIES[2] },
] as const;

function InstitutionDetailView({ code }: { code: string }) {
  const detailQuery = useApiQuery(() => getInstitutionDetail(code), [code]);
  const indicatorsQuery = useApiQuery(() => getInstitutionIndicators(code), [code]);

  if (detailQuery.loading) return <PageSkeleton />;
  if (detailQuery.error || !detailQuery.data) {
    return (
      <div>
        <PageHeader title="Instansi tidak ditemukan" back={{ label: 'Daftar instansi', onClick: () => navigateTo('instansi') }} />
        <ErrorPanel error={detailQuery.error!} onRetry={detailQuery.reload} title={`Instansi ${code} tidak ditemukan`} />
      </div>
    );
  }

  const inst = detailQuery.data;
  const agg2025 = inst.aggregates.filter((a) => a.year === 2025);
  const rup2025 = agg2025.find((a) => a.metric === 'rup_value_idr')?.value ?? null;
  const real2025 = agg2025.find((a) => a.metric === 'realization_value_idr')?.value ?? null;
  const pdn2025 = agg2025.find((a) => a.metric === 'pdn_realization_value_idr')?.value ?? null;
  const realRatio = rup2025 && real2025 !== null ? (real2025 / rup2025) * 100 : null;
  const pdnShare = real2025 && pdn2025 !== null ? (pdn2025 / real2025) * 100 : null;
  const indData = indicatorsQuery.data?.data ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ label: 'Daftar instansi', onClick: () => navigateTo('instansi') }}
        eyebrow={<Tag>{formatInstitutionKind(inst.kind)}</Tag>}
        title={
          <span className="inline-flex items-center gap-3">
            <InstitutionLogo code={inst.code} name={inst.name} size="lg" />
            <span>{inst.name}</span>
          </span>
        }
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => navigateTo('rup', null, { institution: inst.code })}>
              <CalendarClock />
              Paket RUP
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigateTo('tender', null, { institution: inst.code })}>
              <FileText />
              Tender
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                navigateTo('forum', null, { new: '1', entity_type: 'instansi', entity_id: inst.code, entity_label: inst.name })
              }
            >
              <MessageSquare />
              Diskusikan
            </Button>
          </>
        }
      />

      {inst._fixturePartial && (
        <FixturePartialBanner
          sampleHint={
            <button type="button" onClick={() => navigateTo('instansi', FIXTURE_SAMPLE_LINKS.institutionCode)} className="font-medium underline">
              Lihat contoh lengkap
            </button>
          }
        />
      )}

      <StatGrid>
        <Stat
          label="Rencana 2025"
          value={formatCompactRupiah(rup2025)}
          info="Total nilai RUP 2025 instansi ini (agregat resmi Portal Satu Data LKPP)."
        />
        <Stat
          label="Realisasi 2025"
          value={formatCompactRupiah(real2025)}
          tone="primary"
          hint={realRatio !== null ? `${formatPercent(realRatio)} dari rencana` : undefined}
          info="Realisasi pengadaan 2025 menurut agregat LKPP."
        />
        <Stat
          label="Produk dalam negeri"
          value={formatPercent(pdnShare)}
          tone="good"
          hint={pdn2025 !== null ? `${formatCompactRupiah(pdn2025)} dari realisasi` : undefined}
          info="Porsi realisasi 2025 untuk produk dalam negeri (PDN)."
        />
        <Stat
          label="Indikator perlu ditinjau"
          value={indData ? `${indData.review_count} dari ${indData.indicators.length}` : '–'}
          loading={indicatorsQuery.loading}
          hint={indData ? 'tender 2017–2023' : undefined}
          info="Pola tender yang masuk 10% teratas di antara instansi sejenis. Ini sinyal untuk ditinjau, bukan temuan pelanggaran."
        />
      </StatGrid>

      <Tabs defaultValue="realisasi" className="gap-4">
        <TabsList>
          <TabsTrigger value="realisasi">Realisasi</TabsTrigger>
          <TabsTrigger value="tender">Tender</TabsTrigger>
          <TabsTrigger value="rup">Rencana</TabsTrigger>
          <TabsTrigger value="indikator">Indikator</TabsTrigger>
        </TabsList>
        <TabsContent value="realisasi">
          <InstitutionRealizationSection code={inst.code} />
        </TabsContent>
        <TabsContent value="tender" className="space-y-4">
          <TenderTrendSection code={inst.code} />
          <TopSuppliersSection code={inst.code} />
        </TabsContent>
        <TabsContent value="rup">
          <RupSummarySection code={inst.code} />
        </TabsContent>
        <TabsContent value="indikator">
          <IndicatorsSection loading={indicatorsQuery.loading} data={indData} period={indicatorsQuery.data?.period ?? null} />
        </TabsContent>
      </Tabs>

      {inst.aliases.length > 0 && (
        <AboutData title="Nama instansi di sumber lain" provenance={inst.provenance}>
          <ul className="space-y-1">
            {inst.aliases.map((al, i) => (
              <li key={i}>
                {al.alias} <span className="opacity-70">({al.source_id}, {al.method})</span>
              </li>
            ))}
          </ul>
        </AboutData>
      )}
    </div>
  );
}

function TenderTrendSection({ code }: { code: string }) {
  const [metric, setMetric] = useState<'award' | 'tenders'>('award');
  const statsQuery = useApiQuery(() => getInstitutionTenderStats(code, { from: 2017, to: 2023 }), [code]);

  const chartData = useMemo(() => {
    const byYear = new Map<number, { year: string; works: number; goods: number; services: number }>();
    for (const r of statsQuery.data?.data ?? []) {
      if (r.year > 2023) continue;
      const cur = byYear.get(r.year) ?? { year: String(r.year), works: 0, goods: 0, services: 0 };
      const v = metric === 'award' ? (r.award_value ?? 0) : r.tenders;
      if (r.main_category === 'goods') cur.goods += v;
      else if (r.main_category === 'works') cur.works += v;
      else cur.services += v;
      byYear.set(r.year, cur);
    }
    return [...byYear.values()].sort((a, b) => a.year.localeCompare(b.year));
  }, [statsQuery.data, metric]);

  const fmt = (v: number) => (metric === 'award' ? formatCompactRupiah(v) : `${formatNumber(v)} tender`);

  return (
    <Section
      title="Tender per tahun"
      description={metric === 'award' ? 'Nilai pemenang, 2017–2023' : 'Jumlah tender, 2017–2023'}
      action={
        <ToggleGroup type="single" size="sm" variant="outline" value={metric} onValueChange={(v) => v && setMetric(v as 'award' | 'tenders')}>
          <ToggleGroupItem value="award" className="px-3 text-xs">
            Nilai
          </ToggleGroupItem>
          <ToggleGroupItem value="tenders" className="px-3 text-xs">
            Jumlah
          </ToggleGroupItem>
        </ToggleGroup>
      }
      bodyClassName="px-5 pb-5 space-y-4"
    >
      {statsQuery.loading ? (
        <ChartSkeleton height={240} />
      ) : statsQuery.error ? (
        <ErrorPanel error={statsQuery.error} onRetry={statsQuery.reload} />
      ) : chartData.length === 0 ? (
        <EmptyState title="Belum ada data tender" description="Tidak ada tender tercatat untuk instansi ini pada 2017–2023." />
      ) : (
        <>
          <ChartLegend items={CATEGORIES.map((c) => ({ label: c.label, color: c.color }))} />
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 4, right: 0, left: 0, bottom: 0 }} barCategoryGap="30%">
                <CartesianGrid vertical={false} stroke={GRID_STROKE} />
                <XAxis dataKey="year" {...axisProps} />
                <YAxis
                  {...axisProps}
                  width={52}
                  tickFormatter={(v: number) => (metric === 'award' ? `${Math.round(v / 1e9)} M` : String(v))}
                />
                <Tooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }} content={<ChartTooltip format={fmt} title={(l) => `Tahun ${l}`} total />} />
                {CATEGORIES.map((c, i) => (
                  <Bar
                    key={c.key}
                    dataKey={c.key}
                    name={c.label}
                    stackId="a"
                    fill={c.color}
                    stroke="#fff"
                    strokeWidth={1}
                    radius={i === CATEGORIES.length - 1 ? [4, 4, 0, 0] : 0}
                    isAnimationActive={false}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <AboutData notes={statsQuery.data?.notes}>
            <p>Nilai adalah penetapan pemenang, bukan kontrak atau pembayaran. Kategori 2020 tidak andal di sumber.</p>
            <OcdsAttribution />
          </AboutData>
        </>
      )}
    </Section>
  );
}

function TopSuppliersSection({ code }: { code: string }) {
  const [limit, setLimit] = useState(10);
  const q = useApiQuery(() => getInstitutionTopSuppliers(code, { from: 2017, to: 2023, limit }), [code, limit]);
  const conc = q.data?.concentration;
  const hhi = classifyHhi(conc?.hhi ?? null);

  return (
    <Section
      title="Penyedia pemenang terbesar"
      description="2017–2023"
      info="Konsentrasi mengukur seberapa terpusat nilai pemenang pada sedikit penyedia (indeks HHI: rendah < 0,15, sedang 0,15–0,25, tinggi > 0,25). Nilai tinggi tidak otomatis berarti penyimpangan."
      action={conc && conc.hhi !== null ? <Tag tone={hhi.tone}>{hhi.label}</Tag> : undefined}
    >
      {q.loading ? (
        <SkeletonRows rows={5} />
      ) : q.error ? (
        <div className="p-5">
          <ErrorPanel error={q.error} onRetry={q.reload} />
        </div>
      ) : !conc || conc.suppliers === 0 ? (
        <EmptyState title="Belum ada data penyedia" />
      ) : (
        <>
          <div className="grid grid-cols-3 border-y text-center">
            {[
              ['Penyedia', formatNumber(conc.suppliers)],
              ['Porsi teratas', formatRatioPercent(conc.top1_share)],
              ['Porsi 5 teratas', formatRatioPercent(conc.top5_share)],
            ].map(([l, v]) => (
              <div key={l} className="border-r px-3 py-3 last:border-r-0">
                <div className="text-lg font-semibold tabular-nums">{v}</div>
                <div className="text-xs text-muted-foreground">{l}</div>
              </div>
            ))}
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Penyedia</TableHead>
                <TableHead className="text-right">Menang</TableHead>
                <TableHead className="text-right">Nilai</TableHead>
                <TableHead className="pr-5 text-right">Porsi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data!.data.map((row) => (
                <TableRow key={row.supplier_id} className="cursor-pointer" onClick={() => navigateTo('penyedia', row.supplier_id)}>
                  <TableCell className="max-w-[320px] truncate pl-5 font-medium">{row.name ?? 'Nama tidak tercatat'}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(row.awards)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCompactRupiah(row.award_value)}</TableCell>
                  <TableCell className="pr-5 text-right tabular-nums text-muted-foreground">{formatRatioPercent(row.share, 1)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {conc.suppliers > limit && limit < 50 && (
            <div className="border-t px-5 py-2.5">
              <Button variant="ghost" size="sm" onClick={() => setLimit(50)}>
                Tampilkan lebih banyak
              </Button>
            </div>
          )}
        </>
      )}
    </Section>
  );
}

function RupSummarySection({ code }: { code: string }) {
  const [year, setYear] = useState('all');
  const [metric, setMetric] = useState<'pagu' | 'packages'>('pagu');
  const q = useApiQuery(() => getInstitutionRupSummary(code, { year: year === 'all' ? '' : year }), [code, year]);

  const { byJenis, byMetode, total, packages } = useMemo(() => {
    const summary = q.data?.data;
    const rows = summary?.by_jenis_metode ?? [];
    const j = new Map<string, { pagu: number; packages: number }>();
    const m = new Map<string, { pagu: number; packages: number }>();
    for (const r of rows) {
      for (const [map, key] of [
        [j, r.jenis_pengadaan ?? 'Tidak tercatat'],
        [m, r.metode ?? 'Tidak tercatat'],
      ] as const) {
        const c = map.get(key) ?? { pagu: 0, packages: 0 };
        c.pagu += r.pagu ?? 0;
        c.packages += r.packages;
        map.set(key, c);
      }
    }
    const totalPagu = summary?.pagu || rows.reduce((s, r) => s + (r.pagu ?? 0), 0);
    const tot = metric === 'pagu' ? totalPagu : (summary?.packages ?? 0);
    const toRows = (map: Map<string, { pagu: number; packages: number }>) =>
      [...map.entries()]
        .map(([label, v]) => ({ key: label, label, value: v[metric], share: tot > 0 ? v[metric] / tot : null }))
        .sort((a, b) => b.value - a.value);
    return { byJenis: toRows(j), byMetode: toRows(m), total: tot, packages: summary?.packages ?? 0 };
  }, [q.data, metric]);

  const fmt = (v: number) => (metric === 'pagu' ? formatCompactRupiah(v) : `${formatNumber(v)} paket`);

  return (
    <Section
      title="Rencana pengadaan tersimpan"
      description={packages > 0 ? `${formatNumber(packages)} paket · ${fmt(total)}` : 'SiRUP, TA 2026–2027'}
      info="Dihitung dari paket SiRUP yang sudah tersimpan di PRISM. Cakupannya parsial, jadi bukan total RUP resmi instansi."
      action={
        <>
          <Select value={year} onValueChange={setYear}>
            <SelectTrigger size="sm" className="w-28 text-xs" aria-label="Tahun anggaran">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua TA</SelectItem>
              <SelectItem value="2027">TA 2027</SelectItem>
              <SelectItem value="2026">TA 2026</SelectItem>
            </SelectContent>
          </Select>
          <ToggleGroup type="single" size="sm" variant="outline" value={metric} onValueChange={(v) => v && setMetric(v as 'pagu' | 'packages')}>
            <ToggleGroupItem value="pagu" className="px-3 text-xs">
              Pagu
            </ToggleGroupItem>
            <ToggleGroupItem value="packages" className="px-3 text-xs">
              Paket
            </ToggleGroupItem>
          </ToggleGroup>
        </>
      }
      bodyClassName="px-5 pb-5"
    >
      {q.loading ? (
        <SkeletonRows rows={4} />
      ) : q.error ? (
        <ErrorPanel error={q.error} onRetry={q.reload} />
      ) : packages === 0 ? (
        <EmptyState
          title="Belum ada paket RUP tersimpan"
          action={
            <Button variant="outline" size="sm" onClick={() => navigateTo('rup', null, { institution: code })}>
              Cari di daftar RUP
            </Button>
          }
        />
      ) : (
        <div className="space-y-5">
          <div className="grid gap-8 md:grid-cols-2">
            <div>
              <h3 className="mb-3 text-[13px] font-medium text-muted-foreground">Jenis pengadaan</h3>
              <ShareBars rows={byJenis} format={fmt} color={SERIES[0]} />
            </div>
            <div>
              <h3 className="mb-3 text-[13px] font-medium text-muted-foreground">Metode pemilihan</h3>
              <ShareBars rows={byMetode} format={fmt} color={SERIES[0]} />
            </div>
          </div>
          {q.data?.coverage && (
            <AboutData title="Cakupan data">
              <RupCoverageStrip coverage={q.data.coverage} />
            </AboutData>
          )}
        </div>
      )}
    </Section>
  );
}

function statusBadge(status: IndicatorStatus): { text: string; tone: 'red' | 'emerald' | 'slate' } {
  if (status === 'review') return { text: 'Perlu ditinjau', tone: 'red' };
  if (status === 'typical') return { text: 'Umum', tone: 'emerald' };
  return { text: 'Data kurang', tone: 'slate' };
}

function IndicatorsSection({
  loading,
  data,
  period,
}: {
  loading: boolean;
  data: Awaited<ReturnType<typeof getInstitutionIndicators>>['data'] | null;
  period: { from: number; to: number } | null;
}) {
  if (loading) {
    return (
      <Section title="Indikator pola tender">
        <SkeletonRows rows={3} />
      </Section>
    );
  }
  if (!data || data.indicators.length === 0) {
    return (
      <Section title="Indikator pola tender">
        <EmptyState title="Indikator belum tersedia" description="Instansi ini belum punya cukup data tender untuk dibandingkan." />
      </Section>
    );
  }
  return (
    <Section
      title="Indikator pola tender"
      description={`${period?.from ?? 2017}–${period?.to ?? 2023} · dibanding ${formatNumber(data.peer_count)} instansi sejenis`}
      info="“Perlu ditinjau” berarti nilai instansi ini masuk 10% teratas kelompoknya. Ini sinyal awal, bukan temuan pelanggaran."
    >
      <ul className="divide-y border-t">
        {data.indicators.map((ind) => {
          const badge = statusBadge(ind.status);
          const peer = ind.peer_median ?? 0;
          const max = Math.max(ind.value ?? 0, ind.peer_p90 ?? 0, peer, 0.0001) * 1.1;
          return (
            <li key={ind.id} className="grid gap-3 px-5 py-4 sm:grid-cols-[1fr_auto] sm:items-center">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium">{ind.label}</span>
                  <Tag tone={badge.tone}>{badge.text}</Tag>
                </div>
                {/* Value against the peer median (dark tick) and the top-10% line (red tick). */}
                <div className="relative mt-3 h-2 max-w-md rounded-full bg-muted">
                  <div
                    className="absolute inset-y-0 left-0 rounded-full"
                    style={{
                      width: `${((ind.value ?? 0) / max) * 100}%`,
                      background: ind.status === 'review' ? '#dc3c3d' : SERIES[0],
                    }}
                  />
                  <span
                    className="absolute -top-1 h-4 w-0.5 rounded bg-foreground/60"
                    style={{ left: `${(peer / max) * 100}%` }}
                    title="Median instansi sejenis"
                  />
                  {ind.peer_p90 !== null && (
                    <span
                      className="absolute -top-1 h-4 w-0.5 rounded bg-red-400"
                      style={{ left: `${(ind.peer_p90 / max) * 100}%` }}
                      title="Batas 10% teratas"
                    />
                  )}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-4 text-xs text-muted-foreground tabular-nums">
                  <span>Median sejenis {formatRatioPercent(ind.peer_median)}</span>
                  {ind.peer_p90 !== null && <span>Batas 10% teratas {formatRatioPercent(ind.peer_p90)}</span>}
                  <span>
                    {ind.numerator !== null
                      ? `${formatNumber(ind.numerator)} dari ${formatNumber(ind.denominator)} tender`
                      : `${formatNumber(ind.denominator)} tender`}
                  </span>
                </div>
              </div>
              <div className="text-2xl font-semibold tabular-nums sm:text-right">{formatRatioPercent(ind.value)}</div>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
