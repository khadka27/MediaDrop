import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, OnModuleDestroy } from '@nestjs/common';
import { Job } from 'bullmq';
import { MediaExtractionError } from '../media-extraction/errors/media-extraction.error.js';
import { MediaExtractionService } from '../media-extraction/media-extraction.service.js';
import { DownloadArtifactService } from '../media-extraction/services/download-artifact.service.js';
import type {
  DownloadProgressReport,
  OutputContainerFormat,
} from '../media-extraction/types/media-extraction.types.js';
import { ResourceQuotaService } from '../security/resource-quota.service.js';
import {
  type CompletedDownloadPayload,
  DownloadProgressService,
} from './download-progress.service.js';
import { DOWNLOAD_QUEUE } from './queue.constants.js';

export interface DownloadJobPayload {
  jobId: string;
  sourceUrl: string;
  clientIp?: string;
  formatId?: string;
  maxHeight?: number;
  originalQuality?: boolean;
  outputFormat: OutputContainerFormat;
  audioOnly: boolean;
}

export type CompletedDownloadJobResult = CompletedDownloadPayload;

const PROGRESS_PUBLISH_INTERVAL_MS = 120;
const WORKER_CONCURRENCY = Math.min(
  16,
  Math.max(1, Number(process.env.WORKER_CONCURRENCY || 2)),
);

@Processor(DOWNLOAD_QUEUE, {
  concurrency: WORKER_CONCURRENCY,
  lockDuration: 120000,
})
export class DownloadProcessor extends WorkerHost implements OnModuleDestroy {
  private readonly logger = new Logger(DownloadProcessor.name);
  private readonly activeJobIds = new Set<string>();

  constructor(
    private readonly mediaExtractionService: MediaExtractionService,
    private readonly downloadArtifactService: DownloadArtifactService,
    private readonly progressService: DownloadProgressService,
    private readonly resourceQuotaService: ResourceQuotaService,
  ) {
    super();
  }

  async process(
    job: Job<DownloadJobPayload>,
  ): Promise<CompletedDownloadJobResult> {
    const trackingId = job.data.jobId || job.id || job.name;
    this.activeJobIds.add(trackingId);
    this.logger.log(
      `Processing download job ${trackingId} (${job.data.outputFormat}) for ${job.data.sourceUrl}`,
    );

    let lastStage = '';
    let lastPublishedAt = 0;

    const emitProgress = (report: DownloadProgressReport): void => {
      const now = Date.now();
      const stageChanged = report.stage !== lastStage;
      const isCompleteByte = report.percentage === 100;

      if (
        !stageChanged &&
        !isCompleteByte &&
        now - lastPublishedAt < PROGRESS_PUBLISH_INTERVAL_MS
      ) {
        return;
      }

      lastStage = report.stage;
      lastPublishedAt = now;

      const event = this.progressService.buildEvent(
        trackingId,
        report.stage,
        report,
      );
      void this.progressService.publish(event);
      void job.updateProgress(event).catch(() => undefined);
    };

    try {
      const result = await this.mediaExtractionService.downloadMedia(
        job.data.sourceUrl,
        {
          requestId: trackingId,
          formatId: job.data.formatId,
          maxHeight: job.data.maxHeight,
          originalQuality: job.data.originalQuality,
          outputFormat: job.data.outputFormat,
          audioOnly: job.data.audioOnly,
          onProgress: emitProgress,
        },
      );

      const issued = this.downloadArtifactService.registerArtifact(
        result,
        trackingId,
      );

      const completedPayload: CompletedDownloadJobResult = {
        downloadPath: issued.downloadPath,
        downloadUrl: issued.downloadUrl,
        expiresAt: issued.expiresAt,
        fileName: result.fileName,
        mimeType: result.mimeType,
        remuxMode: result.remuxMode,
        metadata: result.metadata,
        probed: result.probed,
      };

      const completedEvent = this.progressService.buildEvent(
        trackingId,
        'completed',
        {
          percentage: 100,
          downloadedBytes: result.probed.fileSizeBytes,
          totalBytes: result.probed.fileSizeBytes,
          etaSeconds: 0,
          streamLabel: job.data.outputFormat,
          result: completedPayload,
        },
      );

      await this.progressService.publish(completedEvent);
      await job.updateProgress(completedEvent);

      return completedPayload;
    } catch (error) {
      const isCancelled =
        error instanceof MediaExtractionError && error.code === 'CANCELLED';
      const errorCode =
        error instanceof MediaExtractionError ? error.code : undefined;
      const errorMessage =
        error instanceof Error ? error.message : 'Download failed';

      const terminalEvent = this.progressService.buildEvent(
        trackingId,
        isCancelled ? 'cancelled' : 'failed',
        {
          error: {
            ...(errorCode ? { code: errorCode } : {}),
            message: errorMessage,
          },
        },
      );

      await this.progressService.publish(terminalEvent);
      await job.updateProgress(terminalEvent).catch(() => undefined);
      throw error;
    } finally {
      this.activeJobIds.delete(trackingId);
      if (job.data.clientIp) {
        await this.resourceQuotaService.releaseClientJobSlot(
          job.data.clientIp,
          trackingId,
        );
      }
    }
  }

  onModuleDestroy(): void {
    for (const trackingId of this.activeJobIds) {
      this.mediaExtractionService.cancel(trackingId);
    }
  }
}
