import type { MetadataRoute } from 'next';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://prism.bohonpiner.site';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/api/', '/akun', '/postingan'],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
