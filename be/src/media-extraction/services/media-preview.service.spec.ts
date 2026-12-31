import { GoneException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import type { EnvConfig } from '../../config/env.schema.js';
import type { ExtractedMediaMetadata } from '../types/media-extraction.types.js';
import { MediaPreviewService } from './media-preview.service.js';

describe('MediaPreviewService', () => {
  function createService(ttlMs = 60_000): MediaPreviewService {
    const configService = {
      get: (key: string) =>
        key === 'DOWNLOAD_TOKEN_SECRET' ? 'preview-secret' : undefined,
      getOrThrow: (key: string) => {
        const map: Record<string, unknown> = {
          DOWNLOAD_LINK_TTL_MS: ttlMs,
          CLEANUP_INTERVAL_MS: 60_000,
          BACKEND_PUBLIC_URL: 'http://localhost:3001',
        };
        return map[key];
      },
    } as unknown as ConfigService<EnvConfig, true>;

    return new MediaPreviewService(configService);
  }

  function baseMetadata(
    overrides: Partial<ExtractedMediaMetadata> = {},
  ): ExtractedMediaMetadata {
    return {
      id: 'abc',
      sourceUrl: 'https://example.com/watch?v=abc',
      webpageUrl: 'https://example.com/watch?v=abc',
      platform: 'youtube',
      extractor: 'youtube',
      title: 'Sample',
      uploader: 'Creator',
      channel: 'Creator',
      durationSeconds: 120,
      thumbnail: 'https://cdn.example.com/thumb.jpg',
      hasVideo: true,
      hasAudio: true,
      availableVideoFormats: ['mp4', 'webm', 'mkv'],
      availableAudioFormats: ['mp3', 'm4a'],
      supportsOriginalQuality: true,
      resolutions: [],
      formats: [],
      extractedAt: new Date().toISOString(),
      ...overrides,
    };
  }

  it('selects browser-compatible progressive muxed video preview when available', () => {
    const service = createService();
    const preview = service.registerPreviewForMetadata(
      baseMetadata({
        formats: [
          {
            formatId: '18',
            ext: 'mp4',
            url: 'https://cdn.example.com/360.mp4',
            resolution: '640x360',
            width: 640,
            height: 360,
            fps: 30,
            vcodec: 'avc1.42001E',
            acodec: 'mp4a.40.2',
            hasVideo: true,
            hasAudio: true,
            isMuxed: true,
            filesize: 1000,
            filesizeApprox: null,
            tbr: 380,
            vbr: null,
            abr: null,
            protocol: 'https',
            formatNote: null,
          },
        ],
      }),
    );

    expect(preview.available).toBe(true);
    expect(preview.kind).toBe('video');
    expect(preview.mimeType).toBe('video/mp4');
    expect(preview.streamUrl).toMatch(
      /^http:\/\/localhost:3001\/api\/media\/preview\/stream\//,
    );
    expect(preview.thumbnailUrl).toMatch(
      /^http:\/\/localhost:3001\/api\/media\/thumbnail\//,
    );
  });

  it('falls back to audio preview for audio-only platforms', () => {
    const service = createService();
    const preview = service.registerPreviewForMetadata(
      baseMetadata({
        platform: 'soundcloud',
        hasVideo: false,
        hasAudio: true,
        availableVideoFormats: [],
        supportsOriginalQuality: false,
        formats: [
          {
            formatId: 'http_mp3',
            ext: 'mp3',
            url: 'https://cdn.example.com/track.mp3',
            resolution: 'audio only',
            width: null,
            height: null,
            fps: null,
            vcodec: null,
            acodec: 'mp3',
            hasVideo: false,
            hasAudio: true,
            isMuxed: false,
            filesize: 5000,
            filesizeApprox: null,
            tbr: 128,
            vbr: null,
            abr: 128,
            protocol: 'http',
            formatNote: null,
          },
        ],
      }),
    );

    expect(preview.available).toBe(true);
    expect(preview.kind).toBe('audio');
    expect(preview.mimeType).toBe('audio/mpeg');
  });

  it('falls back to thumbnail-only when only separated DASH or HLS streams exist', () => {
    const service = createService();
    const preview = service.registerPreviewForMetadata(
      baseMetadata({
        platform: 'instagram',
        formats: [
          {
            formatId: 'dash-v',
            ext: 'mp4',
            url: 'https://cdn.example.com/v.mp4',
            resolution: '720x1280',
            width: 720,
            height: 1280,
            fps: 30,
            vcodec: 'avc1.64001E',
            acodec: null,
            hasVideo: true,
            hasAudio: false,
            isMuxed: false,
            filesize: null,
            filesizeApprox: null,
            tbr: 1200,
            vbr: null,
            abr: null,
            protocol: 'https',
            formatNote: null,
          },
        ],
      }),
    );

    expect(preview.available).toBe(false);
    expect(preview.kind).toBe('thumbnail-only');
    expect(preview.streamUrl).toBeNull();
    expect(preview.thumbnailUrl).not.toBeNull();
  });

  it('blocks private/loopback URLs for SSRF protection and rejects expired tokens', async () => {
    const service = createService(25);
    expect(service.isSafeExternalHttpUrl('http://127.0.0.1/test.mp4')).toBe(
      false,
    );
    expect(service.isSafeExternalHttpUrl('http://169.254.169.254/latest')).toBe(
      false,
    );
    expect(service.isSafeExternalHttpUrl('https://localhost:3001/a')).toBe(
      false,
    );
    expect(service.isSafeExternalHttpUrl('https://cdn.example.com/a.mp4')).toBe(
      true,
    );

    const preview = service.registerPreviewForMetadata(
      baseMetadata({
        formats: [],
      }),
    );
    const token = preview.thumbnailPath!.split('/').pop()!;
    expect(service.resolveEntry(token, 'thumbnail').targetUrl).toBe(
      'https://cdn.example.com/thumb.jpg',
    );
    expect(() => service.resolveEntry(`${token}bad`, 'thumbnail')).toThrow(
      NotFoundException,
    );

    await new Promise((r) => setTimeout(r, 40));
    expect(() => service.resolveEntry(token, 'thumbnail')).toThrow(
      GoneException,
    );
  });
});
