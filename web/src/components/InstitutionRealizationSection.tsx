import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { getInstitutionRealization, invalidateApiCache } from '../services/apiClient';
import { useApiQuery } from '../hooks/useApi';
import {
  formatCompactRupiah,
  formatDateWib,
  formatNumber,
  formatRatioPercent,
  sumberTransaksiTone,
} from '../services/formatters';
import { navigateTo } from '../services/router';
import type { RealizationGroup } from '../types/api';
import { AboutData, Button, EmptyState, ErrorPanel, Section, SkeletonRows, StatsSkeleton, Tag } from './ui';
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
        <StatsSkeleton />
        <Section title="Realisasi per paket">
          <SkeletonRows rows={4} />
        </Section>
      </div>
    );
  }
  if (query.error) return <ErrorPanel error={query.error} onRetry={query.reload} />;

  const d = query.data!.data;
  if (!d.loaded) {
    const busy = harvest.state.kind !== 'unavailable' && harvest.state.kind !== 'idle';
    return busy ? (
      <HarvestStatusPanel state={harvest.state} onRetry={harvest.retry} kind="scope" />
    ) : (
      <Section>
        <EmptyState
          title="Realisasi instansi ini belum tersedia"
          action={
            <Button variant="outline" size="sm" onClick={() => navigateTo('realisasi')}>
              Lihat instansi yang sudah ada
            </Button>
          }
        />
      </Section>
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
