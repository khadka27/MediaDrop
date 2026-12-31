import { Injectable } from '@nestjs/common';
import { BasePlatformAdapter } from './base-platform.adapter.js';

@Injectable()
export class GenericAdapter extends BasePlatformAdapter {
  readonly platform = 'generic' as const;
  readonly displayName = 'Generic (yt-dlp)';
  readonly domains = [] as const;

  override matches(): boolean {
    return true;
  }
}
