import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DownloadArtifactService } from './../src/media-extraction/services/download-artifact.service.js';
import type { DownloadedMediaResult } from './../src/media-extraction/types/media-extraction.types.js';
import { AppModule } from './../src/app.module.js';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer()).get('/').expect(200).expect({
      name: 'MediaDrop API',
      description: 'All-in-one social media video downloader backend',
      status: 'ok',
    });
  });

  it('/api/health (GET)', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/health')
      .expect(200);

    expect(response.body).toMatchObject({
      status: 'ok',
      service: 'media-drop-be',
      checks: {
        postgres: 'up',
        redis: 'up',
      },
    });
  });

  it('/api/media/platforms (GET)', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/media/platforms')
      .expect(200);

    expect(response.body).toHaveProperty('platforms');
    const body = response.body as { platforms: Array<{ platform: string }> };
    expect(body.platforms.map((p) => p.platform)).toEqual(
      expect.arrayContaining([
        'youtube',
        'tiktok',
        'instagram',
        'x',
        'facebook',
        'reddit',
        'vimeo',
        'dailymotion',
        'peertube',
        'soundcloud',
        'generic',
      ]),
    );
  });

  it('/api/media/extract (POST) rejects invalid URL protocol', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/media/extract')
      .send({ url: 'file:///etc/passwd' })
      .expect(400);

    expect(response.body).toMatchObject({
      error: {
        code: 'INVALID_URL',
      },
    });
  });

  it('/api/downloads (POST) rejects mismatched mode and format', async () => {
    await request(app.getHttpServer())
      .post('/api/downloads')
      .send({
        url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
        mode: 'audio',
        format: 'mp4',
      })
      .expect(400);
  });

  it('/api/downloads/file/:token (GET) rejects invalid token', async () => {
    await request(app.getHttpServer())
      .get('/api/downloads/file/invalid.token.value')
      .expect(404);
  });

  it('/api/downloads/file/:token (GET) supports HTTP Range 206 and 416', async () => {
    const tempDir = await mkdtemp(
      path.join(os.tmpdir(), 'mediadrop-e2e-range-'),
    );
    const filePath = path.join(tempDir, 'sample.mp4');
    await writeFile(filePath, Buffer.from('0123456789abcdef'));

    try {
      const artifactService = app.get(DownloadArtifactService);
      const dummyResult: DownloadedMediaResult = {
        jobDir: tempDir,
        filePath,
        fileName: 'sample.mp4',
        mimeType: 'video/mp4',
        remuxMode: 'lossless-copy',
        metadata: {
          id: 'range-1',
          sourceUrl: 'https://example.com/1',
          webpageUrl: 'https://example.com/1',
          platform: 'generic',
          extractor: 'generic',
          title: 'sample',
          uploader: null,
          channel: null,
          durationSeconds: 1,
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
          durationSeconds: 1,
          fileSizeBytes: 16,
          bitRate: null,
          hasVideo: true,
          hasAudio: true,
          videoStreams: [],
          audioStreams: [],
        },
      };

      const issued = artifactService.registerArtifact(dummyResult, 'job-range');

      const partial = await request(app.getHttpServer())
        .get(issued.downloadPath)
        .set('Range', 'bytes=4-9')
        .expect(206);

      expect(partial.headers['accept-ranges']).toBe('bytes');
      expect(partial.headers['content-range']).toBe('bytes 4-9/16');
      expect(partial.headers['content-length']).toBe('6');
      expect(Buffer.from(partial.body).toString('utf8')).toBe('456789');

      await request(app.getHttpServer())
        .get(issued.downloadPath)
        .set('Range', 'bytes=50-100')
        .expect(416);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('/api/media/thumbnail/:token and /api/media/preview/stream/:token reject invalid tokens', async () => {
    await request(app.getHttpServer())
      .get('/api/media/thumbnail/invalid.token.value')
      .expect(404);
    await request(app.getHttpServer())
      .get('/api/media/preview/stream/invalid.token.value')
      .expect(404);
  });

  afterEach(async () => {
    await app.close();
  });
});
