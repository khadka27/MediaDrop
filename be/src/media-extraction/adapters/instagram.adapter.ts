import { Injectable } from '@nestjs/common';
import { BasePlatformAdapter } from './base-platform.adapter.js';

@Injectable()
export class InstagramAdapter extends BasePlatformAdapter {
  readonly platform = 'instagram' as const;
  readonly displayName = 'Instagram';
  readonly domains = ['instagram.com', 'instagr.am'] as const;
}
