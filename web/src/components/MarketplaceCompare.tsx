import { ExternalLink, ShoppingBag } from 'lucide-react';
import { Button } from './ui';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';

/**
 * Short search phrase from an e-Katalog product name: bracketed specs removed, first 6 words,
 * plus the last model code from the rest of the name (e.g. "CS/CU-PN9AKJ" -> "PN9AKJ").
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
export function isMarketplaceComparable(category: string | null, unitPrice: number | null): boolean {
  if (unitPrice === null || unitPrice <= 0) return false;
  return !(category ?? '').trim().toLowerCase().startsWith('jasa');
}

/** "Poco X8 Pro" -> "poco-x8-pro" (Lazada tag pages). */
function slug(keyword: string): string {
  return keyword
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

interface PriceSite {
  name: string;
  logo: string;
  url: (keyword: string) => string;
}

// Plain search pages opened in the visitor's own browser: PRISM fetches nothing from these sites.
const SITES: PriceSite[] = [
  {
    name: 'Google',
    logo: '/marketplaces/google.png',
    url: (k) => `https://www.google.com/search?q=${encodeURIComponent(`harga ${k}`)}`,
  },
  {
    name: 'Shopee',
    logo: '/marketplaces/shopee.svg',
    url: (k) => `https://shopee.co.id/search?keyword=${encodeURIComponent(k)}`,
  },
  {
    name: 'Tokopedia',
    logo: '/marketplaces/tokopedia.png',
    url: (k) => `https://www.tokopedia.com/search?st=product&q=${encodeURIComponent(k)}`,
  },
  {
    name: 'Lazada',
    logo: '/marketplaces/lazada.png',
    url: (k) => `https://www.lazada.co.id/tag/${encodeURIComponent(slug(k))}/`,
  },
  {
    name: 'Blibli',
    logo: '/marketplaces/blibli.svg',
    url: (k) => `https://www.blibli.com/cari/${encodeURIComponent(k)}`,
  },
];

/** "Cari harga" menu: links to the same product search on Google and the big marketplaces. */
export function MarketplaceCompare({ productName }: { productName: string }) {
  const keyword = suggestMarketplaceKeyword(productName);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline">
          <ShoppingBag />
          Cari harga
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="font-normal">
          <div className="text-xs text-muted-foreground">Cari di situs lain</div>
          <div className="line-clamp-2 text-sm font-medium" title={keyword}>
            {keyword}
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {SITES.map((site) => (
          <DropdownMenuItem key={site.name} asChild>
            <a href={site.url(keyword)} target="_blank" rel="noopener noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={site.logo} alt="" width={18} height={18} className="size-[18px] rounded-sm object-contain" />
              <span className="flex-1">{site.name}</span>
              <ExternalLink className="text-muted-foreground" />
            </a>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <p className="px-2 py-1.5 text-xs text-muted-foreground">
          Harga di toko daring hanya pembanding kasar: bisa beda spesifikasi, ongkir, dan garansi.
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
