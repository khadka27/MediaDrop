import type { Metadata } from 'next';
import { GraboraWorkspace } from '@/components/grabora-workspace';
import { JsonLd } from '@/components/json-ld';
import { buildWebApplicationSchema, canonicalUrl, SITE_NAME } from '@/lib/seo';

export const metadata: Metadata = {
  title:
    'MediaDrop (Grabora) — All-in-One Social Media Video Downloader & Tools',
  description:
    'Analyze verified YouTube, Instagram Reels, TikTok, X, PeerTube, Dailymotion, and SoundCloud streams (144p–8K), package via FFmpeg, or run 8 built-in media tools.',
  alternates: {
    canonical: '/',
  },
  openGraph: {
    title:
      'MediaDrop (Grabora) — All-in-One Social Media Video Downloader & Tools',
    description:
      'Analyze real social streams, preview inline, merge DASH/HLS losslessly with FFmpeg, and convert media cleanly without ads or cookie scraping.',
    url: canonicalUrl('/'),
    siteName: SITE_NAME,
    type: 'website',
  },
};

export default function Home() {
  const schema = buildWebApplicationSchema({
    name: 'MediaDrop — Grabora',
    description:
      'Open media extraction and FFmpeg conversion workbench supporting genuine stream inspection, lossless remuxing, and FFprobe verification.',
    path: '/',
    featureList: [
      'Real yt-dlp stream inspection (144p–8K)',
      'Lossless FFmpeg DASH/HLS merging & remuxing',
      'HTTP Range seekable media previews',
      'Official OAuth 2.0 Vimeo integration & Owner Exports',
      '8 FFmpeg Media Tools (MP3, MP4, Compress, Trim, Resize, Audio, Thumbnail, Convert)',
    ],
  });

  return (
    <>
      <JsonLd data={schema} />
      <GraboraWorkspace />
    </>
  );
}
