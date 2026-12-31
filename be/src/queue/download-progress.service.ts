import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { EnvConfig } from '../config/env.schema.js';
import type {
  DownloadProgressReport,
  DownloadStage,
  ExtractedMediaMetadata,
  ProbedMediaInfo,
} from '../media-extraction/types/media-extraction.types.js';
import { REDIS_CLIENT } from '../redis/redis.constants.js';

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
  toolResult?: unknown;
  error?: {
    code?: string;
    message: string;
  };
}

@Injectable()
export class DownloadProgressService implements OnModuleDestroy {
  private readonly logger = new Logger(DownloadProgressService.name);
  private readonly publisher: Redis;
  private readonly ownsPublisher: boolean;
  private readonly host: string;
  private readonly port: number;
  private readonly password: string;

  /** Shared multiplexed Pub/Sub subscriber to avoid opening 1 Redis TCP connection per SSE stream. */
  private sharedSubscriber: Redis | null = null;
  private readonly listenersByChannel = new Map<
    string,
    Set<(event: DownloadProgressEvent) => void>
  >();

  constructor(
    configService: ConfigService<EnvConfig, true>,
    @Optional() @Inject(REDIS_CLIENT) sharedRedis?: Redis,
  ) {
    this.host = configService.getOrThrow<string>('REDIS_HOST');
    this.port = configService.getOrThrow<number>('REDIS_PORT');
    this.password = configService.get<string>('REDIS_PASSWORD') ?? '';

    if (sharedRedis) {
      this.publisher = sharedRedis;
      this.ownsPublisher = false;
    } else {
      this.publisher = new Redis({
        host: this.host,
        port: this.port,
        ...(this.password ? { password: this.password } : {}),
        maxRetriesPerRequest: null,
      });
      this.ownsPublisher = true;
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.listenersByChannel.clear();
    if (this.sharedSubscriber) {
      await this.sharedSubscriber.quit().catch(() => undefined);
      this.sharedSubscriber = null;
    }
    if (this.ownsPublisher) {
      await this.publisher.quit().catch(() => undefined);
    }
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
    const subscriber = await this.getSharedSubscriber();
    const channel = this.getChannel(jobId);

    let channelSet = this.listenersByChannel.get(channel);
    const isFirstListener = !channelSet;
    if (!channelSet) {
      channelSet = new Set();
      this.listenersByChannel.set(channel, channelSet);
    }
    channelSet.add(onEvent);

    if (isFirstListener) {
      await subscriber.subscribe(channel);
    }

    let unsubscribed = false;
    return async () => {
      if (unsubscribed) {
        return;
      }
      unsubscribed = true;
      const listeners = this.listenersByChannel.get(channel);
      if (!listeners) {
        return;
      }
      listeners.delete(onEvent);
      if (listeners.size === 0) {
        this.listenersByChannel.delete(channel);
        await subscriber.unsubscribe(channel).catch(() => undefined);
      }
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
      ...(partial?.toolResult ? { toolResult: partial.toolResult } : {}),
      ...(partial?.error ? { error: partial.error } : {}),
    };
  }

  private getSharedSubscriber(): Promise<Redis> {
    if (this.sharedSubscriber) {
      return Promise.resolve(this.sharedSubscriber);
    }

    const sub = new Redis({
      host: this.host,
      port: this.port,
      ...(this.password ? { password: this.password } : {}),
      maxRetriesPerRequest: null,
    });

    sub.on('message', (incomingChannel: string, message: string) => {
      const listeners = this.listenersByChannel.get(incomingChannel);
      if (!listeners || listeners.size === 0) {
        return;
      }
      try {
        const parsed = JSON.parse(message) as DownloadProgressEvent;
        for (const listener of [...listeners]) {
          listener(parsed);
        }
      } catch {
        // Ignore malformed payloads
      }
    });

    this.sharedSubscriber = sub;
    return Promise.resolve(sub);
  }
}
