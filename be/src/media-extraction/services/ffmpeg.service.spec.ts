import { ConfigService } from '@nestjs/config';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EnvConfig } from '../../config/env.schema.js';
import { ProcessRunnerService } from '../process/process-runner.service.js';
import { FfmpegService } from './ffmpeg.service.js';
import { FfprobeService } from './ffprobe.service.js';

describe('FfmpegService packaging (live ffmpeg + ffprobe)', () => {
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
  let sourceMkvPath = '';

  beforeAll(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'mediadrop-ffmpeg-pkg-'));
    sourceMkvPath = path.join(tempDir, 'source.mkv');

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
        sourceMkvPath,
      ],
      { timeoutMs: 15000 },
    );
  });

  afterAll(async () => {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('losslessly remuxes h264+aac into mp4 and verifies via ffprobe', async () => {
    const outMp4 = path.join(tempDir, 'out.mp4');
    const result = await ffmpegService.packageVideo({
      inputPath: sourceMkvPath,
      outputPath: outMp4,
      outputFormat: 'mp4',
      videoCodec: 'h264',
      audioCodec: 'aac',
      hasAudio: true,
    });

    expect(result.remuxMode).toBe('lossless-copy');
    const probed = await ffprobeService.probe(outMp4);
    expect(probed.hasVideo).toBe(true);
    expect(probed.hasAudio).toBe(true);
    expect(probed.videoStreams[0]?.codec).toBe('h264');
    expect(probed.audioStreams[0]?.codec).toBe('aac');
  });

  it('losslessly remuxes into mkv and packages lossless m4a audio', async () => {
    const outMkv = path.join(tempDir, 'out.mkv');
    const mkvRes = await ffmpegService.packageVideo({
      inputPath: sourceMkvPath,
      outputPath: outMkv,
      outputFormat: 'mkv',
      videoCodec: 'h264',
      audioCodec: 'aac',
      hasAudio: true,
    });
    expect(mkvRes.remuxMode).toBe('lossless-copy');

    const outM4a = path.join(tempDir, 'out.m4a');
    const m4aRes = await ffmpegService.packageAudio({
      inputPath: sourceMkvPath,
      outputPath: outM4a,
      outputFormat: 'm4a',
      sourceAudioCodec: 'aac',
    });
    expect(m4aRes.remuxMode).toBe('lossless-copy');

    const probedM4a = await ffprobeService.probe(outM4a);
    expect(probedM4a.hasVideo).toBe(false);
    expect(probedM4a.hasAudio).toBe(true);
    expect(probedM4a.audioStreams[0]?.codec).toBe('aac');
  });
});
