import { Injectable } from '@nestjs/common';
import { BasePlatformAdapter } from './base-platform.adapter.js';

@Injectable()
export class VimeoAdapter extends BasePlatformAdapter {
  readonly platform = 'vimeo' as const;
  readonly displayName = 'Vimeo';
  readonly domains = ['vimeo.com', 'player.vimeo.com'] as const;
}
