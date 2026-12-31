import { ConfigService } from '@nestjs/config';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EnvConfig } from '../../config/env.schema.js';
import { ProcessRunnerService } from '../process/process-runner.service.js';
import { FfmpegService } from './ffmpeg.service.js';
import { FfprobeService } from './ffprobe.service.js';

describe('FfprobeService & FfmpegService (live binaries)', () => {
  const runner = new ProcessRunnerService();
  const configService = {
    getOrThrow: (key: string) => {
      const map: Record<string, unknown> = {
        FFPROBE_BIN: 'ffprobe',
        FFMPEG_BIN: 'ffmpeg',
        EXTRACTION_TIMEOUT_MS: 15000,
        DOWNLOAD_TIMEOUT_MS: 30000,
      };
      return map[key];
    },
  } as unknown as ConfigService<EnvConfig, true>;

  const ffprobeService = new FfprobeService(runner, configService);
  const ffmpegService = new FfmpegService(runner, configService);

  let tempDir = '';
  let sampleVideoPath = '';

  beforeAll(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'mediadrop-ffprobe-test-'));
    sampleVideoPath = path.join(tempDir, 'sample.mp4');

    await runner.run(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=1:size=320x240:rate=24',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=1',
        '-c:v',
        'libx264',
        '-c:a',
        'aac',
        '-shortest',
        sampleVideoPath,
      ],
      { timeoutMs: 15000 },
    );
  });

  afterAll(async () => {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('probes actual video and audio streams with ffprobe', async () => {
    const probed = await ffprobeService.probe(sampleVideoPath);

    expect(probed.hasVideo).toBe(true);
    expect(probed.hasAudio).toBe(true);
    expect(probed.fileSizeBytes).toBeGreaterThan(0);
    expect(probed.durationSeconds).toBeGreaterThan(0.8);
    expect(probed.videoStreams[0]).toMatchObject({
      codec: 'h264',
      width: 320,
      height: 240,
      fps: 24,
    });
    expect(probed.audioStreams[0]).toMatchObject({
      codec: 'aac',
    });
  });

  it('extracts mp3 audio with ffmpeg and verifies via ffprobe', async () => {
    const audioOut = path.join(tempDir, 'extracted.mp3');
    await ffmpegService.extractAudio(sampleVideoPath, audioOut, 'mp3', {
      audioBitrateKbps: 128,
    });

    const probedAudio = await ffprobeService.probe(audioOut);
    expect(probedAudio.hasVideo).toBe(false);
    expect(probedAudio.hasAudio).toBe(true);
    expect(probedAudio.audioStreams[0]?.codec).toBe('mp3');
    expect(probedAudio.fileSizeBytes).toBeGreaterThan(0);
  });
});
