import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { EnvConfig } from '../config/env.schema.js';
import { DailymotionAdapter } from '../media-extraction/adapters/dailymotion.adapter.js';
import { FacebookAdapter } from '../media-extraction/adapters/facebook.adapter.js';
import { GenericAdapter } from '../media-extraction/adapters/generic.adapter.js';
import { InstagramAdapter } from '../media-extraction/adapters/instagram.adapter.js';
import { PeerTubeAdapter } from '../media-extraction/adapters/peertube.adapter.js';
import { PlatformAdapterRegistry } from '../media-extraction/adapters/platform-adapter.registry.js';
import { RedditAdapter } from '../media-extraction/adapters/reddit.adapter.js';
import { SoundCloudAdapter } from '../media-extraction/adapters/soundcloud.adapter.js';
import { TiktokAdapter } from '../media-extraction/adapters/tiktok.adapter.js';
import { VimeoAdapter } from '../media-extraction/adapters/vimeo.adapter.js';
import { XAdapter } from '../media-extraction/adapters/x.adapter.js';
import { YoutubeAdapter } from '../media-extraction/adapters/youtube.adapter.js';
import type { DownloadArtifactService } from '../media-extraction/services/download-artifact.service.js';
import type { FfmpegService } from '../media-extraction/services/ffmpeg.service.js';
import type { FfprobeService } from '../media-extraction/services/ffprobe.service.js';
import type { MediaPreviewService } from '../media-extraction/services/media-preview.service.js';
import { AuthorizedMediaService } from './authorized-media.service.js';
import type { OAuthAccountsService } from './oauth/oauth-accounts.service.js';
import { VimeoOAuthProvider } from './providers/vimeo-oauth.provider.js';
import { YoutubeOAuthProvider } from './providers/youtube-oauth.provider.js';

describe('AuthorizedMediaService', () => {
  function createService() {
    const config = {
      get: () => '',
      getOrThrow: (key: string) => {
        if (key === 'BACKEND_PUBLIC_URL') {
          return 'http://localhost:3001';
        }
        if (key === 'MEDIA_TEMP_DIR') {
          return '/tmp/mediadrop-auth-test';
        }
        if (key === 'DOWNLOAD_TIMEOUT_MS') {
          return 30000;
        }
        return '';
      },
    } as unknown as ConfigService<EnvConfig, true>;

    const registry = new PlatformAdapterRegistry(
      new YoutubeAdapter(),
      new TiktokAdapter(),
      new InstagramAdapter(),
      new XAdapter(),
      new FacebookAdapter(),
      new RedditAdapter(),
      new VimeoAdapter(),
      new DailymotionAdapter(),
      new PeerTubeAdapter(),
      new SoundCloudAdapter(),
      new GenericAdapter(),
    );

    const vimeoProvider = new VimeoOAuthProvider(config);
    const youtubeProvider = new YoutubeOAuthProvider(config);

    const service = new AuthorizedMediaService(
      registry,
      {
        getValidAccessToken: vi.fn(),
      } as unknown as OAuthAccountsService,
      vimeoProvider,
      youtubeProvider,
      {} as MediaPreviewService,
      {} as FfmpegService,
      {} as FfprobeService,
      {} as DownloadArtifactService,
      config,
    );

    return { service, vimeoProvider };
  }

  it('returns clear PRIVATE_MEDIA_UNSUPPORTED errors for unsupported private platforms', async () => {
    const { service } = createService();

    await expect(
      service.extractAuthorized('https://www.instagram.com/reel/CmXl7Usr6ww'),
    ).rejects.toMatchObject({
      code: 'PRIVATE_MEDIA_UNSUPPORTED',
      platform: 'instagram',
    });

    await expect(
      service.extractAuthorized('https://www.tiktok.com/@nasa/video/123'),
    ).rejects.toMatchObject({
      code: 'PRIVATE_MEDIA_UNSUPPORTED',
      platform: 'tiktok',
    });
  });

  it('returns clear API_DOWNLOAD_RESTRICTED error when attempting private YouTube download', async () => {
    const { service } = createService();

    await expect(
      service.downloadAuthorized({
        url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
        mode: 'video',
        format: 'mp4',
      }),
    ).rejects.toMatchObject({
      code: 'API_DOWNLOAD_RESTRICTED',
      platform: 'youtube',
    });
  });

  it('rejects DRM-protected Vimeo media without circumventing DRM', async () => {
    const { vimeoProvider } = createService();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          uri: '/videos/1084537',
          name: 'DRM Video',
          drm: true,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    try {
      await expect(
        vimeoProvider.extractAuthorizedMedia(
          'https://vimeo.com/1084537',
          'token-123',
        ),
      ).rejects.toMatchObject({
        code: 'DRM_PROTECTED',
        platform: 'vimeo',
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
