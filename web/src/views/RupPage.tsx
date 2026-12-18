import { useState } from 'react';
import { ArrowRight, ExternalLink, MessageSquare, Search, SlidersHorizontal, X } from 'lucide-react';
import { FIXTURE_SAMPLE_LINKS, getRupDetail, getRupFacets, getRupList } from '../services/apiClient';
import { useApiQuery, useDebouncedValue } from '../hooks/useApi';
import { formatCompactRupiah, formatDateWib, formatMonthYear, formatNumber, formatRupiah } from '../services/formatters';
import { navigateTo } from '../services/router';
import { RUP_JENIS_OPTIONS, RUP_METODE_OPTIONS } from '../types/api';
import { InstitutionFilterInput } from '../components/InstitutionFilterInput';
import {
  AboutData,
  Button,
  EmptyState,
  ErrorPanel,
  FixturePartialBanner,
  Input,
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { Label } from '../components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../components/ui/collapsible';

const ALL = 'all';
const v = (x: string) => (x === ALL ? '' : x);

export function RupPage({ kodeRup, params }: { kodeRup: string | null; params: URLSearchParams }) {
  if (kodeRup) return <RupDetailView kodeRup={kodeRup} />;
  return <RupListView params={params} />;
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Semua</SelectItem>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function RupListView({ params }: { params: URLSearchParams }) {
  const [q, setQ] = useState(params.get('q') ?? '');
  const [institution, setInstitution] = useState(params.get('institution') ?? '');
  const [year, setYear] = useState(params.get('year') || ALL);
  const [jenis, setJenis] = useState(params.get('jenis_pengadaan') || ALL);
  const [metode, setMetode] = useState(params.get('metode') || ALL);
  const [provinsi, setProvinsi] = useState(params.get('provinsi') ?? '');
  const [sumberDana, setSumberDana] = useState(params.get('sumber_dana') || ALL);
  const [sort, setSort] = useState<'newest' | 'pagu_desc'>('newest');
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(20);

  const debouncedQ = useDebouncedValue(q, 300);
  const trimmed = debouncedQ.trim();
  const isCode = /^\d{5,}$/.test(q.trim());
  const qParam = trimmed.length >= 2 && !/^\d{5,}$/.test(trimmed) ? trimmed : undefined;

  const facetsQuery = useApiQuery(() => getRupFacets({ year: v(year), institution, provinsi }), [year, institution, provinsi]);
  const facets = facetsQuery.data?.data;
  const listQuery = useApiQuery(
    () =>
      getRupList({
        q: qParam,
        institution,
        year: v(year),
        jenis_pengadaan: v(jenis),
        metode: v(metode),
        provinsi,
        sumber_dana: v(sumberDana),
        sort,
        limit,
        offset,
      }),
    [qParam, institution, year, jenis, metode, provinsi, sumberDana, sort, limit, offset]
  );

  const extraCount = [jenis, metode, sumberDana].filter((x) => x !== ALL).length;
  const anyFilter = !!(q || institution || provinsi) || year !== ALL || extraCount > 0;
  const set = <T,>(fn: (x: T) => void) => (x: T) => {
    fn(x);
    setOffset(0);
  };
  const reset = () => {
    setQ('');
    setInstitution('');
    setYear(ALL);
    setJenis(ALL);
    setMetode(ALL);
    setProvinsi('');
    setSumberDana(ALL);
    setSort('newest');
    setOffset(0);
  };
  const rows = listQuery.data?.data ?? [];

  return (
    <div>
      <PageHeader title="Rencana pengadaan" description="Paket RUP dari SiRUP, tahun anggaran 2026–2027." />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative max-w-xs min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            value={q}
            onChange={(e) => set(setQ)(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && isCode) navigateTo('rup', q.trim());
            }}
            placeholder="Nama paket atau kode RUP"
            aria-label="Cari paket RUP"
            className="bg-background pl-9"
          />
        </div>
        <InstitutionFilterInput value={institution} onChange={set(setInstitution)} placeholder="Instansi" />
        <Select value={year} onValueChange={set(setYear)}>
          <SelectTrigger className="w-32 bg-background" aria-label="Tahun anggaran">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Semua TA</SelectItem>
            <SelectItem value="2027">TA 2027</SelectItem>
            <SelectItem value="2026">TA 2026</SelectItem>
          </SelectContent>
        </Select>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" className="bg-background">
              <SlidersHorizontal />
              Filter lain
              {extraCount > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] text-primary-foreground">{extraCount}</span>}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 space-y-3">
            <FilterSelect
              label="Jenis pengadaan"
              value={jenis}
              onChange={set(setJenis)}
              options={
                facets?.jenis_pengadaan.length
                  ? facets.jenis_pengadaan.map((o) => ({ value: o.value, label: `${o.value} (${formatNumber(o.count)})` }))
                  : RUP_JENIS_OPTIONS.map((j) => ({ value: j, label: j }))
              }
            />
            <FilterSelect
              label="Metode pemilihan"
              value={metode}
              onChange={set(setMetode)}
              options={
                facets?.metode.length
                  ? facets.metode.map((o) => ({ value: o.value, label: `${o.value} (${formatNumber(o.count)})` }))
                  : RUP_METODE_OPTIONS.map((m) => ({ value: m, label: m }))
              }
            />
            {facets && facets.sumber_dana.length > 0 && (
              <FilterSelect
                label="Sumber dana"
                value={sumberDana}
                onChange={set(setSumberDana)}
                options={facets.sumber_dana.map((o) => ({ value: o.value, label: `${o.value} (${formatNumber(o.count)})` }))}
              />
            )}
          </PopoverContent>
        </Popover>
        <Select value={sort} onValueChange={(x) => set(setSort)(x as 'newest' | 'pagu_desc')}>
          <SelectTrigger className="w-36 bg-background" aria-label="Urutan">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="newest">Terbaru</SelectItem>
            <SelectItem value="pagu_desc">Pagu terbesar</SelectItem>
          </SelectContent>
        </Select>
        {provinsi && (
          <Tag tone="blue" className="h-8 px-2.5">
            {provinsi}
            <button type="button" onClick={() => set(setProvinsi)('')} aria-label="Hapus filter provinsi">
              <X className="size-3.5" />
            </button>
          </Tag>
        )}
        {anyFilter && (
          <Button variant="ghost" size="sm" onClick={reset}>
            Hapus filter
          </Button>
        )}
      </div>

      {isCode && (
        <button
          type="button"
          onClick={() => navigateTo('rup', q.trim())}
          className="mb-4 flex w-full items-center justify-between rounded-lg border border-primary/30 bg-blue-50 px-4 py-2.5 text-left text-sm dark:bg-blue-950/50"
        >
          <span>
            Buka paket RUP <span className="font-mono font-medium">{q.trim()}</span>
          </span>
          <ArrowRight className="size-4 text-primary" />
        </button>
      )}

      <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
        {listQuery.loading ? (
          <SkeletonRows rows={8} />
        ) : listQuery.error ? (
          <div className="p-5">
            <ErrorPanel error={listQuery.error} onRetry={listQuery.reload} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState title="Paket tidak ditemukan" description="Cakupan RUP di PRISM parsial. Ketik kode RUP untuk membukanya langsung dari SiRUP." />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Paket</TableHead>
                  <TableHead className="hidden md:table-cell">Metode</TableHead>
                  <TableHead className="pr-5 text-right">Pagu</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((pkg) => (
                  <TableRow key={pkg.kode_rup} className="cursor-pointer" onClick={() => navigateTo('rup', pkg.kode_rup)}>
                    <TableCell className="max-w-0 pl-5 whitespace-normal">
                      <div className="line-clamp-1 font-medium">{pkg.nama_paket ?? `Paket ${pkg.kode_rup}`}</div>
                      <div className="line-clamp-1 text-xs text-muted-foreground">
                        {pkg.institution.name ?? 'Instansi tidak tercatat'} · TA {pkg.tahun_anggaran}
                        {pkg.lokasi_provinsi ? ` · ${pkg.lokasi_provinsi}` : ''}
                      </div>
                    </TableCell>
                    <TableCell className="hidden w-44 text-[13px] text-muted-foreground md:table-cell">{pkg.metode ?? '-'}</TableCell>
                    <TableCell className="w-28 pr-5 text-right font-medium tabular-nums">{formatCompactRupiah(pkg.pagu)}</TableCell>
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

      <AboutData className="mt-4" notes={listQuery.data?.notes}>
        {listQuery.data?.coverage && <RupCoverageStrip coverage={listQuery.data.coverage} />}
        <p>
          Pagu adalah rencana, bukan kontrak atau realisasi. Data RUP di PRISM parsial, jadi jangan dijumlahkan sebagai total resmi
          instansi.
        </p>
      </AboutData>
    </div>
  );
}

function RupDetailView({ kodeRup }: { kodeRup: string }) {
  const detailQuery = useApiQuery(() => getRupDetail(kodeRup), [kodeRup]);
  const back = { label: 'Daftar RUP', onClick: () => navigateTo('rup') };

  if (detailQuery.loading) return <PageSkeleton />;
  if (detailQuery.error || !detailQuery.data) {
    return (
      <div>
        <PageHeader title={`Paket RUP ${kodeRup}`} back={back} />
        <ErrorPanel error={detailQuery.error!} onRetry={detailQuery.reload} />
      </div>
    );
  }

  const res = detailQuery.data;
  const d = res.detail;
  const pkg = res.package;

  if (res.detail_status === 'not_found' && !pkg) {
    return (
      <div>
        <PageHeader title={`Paket RUP ${res.kode_rup}`} back={back} />
        <Section>
          <EmptyState
            title="Kode RUP tidak ditemukan di SiRUP"
            description="Pastikan kodenya benar (angka saja)."
            action={
              <Button variant="outline" size="sm" onClick={() => navigateTo('rup', FIXTURE_SAMPLE_LINKS.rupWithOcds)}>
                Lihat contoh paket
              </Button>
            }
          />
        </Section>
      </div>
    );
  }

  const title = d?.nama_paket ?? pkg?.nama_paket ?? `Paket RUP ${res.kode_rup}`;
  const totalPagu = d?.total_pagu ?? pkg?.pagu ?? null;
  const ta = d?.tahun_anggaran ?? pkg?.tahun_anggaran ?? null;
  const schedule: Array<[string, { mulai: string | null; akhir: string | null } | null | undefined]> = d
    ? [
        ['Pemilihan', d.jadwal_pemilihan],
        ['Kontrak', d.jadwal_kontrak],
        ['Pemanfaatan', d.pemanfaatan],
      ]
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        back={back}
        eyebrow={
          <>
            {ta && <Tag tone="blue">TA {ta}</Tag>}
            {(d?.is_pdn ?? pkg?.is_pdn) && <Tag tone="emerald">PDN</Tag>}
            {(d?.is_umk ?? pkg?.is_umk) && <Tag>UMK</Tag>}
            {d?.pra_dipa && <Tag tone="amber">Pra-DIPA</Tag>}
          </>
        }
        title={title}
        description={d?.kldi_name ?? pkg?.institution.name ?? undefined}
        actions={
          <>
            <Button variant="outline" size="sm" asChild>
              <a href={res.links.sirup} target="_blank" rel="noreferrer">
                SiRUP
                <ExternalLink />
              </a>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigateTo('forum', null, { new: '1', entity_type: 'rup', entity_id: res.kode_rup, entity_label: title })}
            >
              <MessageSquare />
              Diskusikan
            </Button>
          </>
        }
      />

      {res._fixturePartial && <FixturePartialBanner />}
      {res.detail_status === 'unavailable' && !res._fixturePartial && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          <span>SiRUP sedang tidak bisa dihubungi; menampilkan ringkasan tersimpan.</span>
          <Button size="sm" variant="outline" onClick={detailQuery.reload}>
            Coba lagi
          </Button>
        </div>
      )}

      <StatGrid className="lg:grid-cols-3">
        <Stat label="Pagu" value={formatCompactRupiah(totalPagu)} tone="primary" hint={formatRupiah(totalPagu)} info="Rencana anggaran paket. Bukan nilai kontrak atau realisasi." />
        <Stat label="Metode pemilihan" value={<span className="text-lg">{d?.metode_pemilihan ?? pkg?.metode ?? '-'}</span>} hint={d?.volume ? `Volume ${d.volume}` : undefined} />
        <Stat
          label="Diumumkan"
          value={<span className="text-lg">{d?.tanggal_umumkan ?? '-'}</span>}
          hint={pkg?.pemilihan_month ? `Pemilihan ${formatMonthYear(pkg.pemilihan_month)}` : undefined}
        />
      </StatGrid>

      {res.ocds.tenders.length > 0 && (
        <Section title="Tender terkait" description="Terhubung lewat kode RUP ke data tender OCDS.">
          <ul className="divide-y border-t">
            {res.ocds.tenders.map((t) => (
              <li key={t.ocid}>
                <button
                  type="button"
                  onClick={() => navigateTo('tender', t.ocid)}
                  className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left hover:bg-muted/50"
                >
                  <span className="line-clamp-1 text-sm font-medium text-primary">{t.title ?? 'Detail tender'}</span>
                  <span className="shrink-0 text-sm tabular-nums">{formatCompactRupiah(t.award_value)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {d && (
        <div className="grid items-start gap-4 lg:grid-cols-[1fr_340px]">
          <Section title="Uraian pekerjaan" bodyClassName="px-5 pb-5 space-y-4">
            <p className="text-sm leading-relaxed whitespace-pre-line">{d.uraian ?? 'Tidak ada uraian.'}</p>
            {d.spesifikasi && <More label="Spesifikasi">{<pre className="font-sans text-sm leading-relaxed whitespace-pre-wrap">{d.spesifikasi}</pre>}</More>}
            {d.sumber_dana.length > 0 && (
              <More label={`Sumber dana (${d.sumber_dana.length})`}>
                <ul className="space-y-2 text-sm">
                  {d.sumber_dana.map((sd, i) => (
                    <li key={i} className="flex items-baseline justify-between gap-3">
                      <span>
                        {sd.sumber_dana ?? '-'}
                        {sd.mak && <span className="ml-2 font-mono text-xs text-muted-foreground">{sd.mak}</span>}
                      </span>
                      <span className="shrink-0 tabular-nums">{formatRupiah(sd.pagu)}</span>
                    </li>
                  ))}
                </ul>
              </More>
            )}
          </Section>

          <Section bodyClassName="divide-y">
            <div className="space-y-1 px-5 py-4">
              <div className="text-xs text-muted-foreground">Instansi</div>
              {pkg?.institution.code ? (
                <button type="button" onClick={() => navigateTo('instansi', pkg.institution.code)} className="text-left text-sm font-medium text-primary hover:underline">
                  {d.kldi_name ?? pkg.institution.name}
                </button>
              ) : (
                <div className="text-sm font-medium">{d.kldi_name ?? '-'}</div>
              )}
              <div className="text-sm text-muted-foreground">{d.satker_name ?? pkg?.satker.name ?? ''}</div>
            </div>
            <div className="space-y-1 px-5 py-4">
              <div className="text-xs text-muted-foreground">Lokasi</div>
              {d.lokasi.length === 0 ? (
                <div className="text-sm">-</div>
              ) : (
                d.lokasi.slice(0, 3).map((loc, i) => (
                  <div key={i} className="text-sm">
                    {[loc.kabupaten_kota, loc.provinsi].filter(Boolean).join(', ') || '-'}
                    {loc.detail && <div className="text-xs text-muted-foreground">{loc.detail}</div>}
                  </div>
                ))
              )}
            </div>
            <div className="space-y-2 px-5 py-4">
              <div className="text-xs text-muted-foreground">Jadwal rencana</div>
              {schedule.map(([label, r]) => (
                <div key={label} className="flex justify-between gap-3 text-sm">
                  <span className="text-muted-foreground">{label}</span>
                  <span className="text-right">{r?.mulai || r?.akhir ? `${r.mulai ?? '?'} – ${r.akhir ?? '?'}` : '-'}</span>
                </div>
              ))}
            </div>
          </Section>
        </div>
      )}

      <AboutData notes={res.notes} provenance={pkg?.provenance}>
        {d?.fetched_at && <p>Detail diambil dari SiRUP {formatDateWib(d.fetched_at, true)}.</p>}
      </AboutData>
    </div>
  );
}

function More({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Collapsible className="group/more border-t pt-3">
      <CollapsibleTrigger className="inline-flex items-center gap-1 text-[13px] font-medium text-muted-foreground hover:text-foreground">
        {label}
        <ArrowRight className="size-3.5 transition-transform group-data-[state=open]/more:rotate-90" aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-3 data-[state=open]:animate-fade-up">{children}</CollapsibleContent>
    </Collapsible>
  );
}
