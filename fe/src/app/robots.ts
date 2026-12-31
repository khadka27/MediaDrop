import type { MetadataRoute } from 'next';
import { canonicalUrl } from '@/lib/seo';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/downloaders/', '/tools'],
        disallow: ['/api/', '/downloads/', '/preview/', '/admin/', '/oauth/'],
      },
    ],
    sitemap: canonicalUrl('/sitemap.xml'),
  };
}
