import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { Providers } from '@/components/providers';
import { SITE_NAME, SITE_URL } from '@/lib/seo';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
  display: 'swap',
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#09090b' },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default:
      'MediaDrop (Grabora) — Social Media Video Downloader & FFmpeg Tools',
    template: '%s',
  },
  description:
    'Analyze real social media streams from 144p to 8K, preview inline, merge DASH/HLS cleanly with FFmpeg lossless packaging, and run 8 FFprobe-verified media tools.',
  applicationName: SITE_NAME,
  alternates: {
    canonical: '/',
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    siteName: SITE_NAME,
    title: 'MediaDrop (Grabora) — Social Media Video Downloader & FFmpeg Tools',
    description:
      'Extract genuine video and audio streams, preview inline over HTTP Range, merge cleanly via FFmpeg, and verify every download with FFprobe.',
    url: '/',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'MediaDrop (Grabora) — Social Media Video Downloader & FFmpeg Tools',
    description:
      'Extract genuine video and audio streams from 144p to 8K with FFmpeg lossless packaging and 8 built-in media tools.',
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col font-sans">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
