import { Injectable } from '@nestjs/common';
import { BasePlatformAdapter } from './base-platform.adapter.js';

@Injectable()
export class RedditAdapter extends BasePlatformAdapter {
  readonly platform = 'reddit' as const;
  readonly displayName = 'Reddit';
  readonly domains = ['reddit.com', 'redd.it', 'v.redd.it'] as const;
}
