import type { MediaExtractionError } from '../errors/media-extraction.error.js';
import type {
  DownloadOptions,
  PlatformCapabilitySummary,
  SupportedPlatform,
} from '../types/media-extraction.types.js';

export interface YtdlpRuntimeConfig {
  jsRuntimes?: string;
}

export interface PlatformAdapter {
  readonly platform: SupportedPlatform;
  readonly displayName: string;
  readonly domains: readonly string[];
  readonly requiresJsRuntime: boolean;

  matches(url: URL): boolean;
  normalizeUrl(url: URL): string;
  buildExtractArgs(url: string, runtimeConfig: YtdlpRuntimeConfig): string[];
  buildDownloadArgs(
    url: string,
    outputTemplate: string,
    options: DownloadOptions,
    runtimeConfig: YtdlpRuntimeConfig,
  ): string[];
  classifyError(error: MediaExtractionError): MediaExtractionError;
  getCapabilitySummary(): PlatformCapabilitySummary;
}
