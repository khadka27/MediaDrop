import { Injectable } from '@nestjs/common';
import { BasePlatformAdapter } from './base-platform.adapter.js';

@Injectable()
export class XAdapter extends BasePlatformAdapter {
  readonly platform = 'x' as const;
  readonly displayName = 'X (Twitter)';
  readonly domains = ['x.com', 'twitter.com', 't.co'] as const;
}
