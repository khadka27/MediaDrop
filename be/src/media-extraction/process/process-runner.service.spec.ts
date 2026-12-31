import { describe, expect, it } from 'vitest';
import { MediaExtractionError } from '../errors/media-extraction.error.js';
import { ProcessRunnerService } from './process-runner.service.js';

describe('ProcessRunnerService', () => {
  const runner = new ProcessRunnerService();

  it('executes process without shell interpolation', async () => {
    const payload = '$(echo injected); && ls';
    const result = await runner.run(
      process.execPath,
      ['-e', 'process.stdout.write(process.argv[1])', payload],
      { timeoutMs: 5000 },
    );

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(payload);
  });

  it('throws TIMEOUT when process exceeds timeoutMs', async () => {
    await expect(
      runner.run(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], {
        timeoutMs: 100,
        platform: 'youtube',
      }),
    ).rejects.toMatchObject({
      code: 'TIMEOUT',
      platform: 'youtube',
      retryable: true,
    });
  });

  it('throws CANCELLED when AbortSignal aborts an in-flight process', async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 75);

    await expect(
      runner.run(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], {
        timeoutMs: 5000,
        signal: controller.signal,
        platform: 'tiktok',
      }),
    ).rejects.toMatchObject({
      code: 'CANCELLED',
      platform: 'tiktok',
      retryable: false,
    });
  });

  it('throws CANCELLED immediately when AbortSignal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      runner.run(process.execPath, ['-e', 'process.exit(0)'], {
        timeoutMs: 5000,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({
      code: 'CANCELLED',
    });
  });

  it('throws BINARY_NOT_FOUND when command does not exist', async () => {
    await expect(
      runner.run('definitely-not-a-real-binary-xyz', [], {
        timeoutMs: 5000,
      }),
    ).rejects.toBeInstanceOf(MediaExtractionError);

    await expect(
      runner.run('definitely-not-a-real-binary-xyz', [], {
        timeoutMs: 5000,
      }),
    ).rejects.toMatchObject({
      code: 'BINARY_NOT_FOUND',
    });
  });

  it('throws structured error on non-zero exit code', async () => {
    await expect(
      runner.run(
        process.execPath,
        ['-e', 'process.stderr.write("boom"); process.exit(2)'],
        {
          timeoutMs: 5000,
          platform: 'vimeo',
        },
      ),
    ).rejects.toMatchObject({
      code: 'EXTRACTION_FAILED',
      platform: 'vimeo',
      details: {
        exitCode: 2,
        stderr: 'boom',
      },
    });
  });

  it('isolates child process environment so backend secrets are never inherited', async () => {
    const prevSecret = process.env.TOKEN_ENCRYPTION_KEY;
    process.env.TOKEN_ENCRYPTION_KEY = 'super-secret-should-not-leak';
    try {
      const result = await runner.run(
        process.execPath,
        [
          '-e',
          'process.stdout.write(process.env.TOKEN_ENCRYPTION_KEY ?? "REDACTED")',
        ],
        { timeoutMs: 5000 },
      );
      expect(result.stdout).toBe('REDACTED');
    } finally {
      if (prevSecret === undefined) {
        delete process.env.TOKEN_ENCRYPTION_KEY;
      } else {
        process.env.TOKEN_ENCRYPTION_KEY = prevSecret;
      }
    }
  });
});
