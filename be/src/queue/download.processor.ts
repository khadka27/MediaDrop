import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { DOWNLOAD_QUEUE } from './queue.constants.js';

export interface DownloadJobPayload {
  jobId: string;
  sourceUrl: string;
  platform: string;
  format: string;
  quality?: string;
}

@Processor(DOWNLOAD_QUEUE)
export class DownloadProcessor extends WorkerHost {
  private readonly logger = new Logger(DownloadProcessor.name);

  async process(job: Job<DownloadJobPayload>): Promise<{ status: string }> {
    this.logger.log(
      `Processing download job ${job.id ?? 'unknown'} for ${job.data.sourceUrl}`,
    );

    // Media extraction & download pipeline hook
    await job.updateProgress(100);

    return { status: 'queued-scaffold' };
  }
}
