import { Injectable } from '@nestjs/common';
import { BasePlatformAdapter } from './base-platform.adapter.js';

@Injectable()
export class DailymotionAdapter extends BasePlatformAdapter {
  readonly platform = 'dailymotion' as const;
  readonly displayName = 'Dailymotion';
  readonly domains = ['dailymotion.com', 'dai.ly'] as const;
}
