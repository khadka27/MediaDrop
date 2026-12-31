import { afterEach, describe, expect, it, vi } from 'vitest';
import { MediaExtractionError } from '../media-extraction/errors/media-extraction.error.js';
import { SsrfGuardService } from './ssrf-guard.service.js';

describe('SsrfGuardService', () => {
  const guard = new SsrfGuardService();

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('blocks private, loopback, CGNAT, link-local, metadata, and internal URLs synchronously', () => {
    const blocked = [
      'http://localhost:3001/api',
      'http://127.0.0.1:6379/',
      'http://169.254.169.254/latest/meta-data',
      'http://10.0.0.5/internal',
      'http://172.16.10.2/admin',
      'http://192.168.1.10/router',
      'http://100.64.0.1/cgnat',
      'http://[::1]:5432/',
      'http://[::ffff:127.0.0.1]/secret',
      'http://[fe80::1]/link',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://redis:6379/',
      'https://user:pass@example.com/video.mp4',
      'file:///etc/passwd',
    ];

    for (const url of blocked) {
      expect(guard.isSafeExternalHttpUrlSync(url)).toBe(false);
    }

    expect(guard.isSafeExternalHttpUrlSync('https://8.8.8.8/media.mp4')).toBe(
      true,
    );
    expect(
      guard.isSafeExternalHttpUrlSync('https://cdn.example.com/video.mp4'),
    ).toBe(true);
  });

  it('blocks redirects to private or metadata endpoints via safeFetch and strips credentials cross-origin', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: 'http://169.254.169.254/latest/meta-data' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      guard.safeFetch(
        'https://8.8.8.8/redirect-to-metadata',
        { headers: { Authorization: 'Bearer secret' } },
        { allowDnsLookup: false },
      ),
    ).rejects.toBeInstanceOf(MediaExtractionError);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ redirect: 'manual' });
  });

  it('strips Authorization and Cookie headers when following safe cross-origin redirects', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: 'https://1.1.1.1/final.jpg' },
        }),
      )
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await guard.safeFetch(
      'https://8.8.8.8/start.jpg',
      {
        headers: {
          Authorization: 'Bearer top-secret',
          Cookie: 'session=abc',
          Accept: 'image/*',
        },
      },
      { allowDnsLookup: false },
    );

    expect(res.status).toBe(200);
    const secondCall = fetchMock.mock.calls[1] as
      [string, RequestInit] | undefined;
    const secondHeaders = (secondCall?.[1]?.headers ?? {}) as Record<
      string,
      string
    >;
    expect(secondHeaders['Authorization']).toBeUndefined();
    expect(secondHeaders['Cookie']).toBeUndefined();
    expect(secondHeaders['Accept']).toBe('image/*');
  });
});
