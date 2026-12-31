import { ConfigService } from '@nestjs/config';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EnvConfig } from '../config/env.schema.js';
import { ProcessRunnerService } from '../media-extraction/process/process-runner.service.js';
import { DownloadArtifactService } from '../media-extraction/services/download-artifact.service.js';
import { FfprobeService } from '../media-extraction/services/ffprobe.service.js';
import { MediaToolsService } from './media-tools.service.js';

describe('MediaToolsService (all 8 live FFmpeg tools)', () => {
  const runner = new ProcessRunnerService();
  let tempRoot = '';
  let sampleVideoPath = '';
  let ffprobeService: FfprobeService;
  let artifactService: DownloadArtifactService;
  let service: MediaToolsService;

  beforeAll(async () => {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), 'mediadrop-tools-test-'));
    sampleVideoPath = path.join(tempRoot, 'sample-src.mkv');

    const configService = {
      get: (key: string) =>
        key === 'DOWNLOAD_TOKEN_SECRET' ? 'tools-test-secret' : undefined,
      getOrThrow: (key: string) => {
        const map: Record<string, unknown> = {
          FFMPEG_BIN: 'ffmpeg',
          FFPROBE_BIN: 'ffprobe',
          MEDIA_TEMP_DIR: tempRoot,
          EXTRACTION_TIMEOUT_MS: 20000,
          DOWNLOAD_TIMEOUT_MS: 60000,
          DOWNLOAD_LINK_TTL_MS: 60000,
          CLEANUP_INTERVAL_MS: 60000,
          BACKEND_PUBLIC_URL: 'http://localhost:3001',
        };
        return map[key];
      },
    } as unknown as ConfigService<EnvConfig, true>;

    ffprobeService = new FfprobeService(runner, configService);
    artifactService = new DownloadArtifactService(configService);
    service = new MediaToolsService(
      runner,
      ffprobeService,
      artifactService,
      configService,
    );

    // Create a 3-second 640x480 H.264 + AAC test video
    await runner.run(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=3:size=640x480:rate=24',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=3',
        '-c:v',
        'libx264',
        '-c:a',
        'aac',
        '-shortest',
        sampleVideoPath,
      ],
      { timeoutMs: 20000 },
    );
  });

  afterAll(async () => {
    if (tempRoot) {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  async function uploadCopy(): Promise<string> {
    const copyPath = path.join(
      tempRoot,
      `upload-${Date.now()}-${Math.random()}.mkv`,
    );
    await runner.run('cp', [sampleVideoPath, copyPath], { timeoutMs: 5000 });
    const uploaded = await service.registerUploadedMedia(copyPath, 'clip.mkv');
    return uploaded.uploadToken;
  }

  it('lists all 8 media tools', () => {
    const tools = service.listTools();
    expect(tools.map((t) => t.id)).toEqual([
      'video-to-mp3',
      'video-to-mp4',
      'video-compressor',
      'video-trimmer',
      'audio-extractor',
      'thumbnail-downloader',
      'video-resizer',
      'media-format-converter',
    ]);
  });

  it('1. video-to-mp3 extracts valid mp3 audio', async () => {
    const uploadToken = await uploadCopy();
    const res = await service.executeToolJob({
      request: { uploadToken, tool: 'video-to-mp3', audioBitrateKbps: 192 },
    });
    expect(res.mimeType).toBe('audio/mpeg');
    expect(res.probed.hasVideo).toBe(false);
    expect(res.probed.audioStreams[0]?.codec).toBe('mp3');
  });

  it('2. video-to-mp4 losslessly remuxes h264+aac into mp4', async () => {
    const uploadToken = await uploadCopy();
    const res = await service.executeToolJob({
      request: { uploadToken, tool: 'video-to-mp4' },
    });
    expect(res.remuxMode).toBe('lossless-copy');
    expect(res.probed.videoStreams[0]?.codec).toBe('h264');
    expect(res.probed.audioStreams[0]?.codec).toBe('aac');
  });

  it('3. video-compressor compresses video using CRF preset', async () => {
    const uploadToken = await uploadCopy();
    const res = await service.executeToolJob({
      request: {
        uploadToken,
        tool: 'video-compressor',
        preset: 'high-compression',
      },
    });
    expect(res.probed.hasVideo).toBe(true);
    expect(res.probed.fileSizeBytes).toBeGreaterThan(0);
  });

  it('4. video-trimmer trims media to exact requested duration', async () => {
    const uploadToken = await uploadCopy();
    const res = await service.executeToolJob({
      request: {
        uploadToken,
        tool: 'video-trimmer',
        startSeconds: 0.5,
        endSeconds: 1.5,
        outputFormat: 'mp4',
      },
    });
    expect(res.probed.durationSeconds).toBeGreaterThan(0.8);
    expect(res.probed.durationSeconds).toBeLessThan(1.4);
  });

  it('5. audio-extractor extracts lossless m4a and wav', async () => {
    const uploadToken = await uploadCopy();
    const m4aRes = await service.executeToolJob({
      request: {
        uploadToken,
        tool: 'audio-extractor',
        outputFormat: 'm4a',
        audioBitrateKbps: 192,
      },
    });
    expect(m4aRes.remuxMode).toBe('lossless-copy');
    expect(m4aRes.probed.audioStreams[0]?.codec).toBe('aac');

    const wavRes = await service.executeToolJob({
      request: {
        uploadToken,
        tool: 'audio-extractor',
        outputFormat: 'wav',
        audioBitrateKbps: 192,
      },
    });
    expect(wavRes.mimeType).toBe('audio/wav');
    expect(wavRes.probed.hasAudio).toBe(true);
  });

  it('6. thumbnail-downloader extracts real jpg/png image frame', async () => {
    const uploadToken = await uploadCopy();
    const jpgRes = await service.executeToolJob({
      request: {
        uploadToken,
        tool: 'thumbnail-downloader',
        timestampSeconds: 1,
        imageFormat: 'jpg',
      },
    });
    expect(jpgRes.mimeType).toBe('image/jpeg');
    expect(jpgRes.probed.videoStreams[0]).toMatchObject({
      codec: 'mjpeg',
      width: 640,
      height: 480,
    });
    const artifact = await artifactService.resolveArtifact(
      jpgRes.downloadPath.split('/').pop()!,
    );
    const stats = await stat(artifact.filePath);
    expect(stats.size).toBeGreaterThan(0);
  });

  it('7. video-resizer scales video to target height preserving aspect ratio', async () => {
    const uploadToken = await uploadCopy();
    const res = await service.executeToolJob({
      request: {
        uploadToken,
        tool: 'video-resizer',
        targetHeight: 240,
        outputFormat: 'mp4',
      },
    });
    expect(res.probed.videoStreams[0]).toMatchObject({
      width: 320,
      height: 240,
    });
  });

  it('8. media-format-converter converts video to mov and emits real progress', async () => {
    const uploadToken = await uploadCopy();
    const progressEvents: number[] = [];
    const res = await service.executeToolJob({
      request: {
        uploadToken,
        tool: 'media-format-converter',
        targetFormat: 'mov',
      },
      onProgress: (rep) => {
        if (rep.percentage !== null) {
          progressEvents.push(rep.percentage);
        }
      },
    });
    expect(res.mimeType).toBe('video/quicktime');
    expect(res.remuxMode).toBe('lossless-copy');
    expect(progressEvents.length).toBeGreaterThan(0);
  });
});
