import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRight, CheckCircle2, Info, ShieldCheck } from 'lucide-react';
import { GraboraWorkspace } from '@/components/grabora-workspace';
import { JsonLd } from '@/components/json-ld';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { getPlatformSeoBySlug, PLATFORM_SEO_PAGES } from '@/lib/platforms-seo';
import {
  buildBreadcrumbListSchema,
  buildFaqPageSchema,
  buildWebApplicationSchema,
  canonicalUrl,
  SITE_NAME,
} from '@/lib/seo';

export function generateStaticParams() {
  return PLATFORM_SEO_PAGES.map((platform) => ({
    platform: platform.slug,
  }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ platform: string }>;
}): Promise<Metadata> {
  const { platform: slug } = await params;
  const platform = getPlatformSeoBySlug(slug);
  if (!platform) {
    return {
      title: 'Downloader Not Found — MediaDrop',
      robots: { index: false, follow: false },
    };
  }

  const path = `/downloaders/${platform.slug}`;
  return {
    title: platform.metaTitle,
    description: platform.metaDescription,
    alternates: {
      canonical: path,
    },
    openGraph: {
      title: platform.metaTitle,
      description: platform.metaDescription,
      url: canonicalUrl(path),
      siteName: SITE_NAME,
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title: platform.metaTitle,
      description: platform.metaDescription,
    },
  };
}

export default async function PlatformDownloaderPage({
  params,
}: {
  params: Promise<{ platform: string }>;
}) {
  const { platform: slug } = await params;
  const platform = getPlatformSeoBySlug(slug);
  if (!platform) {
    notFound();
  }

  const pagePath = `/downloaders/${platform.slug}`;
  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: 'Downloaders', path: '/downloaders' },
    { name: platform.shortName, path: pagePath },
  ] as const;

  const webAppSchema = buildWebApplicationSchema({
    name: `${platform.name} — MediaDrop`,
    description: platform.metaDescription,
    path: pagePath,
    featureList: [
      `Resolutions: ${platform.verifiedResolutions}`,
      `Formats: ${platform.verifiedFormats.join(', ')}`,
      `Codecs: ${platform.verifiedCodecs.join(', ')}`,
      'FFprobe-verified output & expiring signed download links',
    ],
  });

  const breadcrumbSchema = buildBreadcrumbListSchema(breadcrumbs);
  const faqSchema = buildFaqPageSchema(platform.faqs);

  const relatedPlatforms = PLATFORM_SEO_PAGES.filter(
    (p) => p.slug !== platform.slug,
  ).slice(0, 6);

  const breadcrumbNav = (
    <nav
      aria-label="Breadcrumb"
      className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs"
    >
      <Link href="/" className="hover:text-foreground transition-colors">
        Home
      </Link>
      <span aria-hidden="true">/</span>
      <Link
        href="/downloaders"
        className="hover:text-foreground transition-colors"
      >
        Downloaders
      </Link>
      <span aria-hidden="true">/</span>
      <span className="text-foreground font-medium">{platform.shortName}</span>
      <Badge variant="outline" className="ml-auto font-mono text-[10px]">
        {platform.statusLabel}
      </Badge>
    </nav>
  );

  const belowFoldContent = (
    <div className="space-y-12 border-t pt-10">
      {/* Platform Technical Specifications */}
      <section
        aria-labelledby="platform-specs-heading"
        className="grid gap-6 md:grid-cols-2"
      >
        <article className="bg-card space-y-3 rounded-xl border p-5">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 text-emerald-600" />
            <h2 id="platform-specs-heading" className="text-sm font-semibold">
              Verified {platform.shortName} Capabilities
            </h2>
          </div>

          <dl className="space-y-2.5 text-xs">
            <div>
              <dt className="text-muted-foreground font-medium">
                Supported Domains
              </dt>
              <dd className="font-mono">{platform.domains.join(', ')}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground font-medium">
                Observed Resolutions / Output
              </dt>
              <dd>{platform.verifiedResolutions}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground font-medium">
                Output Containers
              </dt>
              <dd className="font-mono">
                {platform.verifiedFormats.join(', ')}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground font-medium">
                Verified Codecs
              </dt>
              <dd className="font-mono">
                {platform.verifiedCodecs.join(', ')}
              </dd>
            </div>
          </dl>
        </article>

        <article className="bg-card space-y-3 rounded-xl border p-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="text-primary size-4" />
            <h2 className="text-sm font-semibold">
              FFmpeg Stream &amp; Packaging Behavior
            </h2>
          </div>
          <p className="text-muted-foreground text-xs leading-relaxed">
            {platform.ffmpegBehavior}
          </p>

          <Separator />

          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <Info className="size-3.5 text-amber-600" />
              <span>Honest Limitations &amp; Access Notes</span>
            </div>
            <ul className="text-muted-foreground list-disc space-y-1 pl-4 text-xs leading-relaxed">
              {platform.limitations.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </article>
      </section>

      {/* Platform-Specific FAQs */}
      <section aria-labelledby="platform-faq-heading" className="space-y-4">
        <h2 id="platform-faq-heading" className="text-lg font-semibold">
          {platform.shortName} Downloader FAQs
        </h2>
        <div className="grid gap-3 md:grid-cols-3">
          {platform.faqs.map((faq) => (
            <article
              key={faq.question}
              className="bg-card space-y-2 rounded-xl border p-4"
            >
              <h3 className="text-xs font-semibold">{faq.question}</h3>
              <p className="text-muted-foreground text-xs leading-relaxed">
                {faq.answer}
              </p>
            </article>
          ))}
        </div>
      </section>

      {/* Internal Linking to Other Downloaders & Tools */}
      <section
        aria-labelledby="related-downloaders-heading"
        className="space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="related-downloaders-heading"
            className="text-sm font-semibold"
          >
            Other Supported Downloaders &amp; Media Tools
          </h2>
          <Link
            href="/tools"
            className="text-primary inline-flex items-center gap-1 text-xs font-medium hover:underline"
          >
            Explore 8 FFmpeg Tools
            <ArrowRight className="size-3.5" />
          </Link>
        </div>

        <nav
          aria-label="Related downloaders"
          className="grid gap-2.5 sm:grid-cols-2 md:grid-cols-3"
        >
          {relatedPlatforms.map((related) => (
            <Link
              key={related.slug}
              href={`/downloaders/${related.slug}`}
              className="bg-card hover:bg-accent/50 flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-xs font-medium transition-colors"
            >
              <span>{related.name}</span>
              <ArrowRight className="text-muted-foreground size-3.5 shrink-0" />
            </Link>
          ))}
        </nav>
      </section>
    </div>
  );

  return (
    <>
      <JsonLd data={webAppSchema} />
      <JsonLd data={breadcrumbSchema} />
      <JsonLd data={faqSchema} />
      <GraboraWorkspace
        initialPlatform={platform.slug}
        initialTab={platform.initialTab}
        heroTitle={platform.h1}
        heroDescription={platform.heroSummary}
        breadcrumbSlot={breadcrumbNav}
        belowFoldSlot={belowFoldContent}
        hideHomepageSections
      />
    </>
  );
}
