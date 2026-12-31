import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { EnvConfig } from '../config/env.schema.js';
import type {
  DownloadProgressReport,
  DownloadStage,
  ExtractedMediaMetadata,
  ProbedMediaInfo,
} from '../media-extraction/types/media-extraction.types.js';

export interface CompletedDownloadPayload {
  downloadPath: string;
  downloadUrl: string;
  expiresAt: string;
  fileName: string;
  mimeType: string;
  remuxMode: 'lossless-copy' | 'audio-transcode' | 'transcoded';
  metadata: ExtractedMediaMetadata;
  probed: ProbedMediaInfo;
}

export interface DownloadProgressEvent extends DownloadProgressReport {
  jobId: string;
  updatedAt: string;
  result?: CompletedDownloadPayload;
  error?: {
    code?: string;
    message: string;
  };
}

@Injectable()
export class DownloadProgressService implements OnModuleDestroy {
  private readonly logger = new Logger(DownloadProgressService.name);
  private readonly publisher: Redis;
  private readonly host: string;
  private readonly port: number;
  private readonly password: string;

  constructor(configService: ConfigService<EnvConfig, true>) {
    this.host = configService.getOrThrow<string>('REDIS_HOST');
    this.port = configService.getOrThrow<number>('REDIS_PORT');
    this.password = configService.get<string>('REDIS_PASSWORD') ?? '';

    this.publisher = new Redis({
      host: this.host,
      port: this.port,
      ...(this.password ? { password: this.password } : {}),
      maxRetriesPerRequest: null,
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.publisher.quit().catch(() => undefined);
  }

  getChannel(jobId: string): string {
    return `mediadrop:downloads:${jobId}:events`;
  }

  getSnapshotKey(jobId: string): string {
    return `mediadrop:downloads:${jobId}:latest`;
  }

  async publish(event: DownloadProgressEvent): Promise<void> {
    const serialized = JSON.stringify(event);
    try {
      await Promise.all([
        this.publisher.set(
          this.getSnapshotKey(event.jobId),
          serialized,
          'EX',
          3600,
        ),
        this.publisher.publish(this.getChannel(event.jobId), serialized),
      ]);
    } catch (err) {
      this.logger.warn(
        `Failed to publish progress for job ${event.jobId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async getLatest(jobId: string): Promise<DownloadProgressEvent | null> {
    const raw = await this.publisher
      .get(this.getSnapshotKey(jobId))
      .catch(() => null);
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw) as DownloadProgressEvent;
    } catch {
      return null;
    }
  }

  async subscribe(
    jobId: string,
    onEvent: (event: DownloadProgressEvent) => void,
  ): Promise<() => Promise<void>> {
    const subscriber = new Redis({
      host: this.host,
      port: this.port,
      ...(this.password ? { password: this.password } : {}),
      maxRetriesPerRequest: null,
    });

    const channel = this.getChannel(jobId);
    subscriber.on('message', (incomingChannel: string, message: string) => {
      if (incomingChannel !== channel) {
        return;
      }
      try {
        const parsed = JSON.parse(message) as DownloadProgressEvent;
        onEvent(parsed);
      } catch {
        // Ignore malformed payloads
      }
    });

    await subscriber.subscribe(channel);

    return async () => {
      await subscriber.unsubscribe(channel).catch(() => undefined);
      await subscriber.quit().catch(() => undefined);
    };
  }

  buildEvent(
    jobId: string,
    stage: DownloadStage,
    partial?: Partial<DownloadProgressEvent>,
  ): DownloadProgressEvent {
    return {
      jobId,
      stage,
      percentage: partial?.percentage ?? null,
      downloadedBytes: partial?.downloadedBytes ?? null,
      totalBytes: partial?.totalBytes ?? null,
      speedBytesPerSec: partial?.speedBytesPerSec ?? null,
      etaSeconds: partial?.etaSeconds ?? null,
      streamLabel: partial?.streamLabel ?? null,
      updatedAt: new Date().toISOString(),
      ...(partial?.result ? { result: partial.result } : {}),
      ...(partial?.error ? { error: partial.error } : {}),
    };
  }
}
