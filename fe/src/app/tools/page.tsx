import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { GraboraWorkspace } from '@/components/grabora-workspace';
import { JsonLd } from '@/components/json-ld';
import { PLATFORM_SEO_PAGES } from '@/lib/platforms-seo';
import {
  buildBreadcrumbListSchema,
  buildWebApplicationSchema,
  canonicalUrl,
  SITE_NAME,
} from '@/lib/seo';

export const metadata: Metadata = {
  title:
    'FFmpeg Media Tools (Video to MP3, MP4, Compress, Trim, Resize) — MediaDrop',
  description:
    'Run 8 server-side FFmpeg tools on uploaded video and audio: Video to MP3, Video to MP4, Video Compressor, Trimmer, Audio Extractor, Thumbnail Downloader, Resizer, and Format Converter.',
  alternates: {
    canonical: '/tools',
  },
  openGraph: {
    title:
      'FFmpeg Media Tools (Video to MP3, MP4, Compress, Trim, Resize) — MediaDrop',
    description:
      'Upload media, preview over HTTP Range, monitor real FFmpeg progress via SSE, and save FFprobe-verified outputs.',
    url: canonicalUrl('/tools'),
    siteName: SITE_NAME,
    type: 'website',
  },
};

export default function MediaToolsPage() {
  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: 'FFmpeg Media Tools', path: '/tools' },
  ] as const;

  const webAppSchema = buildWebApplicationSchema({
    name: 'MediaDrop FFmpeg Media Tools',
    description:
      '8 FFmpeg-powered upload tools with HTTP Range inline previews, SSE progress streaming, and FFprobe verification.',
    path: '/tools',
    featureList: [
      'Video to MP3 (128/192/320 kbps)',
      'Video to MP4 (lossless -c copy remux or H.264/AAC)',
      'Video Compressor (CRF 24/28/32)',
      'Video Trimmer (frame-accurate start/end)',
      'Audio Extractor (MP3, M4A, WAV, OGG)',
      'Thumbnail Downloader (JPG/PNG frame capture)',
      'Video Resizer (240p–4K aspect-ratio safe)',
      'Media Format Converter (8 containers)',
    ],
  });

  const breadcrumbSchema = buildBreadcrumbListSchema(breadcrumbs);

  const breadcrumbNav = (
    <nav
      aria-label="Breadcrumb"
      className="text-muted-foreground flex items-center gap-2 text-xs"
    >
      <Link href="/" className="hover:text-foreground transition-colors">
        Home
      </Link>
      <span aria-hidden="true">/</span>
      <span className="text-foreground font-medium">Media Tools</span>
    </nav>
  );

  const belowFoldContent = (
    <section
      aria-labelledby="tools-internal-links"
      className="space-y-4 border-t pt-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="tools-internal-links" className="text-sm font-semibold">
          Looking to extract streams directly from a URL?
        </h2>
        <Link
          href="/downloaders"
          className="text-primary inline-flex items-center gap-1 text-xs font-medium hover:underline"
        >
          View all downloaders
          <ArrowRight className="size-3.5" />
        </Link>
      </div>
      <div className="grid gap-2.5 sm:grid-cols-2 md:grid-cols-5">
        {PLATFORM_SEO_PAGES.slice(0, 5).map((p) => (
          <Link
            key={p.slug}
            href={`/downloaders/${p.slug}`}
            className="bg-card hover:bg-accent/50 flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium transition-colors"
          >
            <span>{p.shortName}</span>
            <ArrowRight className="text-muted-foreground size-3.5" />
          </Link>
        ))}
      </div>
    </section>
  );

  return (
    <>
      <JsonLd data={webAppSchema} />
      <JsonLd data={breadcrumbSchema} />
      <GraboraWorkspace
        initialTab="tools"
        breadcrumbSlot={breadcrumbNav}
        belowFoldSlot={belowFoldContent}
        hideHomepageSections
      />
    </>
  );
}
