import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, NotFoundException } from '@nestjs/common';
import { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { PlatformAdapterRegistry } from '../media-extraction/adapters/platform-adapter.registry.js';
import { MediaExtractionService } from '../media-extraction/media-extraction.service.js';
import type {
  OutputContainerFormat,
  SupportedPlatform,
} from '../media-extraction/types/media-extraction.types.js';
import type {
  CompletedDownloadJobResult,
  DownloadJobPayload,
} from '../queue/download.processor.js';
import { DOWNLOAD_QUEUE } from '../queue/queue.constants.js';

export type PublicJobStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export interface CreateDownloadInput {
  url: string;
  mode: 'video' | 'audio';
  format: OutputContainerFormat;
  quality?: 'original' | number;
  formatId?: string;
}

export interface DownloadJobSummary {
  jobId: string;
  status: PublicJobStatus;
  progress: number;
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
  ) {}

  async enqueue(input: CreateDownloadInput): Promise<DownloadJobSummary> {
    const { normalizedUrl, adapter } =
      this.adapterRegistry.validateAndResolve(input.url);

    const jobId = randomUUID();
    const isOriginal = input.quality === 'original';
    const maxHeight =
      typeof input.quality === 'number' ? input.quality : undefined;

    const payload: DownloadJobPayload = {
      jobId,
      sourceUrl: normalizedUrl,
      formatId: input.formatId,
      maxHeight,
      originalQuality: isOriginal,
      outputFormat: input.format,
      audioOnly: input.mode === 'audio',
    };

    const job = await this.downloadQueue.add('media-download', payload, {
      jobId,
      attempts: 1,
      removeOnComplete: { age: 3600 },
      removeOnFail: { age: 3600 },
    });

    return {
      jobId,
      status: 'PENDING',
      progress: 0,
      sourceUrl: normalizedUrl,
      platform: adapter.platform,
      mode: input.mode,
      format: input.format,
      quality: input.quality ?? null,
      createdAt: new Date(job.timestamp).toISOString(),
    };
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

    const state = await job.getState();
    const status = this.mapBullState(state);
    const progress =
      typeof job.progress === 'number' ? Math.round(job.progress) : 0;

    const { adapter } = this.adapterRegistry.validateAndResolve(
      job.data.sourceUrl,
    );

    const summary: DownloadJobSummary = {
      jobId: job.data.jobId,
      status,
      progress,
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

    if (status === 'FAILED') {
      summary.error = {
        message: job.failedReason || 'Download failed',
      };
    }

    return summary;
  }

  async cancel(jobId: string): Promise<{ jobId: string; cancelled: boolean }> {
    const aborted = this.mediaExtractionService.cancel(jobId);
    const job = await this.downloadQueue.getJob(jobId);

    let removedFromQueue = false;
    if (job) {
      const state = await job.getState();
      if (state === 'waiting' || state === 'delayed' || state === 'prioritized') {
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

    return {
      jobId,
      cancelled: aborted || removedFromQueue,
    };
  }

  private mapBullState(state: string): PublicJobStatus {
    switch (state) {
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
