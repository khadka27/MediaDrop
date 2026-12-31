import { Injectable } from '@nestjs/common';
import { BasePlatformAdapter } from './base-platform.adapter.js';
import type { DownloadOptions } from '../types/media-extraction.types.js';

@Injectable()
export class SoundCloudAdapter extends BasePlatformAdapter {
  readonly platform = 'soundcloud' as const;
  readonly displayName = 'SoundCloud';
  readonly domains = ['soundcloud.com', 'on.soundcloud.com'] as const;

  protected override buildFormatSelector(options: DownloadOptions): string {
    return options.formatId ?? 'bestaudio/best';
  }
}
