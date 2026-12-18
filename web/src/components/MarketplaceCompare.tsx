import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { ExternalLink, Info, Loader2, Search } from 'lucide-react';
import { Button, Tag } from './ui';
import {
  formatDateWib,
  formatNumber,
  formatRupiah,
  formatSignedPercent,
} from '../services/formatters';
import type { MarketplaceListing, MarketplaceSearchResponse } from '../types/marketplace';

const MIN_LISTINGS_FOR_STATS = 5;
const CHEAP_SHARE = 0.25; // listings under 25% of the procurement unit price are likely accessories
const POLL_INTERVAL_MS = 3000;
const CLIENT_TIMEOUT_MS = 4 * 60 * 1000;
const USED_PATTERN =
  /\b(bekas|second|seken|2nd|like\s?new|refurb\w*|preloved|ex[\s-]?(display|demo))\b/i;

/**
 * Short Shopee search phrase from an e-Katalog product name: bracketed specs removed, first 6
 * words, plus the last model code from the rest of the name (e.g. "CS/CU-PN9AKJ" -> "PN9AKJ").
 */
export function suggestMarketplaceKeyword(productName: string): string {
  const cleaned = productName
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^\p{L}\p{N}\s.\-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = cleaned.split(' ');
  const head = words.slice(0, 6);
  const modelCode = words
    .slice(6)
    .map((w) => w.split('-').reduce((a, b) => (b.length > a.length ? b : a), ''))
    .filter((w) => w.length >= 4 && /\d/.test(w) && /[a-z]/i.test(w))
    .pop();
  if (modelCode) head.push(modelCode);
  return head.join(' ').slice(0, 80);
}

/** Whether a procurement category can be compared with retail listings at all (services cannot). */
export function isMarketplaceComparable(
  category: string | null,
  unitPrice: number | null,
): boolean {
  if (unitPrice === null || unitPrice <= 0) return false;
  return !(category ?? '').trim().toLowerCase().startsWith('jasa');
}

type SearchState =
  | { kind: 'idle' }
  | { kind: 'loading'; status: 'queued' | 'running' }
  | { kind: 'failed'; message: string }
  | {
      kind: 'ready';
      data: Extract<MarketplaceSearchResponse, { status: 'ready' }>;
    };

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function useMarketplaceSearch(request: { keyword: string; nonce: number } | null): SearchState {
  const [state, setState] = useState<SearchState>({ kind: 'idle' });

  useEffect(() => {
    if (!request) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const startedAt = Date.now();
    setState({ kind: 'loading', status: 'queued' });

    async function tick() {
      try {
        const res = await fetch('/api/marketplace/shopee', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ keyword: request!.keyword }),
        });
        const body = (await res.json().catch(() => null)) as
          (MarketplaceSearchResponse & { error?: { message?: string } }) | null;
        if (cancelled) return;
        if (!res.ok || !body) {
          setState({
            kind: 'failed',
            message: body?.error?.message ?? 'Pencarian marketplace gagal.',
          });
          return;
        }
        if (body.status === 'ready') {
          setState({ kind: 'ready', data: body });
          return;
        }
        if (body.status === 'failed') {
          setState({ kind: 'failed', message: body.error.message });
          return;
        }
        if (Date.now() - startedAt > CLIENT_TIMEOUT_MS) {
          setState({
            kind: 'failed',
            message: 'Pencarian marketplace terlalu lama. Coba lagi nanti.',
          });
          return;
        }
        setState({ kind: 'loading', status: body.status });
        timer = setTimeout(tick, POLL_INTERVAL_MS);
      } catch {
        if (!cancelled)
          setState({
            kind: 'failed',
            message: 'Tidak dapat menghubungi server PRISM.',
          });
      }
    }

    void tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [request]);

  return state;
}

export function MarketplaceCompare({
  productName,
  unitPrice,
}: {
  productName: string;
  unitPrice: number;
}) {
  const [keyword, setKeyword] = useState(() => suggestMarketplaceKeyword(productName));
  // The panel opens on the user's "Bandingkan" click, so the first search starts right away.
  const [request, setRequest] = useState<{ keyword: string; nonce: number } | null>(() => {
    const initial = suggestMarketplaceKeyword(productName);
    return initial.length >= 3 ? { keyword: initial, nonce: 0 } : null;
  });
  const [includeUsed, setIncludeUsed] = useState(false);
  const [officialOnly, setOfficialOnly] = useState(false);
  const [hideCheap, setHideCheap] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const state = useMarketplaceSearch(request);
  const inputId = useId();

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const k = keyword.trim();
    if (k.length < 3) return;
    setShowAll(false);
    setRequest({ keyword: k, nonce: Date.now() });
  };

  const view = useMemo(() => {
    if (state.kind !== 'ready') return null;
    const all = state.data.listings;
    const flagged = all.map((l) => ({ ...l, used: USED_PATTERN.test(l.name) }));
    const shown = flagged.filter(
      (l) =>
        (includeUsed || !l.used) &&
        (!officialOnly || l.is_official_shop) &&
        (!hideCheap || l.price >= unitPrice * CHEAP_SHARE),
    );
    const forStats = shown.filter((l) => !l.is_ad);
    const prices = forStats.map((l) => l.price).sort((a, b) => a - b);
    const stats =
      prices.length >= MIN_LISTINGS_FOR_STATS
        ? {
            n: prices.length,
            min: prices[0],
            p25: quantile(prices, 0.25),
            median: quantile(prices, 0.5),
            p75: quantile(prices, 0.75),
            max: prices[prices.length - 1],
            belowShare: prices.filter((p) => p < unitPrice).length / prices.length,
          }
        : null;
    return {
      total: all.length,
      hiddenUsed: flagged.filter((l) => l.used).length,
      shown,
      stats,
      statsCount: prices.length,
    };
  }, [state, includeUsed, officialOnly, hideCheap, unitPrice]);

  return (
    <div className="space-y-4 rounded-lg border border-blue-100 bg-blue-50/40 p-4">
      <div>
        <h3 className="text-sm font-semibold text-foreground">
          Bandingkan dengan harga eceran Shopee (indikatif)
        </h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Cari barang serupa di hasil pencarian publik Shopee, lalu lihat posisi harga satuan
          pengadaan ({formatRupiah(unitPrice)}) terhadap sebaran harga listing.
        </p>
      </div>

      <form onSubmit={onSubmit} className="flex flex-col gap-2 sm:flex-row">
        <label className="sr-only" htmlFor={inputId}>
          Kata kunci pencarian Shopee
        </label>
        <input
          id={inputId}
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          maxLength={120}
          className="h-9 flex-1 rounded-md border border-input bg-background px-3 text-sm shadow-xs focus:outline-none focus:ring-2 focus:ring-ring"
          placeholder="Kata kunci, mis. merek dan tipe barang"
        />
        <Button
          type="submit"
          size="default"
          disabled={state.kind === 'loading' || keyword.trim().length < 3}
        >
          {state.kind === 'loading' ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Search className="h-4 w-4" aria-hidden="true" />
          )}
          {state.kind === 'ready' || state.kind === 'failed' ? 'Cari ulang' : 'Cari di Shopee'}
        </Button>
      </form>
      <p className="text-[11px] text-muted-foreground">
        Kata kunci diambil dari nama produk dan bisa diubah. Gunakan merek dan tipe agar hasilnya
        sebanding.
      </p>

      {state.kind === 'loading' && (
        <div className="flex items-center gap-2 rounded-md bg-background px-3 py-3 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          {state.status === 'running' ? 'Mengambil hasil pencarian Shopee' : 'Dalam antrean'}…
          biasanya 20–40 detik.
        </div>
      )}

      {state.kind === 'failed' && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          {state.message}
        </div>
      )}

      {state.kind === 'ready' && view && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-700">
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={hideCheap}
                onChange={(e) => setHideCheap(e.target.checked)}
              />
              Sembunyikan listing di bawah 25% harga pengadaan (kemungkinan aksesori)
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={includeUsed}
                onChange={(e) => setIncludeUsed(e.target.checked)}
              />
              Sertakan barang bekas/refurbished ({formatNumber(view.hiddenUsed)})
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={officialOnly}
                onChange={(e) => setOfficialOnly(e.target.checked)}
              />
              Hanya toko resmi (Shopee Mall)
            </label>
          </div>

          {view.stats ? (
            <ComparisonSummary unitPrice={unitPrice} stats={view.stats} />
          ) : (
            <div className="rounded-md bg-background px-3 py-3 text-sm text-muted-foreground">
              Listing pembanding yang lolos filter hanya {formatNumber(view.statsCount)} (minimal{' '}
              {MIN_LISTINGS_FOR_STATS}
              ), jadi statistik harga tidak ditampilkan. Coba kata kunci yang lebih umum atau ubah
              filter.
            </div>
          )}

          {view.shown.length > 0 && (
            <div className="overflow-x-auto rounded-md border border-border bg-background">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="px-3 py-2">Listing Shopee</th>
                    <th className="px-3 py-2">Toko</th>
                    <th className="px-3 py-2 text-right">Rating</th>
                    <th className="px-3 py-2 text-right">Harga</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(showAll ? view.shown : view.shown.slice(0, 10)).map((l) => (
                    <ListingRow key={`${l.shop_id}-${l.item_id}`} listing={l} used={l.used} />
                  ))}
                </tbody>
              </table>
              {view.shown.length > 10 && (
                <div className="border-t border-border px-3 py-2 text-center">
                  <Button variant="link" size="sm" onClick={() => setShowAll((v) => !v)}>
                    {showAll
                      ? 'Tampilkan 10 teratas'
                      : `Tampilkan semua (${formatNumber(view.shown.length)})`}
                  </Button>
                </div>
              )}
            </div>
          )}

          <div className="flex gap-2 rounded-md bg-background px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <p>
              Sumber pembanding: {state.data.source.note} Kata kunci “{state.data.keyword}”, diambil{' '}
              {formatDateWib(state.data.fetched_at, true)}; {formatNumber(view.total)} listing
              dibaca.{' '}
              <a
                href={state.data.source.url}
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                Buka pencarian di Shopee
              </a>
              . Harga eceran saat ini, bukan harga pada saat pesanan dibuat; belum termasuk ongkir,
              voucher, pemasangan, garansi, atau pajak yang mungkin melekat pada harga pengadaan.
              Spesifikasi, kondisi, dan jumlah bisa berbeda. Listing iklan tidak dihitung dalam
              statistik. Perbandingan ini indikatif dan bukan penilaian kewajaran harga.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function ComparisonSummary({
  unitPrice,
  stats,
}: {
  unitPrice: number;
  stats: {
    n: number;
    min: number;
    p25: number;
    median: number;
    p75: number;
    max: number;
    belowShare: number;
  };
}) {
  const diff = ((unitPrice - stats.median) / stats.median) * 100;
  const lo = Math.min(stats.min, unitPrice);
  const hi = Math.max(stats.max, unitPrice);
  const pos = (v: number) => (hi === lo ? 50 : ((v - lo) / (hi - lo)) * 100);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Harga satuan pengadaan"
          value={formatRupiah(unitPrice)}
          hint="Harga transaksi pesanan ini"
        />
        <Stat
          label="Median harga eceran"
          value={formatRupiah(stats.median)}
          hint={`${formatNumber(stats.n)} listing Shopee`}
        />
        <Stat
          label="Rentang tengah (P25–P75)"
          value={`${formatRupiah(stats.p25)} – ${formatRupiah(stats.p75)}`}
          hint={`Min ${formatRupiah(stats.min)} · Maks ${formatRupiah(stats.max)}`}
        />
        <Stat
          label="Selisih terhadap median"
          value={formatSignedPercent(diff)}
          hint={`${formatNumber(Math.round(stats.belowShare * 100))}% listing lebih murah dari harga pengadaan`}
        />
      </div>
      <div className="rounded-md bg-background px-4 pb-3 pt-4">
        <div className="relative h-2 rounded-full bg-slate-200" aria-hidden="true">
          <div
            className="absolute top-0 h-2 rounded-full bg-blue-300"
            style={{
              left: `${pos(stats.p25)}%`,
              width: `${Math.max(pos(stats.p75) - pos(stats.p25), 0.5)}%`,
            }}
          />
          <div
            className="absolute -top-1 h-4 w-0.5 bg-blue-700"
            style={{ left: `${pos(stats.median)}%` }}
          />
          <div
            className="absolute -top-1.5 h-5 w-1.5 -translate-x-1/2 rounded-sm bg-amber-500 ring-2 ring-white"
            style={{ left: `${pos(unitPrice)}%` }}
          />
        </div>
        <div className="mt-2 flex justify-between text-[11px] tabular-nums text-muted-foreground">
          <span>{formatRupiah(lo)}</span>
          <span>{formatRupiah(hi)}</span>
        </div>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-3 rounded-sm bg-blue-300" /> P25–P75 listing
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-3 w-0.5 bg-blue-700" /> Median
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-3 w-1.5 rounded-sm bg-amber-500" /> Harga satuan
            pengadaan
          </span>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-md bg-background px-3 py-2.5">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">{value}</div>
      <div className="mt-0.5 text-[11px] text-muted-foreground">{hint}</div>
    </div>
  );
}

function ListingRow({ listing: l, used }: { listing: MarketplaceListing; used: boolean }) {
  const hasRange = l.price_min !== null && l.price_max !== null && l.price_max > l.price_min;
  return (
    <tr className="align-top">
      <td className="px-3 py-2">
        <a
          href={l.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-start gap-1 text-slate-900 hover:text-primary hover:underline"
        >
          <span className="line-clamp-2">{l.name}</span>
          <ExternalLink className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
        </a>
        <div className="mt-1 flex flex-wrap gap-1">
          {l.is_official_shop && <Tag tone="blue">Shopee Mall</Tag>}
          {used && <Tag tone="amber">Bekas/refurbished</Tag>}
          {l.is_ad && <Tag>Iklan</Tag>}
        </div>
      </td>
      <td className="px-3 py-2 text-xs text-slate-600">
        {l.shop_name ?? '-'}
        {l.shop_location && <div className="text-slate-500">{l.shop_location}</div>}
      </td>
      <td className="px-3 py-2 text-right text-xs tabular-nums text-slate-600">
        {l.rating !== null ? `★ ${l.rating.toString().replace('.', ',')}` : '-'}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums">
        {formatRupiah(l.price)}
        {hasRange && (
          <div className="text-[11px] font-normal text-slate-500">
            {formatRupiah(l.price_min)} – {formatRupiah(l.price_max)}
          </div>
        )}
      </td>
    </tr>
  );
}
