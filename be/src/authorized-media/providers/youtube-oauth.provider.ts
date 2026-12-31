import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import type { EnvConfig } from '../../config/env.schema.js';
import { MediaExtractionError } from '../../media-extraction/errors/media-extraction.error.js';
import type { ExtractedMediaMetadata } from '../../media-extraction/types/media-extraction.types.js';
import type {
  OAuthProvider,
  OAuthProviderCapability,
  OAuthTokenExchangeResult,
  OAuthTokenRefreshResult,
} from './oauth-provider.interface.js';

const googleTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().optional(),
  expires_in: z.number().int().positive().optional(),
  scope: z.string().optional(),
  token_type: z.string().default('Bearer'),
});

const googleChannelSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        snippet: z
          .object({
            title: z.string().optional(),
          })
          .optional(),
      }),
    )
    .optional(),
});

const youtubeVideoListSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        snippet: z
          .object({
            title: z.string().optional(),
            channelTitle: z.string().optional(),
            thumbnails: z
              .record(
                z.string(),
                z.object({
                  url: z.string().url().optional(),
                }),
              )
              .optional(),
          })
          .optional(),
        contentDetails: z
          .object({
            duration: z.string().optional(),
          })
          .optional(),
        status: z
          .object({
            privacyStatus: z.string().optional(),
          })
          .optional(),
      }),
    )
    .optional(),
});

@Injectable()
export class YoutubeOAuthProvider implements OAuthProvider {
  readonly platform = 'youtube' as const;
  readonly displayName = 'YouTube (Google Official OAuth)';
  readonly scopes = [
    'https://www.googleapis.com/auth/youtube.readonly',
  ] as const;
  readonly supportsMetadata = true;
  readonly supportsPrivateDownload = false;
  readonly policyNote =
    'YouTube Data API v3 permits reading metadata for your private/unlisted videos, but prohibits binary video/audio downloads. Export your own files via Google Takeout / YouTube Studio and import under Account-Owner Exports.';

  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly redirectUri: string;

  constructor(configService: ConfigService<EnvConfig, true>) {
    this.clientId = configService.get<string>('GOOGLE_CLIENT_ID') ?? '';
    this.clientSecret = configService.get<string>('GOOGLE_CLIENT_SECRET') ?? '';
    const backendUrl = configService
      .getOrThrow<string>('BACKEND_PUBLIC_URL')
      .replace(/\/+$/, '');
    this.redirectUri =
      configService.get<string>('GOOGLE_REDIRECT_URI') ||
      `${backendUrl}/api/oauth/youtube/callback`;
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

  buildAuthorizeUrl(state: string, codeChallenge: string): string {
    this.assertConfigured();
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: this.clientId,
      redirect_uri: this.redirectUri,
      scope: this.scopes.join(' '),
      access_type: 'offline',
      prompt: 'consent',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  async exchangeCode(
    code: string,
    codeVerifier: string,
  ): Promise<OAuthTokenExchangeResult> {
    this.assertConfigured();
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: this.clientId,
      client_secret: this.clientSecret,
      redirect_uri: this.redirectUri,
      code_verifier: codeVerifier,
    });

    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!response.ok) {
      throw new MediaExtractionError({
        code: 'OAUTH_EXCHANGE_FAILED',
        message: `Google OAuth token exchange failed (HTTP ${response.status})`,
        platform: 'youtube',
        details: { provider: 'youtube' },
      });
    }

    const parsed = googleTokenResponseSchema.safeParse(await response.json());
    if (!parsed.success) {
      throw new MediaExtractionError({
        code: 'OAUTH_EXCHANGE_FAILED',
        message: 'Google OAuth token response was invalid',
        platform: 'youtube',
        details: { provider: 'youtube' },
      });
    }

    const profile = await this.fetchChannelProfile(parsed.data.access_token);

    return {
      accessToken: parsed.data.access_token,
      refreshToken: parsed.data.refresh_token ?? null,
      tokenType: parsed.data.token_type,
      scopes: parsed.data.scope
        ? parsed.data.scope.split(/\s+/).filter(Boolean)
        : [...this.scopes],
      expiresAt: parsed.data.expires_in
        ? new Date(Date.now() + parsed.data.expires_in * 1000)
        : null,
      providerAccountId: profile.id,
      providerDisplayName: profile.title,
    };
  }

  async refreshAccessToken(
    refreshToken: string,
  ): Promise<OAuthTokenRefreshResult> {
    this.assertConfigured();
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: this.clientId,
      client_secret: this.clientSecret,
    });

    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!response.ok) {
      throw new MediaExtractionError({
        code: 'TOKEN_EXPIRED',
        message: 'Google OAuth refresh token expired or was revoked',
        platform: 'youtube',
      });
    }

    const parsed = googleTokenResponseSchema.safeParse(await response.json());
    if (!parsed.success) {
      throw new MediaExtractionError({
        code: 'TOKEN_EXPIRED',
        message: 'Google OAuth refresh response was invalid',
        platform: 'youtube',
      });
    }

    return {
      accessToken: parsed.data.access_token,
      refreshToken: parsed.data.refresh_token ?? null,
      expiresAt: parsed.data.expires_in
        ? new Date(Date.now() + parsed.data.expires_in * 1000)
        : null,
      scopes: parsed.data.scope
        ? parsed.data.scope.split(/\s+/).filter(Boolean)
        : undefined,
    };
  }

  async revokeToken(accessToken: string): Promise<void> {
    const body = new URLSearchParams({ token: accessToken });
    await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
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
        message: 'Could not determine YouTube video ID from URL',
        platform: 'youtube',
      });
    }

    const params = new URLSearchParams({
      part: 'snippet,contentDetails,status',
      id: videoId,
    });
    const response = await fetch(
      `https://www.googleapis.com/youtube/v3/videos?${params.toString()}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    );

    if (response.status === 401) {
      throw new MediaExtractionError({
        code: 'TOKEN_EXPIRED',
        message: 'Google OAuth token expired or invalid; reconnect YouTube.',
        platform: 'youtube',
      });
    }

    if (!response.ok) {
      throw new MediaExtractionError({
        code: 'EXTRACTION_FAILED',
        message: `YouTube Data API v3 returned HTTP ${response.status}`,
        platform: 'youtube',
      });
    }

    const parsed = youtubeVideoListSchema.safeParse(await response.json());
    const item = parsed.success ? parsed.data.items?.[0] : undefined;
    if (!item) {
      throw new MediaExtractionError({
        code: 'ACCESS_DENIED',
        message:
          'Connected Google account does not own or cannot access this private YouTube video.',
        platform: 'youtube',
      });
    }

    const thumbs = item.snippet?.thumbnails;
    const thumbnail =
      thumbs?.maxres?.url ??
      thumbs?.high?.url ??
      thumbs?.medium?.url ??
      thumbs?.default?.url ??
      null;

    return {
      id: item.id,
      sourceUrl: url,
      webpageUrl: `https://www.youtube.com/watch?v=${item.id}`,
      platform: 'youtube',
      extractor: 'youtube-data-api-v3',
      title: item.snippet?.title ?? `YouTube ${item.id}`,
      uploader: item.snippet?.channelTitle ?? null,
      channel: item.snippet?.channelTitle ?? null,
      durationSeconds: this.parseIsoDuration(item.contentDetails?.duration),
      thumbnail,
      hasVideo: true,
      hasAudio: true,
      availableVideoFormats: [],
      availableAudioFormats: [],
      supportsOriginalQuality: false,
      resolutions: [],
      formats: [],
      extractedAt: new Date().toISOString(),
    };
  }

  private async fetchChannelProfile(
    accessToken: string,
  ): Promise<{ id: string; title: string | null }> {
    const response = await fetch(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    ).catch(() => null);

    if (!response || !response.ok) {
      return { id: 'google-account', title: null };
    }

    const parsed = googleChannelSchema.safeParse(await response.json());
    const first = parsed.success ? parsed.data.items?.[0] : undefined;
    return {
      id: first?.id ?? 'google-account',
      title: first?.snippet?.title ?? null,
    };
  }

  private extractVideoId(rawUrl: string): string | null {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.hostname.includes('youtu.be')) {
        return parsed.pathname.split('/').filter(Boolean)[0] ?? null;
      }
      const vParam = parsed.searchParams.get('v');
      if (vParam) {
        return vParam;
      }
      const segments = parsed.pathname.split('/').filter(Boolean);
      const shortsIdx = segments.indexOf('shorts');
      if (shortsIdx !== -1 && segments[shortsIdx + 1]) {
        return segments[shortsIdx + 1] ?? null;
      }
      return null;
    } catch {
      return null;
    }
  }

  private parseIsoDuration(iso?: string): number | null {
    if (!iso) {
      return null;
    }
    const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
    if (!match) {
      return null;
    }
    const hours = Number(match[1] ?? 0);
    const minutes = Number(match[2] ?? 0);
    const seconds = Number(match[3] ?? 0);
    return hours * 3600 + minutes * 60 + seconds;
  }

  private assertConfigured(): void {
    if (!this.isConfigured()) {
      throw new MediaExtractionError({
        code: 'OAUTH_NOT_CONFIGURED',
        message:
          'Google/YouTube OAuth is not configured on the server (set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET).',
        platform: 'youtube',
        details: { provider: 'youtube' },
      });
    }
  }
}
