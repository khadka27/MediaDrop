import { InjectQueue } from '@nestjs/bullmq';
import {
  Injectable,
  type MessageEvent,
  NotFoundException,
} from '@nestjs/common';
import { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { Observable } from 'rxjs';
import type { DownloadStage } from '../media-extraction/types/media-extraction.types.js';
import {
  type DownloadProgressEvent,
  DownloadProgressService,
} from '../queue/download-progress.service.js';
import { ResourceQuotaService } from '../security/resource-quota.service.js';
import { MEDIA_TOOLS_QUEUE } from './media-tools.constants.js';
import {
  MediaToolCancellationRegistry,
  type MediaToolJobPayload,
} from './media-tools.processor.js';
import type {
  CompletedToolResult,
  MediaToolId,
  MediaToolJobRequest,
} from './media-tools.types.js';

export type ToolJobStatus =
  'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';

export interface MediaToolJobSummary {
  jobId: string;
  tool: MediaToolId;
  status: ToolJobStatus;
  stage: DownloadStage;
  progress: number | null;
  createdAt: string;
  toolResult?: CompletedToolResult;
  error?: {
    message: string;
  };
}

@Injectable()
export class MediaToolsQueueService {
  constructor(
    @InjectQueue(MEDIA_TOOLS_QUEUE)
    private readonly mediaToolsQueue: Queue<
      MediaToolJobPayload,
      CompletedToolResult
    >,
    private readonly progressService: DownloadProgressService,
    private readonly cancellationRegistry: MediaToolCancellationRegistry,
    private readonly resourceQuotaService: ResourceQuotaService,
  ) {}

  async enqueue(
    request: MediaToolJobRequest,
    clientIp = 'unknown',
  ): Promise<MediaToolJobSummary> {
    await this.resourceQuotaService.assertTempStorageAvailable();
    const jobId = randomUUID();
    await this.resourceQuotaService.acquireClientJobSlot(clientIp, jobId);

    try {
      const queuedEvent = this.progressService.buildEvent(jobId, 'queued', {
        streamLabel: request.tool,
      });
      await this.progressService.publish(queuedEvent);

      const job = await this.mediaToolsQueue.add(
        request.tool,
        { jobId, request, clientIp },
        {
          jobId,
          attempts: 1,
          removeOnComplete: { age: 3600 },
          removeOnFail: { age: 3600 },
        },
      );

      return {
        jobId,
        tool: request.tool,
        status: 'PENDING',
        stage: 'queued',
        progress: null,
        createdAt: new Date(job.timestamp).toISOString(),
      };
    } catch (error) {
      await this.resourceQuotaService.releaseClientJobSlot(clientIp, jobId);
      throw error;
    }
  }

  async getStatus(jobId: string): Promise<MediaToolJobSummary> {
    const job = await this.mediaToolsQueue.getJob(jobId);
    if (!job) {
      throw new NotFoundException({
        error: {
          code: 'JOB_NOT_FOUND',
          message: `Media tool job "${jobId}" was not found`,
        },
      });
    }

    const [state, latest] = await Promise.all([
      job.getState(),
      this.progressService.getLatest(jobId),
    ]);

    const snapshot = this.resolveSnapshot(job.progress, latest, jobId, state);
    const status = this.mapStatus(state, snapshot);

    const summary: MediaToolJobSummary = {
      jobId: job.data.jobId,
      tool: job.data.request.tool,
      status,
      stage: snapshot.stage,
      progress: snapshot.percentage,
      createdAt: new Date(job.timestamp).toISOString(),
    };

    if (status === 'COMPLETED' && job.returnvalue) {
      summary.toolResult = job.returnvalue;
    }

    if (status === 'FAILED' || status === 'CANCELLED') {
      summary.error = {
        message:
          snapshot.error?.message ||
          job.failedReason ||
          (status === 'CANCELLED' ? 'Tool job cancelled' : 'Tool job failed'),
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
            (event) => emit(event),
          );

          const latest = await this.progressService.getLatest(jobId);
          const initialEvent: DownloadProgressEvent =
            latest ??
            this.progressService.buildEvent(jobId, initialStatus.stage, {
              percentage: initialStatus.progress,
              streamLabel: initialStatus.tool,
              ...(initialStatus.toolResult
                ? { toolResult: initialStatus.toolResult }
                : {}),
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
    const aborted = this.cancellationRegistry.cancel(jobId);
    const job = await this.mediaToolsQueue.getJob(jobId);

    let removed = false;
    if (job) {
      const state = await job.getState();
      if (
        state === 'waiting' ||
        state === 'delayed' ||
        state === 'prioritized'
      ) {
        await job.remove();
        removed = true;
      }
    }

    if (!aborted && !removed && !job) {
      throw new NotFoundException({
        error: {
          code: 'JOB_NOT_FOUND',
          message: `Media tool job "${jobId}" was not found`,
        },
      });
    }

    const cancelled = aborted || removed;
    if (cancelled) {
      if (job?.data.clientIp) {
        await this.resourceQuotaService.releaseClientJobSlot(
          job.data.clientIp,
          jobId,
        );
      }
      await this.progressService.publish(
        this.progressService.buildEvent(jobId, 'cancelled', {
          error: {
            code: 'CANCELLED',
            message: 'Media tool job cancelled by user',
          },
        }),
      );
    }

    return { jobId, cancelled };
  }

  private resolveSnapshot(
    jobProgress: unknown,
    latest: DownloadProgressEvent | null,
    jobId: string,
    bullState: string,
  ): DownloadProgressEvent {
    if (latest) {
      return latest;
    }
    if (
      typeof jobProgress === 'object' &&
      jobProgress !== null &&
      'stage' in jobProgress
    ) {
      return jobProgress as DownloadProgressEvent;
    }
    const stage: DownloadStage =
      bullState === 'completed'
        ? 'completed'
        : bullState === 'failed'
          ? 'failed'
          : bullState === 'active'
            ? 'merging'
            : 'queued';
    return this.progressService.buildEvent(jobId, stage);
  }

  private mapStatus(
    bullState: string,
    snapshot: DownloadProgressEvent,
  ): ToolJobStatus {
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
}
