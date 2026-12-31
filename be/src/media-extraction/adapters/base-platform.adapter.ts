import { MediaExtractionError } from '../errors/media-extraction.error.js';
import type {
  DownloadOptions,
  PlatformCapabilitySummary,
  SupportedPlatform,
} from '../types/media-extraction.types.js';
import type {
  PlatformAdapter,
  YtdlpRuntimeConfig,
} from './platform-adapter.interface.js';

export abstract class BasePlatformAdapter implements PlatformAdapter {
  abstract readonly platform: SupportedPlatform;
  abstract readonly displayName: string;
  abstract readonly domains: readonly string[];
  readonly requiresJsRuntime: boolean = false;

  matches(url: URL): boolean {
    const hostname = url.hostname.toLowerCase();
    return this.domains.some(
      (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
    );
  }

  normalizeUrl(url: URL): string {
    return url.toString();
  }

  buildExtractArgs(url: string, runtimeConfig: YtdlpRuntimeConfig): string[] {
    return [
      '--no-playlist',
      '--no-exec',
      '--proto',
      'http,https',
      '--dump-single-json',
      '--no-warnings',
      '--no-color',
      ...this.getPlatformFlags(runtimeConfig),
      '--',
      url,
    ];
  }

  buildDownloadArgs(
    url: string,
    outputTemplate: string,
    options: DownloadOptions,
    runtimeConfig: YtdlpRuntimeConfig,
  ): string[] {
    const args: string[] = [
      '--no-playlist',
      '--no-exec',
      '--proto',
      'http,https',
      '--no-warnings',
      '--no-color',
      ...(options.onProgress
        ? [
            '--newline',
            '--progress-template',
            'download:MEDIADROP_PROGRESS|%(progress.status)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s',
            '--progress-template',
            'postprocess:MEDIADROP_POSTPROCESS|%(progress.status)s',
          ]
        : ['--no-progress']),
      ...this.getPlatformFlags(runtimeConfig),
      '-o',
      outputTemplate,
    ];

    const formatSelector = this.buildFormatSelector(options);
    if (formatSelector) {
      args.push('-f', formatSelector);
    }

    if (!options.audioOnly) {
      // Merge adaptive video+audio losslessly into MKV so FfmpegService can
      // inspect actual streams via FFprobe and remux/package to target format.
      args.push('--merge-output-format', 'mkv');
    }

    args.push('--', url);
    return args;
  }

  classifyError(error: MediaExtractionError): MediaExtractionError {
    if (
      error.code === 'TIMEOUT' ||
      error.code === 'CANCELLED' ||
      error.code === 'BINARY_NOT_FOUND' ||
      error.code === 'OUTPUT_LIMIT_EXCEEDED' ||
      error.code === 'INVALID_URL'
    ) {
      return error;
    }

    const text =
      `${error.message}\n${error.details?.stderr ?? ''}`.toLowerCase();

    if (
      text.includes('login required') ||
      text.includes('when logged-in') ||
      text.includes('authentication is required') ||
      text.includes('use --cookies') ||
      text.includes('sign in to confirm') ||
      text.includes('private video')
    ) {
      return new MediaExtractionError({
        code: 'AUTH_REQUIRED',
        message: `${this.displayName} requires authentication or session cookies for this media`,
        platform: this.platform,
        retryable: false,
        details: error.details,
      });
    }

    if (
      text.includes('rate-limit') ||
      text.includes('rate limit') ||
      text.includes('429') ||
      text.includes('too many requests')
    ) {
      return new MediaExtractionError({
        code: 'RATE_LIMITED',
        message: `${this.displayName} rate-limited the extraction request`,
        platform: this.platform,
        retryable: true,
        details: error.details,
      });
    }

    if (
      text.includes('not found') ||
      text.includes('no longer available') ||
      text.includes('video unavailable') ||
      text.includes('no video could be found') ||
      text.includes('no video found') ||
      text.includes('404')
    ) {
      return new MediaExtractionError({
        code: 'UNAVAILABLE',
        message: `Media could not be found or is unavailable on ${this.displayName}`,
        platform: this.platform,
        retryable: false,
        details: error.details,
      });
    }

    if (text.includes('unsupported url')) {
      return new MediaExtractionError({
        code: 'UNSUPPORTED_URL',
        message: `Unsupported URL for ${this.displayName}`,
        platform: this.platform,
        retryable: false,
        details: error.details,
      });
    }

    return new MediaExtractionError({
      code: error.code,
      message: error.message,
      platform: this.platform,
      retryable: error.retryable,
      details: error.details,
    });
  }

  getCapabilitySummary(): PlatformCapabilitySummary {
    return {
      platform: this.platform,
      displayName: this.displayName,
      domains: [...this.domains],
      requiresJsRuntime: this.requiresJsRuntime,
    };
  }

  protected getPlatformFlags(_runtimeConfig: YtdlpRuntimeConfig): string[] {
    return [];
  }

  protected buildFormatSelector(options: DownloadOptions): string {
    if (options.formatId) {
      if (!/^[A-Za-z0-9_.+-]{1,64}$/.test(options.formatId)) {
        throw new MediaExtractionError({
          code: 'EXTRACTION_FAILED',
          message: 'Invalid formatId specifier',
          platform: this.platform,
          retryable: false,
        });
      }
      if (options.audioOnly) {
        return options.formatId;
      }
      // If caller specified a video-only formatId, combine it with bestaudio.
      return `${options.formatId}+bestaudio/${options.formatId}/bestvideo+bestaudio/best`;
    }

    if (options.audioOnly) {
      if (options.outputFormat === 'm4a') {
        return 'bestaudio[ext=m4a]/bestaudio[acodec^=mp4a]/bestaudio/best';
      }
      return 'bestaudio[ext=mp3]/bestaudio/best';
    }

    const heightFilter =
      !options.originalQuality && options.maxHeight
        ? `[height<=${options.maxHeight}]`
        : '';

    if (options.outputFormat === 'webm') {
      return (
        `bestvideo[vcodec~='^(vp9|vp09|av01|av1|vp8)']${heightFilter}+bestaudio[acodec~='^(opus|vorbis)']/` +
        `bestvideo[vcodec~='^(vp9|vp09|av01|av1|vp8)']${heightFilter}+bestaudio/` +
        `bestvideo${heightFilter}+bestaudio/best${heightFilter}/best`
      );
    }

    if (options.outputFormat === 'mp4') {
      return (
        `bestvideo[vcodec~='^(avc1|h264|hev1|hvc1|hevc|av01|av1|vp9|vp09)']${heightFilter}+bestaudio[acodec~='^(mp4a|aac|mp3)']/` +
        `bestvideo${heightFilter}+bestaudio[acodec~='^(mp4a|aac|mp3)']/` +
        `bestvideo${heightFilter}+bestaudio/best${heightFilter}/best`
      );
    }

    return `bestvideo${heightFilter}+bestaudio/best${heightFilter}/best`;
  }
}
