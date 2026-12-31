import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { Transform, type TransformCallback } from 'node:stream';
import type { EnvConfig } from '../config/env.schema.js';
import { DownloadArtifactService } from '../media-extraction/services/download-artifact.service.js';
import { REDIS_CLIENT } from '../redis/redis.constants.js';

@Injectable()
export class ResourceQuotaService {
  private readonly tempDir: string;
  private readonly maxTempDirBytes: number;
  private readonly maxQueuedJobsPerClient: number;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly downloadArtifactService: DownloadArtifactService,
    configService: ConfigService<EnvConfig, true>,
  ) {
    this.tempDir = configService.getOrThrow<string>('MEDIA_TEMP_DIR');
    this.maxTempDirBytes = configService.getOrThrow<number>(
      'MEDIA_MAX_TEMP_DIR_BYTES',
    );
    this.maxQueuedJobsPerClient = configService.getOrThrow<number>(
      'MAX_QUEUED_JOBS_PER_CLIENT',
    );
  }

  /**
   * Ensures temp directory disk usage stays below quota; triggers expired cleanup first if near limit.
   */
  async assertTempStorageAvailable(incomingBytes = 0): Promise<void> {
    let usedBytes = await this.computeDirectorySize(this.tempDir, 2);
    if (usedBytes + incomingBytes > this.maxTempDirBytes) {
      await this.downloadArtifactService.cleanupExpired();
      usedBytes = await this.computeDirectorySize(this.tempDir, 2);
    }

    if (usedBytes + incomingBytes > this.maxTempDirBytes) {
      throw new HttpException(
        {
          error: {
            code: 'QUOTA_EXCEEDED',
            message:
              'Temporary media storage quota exceeded. Please try again after existing downloads expire.',
          },
        },
        HttpStatus.INSUFFICIENT_STORAGE,
      );
    }
  }

  /**
   * Tracks active jobs per client IP in Redis with TTL safety expiration.
   */
  async acquireClientJobSlot(clientIp: string, jobId: string): Promise<void> {
    const key = this.getClientJobsKey(clientIp);
    const activeCount = await this.redis.scard(key).catch(() => 0);

    if (activeCount >= this.maxQueuedJobsPerClient) {
      throw new HttpException(
        {
          error: {
            code: 'JOB_QUOTA_EXCEEDED',
            message: `Maximum concurrent jobs (${this.maxQueuedJobsPerClient}) reached for this client. Wait for an active job to finish or cancel one.`,
          },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    await this.redis
      .multi()
      .sadd(key, jobId)
      .expire(key, 900)
      .exec()
      .catch(() => undefined);
  }

  async releaseClientJobSlot(clientIp: string, jobId: string): Promise<void> {
    await this.redis
      .srem(this.getClientJobsKey(clientIp), jobId)
      .catch(() => undefined);
  }

  private getClientJobsKey(clientIp: string): string {
    return `mediadrop:quota:jobs:${clientIp || 'unknown'}`;
  }

  private async computeDirectorySize(
    dirPath: string,
    maxDepth: number,
  ): Promise<number> {
    if (maxDepth < 0) {
      return 0;
    }

    const entries = await readdir(dirPath, { withFileTypes: true }).catch(
      () => [],
    );
    let total = 0;

    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        total += await this.computeDirectorySize(fullPath, maxDepth - 1);
      } else if (entry.isFile()) {
        const fileStat = await stat(fullPath).catch(() => null);
        if (fileStat) {
          total += fileStat.size;
        }
      }
    }

    return total;
  }
}

/**
 * Enforces an upper byte cap while streaming upstream HTTP payloads to disk or memory.
 */
export class ByteLimitTransform extends Transform {
  private totalBytes = 0;

  constructor(private readonly maxBytes: number) {
    super();
  }

  override _transform(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: TransformCallback,
  ): void {
    this.totalBytes += chunk.length;
    if (this.totalBytes > this.maxBytes) {
      callback(
        new Error(
          `Stream payload exceeded maximum limit (${this.maxBytes} bytes)`,
        ),
      );
      return;
    }
    callback(null, chunk);
  }
}
