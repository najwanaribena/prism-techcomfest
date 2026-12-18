import { useState } from 'react';
import { getInstitutionRankings } from '../services/apiClient';
import { useApiQuery } from '../hooks/useApi';
import { formatCompactRupiah, formatDateWib, formatInstitutionKind, formatNumber, formatRatioPercent } from '../services/formatters';
import { navigateTo } from '../services/router';
import { INSTITUTION_KIND_OPTIONS, type InstitutionKind, type RankingMetric } from '../types/api';
import { InstitutionLogo } from '../components/InstitutionLogo';
import { AboutData, Button, EmptyState, ErrorPanel, PageHeader, PaginationBar, SkeletonRows } from '../components/ui';
import { ToggleGroup, ToggleGroupItem } from '../components/ui/toggle-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { SERIES } from '../components/charts';

const ALL = 'all';
const YEAR = 2025;

export function RankingsPage({ params }: { params: URLSearchParams }) {
  const [kind, setKind] = useState<string>(params.get('kind') || ALL);
  const [metric, setMetric] = useState<RankingMetric>(params.get('metric') === 'pdn_share' ? 'pdn_share' : 'realization_ratio');
  const [order, setOrder] = useState<'desc' | 'asc'>(params.get('order') === 'asc' ? 'asc' : 'desc');
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(20);

  const query = useApiQuery(
    () =>
      getInstitutionRankings({
        year: YEAR,
        kind: (kind === ALL ? '' : kind) as InstitutionKind | '',
        metric,
        order,
        limit,
        offset,
      }),
    [kind, metric, order, limit, offset]
  );
  const rows = query.data?.data ?? [];
  // Bars share one scale per page; values above 100% are possible (budget changes, timing).
  const max = Math.max(1, ...rows.map((r) => r[metric] ?? 0));
  const color = metric === 'pdn_share' ? SERIES[2] : SERIES[0];

  return (
    <div>
      <PageHeader title="Peringkat instansi" description={`Bandingkan instansi berdasarkan data resmi LKPP ${YEAR}.`} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <ToggleGroup
          type="single"
          variant="outline"
          value={metric}
          onValueChange={(v) => {
            if (!v) return;
            setMetric(v as RankingMetric);
            setOffset(0);
          }}
          className="bg-background"
        >
          <ToggleGroupItem value="realization_ratio" className="px-4">
            Realisasi ÷ rencana
          </ToggleGroupItem>
          <ToggleGroupItem value="pdn_share" className="px-4">
            Produk dalam negeri
          </ToggleGroupItem>
        </ToggleGroup>
        <Select
          value={kind}
          onValueChange={(v) => {
            setKind(v);
            setOffset(0);
          }}
        >
          <SelectTrigger className="w-44 bg-background" aria-label="Jenis instansi">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Semua jenis</SelectItem>
            {INSTITUTION_KIND_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={order}
          onValueChange={(v) => {
            setOrder(v as 'desc' | 'asc');
            setOffset(0);
          }}
        >
          <SelectTrigger className="w-36 bg-background" aria-label="Urutan">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="desc">Tertinggi</SelectItem>
            <SelectItem value="asc">Terendah</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
        {query.loading ? (
          <SkeletonRows rows={8} />
        ) : query.error ? (
          <div className="p-5">
            <ErrorPanel error={query.error} onRetry={query.reload} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            title="Belum ada data untuk filter ini"
            action={
              kind !== ALL ? (
                <Button size="sm" variant="outline" onClick={() => setKind(ALL)}>
                  Semua jenis
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12 pl-5 text-right">#</TableHead>
                  <TableHead>Instansi</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Rencana</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Realisasi</TableHead>
                  <TableHead className="w-[34%] pr-5">{metric === 'pdn_share' ? 'Porsi produk dalam negeri' : 'Realisasi ÷ rencana'}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => {
                  const v = r[metric];
                  return (
                    <TableRow key={r.code} className="cursor-pointer" onClick={() => navigateTo('instansi', r.code)}>
                      <TableCell className="pl-5 text-right text-muted-foreground tabular-nums">{r.rank ?? '-'}</TableCell>
                      <TableCell className="max-w-0 whitespace-normal">
                        <div className="flex items-center gap-2.5">
                          <InstitutionLogo code={r.code} name={r.name} size="sm" />
                          <div className="min-w-0">
                            <div className="line-clamp-1 font-medium">{r.name}</div>
                            <div className="text-xs text-muted-foreground">{formatInstitutionKind(r.kind)}</div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="hidden w-28 text-right text-muted-foreground tabular-nums md:table-cell">
                        {formatCompactRupiah(r.rup_value)}
                      </TableCell>
                      <TableCell className="hidden w-28 text-right tabular-nums md:table-cell">{formatCompactRupiah(r.realization_value)}</TableCell>
                      <TableCell className="pr-5">
                        <div className="flex items-center gap-3">
                          <div className="h-2 flex-1 rounded-full bg-muted">
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${v === null ? 0 : Math.max(1.5, (v / max) * 100)}%`, background: color }}
                            />
                          </div>
                          <span className="w-14 text-right font-medium tabular-nums">{formatRatioPercent(v)}</span>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <PaginationBar
              total={query.data!.meta.total}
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

      <AboutData className="mt-4" notes={query.data?.notes}>
        <p>
          Ini perbandingan deskriptif, bukan skor kinerja. Rasio bisa melebihi 100% karena perubahan anggaran atau waktu pencatatan.
          Sumber: Portal Satu Data LKPP.
        </p>
        {query.data?.coverage && (
          <p>
            {formatNumber(query.data.coverage.linked)} dari {formatNumber(query.data.coverage.institutions_in_source)} instansi di sumber
            tersambung ke kode K/L/PD
            {query.data.coverage.fetched_at ? `, diambil ${formatDateWib(query.data.coverage.fetched_at, true)}` : ''}.
          </p>
        )}
      </AboutData>
    </div>
  );
}
