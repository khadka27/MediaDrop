import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, Lock, ShieldCheck } from 'lucide-react';
import { JsonLd } from '@/components/json-ld';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { PLATFORM_SEO_PAGES } from '@/lib/platforms-seo';
import {
  buildBreadcrumbListSchema,
  buildWebApplicationSchema,
  canonicalUrl,
  SITE_NAME,
} from '@/lib/seo';

export const metadata: Metadata = {
  title: 'Supported Video & Audio Downloaders — MediaDrop (Grabora)',
  description:
    'Browse verified public downloaders (YouTube, Instagram Reels, TikTok, X, Dailymotion, PeerTube, SoundCloud), Vimeo Official OAuth 2.0, and Account-Owner Export workflows.',
  alternates: {
    canonical: '/downloaders',
  },
  openGraph: {
    title: 'Supported Video & Audio Downloaders — MediaDrop (Grabora)',
    description:
      'Dedicated platform extractors backed by yt-dlp, FFmpeg lossless packaging, and FFprobe stream verification.',
    url: canonicalUrl('/downloaders'),
    siteName: SITE_NAME,
    type: 'website',
  },
};

export default function DownloadersDirectoryPage() {
  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: 'Downloaders', path: '/downloaders' },
  ] as const;

  const webAppSchema = buildWebApplicationSchema({
    name: 'MediaDrop Supported Platform Downloaders',
    description:
      'Directory of verified public extractors, OAuth API integrations, and account-owner media packagers.',
    path: '/downloaders',
    featureList: PLATFORM_SEO_PAGES.map((p) => p.name),
  });

  const breadcrumbSchema = buildBreadcrumbListSchema(breadcrumbs);

  return (
    <>
      <JsonLd data={webAppSchema} />
      <JsonLd data={breadcrumbSchema} />

      <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col px-4 py-8 sm:px-6 sm:py-10">
        <header className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b pb-5">
          <nav
            aria-label="Breadcrumb"
            className="text-muted-foreground flex items-center gap-2 text-xs"
          >
            <Link href="/" className="hover:text-foreground transition-colors">
              Home
            </Link>
            <span aria-hidden="true">/</span>
            <span className="text-foreground font-medium">Downloaders</span>
          </nav>

          <div className="flex items-center gap-4 text-xs">
            <Link
              href="/"
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              Workbench
            </Link>
            <Link
              href="/tools"
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              FFmpeg Media Tools
            </Link>
          </div>
        </header>

        <main className="flex-1 space-y-8">
          <section className="space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Supported Social Media Downloaders
            </h1>
            <p className="text-muted-foreground max-w-3xl text-sm leading-relaxed">
              Every platform page below documents genuine tested resolution
              ranges, codecs, FFmpeg stream-merging behavior, and honest
              authentication or rate-limit constraints.
            </p>
          </section>

          <section
            aria-label="Platform downloader directory"
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
          >
            {PLATFORM_SEO_PAGES.map((platform) => (
              <article
                key={platform.slug}
                className="bg-card flex flex-col justify-between gap-4 rounded-xl border p-5"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-semibold">
                      <Link
                        href={`/downloaders/${platform.slug}`}
                        className="hover:underline"
                      >
                        {platform.shortName}
                      </Link>
                    </h2>
                    <Badge
                      variant={
                        platform.verificationStatus === 'verified-public'
                          ? 'secondary'
                          : 'outline'
                      }
                      className="gap-1 text-[10px]"
                    >
                      {platform.verificationStatus === 'verified-public' ? (
                        <CheckCircle2 className="size-3" />
                      ) : platform.verificationStatus === 'official-oauth' ? (
                        <ShieldCheck className="size-3" />
                      ) : (
                        <Lock className="size-3" />
                      )}
                      {platform.statusLabel}
                    </Badge>
                  </div>

                  <p className="text-muted-foreground text-xs leading-relaxed">
                    {platform.heroSummary}
                  </p>

                  <div className="text-muted-foreground font-mono text-[11px]">
                    Formats: {platform.verifiedFormats.join(', ')}
                  </div>
                </div>

                <div className="border-t pt-3">
                  <Link
                    href={`/downloaders/${platform.slug}`}
                    className="text-primary inline-flex items-center gap-1.5 text-xs font-medium hover:underline"
                  >
                    Open {platform.shortName} Downloader
                    <ArrowRight className="size-3.5" />
                  </Link>
                </div>
              </article>
            ))}
          </section>

          <Separator />

          <section className="bg-card flex flex-wrap items-center justify-between gap-4 rounded-xl border p-5">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold">
                Need to convert, trim, compress, or resize a file directly?
              </h2>
              <p className="text-muted-foreground text-xs">
                Use Grabora’s 8 FFmpeg tools with local Range previews and SSE
                progress tracking.
              </p>
            </div>
            <Link
              href="/tools"
              className="bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-9 items-center gap-1.5 rounded-md px-4 text-xs font-medium transition-colors"
            >
              Open Media Tools
              <ArrowRight className="size-3.5" />
            </Link>
          </section>
        </main>
      </div>
    </>
  );
}
