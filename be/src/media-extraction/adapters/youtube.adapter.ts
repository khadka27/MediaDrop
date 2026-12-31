import { Injectable } from '@nestjs/common';
import { BasePlatformAdapter } from './base-platform.adapter.js';
import type { YtdlpRuntimeConfig } from './platform-adapter.interface.js';

@Injectable()
export class YoutubeAdapter extends BasePlatformAdapter {
  readonly platform = 'youtube' as const;
  readonly displayName = 'YouTube';
  readonly domains = [
    'youtube.com',
    'youtu.be',
    'music.youtube.com',
    'youtube-nocookie.com',
  ] as const;
  override readonly requiresJsRuntime = true;

  protected override getPlatformFlags(
    runtimeConfig: YtdlpRuntimeConfig,
  ): string[] {
    if (runtimeConfig.jsRuntimes) {
      return ['--js-runtimes', runtimeConfig.jsRuntimes];
    }
    return [];
  }
}
