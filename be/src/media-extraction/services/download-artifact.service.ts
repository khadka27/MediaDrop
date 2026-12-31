import {
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import type { EnvConfig } from '../../config/env.schema.js';
import type { DownloadedMediaResult } from '../types/media-extraction.types.js';

export interface RegisteredDownloadArtifact {
  tokenId: string;
  jobId: string;
  jobDir: string;
  filePath: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  expiresAtMs: number;
}

export interface IssuedDownloadLink {
  token: string;
  downloadPath: string;
  downloadUrl: string;
  expiresAt: string;
}

@Injectable()
export class DownloadArtifactService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DownloadArtifactService.name);
  private readonly artifacts = new Map<string, RegisteredDownloadArtifact>();
  private readonly tokenSecret: Buffer;
  private readonly ttlMs: number;
  private readonly cleanupIntervalMs: number;
  private readonly tempDir: string;
  private readonly backendPublicUrl: string;
  private cleanupTimer: NodeJS.Timeout | undefined;

  constructor(configService: ConfigService<EnvConfig, true>) {
    const configuredSecret = configService.get<string>('DOWNLOAD_TOKEN_SECRET');
    this.tokenSecret = configuredSecret
      ? Buffer.from(configuredSecret, 'utf8')
      : randomBytes(32);
    this.ttlMs = configService.getOrThrow<number>('DOWNLOAD_LINK_TTL_MS');
    this.cleanupIntervalMs = configService.getOrThrow<number>(
      'CLEANUP_INTERVAL_MS',
    );
    this.tempDir = configService.getOrThrow<string>('MEDIA_TEMP_DIR');
    this.backendPublicUrl = configService
      .getOrThrow<string>('BACKEND_PUBLIC_URL')
      .replace(/\/+$/, '');
  }

  onModuleInit(): void {
    this.cleanupTimer = setInterval(() => {
      void this.cleanupExpired();
    }, this.cleanupIntervalMs);
    this.cleanupTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = undefined;
    }
  }

  registerArtifact(
    result: DownloadedMediaResult,
    jobId: string,
  ): IssuedDownloadLink {
    const tokenId = randomUUID();
    const expiresAtMs = Date.now() + this.ttlMs;

    this.artifacts.set(tokenId, {
      tokenId,
      jobId,
      jobDir: result.jobDir,
      filePath: result.filePath,
      fileName: result.fileName,
      mimeType: result.mimeType,
      fileSizeBytes: result.probed.fileSizeBytes,
      expiresAtMs,
    });

    const token = this.signToken(tokenId, expiresAtMs);
    const downloadPath = `/api/downloads/file/${token}`;

    return {
      token,
      downloadPath,
      downloadUrl: `${this.backendPublicUrl}${downloadPath}`,
      expiresAt: new Date(expiresAtMs).toISOString(),
    };
  }

  async resolveArtifact(token: string): Promise<RegisteredDownloadArtifact> {
    const verified = this.verifyToken(token);
    if (!verified) {
      throw new NotFoundException({
        error: {
          code: 'INVALID_DOWNLOAD_TOKEN',
          message: 'Download link is invalid',
        },
      });
    }

    const artifact = this.artifacts.get(verified.tokenId);
    if (Date.now() > verified.expiresAtMs) {
      if (artifact) {
        await this.removeArtifact(artifact.tokenId);
      }
      throw new GoneException({
        error: {
          code: 'DOWNLOAD_LINK_EXPIRED',
          message: 'Download link has expired and temporary files were removed',
        },
      });
    }

    if (!artifact) {
      throw new NotFoundException({
        error: {
          code: 'ARTIFACT_NOT_FOUND',
          message: 'Download file is no longer available',
        },
      });
    }

    const fileStats = await stat(artifact.filePath).catch(() => null);
    if (!fileStats || !fileStats.isFile()) {
      await this.removeArtifact(artifact.tokenId);
      throw new NotFoundException({
        error: {
          code: 'ARTIFACT_NOT_FOUND',
          message: 'Download file was cleaned up or missing on disk',
        },
      });
    }

    return artifact;
  }

  async removeArtifact(tokenId: string): Promise<void> {
    const artifact = this.artifacts.get(tokenId);
    if (!artifact) {
      return;
    }
    this.artifacts.delete(tokenId);
    await rm(artifact.jobDir, { recursive: true, force: true }).catch(
      () => undefined,
    );
  }

  async cleanupExpired(): Promise<number> {
    const now = Date.now();
    let cleanedCount = 0;

    for (const [tokenId, artifact] of this.artifacts.entries()) {
      if (now > artifact.expiresAtMs) {
        await this.removeArtifact(tokenId);
        cleanedCount += 1;
      }
    }

    const dirEntries = await readdir(this.tempDir, {
      withFileTypes: true,
    }).catch(() => []);

    const activeDirs = new Set(
      [...this.artifacts.values()].map((artifact) =>
        path.resolve(artifact.jobDir),
      ),
    );

    for (const entry of dirEntries) {
      if (!entry.isDirectory()) {
        continue;
      }
      const fullPath = path.resolve(this.tempDir, entry.name);
      if (entry.name === 'tool-uploads' || entry.name === 'owner-uploads') {
        const subEntries = await readdir(fullPath, {
          withFileTypes: true,
        }).catch(() => []);
        for (const sub of subEntries) {
          const subPath = path.join(fullPath, sub.name);
          const subStat = await stat(subPath).catch(() => null);
          if (subStat && now - subStat.mtimeMs > this.ttlMs) {
            await rm(subPath, { recursive: true, force: true }).catch(
              () => undefined,
            );
            cleanedCount += 1;
          }
        }
        continue;
      }
      if (activeDirs.has(fullPath)) {
        continue;
      }
      const entryStats = await stat(fullPath).catch(() => null);
      if (entryStats && now - entryStats.mtimeMs > this.ttlMs) {
        await rm(fullPath, { recursive: true, force: true }).catch(
          () => undefined,
        );
        cleanedCount += 1;
      }
    }

    if (cleanedCount > 0) {
      this.logger.log(
        `Cleaned up ${cleanedCount} expired download artifact(s)`,
      );
    }

    return cleanedCount;
  }

  private signToken(tokenId: string, expiresAtMs: number): string {
    const payload = `${tokenId}.${expiresAtMs}`;
    const signature = createHmac('sha256', this.tokenSecret)
      .update(payload)
      .digest('hex');
    return `${payload}.${signature}`;
  }

  private verifyToken(
    token: string,
  ): { tokenId: string; expiresAtMs: number } | null {
    const parts = token.split('.');
    if (parts.length !== 3) {
      return null;
    }

    const [tokenId, expiresRaw, signatureHex] = parts;
    if (
      !tokenId ||
      !expiresRaw ||
      !signatureHex ||
      !/^[0-9a-f]{64}$/i.test(signatureHex)
    ) {
      return null;
    }

    const expiresAtMs = Number(expiresRaw);
    if (!Number.isSafeInteger(expiresAtMs) || expiresAtMs <= 0) {
      return null;
    }

    const payload = `${tokenId}.${expiresRaw}`;
    const expectedHex = createHmac('sha256', this.tokenSecret)
      .update(payload)
      .digest('hex');

    const providedBuf = Buffer.from(signatureHex, 'hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');

    if (
      providedBuf.length !== expectedBuf.length ||
      !timingSafeEqual(providedBuf, expectedBuf)
    ) {
      return null;
    }

    return { tokenId, expiresAtMs };
  }
}
