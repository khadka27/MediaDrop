import type { MetadataRoute } from 'next';
import { PLATFORM_SEO_PAGES } from '@/lib/platforms-seo';
import { canonicalUrl } from '@/lib/seo';

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date('2026-12-31T00:00:00.000Z');

  const coreRoutes: MetadataRoute.Sitemap = [
    {
      url: canonicalUrl('/'),
      lastModified,
      changeFrequency: 'weekly',
      priority: 1.0,
    },
    {
      url: canonicalUrl('/downloaders'),
      lastModified,
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: canonicalUrl('/tools'),
      lastModified,
      changeFrequency: 'weekly',
      priority: 0.9,
    },
  ];

  const platformRoutes: MetadataRoute.Sitemap = PLATFORM_SEO_PAGES.map(
    (platform) => ({
      url: canonicalUrl(`/downloaders/${platform.slug}`),
      lastModified,
      changeFrequency: 'weekly',
      priority: platform.verificationStatus === 'verified-public' ? 0.85 : 0.7,
    }),
  );

  return [...coreRoutes, ...platformRoutes];
}
