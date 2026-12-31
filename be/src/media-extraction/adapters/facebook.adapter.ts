import { Injectable } from '@nestjs/common';
import { BasePlatformAdapter } from './base-platform.adapter.js';

@Injectable()
export class FacebookAdapter extends BasePlatformAdapter {
  readonly platform = 'facebook' as const;
  readonly displayName = 'Facebook';
  readonly domains = ['facebook.com', 'fb.watch', 'fb.com'] as const;
}
