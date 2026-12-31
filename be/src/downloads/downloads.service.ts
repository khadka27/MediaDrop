import { InjectQueue } from '@nestjs/bullmq';
import {
  Injectable,
  type MessageEvent,
  NotFoundException,
} from '@nestjs/common';
import { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { Observable } from 'rxjs';
import { PlatformAdapterRegistry } from '../media-extraction/adapters/platform-adapter.registry.js';
import { MediaExtractionService } from '../media-extraction/media-extraction.service.js';
import type {
  DownloadStage,
  OutputContainerFormat,
  SupportedPlatform,
} from '../media-extraction/types/media-extraction.types.js';
import {
  type DownloadProgressEvent,
  DownloadProgressService,
} from '../queue/download-progress.service.js';
import type {
  CompletedDownloadJobResult,
  DownloadJobPayload,
} from '../queue/download.processor.js';
import { DOWNLOAD_QUEUE } from '../queue/queue.constants.js';
import { ResourceQuotaService } from '../security/resource-quota.service.js';

export type PublicJobStatus =
  'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';

export interface CreateDownloadInput {
  url: string;
  mode: 'video' | 'audio';
  format: OutputContainerFormat;
  quality?: 'original' | number;
  formatId?: string;
  clientIp?: string;
}

export interface DownloadJobProgressInfo {
  stage: DownloadStage;
  percentage: number | null;
  downloadedBytes: number | null;
  totalBytes: number | null;
  speedBytesPerSec: number | null;
  etaSeconds: number | null;
  streamLabel: string | null;
  updatedAt: string;
}

export interface DownloadJobSummary {
  jobId: string;
  status: PublicJobStatus;
  stage: DownloadStage;
  progress: number | null;
  progressInfo: DownloadJobProgressInfo;
  sourceUrl: string;
  platform: SupportedPlatform;
  mode: 'video' | 'audio';
  format: OutputContainerFormat;
  quality: 'original' | number | null;
  createdAt: string;
  result?: CompletedDownloadJobResult;
  error?: {
    message: string;
  };
}

@Injectable()
export class DownloadsService {
  constructor(
    @InjectQueue(DOWNLOAD_QUEUE)
    private readonly downloadQueue: Queue<
      DownloadJobPayload,
      CompletedDownloadJobResult
    >,
    private readonly adapterRegistry: PlatformAdapterRegistry,
    private readonly mediaExtractionService: MediaExtractionService,
    private readonly progressService: DownloadProgressService,
    private readonly resourceQuotaService: ResourceQuotaService,
  ) {}

  async enqueue(input: CreateDownloadInput): Promise<DownloadJobSummary> {
    const { normalizedUrl, adapter } = this.adapterRegistry.validateAndResolve(
      input.url,
    );

    await this.resourceQuotaService.assertTempStorageAvailable();

    const jobId = randomUUID();
    const clientIp = input.clientIp || 'unknown';
    await this.resourceQuotaService.acquireClientJobSlot(clientIp, jobId);

    const isOriginal = input.quality === 'original';
    const maxHeight =
      typeof input.quality === 'number' ? input.quality : undefined;

    const payload: DownloadJobPayload = {
      jobId,
      sourceUrl: normalizedUrl,
      clientIp,
      formatId: input.formatId,
      maxHeight,
      originalQuality: isOriginal,
      outputFormat: input.format,
      audioOnly: input.mode === 'audio',
    };

    try {
      const queuedEvent = this.progressService.buildEvent(jobId, 'queued', {
        streamLabel: input.format,
      });
      await this.progressService.publish(queuedEvent);

      const job = await this.downloadQueue.add('media-download', payload, {
        jobId,
        attempts: 1,
        removeOnComplete: { age: 3600 },
        removeOnFail: { age: 3600 },
      });

      return {
        jobId,
        status: 'PENDING',
        stage: 'queued',
        progress: null,
        progressInfo: this.toProgressInfo(queuedEvent),
        sourceUrl: normalizedUrl,
        platform: adapter.platform,
        mode: input.mode,
        format: input.format,
        quality: input.quality ?? null,
        createdAt: new Date(job.timestamp).toISOString(),
      };
    } catch (error) {
      await this.resourceQuotaService.releaseClientJobSlot(clientIp, jobId);
      throw error;
    }
  }

  async getStatus(jobId: string): Promise<DownloadJobSummary> {
    const job = await this.downloadQueue.getJob(jobId);
    if (!job) {
      throw new NotFoundException({
        error: {
          code: 'JOB_NOT_FOUND',
          message: `Download job "${jobId}" was not found`,
        },
      });
    }

    const [state, latestSnapshot] = await Promise.all([
      job.getState(),
      this.progressService.getLatest(jobId),
    ]);

    const snapshot = this.resolveSnapshot(
      job.progress,
      latestSnapshot,
      jobId,
      state,
    );
    const status = this.mapStatus(state, snapshot);
    const { adapter } = this.adapterRegistry.validateAndResolve(
      job.data.sourceUrl,
    );

    const summary: DownloadJobSummary = {
      jobId: job.data.jobId,
      status,
      stage: snapshot.stage,
      progress: snapshot.percentage,
      progressInfo: this.toProgressInfo(snapshot),
      sourceUrl: job.data.sourceUrl,
      platform: adapter.platform,
      mode: job.data.audioOnly ? 'audio' : 'video',
      format: job.data.outputFormat,
      quality: job.data.originalQuality
        ? 'original'
        : (job.data.maxHeight ?? null),
      createdAt: new Date(job.timestamp).toISOString(),
    };

    if (status === 'COMPLETED' && job.returnvalue) {
      summary.result = job.returnvalue;
    }

    if (status === 'FAILED' || status === 'CANCELLED') {
      summary.error = {
        message:
          snapshot.error?.message ||
          job.failedReason ||
          (status === 'CANCELLED' ? 'Download cancelled' : 'Download failed'),
      };
    }

    return summary;
  }

  streamJobEvents(jobId: string): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      let closed = false;
      let unsubscribeRedis: (() => Promise<void>) | undefined;

      const finish = (): void => {
        if (closed) {
          return;
        }
        closed = true;
        if (unsubscribeRedis) {
          void unsubscribeRedis();
          unsubscribeRedis = undefined;
        }
        subscriber.complete();
      };

      const emit = (event: DownloadProgressEvent): void => {
        if (closed) {
          return;
        }
        subscriber.next({
          type: 'progress',
          data: event,
        });

        if (
          event.stage === 'completed' ||
          event.stage === 'failed' ||
          event.stage === 'cancelled'
        ) {
          finish();
        }
      };

      void (async () => {
        try {
          const initialStatus = await this.getStatus(jobId);
          if (closed) {
            return;
          }

          unsubscribeRedis = await this.progressService.subscribe(
            jobId,
            (event) => {
              emit(event);
            },
          );

          const latest = await this.progressService.getLatest(jobId);
          const initialEvent: DownloadProgressEvent =
            latest ??
            this.progressService.buildEvent(jobId, initialStatus.stage, {
              ...initialStatus.progressInfo,
              ...(initialStatus.result ? { result: initialStatus.result } : {}),
              ...(initialStatus.error ? { error: initialStatus.error } : {}),
            });

          emit(initialEvent);
        } catch (error) {
          if (!closed) {
            subscriber.error(error);
          }
        }
      })();

      return () => {
        closed = true;
        if (unsubscribeRedis) {
          void unsubscribeRedis();
          unsubscribeRedis = undefined;
        }
      };
    });
  }

  async cancel(jobId: string): Promise<{ jobId: string; cancelled: boolean }> {
    const aborted = this.mediaExtractionService.cancel(jobId);
    const job = await this.downloadQueue.getJob(jobId);

    let removedFromQueue = false;
    if (job) {
      const state = await job.getState();
      if (
        state === 'waiting' ||
        state === 'delayed' ||
        state === 'prioritized'
      ) {
        await job.remove();
        removedFromQueue = true;
      }
    }

    if (!aborted && !removedFromQueue && !job) {
      throw new NotFoundException({
        error: {
          code: 'JOB_NOT_FOUND',
          message: `Download job "${jobId}" was not found`,
        },
      });
    }

    const cancelled = aborted || removedFromQueue;
    if (cancelled) {
      if (job?.data.clientIp) {
        await this.resourceQuotaService.releaseClientJobSlot(
          job.data.clientIp,
          jobId,
        );
      }
      const cancelledEvent = this.progressService.buildEvent(
        jobId,
        'cancelled',
        {
          error: {
            code: 'CANCELLED',
            message: 'Download cancelled by user',
          },
        },
      );
      await this.progressService.publish(cancelledEvent);
    }

    return {
      jobId,
      cancelled,
    };
  }

  private resolveSnapshot(
    jobProgress: unknown,
    latestSnapshot: DownloadProgressEvent | null,
    jobId: string,
    bullState: string,
  ): DownloadProgressEvent {
    if (latestSnapshot) {
      return latestSnapshot;
    }

    if (
      typeof jobProgress === 'object' &&
      jobProgress !== null &&
      'stage' in jobProgress
    ) {
      return jobProgress as DownloadProgressEvent;
    }

    const fallbackStage: DownloadStage =
      bullState === 'completed'
        ? 'completed'
        : bullState === 'failed'
          ? 'failed'
          : bullState === 'active'
            ? 'downloading'
            : 'queued';

    return this.progressService.buildEvent(jobId, fallbackStage);
  }

  private mapStatus(
    bullState: string,
    snapshot: DownloadProgressEvent,
  ): PublicJobStatus {
    if (snapshot.stage === 'cancelled') {
      return 'CANCELLED';
    }
    switch (bullState) {
      case 'completed':
        return 'COMPLETED';
      case 'failed':
        return 'FAILED';
      case 'active':
        return 'PROCESSING';
      default:
        return 'PENDING';
    }
  }

  private toProgressInfo(
    event: DownloadProgressEvent,
  ): DownloadJobProgressInfo {
    return {
      stage: event.stage,
      percentage: event.percentage,
      downloadedBytes: event.downloadedBytes,
      totalBytes: event.totalBytes,
      speedBytesPerSec: event.speedBytesPerSec,
      etaSeconds: event.etaSeconds,
      streamLabel: event.streamLabel,
      updatedAt: event.updatedAt,
    };
  }
}
