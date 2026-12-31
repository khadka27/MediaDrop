export type PlatformVerificationStatus =
  'verified-public' | 'official-oauth' | 'owner-export';

export interface PlatformSeoConfig {
  slug:
    | 'youtube'
    | 'instagram'
    | 'tiktok'
    | 'x'
    | 'dailymotion'
    | 'peertube'
    | 'soundcloud'
    | 'vimeo'
    | 'facebook'
    | 'reddit';
  name: string;
  shortName: string;
  verificationStatus: PlatformVerificationStatus;
  statusLabel: string;
  initialTab: 'public' | 'authorized';
  metaTitle: string;
  metaDescription: string;
  h1: string;
  heroSummary: string;
  domains: readonly string[];
  verifiedResolutions: string;
  verifiedFormats: readonly string[];
  verifiedCodecs: readonly string[];
  ffmpegBehavior: string;
  limitations: readonly string[];
  faqs: ReadonlyArray<{ question: string; answer: string }>;
}

export const PLATFORM_SEO_PAGES: readonly PlatformSeoConfig[] = [
  {
    slug: 'youtube',
    name: 'YouTube Video & Audio Downloader',
    shortName: 'YouTube',
    verificationStatus: 'verified-public',
    statusLabel: 'Verified Public · OAuth Metadata',
    initialTab: 'public',
    metaTitle:
      'YouTube Video & Audio Downloader (MP4, WebM, MKV, MP3) — Grabora',
    metaDescription:
      'Analyze real YouTube streams from 144p up to 4K/8K, preview online, merge adaptive DASH streams with FFmpeg lossless packaging, and save FFprobe-verified MP4, WebM, MKV, MP3, or M4A.',
    h1: 'YouTube Video & Audio Downloader',
    heroSummary:
      'Extract genuine YouTube resolutions from 144p up to 4K/8K, merge separate DASH video and audio tracks with FFmpeg, and download FFprobe-verified MP4, WebM, MKV, MP3, or M4A files.',
    domains: ['youtube.com', 'youtu.be', 'm.youtube.com'],
    verifiedResolutions:
      '144p, 240p, 360p, 480p, 720p, 1080p, 1440p, 2160p (4K), 4320p (8K)',
    verifiedFormats: ['MP4', 'WebM', 'MKV', 'MP3', 'M4A'],
    verifiedCodecs: ['AV1 (av01)', 'VP9 (vp09)', 'H.264 (avc1)', 'AAC', 'Opus'],
    ffmpegBehavior:
      'YouTube provides progressive muxed MP4 at 360p and adaptive video-only/audio-only streams for HD, 4K, and 8K. Grabora downloads both streams and remuxes losslessly (-c copy +faststart) when codecs match your chosen container.',
    limitations: [
      'Private or unlisted owner videos cannot be downloaded via API under YouTube API Services Terms; OAuth reads metadata only and owner exports can be converted cleanly.',
      'Requires Node.js runtime (--js-runtimes node) on the backend for full signature extraction across 60+ adaptive formats.',
    ],
    faqs: [
      {
        question: 'Why does 1080p or 4K YouTube take an extra merge step?',
        answer:
          'YouTube serves resolutions above 360p as separate video and audio DASH streams. Grabora fetches both streams and merges them cleanly with FFmpeg using lossless stream copying whenever possible.',
      },
      {
        question:
          'Does Grabora show true YouTube resolutions before downloading?',
        answer:
          'Yes. Every resolution, FPS rate, codec, and approximate byte size displayed comes directly from live yt-dlp format inspection with zero fabricated options.',
      },
      {
        question: 'Can I extract MP3 or M4A audio from a YouTube URL?',
        answer:
          'Yes. Switch to Audio mode after analyzing the URL to extract M4A (lossless AAC copy when compatible) or transcode cleanly to MP3.',
      },
    ],
  },
  {
    slug: 'instagram',
    name: 'Instagram Reels Video Downloader',
    shortName: 'Instagram',
    verificationStatus: 'verified-public',
    statusLabel: 'Verified Public Reels · Owner Export',
    initialTab: 'public',
    metaTitle: 'Instagram Reels Video Downloader (DASH HD Merge) — Grabora',
    metaDescription:
      'Download public Instagram Reels in original vertical HD quality by merging DASH video and audio streams with FFmpeg, or process your Meta account-owner data export.',
    h1: 'Instagram Reels Video Downloader',
    heroSummary:
      'Inspect public Instagram Reel DASH streams, merge separate H.264 video and AAC audio cleanly into fast-start MP4, or package Meta account-owner data exports.',
    domains: ['instagram.com', 'instagr.am'],
    verifiedResolutions: '480x854 (480p), 720x1280 (720p Vertical HD)',
    verifiedFormats: ['MP4', 'MKV', 'MP3', 'M4A'],
    verifiedCodecs: ['H.264 (avc1)', 'HE-AAC (mp4a.40.5)'],
    ffmpegBehavior:
      'Public Instagram Reels expose separate video-only MP4 and audio-only M4A DASH streams (zero pre-muxed files). Grabora merges them via FFmpeg and resolves exact duration via FFprobe.',
    limitations: [
      'Only unauthenticated public Reels work without login; private accounts, Stories, and rate-limited requests return clear AUTH_REQUIRED / RATE_LIMITED notices.',
      'For your own private Instagram archive, use Meta Download Your Information under Account-Owner Exports.',
    ],
    faqs: [
      {
        question:
          'Why do Instagram Reels sometimes show thumbnail preview only?',
        answer:
          'Instagram exposes separate video-only and audio-only DASH tracks without a single progressive muxed preview URL. Full video+audio is merged cleanly when you click Download.',
      },
      {
        question: 'Can Grabora download private Instagram posts or Stories?',
        answer:
          'No. Grabora never collects Instagram passwords or browser cookies. You can upload your own official Meta data export in the Authorized / Tools tabs to convert or trim files.',
      },
      {
        question: 'Are downloaded Instagram MP4 files playable everywhere?',
        answer:
          'Yes. Public Reels use H.264 video and AAC audio packaged with -movflags +faststart for instant playback across iOS, Android, and desktop browsers.',
      },
    ],
  },
  {
    slug: 'tiktok',
    name: 'TikTok Video & Audio Downloader',
    shortName: 'TikTok',
    verificationStatus: 'verified-public',
    statusLabel: 'Verified Public · Progressive MP4',
    initialTab: 'public',
    metaTitle: 'TikTok Video & Audio Downloader (MP4 & MP3) — Grabora',
    metaDescription:
      'Analyze and download public TikTok videos and audio tracks in MP4, MKV, MP3, or M4A with real codec inspection and FFprobe verification.',
    h1: 'TikTok Video & Audio Downloader',
    heroSummary:
      'Extract public TikTok video streams up to 720x1280 MP4 or pull audio tracks directly into MP3 and M4A with zero synthetic progress bars or fabricated bitrates.',
    domains: ['tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'],
    verifiedResolutions: '576x1024, 720x1280 (Vertical HD)',
    verifiedFormats: ['MP4', 'MKV', 'MP3', 'M4A'],
    verifiedCodecs: ['H.264 (avc1)', 'HEVC (H.265)', 'AAC', 'MP3'],
    ffmpegBehavior:
      'TikTok commonly returns progressive muxed MP4 variants alongside direct MP3 audio. When HEVC (H.265) is selected or needed in WebM, FFmpeg handles container packaging and reports FFprobe codec details.',
    limitations: [
      'Repeated automated requests from shared IPs may hit TikTok HTTP 429 or anti-bot gates, surfaced clearly as RATE_LIMITED errors.',
      'HEVC-encoded TikTok streams may have limited inline preview support in some desktop browsers.',
    ],
    faqs: [
      {
        question: 'Why does TikTok inline preview fail on certain videos?',
        answer:
          'Some TikTok uploads use HEVC (H.265) codecs that certain browsers do not decode inside HTML5 <video>. Grabora automatically detects this and falls back to the verified thumbnail while keeping the download fully intact.',
      },
      {
        question: 'Can I save just the sound from a public TikTok video?',
        answer:
          'Yes. Toggle Audio mode after analyzing the URL to save verified MP3 or M4A audio.',
      },
      {
        question: 'Does Grabora convert TikTok videos to H.264 MP4 if needed?',
        answer:
          'Yes. Upload any saved clip in the Video to MP4 or Media Format Converter tool to ensure broad H.264 compatibility.',
      },
    ],
  },
  {
    slug: 'x',
    name: 'X (Twitter) Video & Audio Downloader',
    shortName: 'X (Twitter)',
    verificationStatus: 'verified-public',
    statusLabel: 'Verified Public · Up to 1080p',
    initialTab: 'public',
    metaTitle:
      'X (Twitter) Video & Audio Downloader (1080p MP4 & MP3) — Grabora',
    metaDescription:
      'Download public X (formerly Twitter) video posts up to 1920x1080 MP4 or extract audio into MP3/M4A with HLS/HTTP stream selection and FFprobe validation.',
    h1: 'X (Twitter) Video & Audio Downloader',
    heroSummary:
      'Fetch public X/Twitter video posts across 270p, 360p, 720p, and 1080p HTTP/HLS streams, inspect bitrates, and save clean fast-start MP4 or MP3 audio.',
    domains: ['x.com', 'twitter.com', 'mobile.twitter.com'],
    verifiedResolutions: '480x270, 640x360, 1280x720, 1920x1080 (Full HD)',
    verifiedFormats: ['MP4', 'MKV', 'MP3', 'M4A'],
    verifiedCodecs: ['H.264 (avc1)', 'AAC'],
    ffmpegBehavior:
      'X provides both progressive HTTP MP4 renditions and segmented HLS video+audio streams. Grabora automatically merges HLS audio/video streams via FFmpeg and verifies output streams with FFprobe.',
    limitations: [
      'Non-video image/text posts return a clean UNAVAILABLE notice rather than guessing streams.',
      'Protected accounts and age-restricted posts requiring authenticated sessions are not scraped.',
    ],
    faqs: [
      {
        question: 'Both x.com and twitter.com links work?',
        answer:
          'Yes. Both domains route to the X extraction adapter and resolve real stream variants cleanly.',
      },
      {
        question: 'Can I extract 1080p MP4 from a public X post?',
        answer:
          'Whenever the post was uploaded in 1080p, Grabora lists the genuine 1920x1080 option alongside lower renditions so you can choose exact quality.',
      },
      {
        question: 'What happens if I paste a tweet without a video?',
        answer:
          'Grabora detects yt-dlp’s missing-video status and returns a clear unavailable message without creating an empty job.',
      },
    ],
  },
  {
    slug: 'dailymotion',
    name: 'Dailymotion Video Downloader',
    shortName: 'Dailymotion',
    verificationStatus: 'verified-public',
    statusLabel: 'Verified Public · HLS MP4',
    initialTab: 'public',
    metaTitle:
      'Dailymotion Video Downloader (MP4 & Audio Extraction) — Grabora',
    metaDescription:
      'Analyze public Dailymotion video HLS streams, view real frame sizes and codecs, and download FFmpeg-packaged MP4 or extracted audio tracks.',
    h1: 'Dailymotion Video Downloader',
    heroSummary:
      'Inspect live Dailymotion HLS renditions, preview compatible streams, and package public videos into MP4, MKV, MP3, or M4A with real-time progress and cancellation.',
    domains: ['dailymotion.com', 'dai.ly'],
    verifiedResolutions:
      '380p (512x344), 480p (720x480) & origin-dependent HD HLS',
    verifiedFormats: ['MP4', 'MKV', 'MP3', 'M4A'],
    verifiedCodecs: ['H.264 (avc1)', 'AAC (mp4a.40.2)'],
    ffmpegBehavior:
      'Dailymotion serves muxed HLS segments containing H.264 video and AAC audio. FFmpeg packages segments losslessly into MP4 (+faststart) or extracts MP3/M4A audio.',
    limitations: [
      'Higher-bitrate Dailymotion HLS origins can throttle throughput; selecting a lower resolution or cancelling in-progress jobs is supported anytime.',
      'Geo-blocked or removed Dailymotion IDs return structured unavailability errors.',
    ],
    faqs: [
      {
        question: 'Are Dailymotion dai.ly short links supported?',
        answer:
          'Yes. Both full dailymotion.com/video/... URLs and dai.ly short URLs match the Dailymotion adapter.',
      },
      {
        question: 'What can I do if a high-bitrate Dailymotion stream stalls?',
        answer:
          'You can cancel the active SSE job immediately and select a lower verified rendition (such as 380p or 480p) that transfers faster.',
      },
      {
        question: 'Does Dailymotion require OAuth?',
        answer:
          'No. Public Dailymotion videos are extracted directly without account credentials.',
      },
    ],
  },
  {
    slug: 'peertube',
    name: 'PeerTube Video Downloader',
    shortName: 'PeerTube',
    verificationStatus: 'verified-public',
    statusLabel: 'Verified Federated Instances',
    initialTab: 'public',
    metaTitle: 'PeerTube Video Downloader (Progressive MP4 & Audio) — Grabora',
    metaDescription:
      'Download open-source and federated PeerTube videos with real resolution metadata (even when codecs/width are omitted) and lossless MP4/MKV/audio extraction.',
    h1: 'PeerTube Video Downloader',
    heroSummary:
      'Analyze videos across federated PeerTube instances (such as Blender Video), preview progressive MP4 directly over HTTP Range, and save verified MP4 or audio.',
    domains: ['video.blender.org', 'framatube.org', 'peertube.tv'],
    verifiedResolutions: '360p, 480p, 720p, 1080p & instance-specific HD',
    verifiedFormats: ['MP4', 'WebM', 'MKV', 'MP3', 'M4A'],
    verifiedCodecs: ['H.264 (avc1)', 'AAC'],
    ffmpegBehavior:
      'PeerTube instances commonly serve direct progressive MP4 files alongside HLS playlists, enabling fast inline preview seeking and lossless MP4 remuxing.',
    limitations: [
      'Some PeerTube metadata omits pixel width or codec strings; Grabora detects stream capability safely and verifies final dimensions via FFprobe.',
    ],
    faqs: [
      {
        question: 'Does Grabora support custom federated PeerTube domains?',
        answer:
          'Yes. Major instances match the PeerTube adapter explicitly, and other federated PeerTube instances fall back seamlessly to the generic extractor with full SSRF validation.',
      },
      {
        question: 'Why does inline preview load quickly on PeerTube?',
        answer:
          'PeerTube publishes progressive HTTP MP4 files that support byte-range seeking directly in the browser.',
      },
      {
        question: 'Can I convert PeerTube downloads to WebM or MP3?',
        answer:
          'Yes. Select WebM or Audio (MP3/M4A) before queuing your download.',
      },
    ],
  },
  {
    slug: 'soundcloud',
    name: 'SoundCloud Audio Downloader',
    shortName: 'SoundCloud',
    verificationStatus: 'verified-public',
    statusLabel: 'Verified Audio-Only · MP3 & M4A',
    initialTab: 'public',
    metaTitle:
      'SoundCloud Audio Downloader (MP3 & M4A Lossless Export) — Grabora',
    metaDescription:
      'Extract public SoundCloud tracks into verified MP3 and M4A audio files with real bitrate reporting, audio preview, and FFprobe verification.',
    h1: 'SoundCloud Audio Downloader',
    heroSummary:
      'Analyze public SoundCloud tracks, audition audio streams inline with Range seeking, and download FFprobe-verified MP3 or M4A audio files.',
    domains: ['soundcloud.com', 'on.soundcloud.com'],
    verifiedResolutions: 'Audio-only (video containers automatically hidden)',
    verifiedFormats: ['MP3', 'M4A'],
    verifiedCodecs: ['MP3', 'AAC', 'Opus'],
    ffmpegBehavior:
      'When SoundCloud provides a native MP3 stream, Grabora preserves audio quality with lossless stream copy (-c:a copy) into MP3 or converts cleanly to M4A when requested.',
    limitations: [
      'SoundCloud Go+ subscriber-only previews (30-second samples) or blocked geo-tracks reflect exact platform availability.',
    ],
    faqs: [
      {
        question: 'Why are MP4/WebM/MKV video options disabled for SoundCloud?',
        answer:
          'SoundCloud tracks are audio-only. Grabora displays only genuine output options—MP3 and M4A—to prevent misleading container choices.',
      },
      {
        question:
          'Does SoundCloud support inline audio preview before downloading?',
        answer:
          'Yes. Progressive HTTP MP3/M4A audio streams render in an HTML5 <audio> player alongside cover artwork.',
      },
      {
        question:
          'Can I trim or convert a saved SoundCloud track into WAV or OGG?',
        answer:
          'Yes. Open the Tools workspace to trim timestamps or convert tracks to WAV, OGG, M4A, or MP3.',
      },
    ],
  },
  {
    slug: 'vimeo',
    name: 'Vimeo OAuth & Video Downloader',
    shortName: 'Vimeo',
    verificationStatus: 'official-oauth',
    statusLabel: 'Official OAuth 2.0 · Private Owner Videos',
    initialTab: 'authorized',
    metaTitle: 'Vimeo OAuth Video Downloader (Private & Owner Media) — Grabora',
    metaDescription:
      'Access and download your authorized private Vimeo videos using official Vimeo OAuth 2.0 (video_files scope) with encrypted token storage and FFprobe verification.',
    h1: 'Vimeo OAuth & Authorized Downloader',
    heroSummary:
      'Connect your Vimeo account via official OAuth 2.0 to inspect metadata and download owner-permitted private videos—zero password collection, zero cookie scraping, and full DRM compliance.',
    domains: ['vimeo.com', 'player.vimeo.com'],
    verifiedResolutions: 'Owner-configured progressive renditions (up to 4K)',
    verifiedFormats: ['MP4', 'WebM', 'MKV', 'MP3', 'M4A'],
    verifiedCodecs: ['H.264 (avc1)', 'AAC'],
    ffmpegBehavior:
      'Authorized progressive video_files retrieved from Vimeo API v3.4 are transferred over SSRF-validated HTTPS streams and packaged into MP4/WebM/MKV/MP3/M4A with FFprobe validation.',
    limitations: [
      'Live verification showed unauthenticated Vimeo scraping is blocked (login required); OAuth connection is required for private/gated Vimeo videos.',
      'Videos marked DRM-protected or download-disabled by the Vimeo owner return a clear access error and are never circumvented.',
    ],
    faqs: [
      {
        question: 'Why does Vimeo direct URL downloading prompt for OAuth?',
        answer:
          'Vimeo restricts automated unauthenticated access and requires authenticated API tokens (scopes: public, private, video_files) for private/owner downloads.',
      },
      {
        question: 'How are my Vimeo OAuth tokens stored?',
        answer:
          'Access tokens are encrypted at rest with AES-256-GCM before storage in PostgreSQL, protected by HttpOnly SameSite=Lax OAuth state cookies, and can be revoked or disconnected anytime.',
      },
      {
        question: 'What if a Vimeo video has downloading disabled?',
        answer:
          'Grabora respects Vimeo privacy and DRM flags and refuses unauthorized downloads with an explicit policy error.',
      },
    ],
  },
  {
    slug: 'facebook',
    name: 'Facebook Video Export & Converter',
    shortName: 'Facebook',
    verificationStatus: 'owner-export',
    statusLabel: 'Owner Export Supported · Public Gate Documented',
    initialTab: 'authorized',
    metaTitle:
      'Facebook Video Converter & Meta Data Export Packaging — Grabora',
    metaDescription:
      'Honest Facebook media support: convert, trim, compress, and extract MP3 audio from your official Meta Download Your Information exports safely without cookie scraping.',
    h1: 'Facebook Media Export & Converter',
    heroSummary:
      'Live tests confirm Facebook enforces login gates against unauthenticated downloaders. Upload your official Meta "Download Your Information" media exports here to package, trim, compress, or extract MP3 safely.',
    domains: ['facebook.com', 'fb.watch', 'm.facebook.com'],
    verifiedResolutions:
      'Full source resolution preserved from Meta export upload',
    verifiedFormats: ['MP4', 'WebM', 'MKV', 'MP3', 'M4A'],
    verifiedCodecs: ['H.264', 'AAC', 'VP9', 'Opus', 'MP3'],
    ffmpegBehavior:
      'Uploaded Meta account-owner media files are probed by FFprobe and processed with FFmpeg lossless copying (-c copy +faststart) or transcoded into your chosen format.',
    limitations: [
      'Unauthenticated Facebook scraping is currently blocked (login / no video found on test run); Grabora never asks for Facebook passwords or browser cookies.',
      'Meta Graph API does not expose third-party/private feed download endpoints.',
    ],
    faqs: [
      {
        question:
          'Can Grabora bypass Facebook login screens for private videos?',
        answer:
          'No. Grabora strictly avoids password harvesting, cookie injection, or circumventing access controls. Use Meta Download Your Information for your own videos.',
      },
      {
        question: 'What can I do once I export my Facebook video archive?',
        answer:
          'Upload the exported MP4/MOV file in the Authorized Account-Owner Export box or Media Tools tab to convert formats, compress size, trim clips, or extract MP3 audio.',
      },
      {
        question: 'Do uploaded export files stay on the server?',
        answer:
          'No. Temporary upload and output artifacts automatically expire (default 15 minutes) and are deleted from disk.',
      },
    ],
  },
  {
    slug: 'reddit',
    name: 'Reddit Video Adapter & Export Packager',
    shortName: 'Reddit',
    verificationStatus: 'owner-export',
    statusLabel: 'Auth Gated (403) · Owner Export Supported',
    initialTab: 'authorized',
    metaTitle: 'Reddit Video Adapter Status & Export Media Packager — Grabora',
    metaDescription:
      'Transparent Reddit extraction status and media packager: understand Reddit 403 gating, DASH video/audio merging, and convert exported Reddit clips safely.',
    h1: 'Reddit Media Status & Packager',
    heroSummary:
      'Unauthenticated Reddit extraction currently hits HTTP 403 blocks from Reddit servers. Use Grabora’s adapter test status or process exported v.redd.it video/audio files via FFmpeg.',
    domains: ['reddit.com', 'redd.it', 'v.redd.it'],
    verifiedResolutions:
      'Adapter registered; source export resolutions preserved',
    verifiedFormats: ['MP4', 'WebM', 'MKV', 'MP3', 'M4A'],
    verifiedCodecs: ['H.264', 'AAC', 'VP9', 'Opus', 'MP3'],
    ffmpegBehavior:
      'Reddit v.redd.it streams split video and audio into separate DASH tracks requiring FFmpeg merging. Uploaded media exports are losslessly packaged with FFprobe verification.',
    limitations: [
      'Unauthenticated server requests currently fail with HTTP 403 Blocked by Reddit policy.',
      'Reddit Data API terms prohibit unauthorized archiving/mirroring of private media.',
    ],
    faqs: [
      {
        question: 'Why does Reddit show Auth Gated (403)?',
        answer:
          'During live verification on 2026-12-31, unauthenticated Reddit URL requests returned HTTP 403 errors. Rather than misleading users, Grabora surfaces this status transparently.',
      },
      {
        question: 'Does Grabora store or request Reddit login cookies?',
        answer:
          'No. Grabora never collects Reddit credentials or browser session cookies.',
      },
      {
        question: 'Can I trim, resize, or merge saved Reddit clips?',
        answer:
          'Yes. Any uploaded clip can be converted to MP4, compressed, resized (240p–4K), trimmed, or turned into MP3/thumbnail frames in Media Tools.',
      },
    ],
  },
];

export function getPlatformSeoBySlug(
  slug: string,
): PlatformSeoConfig | undefined {
  return PLATFORM_SEO_PAGES.find((p) => p.slug === slug.toLowerCase());
}
