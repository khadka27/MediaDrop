import { PlatformInfoDto, PlatformSlug } from './types';

export interface PlatformDefinition extends Omit<
  PlatformInfoDto,
  'healthStatus' | 'lastCheckedAt' | 'successRate24h'
> {
  domains: string[];
  pathHint?: string;
}

export const PLATFORM_DEFINITIONS: PlatformDefinition[] = [
  {
    slug: 'instagram',
    name: 'Instagram',
    shortName: 'Instagram',
    description: 'Download public Instagram Reels, video posts, and authorized carousel clips.',
    supportLevel: 'experimental',
    enabled: true,
    requiresAuth: false,
    supportsVideo: true,
    supportsAudio: true,
    supportsPreview: true,
    supportsSubtitles: false,
    landingPath: '/instagram-video-downloader',
    exampleUrl: 'https://www.instagram.com/reel/...',
    notes: 'Public Reels and posts supported via yt-dlp when platform endpoints permit; private accounts require owner export.',
    domains: ['instagram.com', 'instagr.am'],
  },
  {
    slug: 'facebook',
    name: 'Facebook',
    shortName: 'Facebook',
    description: 'Save public Facebook Watch videos and Facebook Reels in available MP4 quality.',
    supportLevel: 'experimental',
    enabled: true,
    requiresAuth: false,
    supportsVideo: true,
    supportsAudio: true,
    supportsPreview: true,
    supportsSubtitles: false,
    landingPath: '/facebook-video-downloader',
    exampleUrl: 'https://www.facebook.com/reel/...',
    notes: 'Public Watch and Reel links supported; private group or friend-only posts are not accessible.',
    domains: ['facebook.com', 'fb.watch', 'fb.com'],
  },
  {
    slug: 'tiktok',
    name: 'TikTok',
    shortName: 'TikTok',
    description: 'Analyze and download public TikTok videos or extract audio tracks.',
    supportLevel: 'experimental',
    enabled: true,
    requiresAuth: false,
    supportsVideo: true,
    supportsAudio: true,
    supportsPreview: true,
    supportsSubtitles: true,
    landingPath: '/tiktok-video-downloader',
    exampleUrl: 'https://www.tiktok.com/@creator/video/...',
    notes: 'Public video posts supported where permitted by TikTok; sound/tag feeds are disabled.',
    domains: ['tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'],
  },
  {
    slug: 'youtube',
    name: 'YouTube',
    shortName: 'YouTube',
    description: 'Inspect formats and download authorized YouTube videos and Shorts where permitted.',
    supportLevel: 'experimental',
    enabled: true,
    requiresAuth: false,
    supportsVideo: true,
    supportsAudio: true,
    supportsPreview: true,
    supportsSubtitles: true,
    landingPath: '/youtube-video-downloader',
    exampleUrl: 'https://www.youtube.com/watch?v=...',
    notes: 'Only for videos you are authorized to download. Subject to YouTube bot/DRM checks.',
    domains: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'],
  },
  {
    slug: 'twitter',
    name: 'X (Twitter)',
    shortName: 'X / Twitter',
    description: 'Extract public X/Twitter video posts and convert to MP4 or MP3.',
    supportLevel: 'experimental',
    enabled: true,
    requiresAuth: false,
    supportsVideo: true,
    supportsAudio: true,
    supportsPreview: true,
    supportsSubtitles: false,
    landingPath: '/twitter-video-downloader',
    exampleUrl: 'https://x.com/user/status/...',
    notes: 'Supports public x.com and twitter.com video posts.',
    domains: ['x.com', 'twitter.com', 't.co'],
  },
  {
    slug: 'reddit',
    name: 'Reddit',
    shortName: 'Reddit',
    description: 'Download Reddit v.redd.it videos with properly merged DASH video and audio streams.',
    supportLevel: 'experimental',
    enabled: true,
    requiresAuth: false,
    supportsVideo: true,
    supportsAudio: true,
    supportsPreview: true,
    supportsSubtitles: false,
    landingPath: '/reddit-video-downloader',
    exampleUrl: 'https://www.reddit.com/r/.../comments/...',
    notes: 'Automatically merges separate Reddit video and audio tracks via FFmpeg.',
    domains: ['reddit.com', 'redd.it', 'v.redd.it'],
  },
  {
    slug: 'vimeo',
    name: 'Vimeo',
    shortName: 'Vimeo',
    description: 'Authorized Vimeo video inspection and downloads when public API or OAuth access is available.',
    supportLevel: 'auth_required',
    enabled: true,
    requiresAuth: true,
    supportsVideo: true,
    supportsAudio: true,
    supportsPreview: true,
    supportsSubtitles: true,
    landingPath: '/vimeo-video-downloader',
    exampleUrl: 'https://vimeo.com/...',
    notes: 'Live verification showed Vimeo web extractor currently requires login credentials; unauthenticated public downloads may return authorization required.',
    domains: ['vimeo.com', 'player.vimeo.com'],
  },
  {
    slug: 'dailymotion',
    name: 'Dailymotion',
    shortName: 'Dailymotion',
    description: 'Analyze and download public Dailymotion videos in available resolutions.',
    supportLevel: 'experimental',
    enabled: true,
    requiresAuth: false,
    supportsVideo: true,
    supportsAudio: true,
    supportsPreview: true,
    supportsSubtitles: true,
    landingPath: '/supported-platforms',
    exampleUrl: 'https://www.dailymotion.com/video/...',
    notes: 'Uses yt-dlp Dailymotion extractor for public non-DRM streams.',
    domains: ['dailymotion.com', 'dai.ly'],
  },
  {
    slug: 'pinterest',
    name: 'Pinterest',
    shortName: 'Pinterest',
    description: 'Save public Pinterest video pins in original MP4 quality.',
    supportLevel: 'experimental',
    enabled: true,
    requiresAuth: false,
    supportsVideo: true,
    supportsAudio: true,
    supportsPreview: true,
    supportsSubtitles: false,
    landingPath: '/pinterest-video-downloader',
    exampleUrl: 'https://www.pinterest.com/pin/...',
    notes: 'Supports public video pins; image-only pins return metadata/thumbnail only.',
    domains: ['pinterest.com', 'pin.it'],
  },
  {
    slug: 'threads',
    name: 'Threads',
    shortName: 'Threads',
    description: 'Threads extraction status and authorized alternative workflows.',
    supportLevel: 'unsupported',
    enabled: false,
    requiresAuth: false,
    supportsVideo: false,
    supportsAudio: false,
    supportsPreview: false,
    supportsSubtitles: false,
    landingPath: '/threads-video-downloader',
    exampleUrl: 'https://www.threads.net/@user/post/...',
    notes: 'No dedicated Threads extractor exists in yt-dlp 2026.12.12. Disabled until verified extractor support is available.',
    domains: ['threads.net', 'threads.com'],
  },
  {
    slug: 'twitch',
    name: 'Twitch',
    shortName: 'Twitch',
    description: 'Download public Twitch clips and supported VOD segments.',
    supportLevel: 'experimental',
    enabled: true,
    requiresAuth: false,
    supportsVideo: true,
    supportsAudio: true,
    supportsPreview: true,
    supportsSubtitles: false,
    landingPath: '/supported-platforms',
    exampleUrl: 'https://clips.twitch.tv/...',
    notes: 'Clips and public non-subscriber VODs supported within duration limits.',
    domains: ['twitch.tv', 'clips.twitch.tv'],
  },
  {
    slug: 'telegram',
    name: 'Telegram',
    shortName: 'Telegram',
    description: 'Download public Telegram channel video embeds (t.me/channel/id).',
    supportLevel: 'experimental',
    enabled: true,
    requiresAuth: false,
    supportsVideo: true,
    supportsAudio: true,
    supportsPreview: true,
    supportsSubtitles: false,
    landingPath: '/supported-platforms',
    exampleUrl: 'https://t.me/channel/123',
    notes: 'Public embedded channel messages only; private chats require manual export upload.',
    domains: ['t.me', 'telegram.me'],
  },
  {
    slug: 'direct',
    name: 'Direct Media & Streams',
    shortName: 'Direct URL',
    description: 'Inspect, preview, and process authorized direct MP4, WebM, HLS (.m3u8), and DASH (.mpd) URLs.',
    supportLevel: 'verified',
    enabled: true,
    requiresAuth: false,
    supportsVideo: true,
    supportsAudio: true,
    supportsPreview: true,
    supportsSubtitles: false,
    landingPath: '/supported-platforms',
    exampleUrl: 'https://example.com/video.mp4',
    notes: 'Verified end-to-end with yt-dlp and FFprobe stream inspection.',
    domains: [],
  },
  {
    slug: 'upload',
    name: 'Uploaded Media',
    shortName: 'Upload',
    description: 'Convert, trim, resize, compress, or extract audio from your own uploaded media files.',
    supportLevel: 'verified',
    enabled: true,
    requiresAuth: false,
    supportsVideo: true,
    supportsAudio: true,
    supportsPreview: true,
    supportsSubtitles: false,
    landingPath: '/tools',
    exampleUrl: 'Local MP4 / WebM / MOV / MKV file',
    notes: 'Verified locally with FFmpeg 6.1.1 and FFprobe content inspection.',
    domains: [],
  },
];

export function getPlatformDefinition(slug: PlatformSlug): PlatformDefinition | undefined {
  return PLATFORM_DEFINITIONS.find((p) => p.slug === slug);
}

function hostMatchesDomain(hostname: string, domain: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === domain || lower.endsWith(`.${domain}`);
}

export function detectPlatformFromUrl(rawUrl: string): PlatformSlug | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    for (const def of PLATFORM_DEFINITIONS) {
      if (def.domains.some((d) => hostMatchesDomain(host, d))) {
        return def.slug;
      }
    }
    const pathLower = parsed.pathname.toLowerCase();
    if (
      pathLower.endsWith('.mp4') ||
      pathLower.endsWith('.webm') ||
      pathLower.endsWith('.mov') ||
      pathLower.endsWith('.mkv') ||
      pathLower.endsWith('.m3u8') ||
      pathLower.endsWith('.mpd') ||
      pathLower.endsWith('.mp3') ||
      pathLower.endsWith('.m4a')
    ) {
      return 'direct';
    }
    return 'direct';
  } catch {
    return null;
  }
}

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'fbclid',
  'gclid',
  'igshid',
  'si',
  'feature',
  'ref',
  'ref_src',
  's',
  't',
]);

export function canonicalizeMediaUrl(rawUrl: string, platform?: PlatformSlug): string {
  const parsed = new URL(rawUrl.trim());
  parsed.hash = '';
  for (const key of Array.from(parsed.searchParams.keys())) {
    if (TRACKING_PARAMS.has(key.toLowerCase())) {
      parsed.searchParams.delete(key);
    }
  }
  if (platform === 'twitter' && parsed.hostname.toLowerCase() === 'twitter.com') {
    parsed.hostname = 'x.com';
  }
  if (platform === 'youtube' && parsed.hostname.toLowerCase() === 'youtu.be') {
    const videoId = parsed.pathname.replace(/^\/+/, '').split('/')[0];
    if (videoId) {
      return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
    }
  }
  return parsed.toString();
}
