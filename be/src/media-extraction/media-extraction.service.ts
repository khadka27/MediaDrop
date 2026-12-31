import { Injectable } from '@nestjs/common';
import { PlatformAdapterRegistry } from './adapters/platform-adapter.registry.js';
import { FfmpegService } from './services/ffmpeg.service.js';
import { FfprobeService } from './services/ffprobe.service.js';
import { MediaPreviewService } from './services/media-preview.service.js';
import { YtdlpService } from './services/ytdlp.service.js';
import type {
  DownloadedMediaResult,
  DownloadOptions,
  ExtractedMediaMetadata,
  ExtractionOptions,
  PlatformCapabilitySummary,
  ProbedMediaInfo,
} from './types/media-extraction.types.js';

@Injectable()
export class MediaExtractionService {
  private readonly activeOperations = new Map<string, AbortController>();

  constructor(
    private readonly adapterRegistry: PlatformAdapterRegistry,
    private readonly ytdlpService: YtdlpService,
    private readonly ffprobeService: FfprobeService,
    private readonly ffmpegService: FfmpegService,
    private readonly mediaPreviewService: MediaPreviewService,
  ) {}

  listPlatforms(): PlatformCapabilitySummary[] {
    return this.adapterRegistry.listCapabilities();
  }

  async extractMetadata(
    rawUrl: string,
    options?: ExtractionOptions & { requestId?: string },
  ): Promise<ExtractedMediaMetadata> {
    const { normalizedUrl, adapter } =
      this.adapterRegistry.validateAndResolve(rawUrl);

    const metadata = await this.withTrackedSignal(
      options?.requestId,
      options?.signal,
      (signal) =>
        this.ytdlpService.extractMetadata(adapter, normalizedUrl, {
          timeoutMs: options?.timeoutMs,
          signal,
        }),
    );

    const preview =
      this.mediaPreviewService.registerPreviewForMetadata(metadata);
    const sanitizedFormats = metadata.formats.map(
      ({ httpHeaders: _headers, ...rest }) => rest,
    );

    return {
      ...metadata,
      formats: sanitizedFormats,
      preview,
    };
  }

  async downloadMedia(
    rawUrl: string,
    options?: DownloadOptions & { requestId?: string },
  ): Promise<DownloadedMediaResult> {
    const { normalizedUrl, adapter } =
      this.adapterRegistry.validateAndResolve(rawUrl);

    return this.withTrackedSignal(
      options?.requestId,
      options?.signal,
      (signal) =>
        this.ytdlpService.downloadMedia(adapter, normalizedUrl, {
          ...options,
          signal,
        }),
    );
  }

  async probeFile(
    filePath: string,
    options?: ExtractionOptions,
  ): Promise<ProbedMediaInfo> {
    return this.ffprobeService.probe(filePath, options);
  }

  async extractAudio(
    inputPath: string,
    outputPath: string,
    format: 'mp3' | 'm4a',
    options?: ExtractionOptions & { audioBitrateKbps?: number },
  ): Promise<string> {
    return this.ffmpegService.extractAudio(
      inputPath,
      outputPath,
      format,
      options,
    );
  }

  cancel(requestId: string): boolean {
    const controller = this.activeOperations.get(requestId);
    if (!controller) {
      return false;
    }
    controller.abort();
    this.activeOperations.delete(requestId);
    return true;
  }

  private async withTrackedSignal<T>(
    requestId: string | undefined,
    externalSignal: AbortSignal | undefined,
    task: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const controller = new AbortController();
    const onExternalAbort = (): void => {
      controller.abort();
    };

    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, {
          once: true,
        });
      }
    }

    if (requestId) {
      this.activeOperations.set(requestId, controller);
    }

    try {
      return await task(controller.signal);
    } finally {
      if (requestId) {
        this.activeOperations.delete(requestId);
      }
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }
}
