import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import type { EnvConfig } from '../../config/env.schema.js';
import { MediaExtractionError } from '../../media-extraction/errors/media-extraction.error.js';
import type {
  ExtractedMediaMetadata,
  MediaFormatInfo,
  ResolutionOption,
} from '../../media-extraction/types/media-extraction.types.js';
import type {
  OAuthProvider,
  OAuthProviderCapability,
  OAuthTokenExchangeResult,
} from './oauth-provider.interface.js';

const vimeoTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().default('bearer'),
  scope: z.string().optional(),
  user: z
    .object({
      uri: z.string().optional(),
      name: z.string().optional(),
    })
    .optional(),
});

const vimeoMediaFileSchema = z
  .object({
    quality: z.string().optional(),
    type: z.string().optional(),
    width: z.number().int().positive().nullable().optional(),
    height: z.number().int().positive().nullable().optional(),
    fps: z.number().finite().positive().nullable().optional(),
    size: z.number().int().nonnegative().nullable().optional(),
    link: z.string().url().optional(),
    rendition: z.string().optional(),
  })
  .passthrough();

const vimeoVideoSchema = z
  .object({
    uri: z.string().optional(),
    name: z.string().optional(),
    link: z.string().optional(),
    duration: z.number().finite().nonnegative().nullable().optional(),
    drm: z.boolean().optional(),
    user: z
      .object({
        name: z.string().nullable().optional(),
      })
      .optional(),
    privacy: z
      .object({
        view: z.string().optional(),
        download: z.boolean().optional(),
      })
      .optional(),
    pictures: z
      .object({
        sizes: z
          .array(
            z.object({
              width: z.number().optional(),
              link: z.string().url().optional(),
            }),
          )
          .optional(),
      })
      .optional(),
    download: z.array(vimeoMediaFileSchema).optional(),
    files: z.array(vimeoMediaFileSchema).optional(),
  })
  .passthrough();

@Injectable()
export class VimeoOAuthProvider implements OAuthProvider {
  readonly platform = 'vimeo' as const;
  readonly displayName = 'Vimeo Official OAuth';
  readonly scopes = ['public', 'private', 'video_files'] as const;
  readonly supportsMetadata = true;
  readonly supportsPrivateDownload = true;
  readonly policyNote =
    'Supports official Vimeo OAuth 2.0 for account-owner private videos and authorized progressive downloads.';

  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly redirectUri: string;

  constructor(configService: ConfigService<EnvConfig, true>) {
    this.clientId = configService.get<string>('VIMEO_CLIENT_ID') ?? '';
    this.clientSecret = configService.get<string>('VIMEO_CLIENT_SECRET') ?? '';
    const backendUrl = configService
      .getOrThrow<string>('BACKEND_PUBLIC_URL')
      .replace(/\/+$/, '');
    this.redirectUri =
      configService.get<string>('VIMEO_REDIRECT_URI') ||
      `${backendUrl}/api/oauth/vimeo/callback`;
  }

  isConfigured(): boolean {
    return Boolean(this.clientId && this.clientSecret);
  }

  getCapability(): OAuthProviderCapability {
    return {
      platform: this.platform,
      displayName: this.displayName,
      configured: this.isConfigured(),
      scopes: [...this.scopes],
      supportsMetadata: this.supportsMetadata,
      supportsPrivateDownload: this.supportsPrivateDownload,
      policyNote: this.policyNote,
    };
  }

  buildAuthorizeUrl(state: string, _codeChallenge: string): string {
    this.assertConfigured();
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: this.clientId,
      redirect_uri: this.redirectUri,
      state,
      scope: this.scopes.join(' '),
    });
    return `https://vimeo.com/oauth/authorize?${params.toString()}`;
  }

  async exchangeCode(
    code: string,
    _codeVerifier: string,
  ): Promise<OAuthTokenExchangeResult> {
    this.assertConfigured();
    const basicAuth = Buffer.from(
      `${this.clientId}:${this.clientSecret}`,
      'utf8',
    ).toString('base64');

    const response = await fetch('https://api.vimeo.com/oauth/access_token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/json',
        Accept: 'application/vnd.vimeo.*+json;version=3.4',
      },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        code,
        redirect_uri: this.redirectUri,
      }),
    });

    if (!response.ok) {
      throw new MediaExtractionError({
        code: 'OAUTH_EXCHANGE_FAILED',
        message: `Vimeo OAuth token exchange failed (HTTP ${response.status})`,
        platform: 'vimeo',
        details: { provider: 'vimeo' },
      });
    }

    const parsed = vimeoTokenResponseSchema.safeParse(await response.json());
    if (!parsed.success) {
      throw new MediaExtractionError({
        code: 'OAUTH_EXCHANGE_FAILED',
        message: 'Vimeo OAuth token response was invalid',
        platform: 'vimeo',
        details: { provider: 'vimeo' },
      });
    }

    const userUri = parsed.data.user?.uri ?? '';
    const accountId = userUri.split('/').filter(Boolean).pop() || 'vimeo-owner';

    return {
      accessToken: parsed.data.access_token,
      refreshToken: null,
      tokenType: parsed.data.token_type,
      scopes: parsed.data.scope
        ? parsed.data.scope.split(/\s+/).filter(Boolean)
        : [...this.scopes],
      expiresAt: null,
      providerAccountId: accountId,
      providerDisplayName: parsed.data.user?.name ?? null,
    };
  }

  async revokeToken(accessToken: string): Promise<void> {
    await fetch('https://api.vimeo.com/tokens', {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.vimeo.*+json;version=3.4',
      },
    }).catch(() => undefined);
  }

  async extractAuthorizedMedia(
    url: string,
    accessToken: string,
  ): Promise<ExtractedMediaMetadata> {
    const videoId = this.extractVideoId(url);
    if (!videoId) {
      throw new MediaExtractionError({
        code: 'INVALID_URL',
        message: 'Could not determine Vimeo video ID from URL',
        platform: 'vimeo',
      });
    }

    const response = await fetch(`https://api.vimeo.com/videos/${videoId}`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.vimeo.*+json;version=3.4',
      },
    });

    if (response.status === 401) {
      throw new MediaExtractionError({
        code: 'TOKEN_EXPIRED',
        message: 'Vimeo OAuth token was rejected or expired; reconnect Vimeo.',
        platform: 'vimeo',
      });
    }

    if (response.status === 403 || response.status === 404) {
      throw new MediaExtractionError({
        code: 'ACCESS_DENIED',
        message:
          'Connected Vimeo account is not authorized to access this video.',
        platform: 'vimeo',
      });
    }

    if (!response.ok) {
      throw new MediaExtractionError({
        code: 'EXTRACTION_FAILED',
        message: `Vimeo API returned HTTP ${response.status}`,
        platform: 'vimeo',
      });
    }

    const parsed = vimeoVideoSchema.safeParse(await response.json());
    if (!parsed.success) {
      throw new MediaExtractionError({
        code: 'EXTRACTION_FAILED',
        message: 'Vimeo API returned unexpected video metadata',
        platform: 'vimeo',
      });
    }

    const video = parsed.data;
    if (video.drm) {
      throw new MediaExtractionError({
        code: 'DRM_PROTECTED',
        message:
          'This Vimeo video is DRM-protected. MediaDrop does not circumvent DRM.',
        platform: 'vimeo',
      });
    }

    const rawEntries = [...(video.download ?? []), ...(video.files ?? [])];
    const progressiveFormats: MediaFormatInfo[] = [];
    const seenIds = new Set<string>();

    for (const item of rawEntries) {
      if (!item.link || item.type !== 'video/mp4') {
        continue;
      }
      const height = item.height ?? null;
      const width = item.width ?? null;
      const formatId = `vimeo-${item.quality ?? 'file'}-${height ?? 'src'}`;
      if (seenIds.has(formatId)) {
        continue;
      }
      seenIds.add(formatId);

      progressiveFormats.push({
        formatId,
        ext: 'mp4',
        url: item.link,
        resolution: width && height ? `${width}x${height}` : null,
        width,
        height,
        fps: item.fps ?? null,
        vcodec: 'h264',
        acodec: 'aac',
        hasVideo: true,
        hasAudio: true,
        isMuxed: true,
        filesize: item.size ?? null,
        filesizeApprox: null,
        tbr: null,
        vbr: null,
        abr: null,
        protocol: 'https',
        formatNote: item.rendition ?? item.quality ?? null,
      });
    }

    if (progressiveFormats.length === 0) {
      throw new MediaExtractionError({
        code: 'ACCESS_DENIED',
        message:
          'No authorized downloadable files were returned by Vimeo for this video (downloads may be disabled by the owner).',
        platform: 'vimeo',
      });
    }

    const resolutions: ResolutionOption[] = progressiveFormats
      .filter(
        (f): f is MediaFormatInfo & { height: number } => f.height !== null,
      )
      .map((f) => ({
        label: f.height >= 2160 ? `${f.height}p (4K)` : `${f.height}p`,
        width: f.width,
        height: f.height,
        fps: f.fps,
        ext: f.ext,
        vcodec: f.vcodec,
        acodec: f.acodec,
        hasAudio: true,
        requiresMerge: false,
        filesize: f.filesize,
        formatId: f.formatId,
      }))
      .sort((a, b) => b.height - a.height);

    const thumbnailSizes = video.pictures?.sizes ?? [];
    const thumbnail = thumbnailSizes[thumbnailSizes.length - 1]?.link ?? null;

    return {
      id: videoId,
      sourceUrl: url,
      webpageUrl: video.link ?? url,
      platform: 'vimeo',
      extractor: 'vimeo-official-api',
      title: video.name ?? `Vimeo ${videoId}`,
      uploader: video.user?.name ?? null,
      channel: video.user?.name ?? null,
      durationSeconds: video.duration ?? null,
      thumbnail,
      hasVideo: true,
      hasAudio: true,
      availableVideoFormats: ['mp4', 'webm', 'mkv'],
      availableAudioFormats: ['mp3', 'm4a'],
      supportsOriginalQuality: true,
      resolutions,
      formats: progressiveFormats,
      extractedAt: new Date().toISOString(),
    };
  }

  extractVideoId(rawUrl: string): string | null {
    try {
      const parsed = new URL(rawUrl);
      const segments = parsed.pathname.split('/').filter(Boolean);
      for (let i = segments.length - 1; i >= 0; i -= 1) {
        const seg = segments[i];
        if (seg && /^\d+$/.test(seg)) {
          return seg;
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  private assertConfigured(): void {
    if (!this.isConfigured()) {
      throw new MediaExtractionError({
        code: 'OAUTH_NOT_CONFIGURED',
        message:
          'Vimeo OAuth is not configured on the server (set VIMEO_CLIENT_ID and VIMEO_CLIENT_SECRET).',
        platform: 'vimeo',
        details: { provider: 'vimeo' },
      });
    }
  }
}
