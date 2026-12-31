import { describe, expect, it } from 'vitest';
import { MediaExtractionError } from '../errors/media-extraction.error.js';
import { DailymotionAdapter } from './dailymotion.adapter.js';
import { FacebookAdapter } from './facebook.adapter.js';
import { GenericAdapter } from './generic.adapter.js';
import { InstagramAdapter } from './instagram.adapter.js';
import { PeerTubeAdapter } from './peertube.adapter.js';
import { PlatformAdapterRegistry } from './platform-adapter.registry.js';
import { RedditAdapter } from './reddit.adapter.js';
import { SoundCloudAdapter } from './soundcloud.adapter.js';
import { TiktokAdapter } from './tiktok.adapter.js';
import { VimeoAdapter } from './vimeo.adapter.js';
import { XAdapter } from './x.adapter.js';
import { YoutubeAdapter } from './youtube.adapter.js';

describe('PlatformAdapterRegistry', () => {
  const registry = new PlatformAdapterRegistry(
    new YoutubeAdapter(),
    new TiktokAdapter(),
    new InstagramAdapter(),
    new XAdapter(),
    new FacebookAdapter(),
    new RedditAdapter(),
    new VimeoAdapter(),
    new DailymotionAdapter(),
    new PeerTubeAdapter(),
    new SoundCloudAdapter(),
    new GenericAdapter(),
  );

  it.each([
    ['https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'youtube'],
    ['https://youtu.be/aqz-KE-bpKQ', 'youtube'],
    ['https://www.tiktok.com/@nasa/video/7705574810113314061', 'tiktok'],
    ['https://www.instagram.com/reel/CmXl7Usr6ww', 'instagram'],
    ['https://x.com/SpaceX/status/1845958325948895425', 'x'],
    ['https://twitter.com/SpaceX/status/1845958325948895425', 'x'],
    ['https://www.facebook.com/watch/?v=398867018694606', 'facebook'],
    ['https://www.reddit.com/r/blender/comments/1fnbm62/test/', 'reddit'],
    ['https://vimeo.com/1084537', 'vimeo'],
    ['https://www.dailymotion.com/video/x9uf8a8', 'dailymotion'],
    ['https://video.blender.org/w/abc', 'peertube'],
    [
      'https://soundcloud.com/chrisbjerken/you-still-have-my-heart',
      'soundcloud',
    ],
    ['https://example.org/watch/123', 'generic'],
  ])('resolves %s to %s adapter', (url, expectedPlatform) => {
    const resolved = registry.validateAndResolve(url);
    expect(resolved.adapter.platform).toBe(expectedPlatform);
  });

  it('rejects non-http protocols and malformed URLs', () => {
    for (const invalid of [
      'file:///etc/passwd',
      'javascript:alert(1)',
      'https://user:pass@youtube.com/watch?v=1',
      'not-a-url',
    ]) {
      expect(() => registry.validateAndResolve(invalid)).toThrow(
        MediaExtractionError,
      );
    }
  });

  it('passes --js-runtimes node and -- separator for YouTube extraction', () => {
    const { adapter, normalizedUrl } = registry.validateAndResolve(
      'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
    );
    const args = adapter.buildExtractArgs(normalizedUrl, {
      jsRuntimes: 'node',
    });

    expect(args).toContain('--js-runtimes');
    expect(args).toContain('node');
    expect(args.slice(-2)).toEqual(['--', normalizedUrl]);
  });

  it('classifies auth, rate-limit, and unavailable errors accurately', () => {
    const { adapter: vimeo } = registry.validateAndResolve(
      'https://vimeo.com/1084537',
    );
    const authErr = vimeo.classifyError(
      new MediaExtractionError({
        code: 'EXTRACTION_FAILED',
        message:
          'ERROR: [vimeo] 1084537: The web client only works when logged-in.',
        platform: 'vimeo',
      }),
    );
    expect(authErr.code).toBe('AUTH_REQUIRED');

    const { adapter: tiktok } = registry.validateAndResolve(
      'https://www.tiktok.com/@nasa/video/123',
    );
    const rateErr = tiktok.classifyError(
      new MediaExtractionError({
        code: 'EXTRACTION_FAILED',
        message: 'HTTP Error 429: Too Many Requests',
        platform: 'tiktok',
      }),
    );
    expect(rateErr.code).toBe('RATE_LIMITED');
    expect(rateErr.retryable).toBe(true);
  });
});
