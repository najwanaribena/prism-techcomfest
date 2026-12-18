import { useState } from 'react';
import { ArrowRight, ExternalLink, MessageSquare, Search, X } from 'lucide-react';
import { FIXTURE_SAMPLE_LINKS, getTenderDetail, getTenders } from '../services/apiClient';
import { useApiQuery, useDebouncedValue } from '../hooks/useApi';
import { formatCategoryLabel, formatCompactRupiah, formatDateWib, formatRupiah, formatSignedPercent } from '../services/formatters';
import { navigateTo } from '../services/router';
import { TENDER_CATEGORY_LABELS, type TenderCategory } from '../types/api';
import { InstitutionFilterInput } from '../components/InstitutionFilterInput';
import {
  AboutData,
  Button,
  DateQualityBadge,
  EmptyState,
  ErrorPanel,
  FixturePartialBanner,
  InfoTip,
  Input,
  OcdsAttribution,
  PageHeader,
  PageSkeleton,
  PaginationBar,
  Section,
  SkeletonRows,
  Tag,
} from '../components/ui';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { cn } from '@/lib/utils';

const YEARS = [2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016, 2015, 2014];
const ALL = 'all';

export function TendersPage({ ocid, params }: { ocid: string | null; params: URLSearchParams }) {
  if (ocid) return <TenderDetailView ocid={ocid} />;
  return <TenderListView params={params} />;
}

function TenderListView({ params }: { params: URLSearchParams }) {
  const [q, setQ] = useState(params.get('q') ?? '');
  const [institution, setInstitution] = useState(params.get('institution') ?? '');
  const [supplier, setSupplier] = useState(params.get('supplier') ?? '');
  const [year, setYear] = useState(params.get('year') || ALL);
  const [category, setCategory] = useState<string>(params.get('category') || ALL);
  const [sort, setSort] = useState<'date_desc' | 'date_asc' | 'award_desc'>('date_desc');
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(20);

  const debouncedQ = useDebouncedValue(q, 300);
  const qParam = debouncedQ.trim().length >= 2 ? debouncedQ.trim() : undefined;

  const listQuery = useApiQuery(
    () =>
      getTenders({
        q: qParam,
        institution,
        supplier,
        year: year === ALL ? '' : year,
        category: (category === ALL ? '' : category) as TenderCategory | '',
        sort,
        limit,
        offset,
      }),
    [qParam, institution, supplier, year, category, sort, limit, offset]
  );

  const set = <T,>(fn: (x: T) => void) => (x: T) => {
    fn(x);
    setOffset(0);
  };
  const anyFilter = !!(q || institution || supplier) || year !== ALL || category !== ALL;
  const reset = () => {
    setQ('');
    setInstitution('');
    setSupplier('');
    setYear(ALL);
    setCategory(ALL);
    setSort('date_desc');
    setOffset(0);
  };
  const rows = listQuery.data?.data ?? [];

  return (
    <div>
      <PageHeader title="Tender" description="Tender dan pemenangnya, 2014–2023 (data OCDS)." />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative max-w-xs min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            value={q}
            onChange={(e) => set(setQ)(e.target.value)}
            placeholder="Judul tender"
            aria-label="Cari judul tender"
            className="bg-background pl-9"
          />
        </div>
        <InstitutionFilterInput value={institution} onChange={set(setInstitution)} placeholder="Instansi" />
        <Select value={year} onValueChange={set(setYear)}>
          <SelectTrigger className="w-32 bg-background" aria-label="Tahun">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Semua tahun</SelectItem>
            {YEARS.map((y) => (
              <SelectItem key={y} value={String(y)}>
                {y === 2024 ? '2024 (sebagian)' : y}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={category} onValueChange={set(setCategory)}>
          <SelectTrigger className="w-40 bg-background" aria-label="Kategori">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Semua kategori</SelectItem>
            {(Object.keys(TENDER_CATEGORY_LABELS) as TenderCategory[]).map((k) => (
              <SelectItem key={k} value={k}>
                {TENDER_CATEGORY_LABELS[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={sort} onValueChange={(x) => set(setSort)(x as typeof sort)}>
          <SelectTrigger className="w-36 bg-background" aria-label="Urutan">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="date_desc">Terbaru</SelectItem>
            <SelectItem value="award_desc">Nilai terbesar</SelectItem>
            <SelectItem value="date_asc">Terlama</SelectItem>
          </SelectContent>
        </Select>
        {supplier && (
          <Tag tone="blue" className="h-8 px-2.5">
            Penyedia {supplier}
            <button type="button" onClick={() => set(setSupplier)('')} aria-label="Hapus filter penyedia">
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

      <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
        {listQuery.loading ? (
          <SkeletonRows rows={8} />
        ) : listQuery.error ? (
          <div className="p-5">
            <ErrorPanel error={listQuery.error} onRetry={listQuery.reload} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState title="Tender tidak ditemukan" description="Coba ubah kata kunci atau filter." />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Tender</TableHead>
                  <TableHead className="hidden lg:table-cell">Pemenang</TableHead>
                  <TableHead className="pr-5 text-right md:pr-2">Nilai</TableHead>
                  <TableHead className="hidden pr-5 text-right md:table-cell">Tanggal</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((t) => (
                  <TableRow key={t.ocid} className="cursor-pointer" onClick={() => navigateTo('tender', t.ocid)}>
                    <TableCell className="max-w-0 pl-5 whitespace-normal">
                      <div className="line-clamp-1 font-medium">{t.title ?? 'Tanpa judul'}</div>
                      <div className="line-clamp-1 text-xs text-muted-foreground">
                        {t.buyer.name ?? 'Instansi tidak tercatat'} · {formatCategoryLabel(t.main_category)}
                      </div>
                    </TableCell>
                    <TableCell className="hidden w-56 max-w-56 text-[13px] lg:table-cell">
                      {t.suppliers.length === 0 ? (
                        <span className="text-muted-foreground">-</span>
                      ) : t.suppliers.length > 1 ? (
                        <Tag tone="blue" title={t.suppliers.map((s) => s.name ?? '?').join(', ')}>
                          Konsorsium ({t.suppliers.length})
                        </Tag>
                      ) : (
                        <span className="line-clamp-1 whitespace-normal">{t.suppliers[0].name ?? 'Nama tidak tercatat'}</span>
                      )}
                    </TableCell>
                    <TableCell className="w-28 pr-5 text-right font-medium tabular-nums md:pr-2">{formatCompactRupiah(t.award_value)}</TableCell>
                    <TableCell className="hidden w-32 pr-5 text-right text-[13px] text-muted-foreground tabular-nums md:table-cell">
                      {t.date_quality === 'ok' ? formatDateWib(t.award_date ?? t.release_date) : <DateQualityBadge quality={t.date_quality} />}
                    </TableCell>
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
        <p>
          Nilai pemenang adalah nilai saat penetapan pemenang, bukan nilai kontrak atau pembayaran. Data 2024 belum lengkap; kategori
          tahun 2020 kurang andal.
        </p>
        <OcdsAttribution />
      </AboutData>
    </div>
  );
}

function TenderDetailView({ ocid }: { ocid: string }) {
  const detailQuery = useApiQuery(() => getTenderDetail(ocid), [ocid]);
  const back = { label: 'Daftar tender', onClick: () => navigateTo('tender') };

  if (detailQuery.loading) return <PageSkeleton />;
  if (detailQuery.error || !detailQuery.data) {
    return (
      <div>
        <PageHeader title="Tender" back={back} />
        <ErrorPanel error={detailQuery.error!} onRetry={detailQuery.reload} />
      </div>
    );
  }

  const t = detailQuery.data;
  const planBudget = t.plan?.budget_amount ?? null;
  const awardVsPagu = planBudget && planBudget > 0 && t.award_value !== null ? ((t.award_value - planBudget) / planBudget) * 100 : null;

  const steps = [
    {
      label: 'Rencana (pagu)',
      value: planBudget,
      sub: t.plan ? `TA ${t.plan.budget_year ?? '-'}${t.plan.budget_source ? ` · ${t.plan.budget_source}` : ''}` : 'Tidak tersedia',
      info: undefined as string | undefined,
      action: t.kode_rup ? () => navigateTo('rup', t.kode_rup) : undefined,
    },
    {
      label: 'Perkiraan HPS',
      value: t.tender_min_value,
      sub: `Diumumkan ${formatDateWib(t.date_published ?? t.release_date)}`,
      info: 'Dugaan HPS dari sumber OCDS; belum dikonfirmasi penerbit.',
      action: undefined,
    },
    {
      label: 'Nilai pemenang',
      value: t.award_value,
      sub: `Ditetapkan ${formatDateWib(t.award_date)}`,
      info: 'Nilai saat penetapan pemenang, bukan kontrak atau pembayaran.',
      action: undefined,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        back={back}
        eyebrow={
          <>
            <Tag tone="blue">{formatCategoryLabel(t.main_category)}</Tag>
            {t.status && <Tag>{t.status}</Tag>}
            {t.date_quality !== 'ok' && <DateQualityBadge quality={t.date_quality} />}
          </>
        }
        title={t.title ?? 'Tanpa judul'}
        description={t.buyer.name ?? undefined}
        actions={
          <>
            {t.links.sirup && (
              <Button variant="outline" size="sm" asChild>
                <a href={t.links.sirup} target="_blank" rel="noreferrer">
                  SiRUP
                  <ExternalLink />
                </a>
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigateTo('forum', null, { new: '1', entity_type: 'tender', entity_id: t.ocid, entity_label: t.title ?? t.ocid })}
            >
              <MessageSquare />
              Diskusikan
            </Button>
          </>
        }
      />

      {t._fixturePartial && (
        <FixturePartialBanner
          sampleHint={
            <button type="button" onClick={() => navigateTo('tender', FIXTURE_SAMPLE_LINKS.tenderOcid)} className="font-medium underline">
              Lihat contoh lengkap
            </button>
          }
        />
      )}

      {/* Plan → estimate → award, three value types kept apart. */}
      <Section title="Dari rencana ke pemenang" bodyClassName="px-5 pb-5">
        <ol className="grid gap-3 md:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s.label} className="relative rounded-lg border bg-muted/30 p-4">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span
                  className={cn(
                    'flex size-5 items-center justify-center rounded-full text-[11px] font-semibold',
                    i === 2 ? 'bg-primary text-primary-foreground' : 'bg-zinc-200 text-zinc-700'
                  )}
                >
                  {i + 1}
                </span>
                {s.label}
                {s.info && <InfoTip>{s.info}</InfoTip>}
              </div>
              <div className={cn('mt-2 text-xl font-semibold tabular-nums', i === 2 && 'text-primary')} title={formatRupiah(s.value)}>
                {formatCompactRupiah(s.value)}
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">{s.sub}</div>
              {s.action && (
                <button type="button" onClick={s.action} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                  Buka paket RUP <ArrowRight className="size-3" />
                </button>
              )}
              {i < 2 && (
                <ArrowRight className="absolute top-1/2 -right-[18px] z-10 hidden size-4 -translate-y-1/2 text-muted-foreground md:block" aria-hidden="true" />
              )}
            </li>
          ))}
        </ol>
        {awardVsPagu !== null && (
          <p className="mt-3 text-sm text-muted-foreground">
            Nilai pemenang{' '}
            <span className="font-medium text-foreground tabular-nums">{formatSignedPercent(awardVsPagu)}</span> dibanding pagu rencana.
          </p>
        )}
      </Section>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section title={t.suppliers.length > 1 ? `Pemenang · konsorsium (${t.suppliers.length})` : 'Pemenang'}>
          {t.suppliers.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-muted-foreground">Tidak ada penyedia tercatat.</p>
          ) : (
            <ul className="divide-y border-t">
              {t.suppliers.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => navigateTo('penyedia', s.id)}
                    className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left text-sm hover:bg-muted/50"
                  >
                    <span className="font-medium">{s.name ?? 'Nama tidak tercatat'}</span>
                    <ArrowRight className="size-4 text-muted-foreground" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Pembeli" bodyClassName="px-5 pb-5">
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">Instansi</dt>
              <dd>
                {t.buyer.institution_code ? (
                  <button type="button" onClick={() => navigateTo('instansi', t.buyer.institution_code)} className="text-left font-medium text-primary hover:underline">
                    {t.buyer.name}
                  </button>
                ) : (
                  (t.buyer.name ?? 'Tidak tercatat di sumber')
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Satuan kerja</dt>
              <dd>{t.buyer.unit_name ?? '-'}</dd>
            </div>
            <div>
              <dt className="flex items-center gap-1 text-xs text-muted-foreground">
                LPSE pelaksana <InfoTip>LPSE yang menjalankan tender; bukan selalu instansi pembeli.</InfoTip>
              </dt>
              <dd className="text-muted-foreground">{t.procuring_entity_name ?? '-'}</dd>
            </div>
          </dl>
        </Section>
      </div>

      <AboutData notes={t.notes} provenance={t.provenance}>
        {t.item_classification && t.item_classification !== 'kgr_nama' && <p>Klasifikasi sumber: {t.item_classification}</p>}
        <OcdsAttribution />
      </AboutData>
    </div>
  );
}
