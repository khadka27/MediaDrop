'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDownToLine,
  ArrowRightLeft,
  ArrowUpRight,
  FileAudio,
  Film,
  Image as ImageIcon,
  Layers,
  Link2,
  Maximize2,
  Minimize2,
  Music,
  Scissors,
  Sparkles,
} from 'lucide-react';
import type { MediaToolId } from '@/components/media-tools-panel';
import { PLATFORM_SEO_PAGES } from '@/lib/platforms-seo';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';

export interface PlatformCapabilitySummary {
  platform: string;
  displayName: string;
  domains: string[];
  requiresJsRuntime: boolean;
}

interface HealthResponse {
  status: 'ok' | 'degraded';
  checks?: {
    postgres?: string;
    redis?: string;
  };
}

const PLATFORM_SUPPORT_NOTES: Record<
  string,
  { badge: string; note: string; verified: boolean }
> = {
  youtube: {
    badge: 'Verified Public',
    note: '144p–4K/8K adaptive streams merged via FFmpeg; OAuth metadata for owner videos.',
    verified: true,
  },
  tiktok: {
    badge: 'Verified Public',
    note: 'Public video extraction in MP4/H.264/HEVC plus audio extraction.',
    verified: true,
  },
  instagram: {
    badge: 'Public Reels',
    note: 'Public reels merged from DASH video+audio; private posts use Owner Exports.',
    verified: true,
  },
  x: {
    badge: 'Verified Public',
    note: 'Public video tweets up to 1080p remuxed from HLS/MP4 streams.',
    verified: true,
  },
  dailymotion: {
    badge: 'Verified Public',
    note: 'Public HLS video streams; lower bitrate fallback on slow origins.',
    verified: true,
  },
  peertube: {
    badge: 'Verified Public',
    note: 'Progressive MP4 streams across federated PeerTube instances.',
    verified: true,
  },
  soundcloud: {
    badge: 'Audio Verified',
    note: 'Direct MP3/M4A audio extraction for public tracks.',
    verified: true,
  },
  vimeo: {
    badge: 'Official OAuth',
    note: 'Requires connected Vimeo OAuth account; respects owner download & DRM flags.',
    verified: false,
  },
  facebook: {
    badge: 'Owner Export',
    note: 'Unauthenticated scraping blocked; import your Meta data export safely.',
    verified: false,
  },
  reddit: {
    badge: 'Auth Gated',
    note: 'Unauthenticated requests blocked by Reddit (403); no cookie scraping.',
    verified: false,
  },
};

const MEDIA_TOOLS: Array<{
  id: MediaToolId;
  title: string;
  description: string;
  badge: string;
  icon: typeof Music;
}> = [
  {
    id: 'video-to-mp3',
    title: 'Video to MP3',
    description:
      'Extract clean MP3 tracks from uploaded videos at 128, 192, or 320 kbps.',
    badge: 'MP3',
    icon: Music,
  },
  {
    id: 'video-to-mp4',
    title: 'Video to MP4',
    description:
      'Remux compatible video and audio streams losslessly (-c copy +faststart) or transcode to H.264/AAC.',
    badge: 'MP4',
    icon: Film,
  },
  {
    id: 'video-compressor',
    title: 'Video Compressor',
    description:
      'Shrink video size with balanced, compact, or high-compression H.264 CRF presets.',
    badge: 'CRF 24–32',
    icon: Minimize2,
  },
  {
    id: 'video-trimmer',
    title: 'Video Trimmer',
    description:
      'Trim uploaded video or audio to exact start and end timestamps with FFprobe duration checks.',
    badge: 'Start → End',
    icon: Scissors,
  },
  {
    id: 'audio-extractor',
    title: 'Audio Extractor',
    description:
      'Extract audio tracks to MP3, M4A (lossless AAC copy when compatible), WAV, or OGG.',
    badge: 'MP3 · M4A · WAV · OGG',
    icon: FileAudio,
  },
  {
    id: 'thumbnail-downloader',
    title: 'Thumbnail Downloader',
    description:
      'Capture a full-resolution frame at any timestamp as JPG or PNG and download instantly.',
    badge: 'JPG · PNG',
    icon: ImageIcon,
  },
  {
    id: 'video-resizer',
    title: 'Video Resizer',
    description:
      'Scale uploaded video cleanly from 240p up to 2160p (4K) while preserving aspect ratio.',
    badge: '240p–4K',
    icon: Maximize2,
  },
  {
    id: 'media-format-converter',
    title: 'Media Format Converter',
    description:
      'Convert between MP4, WebM, MKV, MOV, MP3, M4A, WAV, and OGG with lossless copy where compatible.',
    badge: '8 Formats',
    icon: ArrowRightLeft,
  },
];

const HOW_IT_WORKS_STEPS = [
  {
    step: '01',
    title: 'Paste URL & Inspect Real Streams',
    description:
      'Select a platform or leave Auto-detect enabled. Grabora runs yt-dlp securely without shell execution and returns only real resolutions, codecs, and sizes.',
    icon: Link2,
  },
  {
    step: '02',
    title: 'Choose Format, Quality & Preview',
    description:
      'Watch an authorized Range-seekable preview (or thumbnail-only fallback), pick MP4/WebM/MKV/MP3/M4A, and review estimated size before downloading.',
    icon: Layers,
  },
  {
    step: '03',
    title: 'Queue, Merge & Verify with FFprobe',
    description:
      'BullMQ + Redis stream real percentage, speed, and ETA over SSE. FFmpeg merges tracks losslessly and FFprobe verifies the final file behind an expiring link.',
    icon: Sparkles,
  },
] as const;

const FAQS = [
  {
    id: 'resolutions',
    question: 'Why do only certain resolutions or formats appear for a video?',
    answer:
      'Grabora never fabricates quality options. The quality selector displays only the genuine streams reported by the source platform for that specific URL, alongside real file sizes when provided.',
  },
  {
    id: 'merging',
    question: 'Why does HD/4K downloading mention FFmpeg merging?',
    answer:
      'Platforms like YouTube and Instagram deliver resolutions above 360p as separate video-only and audio-only streams. Grabora downloads both and merges them with FFmpeg using lossless stream copying (-c copy) whenever codecs are compatible, then verifies the container with FFprobe.',
  },
  {
    id: 'thumbnail-fallback',
    question: 'Why do some links show a thumbnail-only preview?',
    answer:
      'When a source only exposes separated DASH or HLS segments without a browser-playable progressive stream—or if your browser cannot decode a specific codec like HEVC—Grabora falls back cleanly to a verified thumbnail preview.',
  },
  {
    id: 'expiry',
    question: 'How long do download links remain active?',
    answer:
      'Completed files are served via HMAC-signed expiring URLs (15 minutes by default). Once a link expires, temporary job directories are automatically cleaned up from disk.',
  },
  {
    id: 'private-media',
    question: 'Can I download private videos without passwords or cookies?',
    answer:
      'Grabora never collects social media passwords, browser cookies, or circumvents DRM. Private media is supported only through official OAuth 2.0 APIs (such as Vimeo) or by uploading your own official account-owner data exports.',
  },
] as const;

export function HomepageSections({
  apiUrl,
  onSelectPlatform,
  onSelectTool,
}: {
  apiUrl: string;
  onSelectPlatform: (platform: string) => void;
  onSelectTool: (toolId: MediaToolId) => void;
}) {
  const platformsQuery = useQuery({
    queryKey: ['media-platforms', apiUrl],
    queryFn: async () => {
      const res = await fetch(`${apiUrl}/api/media/platforms`);
      if (!res.ok) {
        throw new Error('Failed to load platforms');
      }
      const data = (await res.json()) as {
        platforms: PlatformCapabilitySummary[];
      };
      return data.platforms;
    },
  });

  const healthQuery = useQuery({
    queryKey: ['api-health', apiUrl],
    queryFn: async () => {
      const res = await fetch(`${apiUrl}/api/health`);
      if (!res.ok) {
        throw new Error('Health check unavailable');
      }
      return (await res.json()) as HealthResponse;
    },
    refetchInterval: 30_000,
  });

  const fetchedByPlatform = new Map(
    (platformsQuery.data ?? []).map((p) => [p.platform, p]),
  );

  const visiblePlatforms: PlatformCapabilitySummary[] = PLATFORM_SEO_PAGES.map(
    (seo) => {
      const live = fetchedByPlatform.get(seo.slug);
      return (
        live ?? {
          platform: seo.slug,
          displayName: seo.shortName,
          domains: [...seo.domains],
          requiresJsRuntime: seo.slug === 'youtube',
        }
      );
    },
  );

  return (
    <div className="space-y-16 pt-12">
      {/* Supported Platforms */}
      <section
        id="platforms"
        aria-labelledby="platforms-heading"
        className="space-y-5"
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            <h2
              id="platforms-heading"
              className="text-lg font-semibold tracking-tight sm:text-xl"
            >
              Supported Platforms
            </h2>
            <p className="text-muted-foreground text-sm">
              Live capabilities served from the NestJS extraction registry,
              marked strictly by verified access behavior.
            </p>
          </div>
          <Badge variant="outline" className="font-mono text-[11px]">
            {visiblePlatforms.length || 10} adapters registered
          </Badge>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visiblePlatforms.map((item) => {
            const meta = PLATFORM_SUPPORT_NOTES[item.platform] ?? {
              badge: 'Adapter Ready',
              note: 'Uses dedicated yt-dlp extraction adapter.',
              verified: true,
            };
            return (
              <article
                key={item.platform}
                className="bg-card hover:bg-accent/30 flex flex-col justify-between gap-3 rounded-xl border p-4 transition-colors"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">
                      <Link
                        href={`/downloaders/${item.platform}`}
                        className="hover:underline"
                      >
                        {item.displayName}
                      </Link>
                    </h3>
                    <Badge
                      variant={meta.verified ? 'secondary' : 'outline'}
                      className="text-[10px]"
                    >
                      {meta.badge}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground text-xs leading-relaxed">
                    {meta.note}
                  </p>
                </div>

                <div className="text-muted-foreground flex items-center justify-between gap-2 border-t pt-2.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => onSelectPlatform(item.platform)}
                    className="hover:text-foreground font-mono truncate text-left transition-colors cursor-pointer"
                  >
                    Quick select ({item.domains[0] || item.platform})
                  </button>
                  <Link
                    href={`/downloaders/${item.platform}`}
                    aria-label={`${item.displayName} dedicated downloader page`}
                    className="text-primary inline-flex shrink-0 items-center gap-0.5 font-medium hover:underline"
                  >
                    Guide
                    <ArrowUpRight className="size-3.5" />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <Separator />

      {/* Media Tools */}
      <section id="tools" aria-labelledby="tools-heading" className="space-y-5">
        <div className="space-y-1">
          <h2
            id="tools-heading"
            className="text-lg font-semibold tracking-tight sm:text-xl"
          >
            Media Tools
          </h2>
          <p className="text-muted-foreground text-sm">
            Purpose-built extraction, lossless packaging, and owner-export
            workflows powered by yt-dlp, FFmpeg, and FFprobe.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {MEDIA_TOOLS.map((tool) => {
            const Icon = tool.icon;
            return (
              <div
                key={tool.id}
                className="bg-card flex flex-col justify-between gap-4 rounded-xl border p-5"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="bg-muted flex size-8 items-center justify-center rounded-lg border">
                      <Icon className="text-primary size-4" />
                    </div>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {tool.badge}
                    </Badge>
                  </div>
                  <h3 className="text-sm font-semibold tracking-tight">
                    {tool.title}
                  </h3>
                  <p className="text-muted-foreground text-xs leading-relaxed">
                    {tool.description}
                  </p>
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onSelectTool(tool.id)}
                  className="w-fit text-xs"
                >
                  Open {tool.title}
                </Button>
              </div>
            );
          })}
        </div>
      </section>

      <Separator />

      {/* How It Works */}
      <section
        id="how-it-works"
        aria-labelledby="how-it-works-heading"
        className="space-y-5"
      >
        <div className="space-y-1">
          <h2
            id="how-it-works-heading"
            className="text-lg font-semibold tracking-tight sm:text-xl"
          >
            How Grabora Works
          </h2>
          <p className="text-muted-foreground text-sm">
            Transparent pipeline from URL analysis to FFprobe-verified delivery.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {HOW_IT_WORKS_STEPS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.step}
                className="bg-card space-y-3 rounded-xl border p-5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-primary font-mono text-xs font-semibold">
                    STEP {item.step}
                  </span>
                  <Icon className="text-muted-foreground size-4" />
                </div>
                <h3 className="text-sm font-semibold tracking-tight">
                  {item.title}
                </h3>
                <p className="text-muted-foreground text-xs leading-relaxed">
                  {item.description}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      <Separator />

      {/* FAQs */}
      <section id="faq" aria-labelledby="faq-heading" className="space-y-5">
        <div className="space-y-1">
          <h2
            id="faq-heading"
            className="text-lg font-semibold tracking-tight sm:text-xl"
          >
            Frequently Asked Questions
          </h2>
          <p className="text-muted-foreground text-sm">
            Technical details on formats, stream merging, previews, and privacy.
          </p>
        </div>

        <div className="bg-card rounded-xl border px-5">
          <Accordion type="single" collapsible>
            {FAQS.map((faq) => (
              <AccordionItem key={faq.id} value={faq.id}>
                <AccordionTrigger>{faq.question}</AccordionTrigger>
                <AccordionContent>{faq.answer}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>

      {/* Footer */}
      <footer className="space-y-6 border-t pt-8 pb-6">
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-start">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <div className="bg-primary text-primary-foreground flex size-6 items-center justify-center rounded">
                <ArrowDownToLine className="size-3.5" />
              </div>
              <span className="text-sm font-semibold tracking-tight">
                Grabora
              </span>
              <span className="text-muted-foreground text-xs">
                · MediaDrop Engine
              </span>
            </div>
            <p className="text-muted-foreground text-xs">
              Authorized public &amp; OAuth media extraction. Zero ads, zero
              cookie scraping, automatic file cleanup.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <Link
              href="/downloaders"
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              Downloaders
            </Link>
            <Link
              href="/tools"
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              Media Tools
            </Link>
            <a
              href="#how-it-works"
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              How It Works
            </a>
            <a
              href="#faq"
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              FAQs
            </a>
            <Badge variant="outline" className="gap-1.5 font-mono text-[11px]">
              <span
                className={`size-1.5 rounded-full ${
                  healthQuery.data?.status === 'ok'
                    ? 'bg-emerald-500'
                    : 'bg-amber-500'
                }`}
              />
              API{' '}
              {healthQuery.data?.status === 'ok'
                ? 'Online'
                : healthQuery.isLoading
                  ? 'Checking'
                  : 'Offline'}
            </Badge>
          </div>
        </div>

        <nav
          aria-label="Platform downloader links"
          className="flex flex-wrap gap-x-4 gap-y-2 border-t pt-4 text-[11px]"
        >
          {PLATFORM_SEO_PAGES.map((p) => (
            <Link
              key={p.slug}
              href={`/downloaders/${p.slug}`}
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              {p.shortName} Downloader
            </Link>
          ))}
        </nav>
      </footer>
    </div>
  );
}
