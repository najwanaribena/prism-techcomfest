import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { getInstitutionRealization, invalidateApiCache } from '../services/apiClient';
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
import type { RealizationGroup } from '../types/api';
import { Button, DataNotes, ErrorPanel, SkeletonRows, Tag } from './ui';
import { HarvestStatusPanel, useHarvestRequest } from './InaprocHarvestStatus';

const BAR_COLORS = ['#2563EB', '#0284C7', '#0D9488', '#7C3AED', '#D97706', '#64748B'];

/** "Realisasi per paket" block on an institution profile (Data INAPROC, §8.5 of the API contract). */
export function InstitutionRealizationSection({ code }: { code: string }) {
  const [year, setYear] = useState('');
  const query = useApiQuery(() => getInstitutionRealization(code, { year }), [code, year]);
  // Not loaded yet: queue an on-demand harvest of this institution's table right away, and reload
  // this section when it is done.
  const notLoaded = query.data ? !query.data.data.loaded : false;
  const harvest = useHarvestRequest(
    notLoaded ? (year ? { institution: code, year: Number(year) } : { institution: code }) : null,
    () => {
      invalidateApiCache(`/institutions/${code}/realization`);
      invalidateApiCache('/realization');
      query.reload();
    }
  );

  const header = (
    <div>
      <h2 className="text-base font-semibold text-foreground">
        Realisasi per paket (Data INAPROC{query.data?.data.year ? ` ${query.data.data.year}` : ''})
      </h2>
      <p className="text-xs text-muted-foreground">
        Paket dan pesanan yang tercatat terealisasi: e-Katalog, tender, non tender, pencatatan.
        Nilai adalah nilai tercatat, bukan nilai kontrak.
      </p>
    </div>
  );

  if (query.loading) {
    return (
      <section className="panel overflow-hidden">
        <div className="border-b border-border bg-muted/40 px-5 py-4">{header}</div>
        <SkeletonRows rows={3} />
      </section>
    );
  }
  if (query.error) {
    return (
      <section className="panel overflow-hidden">
        <div className="border-b border-border bg-muted/40 px-5 py-4">{header}</div>
        <div className="p-5">
          <ErrorPanel error={query.error} onRetry={query.reload} />
        </div>
      </section>
    );
  }

  const d = query.data!.data;
  if (!d.loaded) {
    return (
      <section className="panel overflow-hidden">
        <div className="border-b border-border bg-muted/40 px-5 py-4">{header}</div>
        {harvest.state.kind !== 'unavailable' && harvest.state.kind !== 'idle' ? (
          <div className="p-5">
            <HarvestStatusPanel
              state={harvest.state}
              onRetry={harvest.retry}
              what="realisasi instansi ini"
            />
          </div>
        ) : (
          <div className="px-5 py-8 text-center text-sm text-muted-foreground">
            Data realisasi per paket belum dimuat untuk instansi ini.
            <button
              type="button"
              onClick={() => navigateTo('realisasi')}
              className="mt-1 block w-full text-xs font-medium text-blue-600 hover:underline"
            >
              Lihat instansi yang sudah dimuat
            </button>
          </div>
        )}
      </section>
    );
  }

  const downloadedAt = query.data!.coverage.reduce<string | null>(
    (latest, c) => (c.downloaded_at && (!latest || c.downloaded_at > latest) ? c.downloaded_at : latest),
    null
  );
  const cmp = d.lkpp_comparison;

  return (
    <section className="panel overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border bg-muted/40 px-5 py-4">
        {header}
        <div className="flex flex-wrap items-center gap-2">
          {d.available_years.length > 1 && (
            <select
              value={year || String(d.year ?? '')}
              onChange={(e) => setYear(e.target.value)}
              aria-label="Tahun realisasi"
              className="control-input h-8 px-2.5 text-xs"
            >
              {d.available_years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          )}
          <Button
            size="sm"
            onClick={() =>
              navigateTo('realisasi', null, { institution: d.institution.code, year: d.year ?? undefined })
            }
          >
            Lihat semua paket <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <dl className="grid grid-cols-2 divide-x divide-slate-200 border-b border-slate-200 lg:grid-cols-4">
        <div className="p-4">
          <dt className="text-xs text-slate-500">Nilai tercatat</dt>
          <dd className="mt-0.5 text-lg font-bold text-blue-700 tabular-nums" title={formatRupiah(d.total_nilai)}>
            {formatCompactRupiah(d.total_nilai)}
          </dd>
        </div>
        <div className="p-4">
          <dt className="text-xs text-slate-500">Paket / pesanan</dt>
          <dd className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">{formatNumber(d.orders)}</dd>
          <dd className="text-[11px] text-slate-500 tabular-nums">{formatNumber(d.lines)} baris</dd>
        </div>
        <div className="border-t border-slate-200 p-4 lg:border-t-0">
          <dt className="text-xs text-slate-500">Porsi produk dalam negeri (PDN)</dt>
          <dd className="mt-0.5 text-lg font-bold text-emerald-700 tabular-nums">
            {formatRatioPercent(d.pdn_share)}
          </dd>
          <dd className="text-[11px] text-slate-500 tabular-nums" title={formatRupiah(d.nilai_pdn)}>
            {formatCompactRupiah(d.nilai_pdn)}
          </dd>
        </div>
        <div className="border-t border-slate-200 p-4 lg:border-t-0">
          <dt className="text-xs text-slate-500">
            Dibanding realisasi LKPP{cmp ? ` ${cmp.year}` : ''}
          </dt>
          <dd className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
            {cmp ? formatRatioPercent(cmp.loaded_share) : '-'}
          </dd>
          <dd className="text-[11px] text-slate-500" title={cmp ? formatRupiah(cmp.lkpp_realization_value) : undefined}>
            {cmp
              ? `dari ${formatCompactRupiah(cmp.lkpp_realization_value)} (agregat LKPP)`
              : 'Agregat LKPP tahun ini tidak tersedia'}
          </dd>
        </div>
      </dl>

      <div className="grid grid-cols-1 gap-6 p-5 lg:grid-cols-2">
        <GroupBars title="Menurut sumber transaksi" groups={d.by_sumber_transaksi} total={d.total_nilai} withTag />
        <GroupBars title="Menurut jenis pengadaan" groups={d.by_jenis_pengadaan} total={d.total_nilai} />
      </div>

      {d.top_suppliers.length > 0 && (
        <div className="border-t border-slate-200">
          <div className="px-5 pt-4">
            <h3 className="text-xs font-semibold text-slate-700">Penyedia dengan nilai tercatat terbesar</h3>
            <p className="text-[11px] text-slate-500">
              Dikelompokkan berdasarkan nama di sumber (INAPROC tidak menyertakan ID penyedia), jadi
              satu badan usaha bisa muncul dengan ejaan berbeda.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="mt-2 w-full min-w-[520px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-y border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-5 py-2.5">Penyedia</th>
                  <th className="px-4 py-2.5 text-right">Paket</th>
                  <th className="px-4 py-2.5 text-right">Nilai tercatat</th>
                  <th className="px-5 py-2.5 text-right">Porsi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {d.top_suppliers.map((s) => (
                  <tr
                    key={s.name}
                    onClick={() =>
                      navigateTo('realisasi', null, {
                        institution: d.institution.code,
                        year: d.year ?? undefined,
                        supplier: s.name,
                      })
                    }
                    className="cursor-pointer transition-colors hover:bg-blue-50/40"
                    title="Lihat paket penyedia ini"
                  >
                    <td className="px-5 py-2.5 font-medium text-slate-900">{s.name}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{formatNumber(s.orders)}</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums" title={formatRupiah(s.total_nilai)}>
                      {formatCompactRupiah(s.total_nilai)}
                    </td>
                    <td className="px-5 py-2.5 text-right tabular-nums text-slate-700">
                      {formatRatioPercent(s.share, 2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="space-y-2 border-t border-border bg-muted/30 px-5 py-3">
        <p className="text-xs text-muted-foreground">
          Sumber: Data INAPROC (LKPP), tabel Realisasi
          {downloadedAt ? `, diambil ${formatDateWib(downloadedAt, true)}` : ''}. Persentase terhadap
          LKPP membandingkan total yang dimuat dengan agregat realisasi resmi instansi pada tahun yang
          sama, sebagai ukuran kelengkapan data.
        </p>
        <DataNotes notes={query.data!.notes} />
      </div>
    </section>
  );
}

function GroupBars({
  title,
  groups,
  total,
  withTag = false,
}: {
  title: string;
  groups: RealizationGroup[];
  total: number | null;
  withTag?: boolean;
}) {
  const sorted = [...groups].sort((a, b) => (b.total_nilai ?? 0) - (a.total_nilai ?? 0));
  return (
    <div className="space-y-3">
      <h3 className="text-xs font-semibold text-slate-700">{title}</h3>
      {sorted.length === 0 ? (
        <p className="text-xs text-slate-500">Tidak ada data.</p>
      ) : (
        <div className="space-y-3">
          {sorted.map((g, i) => {
            const share = total && total > 0 ? ((g.total_nilai ?? 0) / total) * 100 : 0;
            const label = g.value ?? 'Tidak tercatat';
            return (
              <div key={label} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-medium text-slate-800">
                    {withTag ? <Tag tone={sumberTransaksiTone(g.value)}>{label}</Tag> : label}
                  </span>
                  <span className="shrink-0 tabular-nums text-slate-600">
                    <strong className="text-slate-900">{formatCompactRupiah(g.total_nilai)}</strong> ·{' '}
                    {formatNumber(g.orders)} paket · {share.toFixed(1).replace('.', ',')}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.max(share, 2)}%`,
                      backgroundColor: BAR_COLORS[i % BAR_COLORS.length],
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
