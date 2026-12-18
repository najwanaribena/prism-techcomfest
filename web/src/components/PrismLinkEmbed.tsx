'use client';

import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Building2,
  CalendarClock,
  FileText,
  Receipt,
  Users,
} from 'lucide-react';
import {
  getInstitutionDetail,
  getRealizationList,
  getRealizationLiveList,
  getRupDetail,
  getSupplierDetail,
  getTenderDetail,
} from '../services/apiClient';
import {
  formatCompactRupiah,
  formatInstitutionKind,
  formatNumber,
  sumberTransaksiTone,
} from '../services/formatters';
import { navigateTo } from '../services/router';
import type { ForumEntityType } from '../types/forum';
import type { PrismLinkRef } from '../lib/prism-links';
import { InstitutionLogo } from './InstitutionLogo';
import { Skeleton, Tag } from './ui';

interface EmbedData {
  type: ForumEntityType;
  id: string;
  badge: string;
  badgeTone: 'slate' | 'blue' | 'emerald' | 'amber' | 'red' | 'sky';
  extraBadge?: string;
  title: string;
  subtitle?: string;
  metric?: string;
  institutionCode?: string;
  year?: number | string;
}

const embedCache = new Map<string, EmbedData | null>();

async function resolveEmbed(ref: PrismLinkRef): Promise<EmbedData | null> {
  const key = `${ref.type}:${ref.id}:${ref.year ?? ''}`;
  if (embedCache.has(key)) return embedCache.get(key) ?? null;

  let data: EmbedData | null = null;
  try {
    if (ref.type === 'instansi') {
      const inst = await getInstitutionDetail(ref.id);
      data = {
        type: 'instansi',
        id: inst.code,
        badge: 'Instansi',
        badgeTone: 'blue',
        title: inst.name,
        subtitle: `${formatInstitutionKind(inst.kind)} · ${inst.code}`,
        institutionCode: inst.code,
      };
    } else if (ref.type === 'tender') {
      const t = await getTenderDetail(ref.id);
      data = {
        type: 'tender',
        id: t.ocid,
        badge: 'Tender',
        badgeTone: 'blue',
        title: t.title ?? t.ocid,
        subtitle: t.buyer.name ?? t.ocid,
        metric: t.award_value ? formatCompactRupiah(t.award_value) : undefined,
      };
    } else if (ref.type === 'rup') {
      const r = await getRupDetail(ref.id);
      const pkg = r.package;
      const title = pkg?.nama_paket ?? r.detail?.nama_paket ?? `Paket RUP ${r.kode_rup}`;
      const detailPagu = r.detail?.sumber_dana.reduce((s, d) => s + (d.pagu ?? 0), 0) || null;
      const pagu = pkg?.pagu ?? detailPagu;
      const year = pkg?.tahun_anggaran ?? r.detail?.tahun_anggaran ?? null;
      if (pkg || r.detail) {
        data = {
          type: 'rup',
          id: r.kode_rup,
          badge: 'RUP',
          badgeTone: 'emerald',
          extraBadge: year ? String(year) : undefined,
          title,
          subtitle: pkg?.institution.name ?? r.detail?.kldi_name ?? `Kode RUP ${r.kode_rup}`,
          metric: pagu ? formatCompactRupiah(pagu) : undefined,
        };
      }
    } else if (ref.type === 'realisasi') {
      let row:
        | {
            nama: string;
            sumber_transaksi: string;
            year: number;
            total_nilai: number | null;
            supplier_name: string | null;
            institution: { name_in_source: string };
          }
        | undefined;
      const stored = await getRealizationList({ kode_paket: ref.id, limit: 1 });
      if (stored.data[0]) {
        row = stored.data[0];
      } else {
        const curYear = new Date().getFullYear();
        const years = ref.year ? [Number(ref.year)] : [curYear, curYear - 1];
        for (const y of years) {
          const live = await getRealizationLiveList({ year: y, search_kode: ref.id, limit: 5 });
          const exact = live.data.find((x) => x.kode_paket === ref.id);
          if (exact) {
            row = exact;
            break;
          }
        }
      }
      if (row) {
        data = {
          type: 'realisasi',
          id: ref.id,
          badge: 'Realisasi',
          badgeTone: sumberTransaksiTone(row.sumber_transaksi),
          extraBadge: row.sumber_transaksi,
          title: row.nama,
          subtitle: [row.supplier_name, row.institution.name_in_source].filter(Boolean).join(' · '),
          metric: row.total_nilai ? formatCompactRupiah(row.total_nilai) : undefined,
          year: row.year,
        };
      }
    } else if (ref.type === 'penyedia') {
      const s = await getSupplierDetail(ref.id);
      data = {
        type: 'penyedia',
        id: s.supplier_id,
        badge: 'Penyedia',
        badgeTone: 'slate',
        title: s.name ?? s.supplier_id,
        subtitle: `${formatNumber(s.awards)} tender dimenangkan`,
        metric: s.award_value ? formatCompactRupiah(s.award_value) : undefined,
      };
    }
  } catch {
    data = null;
  }

  embedCache.set(key, data);
  return data;
}

const ICON_BY_TYPE: Record<ForumEntityType, typeof Building2> = {
  instansi: Building2,
  tender: FileText,
  rup: CalendarClock,
  realisasi: Receipt,
  penyedia: Users,
};

const LABEL_BY_TYPE: Record<ForumEntityType, string> = {
  instansi: 'Instansi',
  tender: 'Tender',
  rup: 'RUP',
  realisasi: 'Realisasi',
  penyedia: 'Penyedia',
};

export function PrismLinkEmbed({
  link,
  onResolved,
}: {
  link: PrismLinkRef;
  onResolved?: (title: string) => void;
}) {
  const [data, setData] = useState<EmbedData | null | undefined>(() => {
    const key = `${link.type}:${link.id}:${link.year ?? ''}`;
    return embedCache.has(key) ? embedCache.get(key) : undefined;
  });

  useEffect(() => {
    let cancelled = false;
    resolveEmbed(link).then((res) => {
      if (cancelled) return;
      setData(res);
      if (res?.title) onResolved?.(res.title);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link.type, link.id, link.year]);

  const Icon = ICON_BY_TYPE[link.type];

  const handleOpen = () => {
    const query =
      link.type === 'realisasi' && (data?.year ?? link.year)
        ? { year: data?.year ?? link.year }
        : undefined;
    navigateTo(link.type, link.id, query);
  };

  if (data === undefined) {
    return (
      <div className="flex items-center gap-3 rounded-xl border bg-muted/30 px-3.5 py-2.5">
        <Skeleton className="size-9 shrink-0 rounded-lg" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <Skeleton className="h-3.5 w-2/3" />
          <Skeleton className="h-3 w-1/3" />
        </div>
      </div>
    );
  }

  if (data === null) {
    return (
      <button
        type="button"
        onClick={handleOpen}
        className="flex w-full items-center justify-between gap-3 rounded-xl border bg-muted/20 px-3.5 py-2.5 text-left text-sm transition-colors hover:bg-muted/50"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span className="truncate font-medium">
            {LABEL_BY_TYPE[link.type]} · <span className="font-mono">{link.id}</span>
          </span>
        </span>
        <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleOpen}
      className="group flex w-full items-center gap-3 rounded-xl border bg-background px-3.5 py-3 text-left shadow-2xs transition-colors hover:border-primary/40 hover:bg-muted/30"
    >
      {data.institutionCode ? (
        <InstitutionLogo code={data.institutionCode} name={data.title} size="md" />
      ) : (
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-primary dark:bg-blue-950/60">
          <Icon className="size-4" aria-hidden="true" />
        </div>
      )}

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <Tag tone={data.badgeTone}>{data.badge}</Tag>
          {data.extraBadge && <Tag>{data.extraBadge}</Tag>}
        </div>
        <div className="mt-1 line-clamp-1 text-sm font-medium text-foreground group-hover:text-primary">
          {data.title}
        </div>
        {data.subtitle && <div className="line-clamp-1 text-xs text-muted-foreground">{data.subtitle}</div>}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {data.metric && (
          <span className="hidden text-sm font-semibold text-primary tabular-nums sm:inline">{data.metric}</span>
        )}
        <ArrowUpRight
          className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary"
          aria-hidden="true"
        />
      </div>
    </button>
  );
}
