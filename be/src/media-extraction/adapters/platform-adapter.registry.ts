import { Injectable, Optional } from '@nestjs/common';
import { SsrfGuardService } from '../../security/ssrf-guard.service.js';
import { MediaExtractionError } from '../errors/media-extraction.error.js';
import type { PlatformCapabilitySummary } from '../types/media-extraction.types.js';
import { DailymotionAdapter } from './dailymotion.adapter.js';
import { FacebookAdapter } from './facebook.adapter.js';
import { GenericAdapter } from './generic.adapter.js';
import { InstagramAdapter } from './instagram.adapter.js';
import { PeerTubeAdapter } from './peertube.adapter.js';
import type { PlatformAdapter } from './platform-adapter.interface.js';
import { RedditAdapter } from './reddit.adapter.js';
import { SoundCloudAdapter } from './soundcloud.adapter.js';
import { TiktokAdapter } from './tiktok.adapter.js';
import { VimeoAdapter } from './vimeo.adapter.js';
import { XAdapter } from './x.adapter.js';
import { YoutubeAdapter } from './youtube.adapter.js';

@Injectable()
export class PlatformAdapterRegistry {
  private readonly adapters: readonly PlatformAdapter[];
  private readonly ssrfGuard: SsrfGuardService;

  constructor(
    youtubeAdapter: YoutubeAdapter,
    tiktokAdapter: TiktokAdapter,
    instagramAdapter: InstagramAdapter,
    xAdapter: XAdapter,
    facebookAdapter: FacebookAdapter,
    redditAdapter: RedditAdapter,
    vimeoAdapter: VimeoAdapter,
    dailymotionAdapter: DailymotionAdapter,
    peertubeAdapter: PeerTubeAdapter,
    soundcloudAdapter: SoundCloudAdapter,
    genericAdapter: GenericAdapter,
    @Optional() ssrfGuard?: SsrfGuardService,
  ) {
    this.ssrfGuard = ssrfGuard ?? new SsrfGuardService();
    this.adapters = [
      youtubeAdapter,
      tiktokAdapter,
      instagramAdapter,
      xAdapter,
      facebookAdapter,
      redditAdapter,
      vimeoAdapter,
      dailymotionAdapter,
      peertubeAdapter,
      soundcloudAdapter,
      genericAdapter,
    ];
  }

  validateAndResolve(rawUrl: string): {
    parsedUrl: URL;
    normalizedUrl: string;
    adapter: PlatformAdapter;
  } {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl.trim());
    } catch {
      throw new MediaExtractionError({
        code: 'INVALID_URL',
        message: 'Provided URL is not a valid URL',
        retryable: false,
      });
    }

    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new MediaExtractionError({
        code: 'INVALID_URL',
        message: 'Only http and https URLs are supported',
        retryable: false,
      });
    }

    if (!parsedUrl.hostname || parsedUrl.username || parsedUrl.password) {
      throw new MediaExtractionError({
        code: 'INVALID_URL',
        message: 'URL hostname is invalid or contains embedded credentials',
        retryable: false,
      });
    }

    if (!this.ssrfGuard.isSafeExternalHttpUrlSync(parsedUrl.toString())) {
      throw new MediaExtractionError({
        code: 'INVALID_URL',
        message:
          'Private, loopback, link-local, or internal hostnames are blocked',
        retryable: false,
      });
    }

    const adapter =
      this.adapters.find((candidate) => candidate.matches(parsedUrl)) ??
      this.adapters[this.adapters.length - 1];

    return {
      parsedUrl,
      normalizedUrl: adapter.normalizeUrl(parsedUrl),
      adapter,
    };
  }

  listCapabilities(): PlatformCapabilitySummary[] {
    return this.adapters.map((adapter) => adapter.getCapabilitySummary());
  }
}
