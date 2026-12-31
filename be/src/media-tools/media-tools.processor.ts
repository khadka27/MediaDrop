import { Processor, WorkerHost } from '@nestjs/bullmq';
import {
  HttpException,
  Injectable,
  Logger,
  OnModuleDestroy,
} from '@nestjs/common';
import { Job } from 'bullmq';
import { MediaExtractionError } from '../media-extraction/errors/media-extraction.error.js';
import type { DownloadProgressReport } from '../media-extraction/types/media-extraction.types.js';
import { DownloadProgressService } from '../queue/download-progress.service.js';
import { ResourceQuotaService } from '../security/resource-quota.service.js';
import { MEDIA_TOOLS_QUEUE } from './media-tools.constants.js';
import { MediaToolsService } from './media-tools.service.js';
import type {
  CompletedToolResult,
  MediaToolJobRequest,
} from './media-tools.types.js';

export interface MediaToolJobPayload {
  jobId: string;
  request: MediaToolJobRequest;
  clientIp?: string;
}

const PROGRESS_THROTTLE_MS = 100;
const TOOLS_WORKER_CONCURRENCY = Math.min(
  16,
  Math.max(1, Number(process.env.TOOLS_WORKER_CONCURRENCY || 2)),
);

@Injectable()
export class MediaToolCancellationRegistry {
  private readonly controllers = new Map<string, AbortController>();

  register(jobId: string): AbortController {
    const controller = new AbortController();
    this.controllers.set(jobId, controller);
    return controller;
  }

  cancel(jobId: string): boolean {
    const controller = this.controllers.get(jobId);
    if (!controller) {
      return false;
    }
    controller.abort();
    this.controllers.delete(jobId);
    return true;
  }

  delete(jobId: string): void {
    this.controllers.delete(jobId);
  }
}

@Processor(MEDIA_TOOLS_QUEUE, {
  concurrency: TOOLS_WORKER_CONCURRENCY,
  lockDuration: 120000,
})
export class MediaToolsProcessor extends WorkerHost implements OnModuleDestroy {
  private readonly logger = new Logger(MediaToolsProcessor.name);
  private readonly activeJobIds = new Set<string>();

  constructor(
    private readonly mediaToolsService: MediaToolsService,
    private readonly progressService: DownloadProgressService,
    private readonly cancellationRegistry: MediaToolCancellationRegistry,
    private readonly resourceQuotaService: ResourceQuotaService,
  ) {
    super();
  }

  async process(job: Job<MediaToolJobPayload>): Promise<CompletedToolResult> {
    const jobId = job.data.jobId || job.id || job.name;
    const controller = this.cancellationRegistry.register(jobId);
    this.activeJobIds.add(jobId);
    this.logger.log(
      `Processing media tool job ${jobId} (${job.data.request.tool})`,
    );

    let lastStage = '';
    let lastPublishedAt = 0;

    const emitProgress = (report: DownloadProgressReport): void => {
      const now = Date.now();
      const stageChanged = report.stage !== lastStage;
      if (
        !stageChanged &&
        report.percentage !== 99.9 &&
        now - lastPublishedAt < PROGRESS_THROTTLE_MS
      ) {
        return;
      }
      lastStage = report.stage;
      lastPublishedAt = now;

      const event = this.progressService.buildEvent(
        jobId,
        report.stage,
        report,
      );
      void this.progressService.publish(event);
      void job.updateProgress(event).catch(() => undefined);
    };

    try {
      const toolResult = await this.mediaToolsService.executeToolJob({
        request: job.data.request,
        signal: controller.signal,
        onProgress: emitProgress,
      });

      const completedEvent = this.progressService.buildEvent(
        jobId,
        'completed',
        {
          percentage: 100,
          downloadedBytes: toolResult.probed.fileSizeBytes,
          totalBytes: toolResult.probed.fileSizeBytes,
          etaSeconds: 0,
          streamLabel: toolResult.tool,
          toolResult,
        },
      );

      await this.progressService.publish(completedEvent);
      await job.updateProgress(completedEvent);

      return toolResult;
    } catch (error) {
      const isCancelled =
        error instanceof MediaExtractionError && error.code === 'CANCELLED';
      const extracted = this.extractErrorDetails(error);

      const terminalEvent = this.progressService.buildEvent(
        jobId,
        isCancelled ? 'cancelled' : 'failed',
        {
          streamLabel: job.data.request.tool,
          error: {
            ...(extracted.code ? { code: extracted.code } : {}),
            message: extracted.message,
          },
        },
      );

      await this.progressService.publish(terminalEvent);
      await job.updateProgress(terminalEvent).catch(() => undefined);
      throw error;
    } finally {
      this.activeJobIds.delete(jobId);
      this.cancellationRegistry.delete(jobId);
      if (job.data.clientIp) {
        await this.resourceQuotaService.releaseClientJobSlot(
          job.data.clientIp,
          jobId,
        );
      }
    }
  }

  private extractErrorDetails(error: unknown): {
    code?: string;
    message: string;
  } {
    if (error instanceof MediaExtractionError) {
      return { code: error.code, message: error.message };
    }
    if (error instanceof HttpException) {
      const response = error.getResponse();
      if (
        typeof response === 'object' &&
        response !== null &&
        'error' in response
      ) {
        const inner = (
          response as { error?: { code?: string; message?: string } }
        ).error;
        if (inner?.message) {
          return {
            ...(inner.code ? { code: inner.code } : {}),
            message: inner.message,
          };
        }
      }
      return { message: error.message };
    }
    if (error instanceof Error) {
      return { message: error.message };
    }
    return { message: 'Media tool processing failed' };
  }

  onModuleDestroy(): void {
    for (const jobId of this.activeJobIds) {
      this.cancellationRegistry.cancel(jobId);
    }
  }
}
