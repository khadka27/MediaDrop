import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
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

  afterEach(async () => {
    await app.close();
  });
});
