import { GoneException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EnvConfig } from '../../config/env.schema.js';
import type { DownloadedMediaResult } from '../types/media-extraction.types.js';
import { DownloadArtifactService } from './download-artifact.service.js';

describe('DownloadArtifactService', () => {
  let tempRoot = '';

  beforeEach(async () => {
    tempRoot = await mkdtemp(
      path.join(os.tmpdir(), 'mediadrop-artifact-test-'),
    );
  });

  afterEach(async () => {
    if (tempRoot) {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  function createService(ttlMs: number): DownloadArtifactService {
    const configService = {
      get: (key: string) =>
        key === 'DOWNLOAD_TOKEN_SECRET' ? 'test-secret-key' : undefined,
      getOrThrow: (key: string) => {
        const map: Record<string, unknown> = {
          DOWNLOAD_LINK_TTL_MS: ttlMs,
          CLEANUP_INTERVAL_MS: 60000,
          MEDIA_TEMP_DIR: tempRoot,
          BACKEND_PUBLIC_URL: 'http://localhost:3001',
        };
        return map[key];
      },
    } as unknown as ConfigService<EnvConfig, true>;

    return new DownloadArtifactService(configService);
  }

  async function createDummyResult(
    jobName: string,
  ): Promise<DownloadedMediaResult> {
    const jobDir = path.join(tempRoot, jobName);
    await mkdir(jobDir, { recursive: true });
    const filePath = path.join(jobDir, 'video.mp4');
    await writeFile(filePath, Buffer.from('mp4-bytes'));

    return {
      jobDir,
      filePath,
      fileName: 'video.mp4',
      mimeType: 'video/mp4',
      remuxMode: 'lossless-copy',
      metadata: {
        id: '123',
        sourceUrl: 'https://example.com/123',
        webpageUrl: 'https://example.com/123',
        platform: 'generic',
        extractor: 'generic',
        title: 'video',
        uploader: null,
        channel: null,
        durationSeconds: 10,
        thumbnail: null,
        hasVideo: true,
        hasAudio: true,
        availableVideoFormats: ['mp4', 'webm', 'mkv'],
        availableAudioFormats: ['mp3', 'm4a'],
        supportsOriginalQuality: true,
        resolutions: [],
        formats: [],
        extractedAt: new Date().toISOString(),
      },
      probed: {
        filePath,
        formatName: 'mp4',
        durationSeconds: 10,
        fileSizeBytes: 9,
        bitRate: null,
        hasVideo: true,
        hasAudio: true,
        videoStreams: [],
        audioStreams: [],
      },
    };
  }

  it('issues signed expiring tokens and rejects tampered tokens', async () => {
    const service = createService(60_000);
    const result = await createDummyResult('job-valid');

    const issued = service.registerArtifact(result, 'job-valid');
    const resolved = await service.resolveArtifact(issued.token);
    expect(resolved.filePath).toBe(result.filePath);

    await expect(
      service.resolveArtifact(`${issued.token}tamper`),
    ).rejects.toBeInstanceOf(NotFoundException);

    const swapped =
      issued.token.slice(0, -2) + (issued.token.endsWith('00') ? 'ff' : '00');
    await expect(service.resolveArtifact(swapped)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('rejects expired tokens with GoneException and cleans up temp directory', async () => {
    const service = createService(25);
    const result = await createDummyResult('job-expired');
    const issued = service.registerArtifact(result, 'job-expired');

    await new Promise((r) => setTimeout(r, 45));

    await expect(service.resolveArtifact(issued.token)).rejects.toBeInstanceOf(
      GoneException,
    );
    await expect(stat(result.jobDir)).rejects.toThrow();
  });

  it('automatically removes expired artifacts during cleanupExpired()', async () => {
    const service = createService(25);
    const result = await createDummyResult('job-sweep');
    service.registerArtifact(result, 'job-sweep');

    await new Promise((r) => setTimeout(r, 45));
    const cleaned = await service.cleanupExpired();
    expect(cleaned).toBeGreaterThanOrEqual(1);
    await expect(stat(result.jobDir)).rejects.toThrow();
  });
});
