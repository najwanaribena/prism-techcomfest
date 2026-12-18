import type { MetadataRoute } from 'next';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://prism.bohonpiner.site';

const PUBLIC_PATHS = [
  '/',
  '/ringkasan',
  '/peta',
  '/instansi',
  '/penyedia',
  '/rup',
  '/tender',
  '/realisasi',
  '/peringkat',
  '/forum',
  '/sumber',
  '/kamus',
  '/privasi',
  '/ketentuan',
];

export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PATHS.map((p) => ({
    url: `${SITE_URL}${p === '/' ? '' : p}`,
    changeFrequency: p === '/' || p === '/realisasi' || p === '/forum' ? 'daily' : 'weekly',
    priority: p === '/' ? 1 : p === '/ringkasan' || p === '/peta' || p === '/realisasi' ? 0.9 : 0.7,
  }));
}
