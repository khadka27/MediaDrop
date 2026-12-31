import { Injectable } from '@nestjs/common';
import { BasePlatformAdapter } from './base-platform.adapter.js';

@Injectable()
export class PeerTubeAdapter extends BasePlatformAdapter {
  readonly platform = 'peertube' as const;
  readonly displayName = 'PeerTube';
  readonly domains = ['video.blender.org', 'peertube.tv'] as const;

  override matches(url: URL): boolean {
    if (super.matches(url)) {
      return true;
    }
    return (
      url.pathname.startsWith('/videos/watch/') ||
      url.pathname.startsWith('/w/')
    );
  }
}
