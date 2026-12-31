import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, OnModuleDestroy } from '@nestjs/common';
import { Job } from 'bullmq';
import { MediaExtractionService } from '../media-extraction/media-extraction.service.js';
import { DownloadArtifactService } from '../media-extraction/services/download-artifact.service.js';
import type {
  ExtractedMediaMetadata,
  OutputContainerFormat,
  ProbedMediaInfo,
} from '../media-extraction/types/media-extraction.types.js';
import { DOWNLOAD_QUEUE } from './queue.constants.js';

export interface DownloadJobPayload {
  jobId: string;
  sourceUrl: string;
  formatId?: string;
  maxHeight?: number;
  originalQuality?: boolean;
  outputFormat: OutputContainerFormat;
  audioOnly: boolean;
}

export interface CompletedDownloadJobResult {
  downloadPath: string;
  downloadUrl: string;
  expiresAt: string;
  fileName: string;
  mimeType: string;
  remuxMode: 'lossless-copy' | 'audio-transcode' | 'transcoded';
  metadata: ExtractedMediaMetadata;
  probed: ProbedMediaInfo;
}

@Processor(DOWNLOAD_QUEUE)
export class DownloadProcessor extends WorkerHost implements OnModuleDestroy {
  private readonly logger = new Logger(DownloadProcessor.name);
  private readonly activeJobIds = new Set<string>();

  constructor(
    private readonly mediaExtractionService: MediaExtractionService,
    private readonly downloadArtifactService: DownloadArtifactService,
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

    try {
      await job.updateProgress(15);
      const result = await this.mediaExtractionService.downloadMedia(
        job.data.sourceUrl,
        {
          requestId: trackingId,
          formatId: job.data.formatId,
          maxHeight: job.data.maxHeight,
          originalQuality: job.data.originalQuality,
          outputFormat: job.data.outputFormat,
          audioOnly: job.data.audioOnly,
        },
      );

      await job.updateProgress(90);
      const issued = this.downloadArtifactService.registerArtifact(
        result,
        trackingId,
      );
      await job.updateProgress(100);

      return {
        downloadPath: issued.downloadPath,
        downloadUrl: issued.downloadUrl,
        expiresAt: issued.expiresAt,
        fileName: result.fileName,
        mimeType: result.mimeType,
        remuxMode: result.remuxMode,
        metadata: result.metadata,
        probed: result.probed,
      };
    } finally {
      this.activeJobIds.delete(trackingId);
    }
  }

  onModuleDestroy(): void {
    for (const trackingId of this.activeJobIds) {
      this.mediaExtractionService.cancel(trackingId);
    }
  }
}
