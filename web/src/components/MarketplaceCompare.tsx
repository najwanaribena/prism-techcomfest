import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { ExternalLink, Loader2, Search, ShoppingBag } from 'lucide-react';
import { AboutData, Button, LongTaskLoader, Skeleton, Tag } from './ui';
import { Checkbox } from './ui/checkbox';
import { Input } from './ui/input';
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

export function MarketplaceCompare({ productName, unitPrice }: { productName: string; unitPrice: number }) {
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
    return { total: all.length, hiddenUsed: flagged.filter((l) => l.used).length, shown, stats, statsCount: prices.length };
  }, [state, includeUsed, officialOnly, hideCheap, unitPrice]);

  return (
    <div className="space-y-4">
      <form onSubmit={onSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label className="shrink-0 text-sm font-medium" htmlFor={inputId}>
          Cari di Shopee
        </label>
        <Input
          id={inputId}
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          maxLength={120}
          className="flex-1 bg-background"
          placeholder="Merek dan tipe barang"
        />
        <Button type="submit" variant="outline" disabled={state.kind === 'loading' || keyword.trim().length < 3}>
          {state.kind === 'loading' ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Search aria-hidden="true" />}
          Cari
        </Button>
      </form>

      {state.kind === 'loading' && <SearchLoading status={state.status} keyword={request?.keyword ?? ''} />}

      {state.kind === 'failed' && (
        <div className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">{state.message}</div>
      )}

      {state.kind === 'ready' && view && (
        <div className="space-y-4 animate-fade-up">
          {view.stats ? (
            <ComparisonSummary unitPrice={unitPrice} stats={view.stats} />
          ) : (
            <div className="rounded-lg bg-background px-4 py-3 text-sm text-muted-foreground">
              Hanya {formatNumber(view.statsCount)} listing yang sebanding (minimal {MIN_LISTINGS_FOR_STATS}). Coba kata kunci
              yang lebih umum.
            </div>
          )}

          <div className="flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
            <CheckOption checked={hideCheap} onChange={setHideCheap} label="Sembunyikan aksesori murah" hint="Listing di bawah 25% harga pengadaan" />
            <CheckOption checked={includeUsed} onChange={setIncludeUsed} label={`Termasuk bekas (${formatNumber(view.hiddenUsed)})`} />
            <CheckOption checked={officialOnly} onChange={setOfficialOnly} label="Hanya Shopee Mall" />
          </div>

          {view.shown.length > 0 && (
            <div className="overflow-hidden rounded-lg border bg-background">
              <ul className="divide-y">
                {(showAll ? view.shown : view.shown.slice(0, 5)).map((l) => (
                  <ListingRow key={`${l.shop_id}-${l.item_id}`} listing={l} used={l.used} />
                ))}
              </ul>
              {view.shown.length > 5 && (
                <div className="border-t px-4 py-2">
                  <Button variant="ghost" size="sm" onClick={() => setShowAll((v) => !v)}>
                    {showAll ? 'Tampilkan lebih sedikit' : `Tampilkan semua (${formatNumber(view.shown.length)})`}
                  </Button>
                </div>
              )}
            </div>
          )}

          <AboutData title="Catatan perbandingan">
            <p>
              Kata kunci “{state.data.keyword}”, diambil {formatDateWib(state.data.fetched_at, true)}; {formatNumber(view.total)}{' '}
              listing dibaca.{' '}
              <a href={state.data.source.url} target="_blank" rel="noopener noreferrer" className="underline">
                Buka di Shopee
              </a>
              .
            </p>
            <p>
              Harga eceran saat ini, bukan saat pesanan dibuat; belum termasuk ongkir, pemasangan, garansi, atau pajak. Spesifikasi
              bisa berbeda dan iklan tidak dihitung. Perbandingan ini indikatif, bukan penilaian kewajaran harga.
            </p>
          </AboutData>
        </div>
      )}
    </div>
  );
}

function CheckOption({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="inline-flex cursor-pointer items-center gap-2" title={hint}>
      <Checkbox id={id} checked={checked} onCheckedChange={(v) => onChange(v === true)} />
      {label}
    </label>
  );
}

function SearchLoading({ status, keyword }: { status: 'queued' | 'running'; keyword: string }) {
  // The scraper only reports queued/running; the last step is local and quick.
  const active = status === 'queued' ? 1 : 2;
  return (
    <div className="space-y-3">
      <LongTaskLoader
        title={`Mencari “${keyword}” di Shopee`}
        from="Shopee"
        fromIcon={<ShoppingBag className="size-5" />}
        steps={[
          { label: 'Mengirim pencarian' },
          { label: 'Menunggu giliran' },
          { label: 'Membaca hasil pencarian', detail: 'Biasanya 20–40 detik' },
          { label: 'Menghitung perbandingan harga' },
        ]}
        activeStep={active}
        progress={null}
        className="bg-background"
      />
      <div className="overflow-hidden rounded-lg border bg-background" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center justify-between gap-4 border-b px-4 py-3 last:border-b-0">
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5" style={{ width: `${68 - i * 12}%` }} />
              <Skeleton className="h-3 w-24" />
            </div>
            <Skeleton className="h-4 w-20" />
          </div>
        ))}
      </div>
    </div>
  );
}

function ComparisonSummary({
  unitPrice,
  stats,
}: {
  unitPrice: number;
  stats: { n: number; min: number; p25: number; median: number; p75: number; max: number; belowShare: number };
}) {
  const diff = ((unitPrice - stats.median) / stats.median) * 100;
  const lo = Math.min(stats.min, unitPrice);
  const hi = Math.max(stats.max, unitPrice);
  const pos = (v: number) => (hi === lo ? 50 : ((v - lo) / (hi - lo)) * 100);
  const near = Math.abs(diff) < 5;
  return (
    <div className="rounded-lg border bg-background p-4">
      <p className="text-[15px]">
        Harga pengadaan <span className="font-semibold tabular-nums">{formatRupiah(unitPrice)}</span>{' '}
        {near ? (
          <>setara median Shopee</>
        ) : (
          <>
            <span className={diff > 0 ? 'font-semibold text-[#c2410c]' : 'font-semibold text-emerald-700'}>
              {formatSignedPercent(diff)}
            </span>{' '}
            {diff > 0 ? 'di atas' : 'di bawah'} median Shopee
          </>
        )}{' '}
        <span className="tabular-nums">({formatRupiah(stats.median)})</span>.
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        Dari {formatNumber(stats.n)} listing sebanding; {formatNumber(Math.round(stats.belowShare * 100))}% lebih murah dari harga
        pengadaan.
      </p>

      {/* Price range: IQR band, median tick, procurement price marker */}
      <div className="mt-6 mb-1 px-1">
        <div className="relative h-2 rounded-full bg-muted">
          <div
            className="absolute top-0 h-2 rounded-full bg-[#9dc8f7]"
            style={{ left: `${pos(stats.p25)}%`, width: `${Math.max(pos(stats.p75) - pos(stats.p25), 0.5)}%` }}
          />
          <div className="absolute -top-1 h-4 w-0.5 rounded bg-[#1757ac]" style={{ left: `${pos(stats.median)}%` }} />
          <div
            className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#f47230] shadow"
            style={{ left: `${pos(unitPrice)}%` }}
          />
          <div
            className="absolute -top-6 -translate-x-1/2 text-[11px] font-medium whitespace-nowrap text-[#c2410c]"
            style={{ left: `${Math.min(Math.max(pos(unitPrice), 8), 92)}%` }}
          >
            Pengadaan
          </div>
        </div>
        <div className="mt-2 flex justify-between text-[11px] text-muted-foreground tabular-nums">
          <span>{formatRupiah(lo)}</span>
          <span>{formatRupiah(hi)}</span>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-3 rounded-sm bg-[#9dc8f7]" /> Separuh listing di tengah
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-0.5 bg-[#1757ac]" /> Median
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-[#f47230]" /> Harga pengadaan
        </span>
      </div>
    </div>
  );
}

function ListingRow({ listing: l, used }: { listing: MarketplaceListing; used: boolean }) {
  return (
    <li className="flex items-start justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <a
          href={l.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-start gap-1 text-sm hover:text-primary hover:underline"
        >
          <span className="line-clamp-1">{l.name}</span>
          <ExternalLink className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
        </a>
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span className="truncate">{l.shop_name ?? '-'}</span>
          {l.rating !== null && <span>★ {l.rating.toString().replace('.', ',')}</span>}
          {l.is_official_shop && <Tag tone="blue">Mall</Tag>}
          {used && <Tag tone="amber">Bekas</Tag>}
          {l.is_ad && <Tag>Iklan</Tag>}
        </div>
      </div>
      <div className="shrink-0 text-right text-sm font-medium tabular-nums">{formatRupiah(l.price)}</div>
    </li>
  );
}
