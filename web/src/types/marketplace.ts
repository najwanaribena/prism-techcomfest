/** One Shopee search listing, reduced to what the comparison panel shows. Prices are in rupiah. */
export interface MarketplaceListing {
  item_id: string;
  shop_id: string;
  name: string;
  price: number;
  price_min: number | null;
  price_max: number | null;
  price_before_discount: number | null;
  shop_name: string | null;
  shop_location: string | null;
  is_official_shop: boolean;
  historical_sold: number | null;
  rating: number | null;
  is_ad: boolean;
  url: string;
}

export type MarketplaceSearchResponse =
  | { status: 'queued' | 'running' }
  | { status: 'failed'; error: { code: string; message: string } }
  | {
      status: 'ready';
      keyword: string;
      fetched_at: string;
      total_count: number | null;
      listings: MarketplaceListing[];
      source: { name: string; url: string; note: string };
    };
