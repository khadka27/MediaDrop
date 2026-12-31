import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { EnvConfig } from '../../config/env.schema.js';
import { InstagramAdapter } from '../adapters/instagram.adapter.js';
import { SoundCloudAdapter } from '../adapters/soundcloud.adapter.js';
import { YoutubeAdapter } from '../adapters/youtube.adapter.js';
import type { ProcessRunnerService } from '../process/process-runner.service.js';
import type { FfmpegService } from './ffmpeg.service.js';
import type { FfprobeService } from './ffprobe.service.js';
import { YtdlpService } from './ytdlp.service.js';

describe('YtdlpService', () => {
  function createConfigService(): ConfigService<EnvConfig, true> {
    return {
      getOrThrow: (key: string) => {
        const map: Record<string, unknown> = {
          YTDLP_BIN: 'yt-dlp',
          MEDIA_TEMP_DIR: '/tmp/mediadrop-test',
          EXTRACTION_TIMEOUT_MS: 45000,
          DOWNLOAD_TIMEOUT_MS: 300000,
        };
        return map[key];
      },
      get: (key: string) => (key === 'YTDLP_JS_RUNTIMES' ? 'node' : undefined),
    } as unknown as ConfigService<EnvConfig, true>;
  }

  it('maps real yt-dlp metadata without fabricating missing fields', async () => {
    const sampleInstagramPayload = {
      id: 'CmXl7Usr6ww',
      title: 'Video by franceinla',
      webpage_url: 'https://www.instagram.com/reel/CmXl7Usr6ww',
      extractor: 'Instagram',
      uploader: 'Consulate General of France in LA',
      duration: null,
      thumbnail: 'https://cdn.example.com/thumb.jpg',
      formats: [
        {
          format_id: 'dash-audio',
          ext: 'm4a',
          resolution: 'audio only',
          vcodec: 'none',
          acodec: 'mp4a.40.5',
          tbr: 99.399,
          filesize: null,
        },
        {
          format_id: 'dash-720',
          ext: 'mp4',
          width: 720,
          height: 1280,
          fps: 30,
          vcodec: 'avc1.64001E',
          acodec: 'none',
          tbr: 1346.114,
          filesize: null,
        },
      ],
    };

    const runner = {
      run: vi.fn().mockResolvedValue({
        stdout: JSON.stringify(sampleInstagramPayload),
        stderr: '',
        exitCode: 0,
      }),
    } as unknown as ProcessRunnerService;

    const service = new YtdlpService(
      runner,
      {} as FfprobeService,
      {} as FfmpegService,
      createConfigService(),
    );

    const result = await service.extractMetadata(
      new InstagramAdapter(),
      'https://www.instagram.com/reel/CmXl7Usr6ww',
    );

    expect(result.platform).toBe('instagram');
    expect(result.title).toBe('Video by franceinla');
    expect(result.durationSeconds).toBeNull();
    expect(result.thumbnail).toBe('https://cdn.example.com/thumb.jpg');
    expect(result.hasVideo).toBe(true);
    expect(result.hasAudio).toBe(true);
    expect(result.availableVideoFormats).toEqual(['mp4', 'webm', 'mkv']);
    expect(result.availableAudioFormats).toEqual(['mp3', 'm4a']);
    expect(result.supportsOriginalQuality).toBe(true);
    expect(result.resolutions).toEqual([
      {
        label: '1280p',
        width: 720,
        height: 1280,
        fps: 30,
        ext: 'mp4',
        vcodec: 'avc1.64001E',
        acodec: null,
        hasAudio: false,
        requiresMerge: true,
        filesize: null,
        formatId: 'dash-720',
      },
    ]);
    expect(result.formats[0]?.url).toBeNull();
  });

  it('filters out storyboard sprites and labels 8K while keeping audio-only accurate', async () => {
    const youtubePayload = {
      id: 'yt8k',
      title: '8K Test',
      formats: [
        {
          format_id: 'sb0',
          ext: 'mhtml',
          width: 48,
          height: 27,
          vcodec: 'images',
          acodec: 'none',
        },
        {
          format_id: '402',
          ext: 'mp4',
          width: 7680,
          height: 4320,
          fps: 60,
          vcodec: 'av01.0.16M.08',
          acodec: 'none',
        },
      ],
    };

    const soundcloudPayload = {
      id: 'sc1',
      title: 'Audio Track',
      formats: [
        {
          format_id: 'http_mp3',
          ext: 'mp3',
          resolution: 'audio only',
          vcodec: 'none',
          acodec: 'mp3',
        },
      ],
    };

    const runner = {
      run: vi
        .fn()
        .mockResolvedValueOnce({
          stdout: JSON.stringify(youtubePayload),
          stderr: '',
          exitCode: 0,
        })
        .mockResolvedValueOnce({
          stdout: JSON.stringify(soundcloudPayload),
          stderr: '',
          exitCode: 0,
        }),
    } as unknown as ProcessRunnerService;

    const service = new YtdlpService(
      runner,
      {} as FfprobeService,
      {} as FfmpegService,
      createConfigService(),
    );

    const ytResult = await service.extractMetadata(
      new YoutubeAdapter(),
      'https://www.youtube.com/watch?v=yt8k',
    );
    expect(ytResult.resolutions.map((r) => r.label)).toEqual(['4320p60 (8K)']);

    const scResult = await service.extractMetadata(
      new SoundCloudAdapter(),
      'https://soundcloud.com/a/b',
    );
    expect(scResult.hasVideo).toBe(false);
    expect(scResult.hasAudio).toBe(true);
    expect(scResult.availableVideoFormats).toEqual([]);
    expect(scResult.availableAudioFormats).toEqual(['mp3', 'm4a']);
    expect(scResult.supportsOriginalQuality).toBe(false);
    expect(scResult.resolutions).toEqual([]);
  });
});
