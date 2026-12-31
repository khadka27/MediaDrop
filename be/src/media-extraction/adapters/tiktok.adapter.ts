import { Injectable } from '@nestjs/common';
import { BasePlatformAdapter } from './base-platform.adapter.js';

@Injectable()
export class TiktokAdapter extends BasePlatformAdapter {
  readonly platform = 'tiktok' as const;
  readonly displayName = 'TikTok';
  readonly domains = ['tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'] as const;
}
