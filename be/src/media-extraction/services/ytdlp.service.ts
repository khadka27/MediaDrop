import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { EnvConfig } from '../../config/env.schema.js';
import type {
  PlatformAdapter,
  YtdlpRuntimeConfig,
} from '../adapters/platform-adapter.interface.js';
import { MediaExtractionError } from '../errors/media-extraction.error.js';
import { ProcessRunnerService } from '../process/process-runner.service.js';
import type {
  AudioOutputFormat,
  DownloadedMediaResult,
  DownloadOptions,
  ExtractedMediaMetadata,
  ExtractionOptions,
  MediaFormatInfo,
  OutputContainerFormat,
  ResolutionOption,
  VideoOutputFormat,
} from '../types/media-extraction.types.js';
import { FfmpegService } from './ffmpeg.service.js';
import { FfprobeService } from './ffprobe.service.js';

const ytdlpThumbnailSchema = z
  .object({
    url: z.string().optional(),
    preference: z.number().optional(),
  })
  .passthrough();

const ytdlpFormatSchema = z
  .object({
    format_id: z.union([z.string(), z.number()]).transform(String),
    ext: z.string().optional(),
    url: z.string().optional(),
    resolution: z.string().nullable().optional(),
    width: z.number().int().positive().nullable().optional(),
    height: z.number().int().positive().nullable().optional(),
    fps: z.number().finite().nonnegative().nullable().optional(),
    vcodec: z.string().nullable().optional(),
    acodec: z.string().nullable().optional(),
    filesize: z.number().int().nonnegative().nullable().optional(),
    filesize_approx: z.number().int().nonnegative().nullable().optional(),
    tbr: z.number().finite().nonnegative().nullable().optional(),
    vbr: z.number().finite().nonnegative().nullable().optional(),
    abr: z.number().finite().nonnegative().nullable().optional(),
    protocol: z.string().nullable().optional(),
    format_note: z.string().nullable().optional(),
  })
  .passthrough();

const ytdlpMetadataSchema = z
  .object({
    id: z.union([z.string(), z.number()]).transform(String).optional(),
    title: z.string().optional(),
    webpage_url: z.string().nullable().optional(),
    extractor: z.string().optional(),
    extractor_key: z.string().optional(),
    uploader: z.string().nullable().optional(),
    channel: z.string().nullable().optional(),
    duration: z.number().finite().nonnegative().nullable().optional(),
    thumbnail: z.string().nullable().optional(),
    thumbnails: z.array(ytdlpThumbnailSchema).optional(),
    formats: z.array(ytdlpFormatSchema).optional(),
  })
  .passthrough();

type RawYtdlpMetadata = z.infer<typeof ytdlpMetadataSchema>;
type RawYtdlpFormat = z.infer<typeof ytdlpFormatSchema>;

const MIME_BY_FORMAT: Record<OutputContainerFormat, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
};

const MIN_VIDEO_HEIGHT = 144;
const MAX_VIDEO_HEIGHT = 4320; // 8K

@Injectable()
export class YtdlpService {
  private readonly ytdlpBin: string;
  private readonly runtimeConfig: YtdlpRuntimeConfig;
  private readonly tempDir: string;
  private readonly defaultExtractTimeoutMs: number;
  private readonly defaultDownloadTimeoutMs: number;

  constructor(
    private readonly processRunner: ProcessRunnerService,
    private readonly ffprobeService: FfprobeService,
    private readonly ffmpegService: FfmpegService,
    configService: ConfigService<EnvConfig, true>,
  ) {
    this.ytdlpBin = configService.getOrThrow<string>('YTDLP_BIN');
    const jsRuntimes = configService.get<string>('YTDLP_JS_RUNTIMES');
    this.runtimeConfig = jsRuntimes ? { jsRuntimes } : {};
    this.tempDir = configService.getOrThrow<string>('MEDIA_TEMP_DIR');
    this.defaultExtractTimeoutMs = configService.getOrThrow<number>(
      'EXTRACTION_TIMEOUT_MS',
    );
    this.defaultDownloadTimeoutMs = configService.getOrThrow<number>(
      'DOWNLOAD_TIMEOUT_MS',
    );
  }

  async extractMetadata(
    adapter: PlatformAdapter,
    url: string,
    options?: ExtractionOptions,
  ): Promise<ExtractedMediaMetadata> {
    const args = adapter.buildExtractArgs(url, this.runtimeConfig);

    let stdout: string;
    try {
      const result = await this.processRunner.run(this.ytdlpBin, args, {
        timeoutMs: options?.timeoutMs ?? this.defaultExtractTimeoutMs,
        signal: options?.signal,
        platform: adapter.platform,
        errorCodeOnFailure: 'EXTRACTION_FAILED',
      });
      stdout = result.stdout;
    } catch (error) {
      if (error instanceof MediaExtractionError) {
        throw adapter.classifyError(error);
      }
      throw error;
    }

    const raw = this.parseMetadataJson(stdout, adapter);
    return this.mapMetadata(raw, adapter, url);
  }

  async downloadMedia(
    adapter: PlatformAdapter,
    url: string,
    options: DownloadOptions = {},
  ): Promise<DownloadedMediaResult> {
    const metadata = await this.extractMetadata(adapter, url, {
      timeoutMs: options.timeoutMs ?? this.defaultExtractTimeoutMs,
      signal: options.signal,
    });

    const outputFormat: OutputContainerFormat =
      options.outputFormat ?? (options.audioOnly ? 'mp3' : 'mp4');
    const isAudioMode =
      Boolean(options.audioOnly) ||
      outputFormat === 'mp3' ||
      outputFormat === 'm4a';

    if (isAudioMode && !metadata.hasAudio) {
      throw new MediaExtractionError({
        code: 'UNAVAILABLE',
        message: 'No audio stream is available for this media',
        platform: adapter.platform,
        retryable: false,
      });
    }

    if (!isAudioMode && !metadata.hasVideo) {
      throw new MediaExtractionError({
        code: 'UNAVAILABLE',
        message:
          'This media is audio-only; select MP3 or M4A instead of a video container',
        platform: adapter.platform,
        retryable: false,
      });
    }

    const normalizedOptions: DownloadOptions = {
      ...options,
      audioOnly: isAudioMode,
      outputFormat,
    };

    const jobDir = path.join(this.tempDir, randomUUID());
    const rawDir = path.join(jobDir, 'raw');
    await mkdir(rawDir, { recursive: true });

    const outputTemplate = path.join(rawDir, 'source.%(ext)s');
    const args = adapter.buildDownloadArgs(
      url,
      outputTemplate,
      normalizedOptions,
      this.runtimeConfig,
    );

    try {
      await this.processRunner.run(this.ytdlpBin, args, {
        timeoutMs: options.timeoutMs ?? this.defaultDownloadTimeoutMs,
        signal: options.signal,
        cwd: rawDir,
        platform: adapter.platform,
        errorCodeOnFailure: 'EXTRACTION_FAILED',
      });

      const entries = await readdir(rawDir);
      const rawFileName = entries.find(
        (entry) =>
          !entry.endsWith('.part') &&
          !entry.endsWith('.ytdl') &&
          !entry.endsWith('.temp'),
      );

      if (!rawFileName) {
        throw new MediaExtractionError({
          code: 'EXTRACTION_FAILED',
          message: 'Download finished but no output media file was created',
          platform: adapter.platform,
          retryable: false,
        });
      }

      const rawFilePath = path.join(rawDir, rawFileName);
      const rawProbe = await this.ffprobeService.probe(rawFilePath, {
        signal: options.signal,
        platform: adapter.platform,
      });

      const safeTitle = this.sanitizeFilename(
        metadata.title || metadata.id || 'mediadrop',
      );
      const finalFileName = `${safeTitle}.${outputFormat}`;
      const finalFilePath = path.join(jobDir, finalFileName);

      let remuxMode: DownloadedMediaResult['remuxMode'] = 'lossless-copy';

      if (isAudioMode) {
        const audioFormat = outputFormat as AudioOutputFormat;
        const sourceAudioCodec = rawProbe.audioStreams[0]?.codec ?? null;
        if (
          rawFileName.toLowerCase().endsWith(`.${audioFormat}`) &&
          ((audioFormat === 'mp3' && sourceAudioCodec === 'mp3') ||
            (audioFormat === 'm4a' && sourceAudioCodec === 'aac')) &&
          !rawProbe.hasVideo
        ) {
          await rename(rawFilePath, finalFilePath);
          remuxMode = 'lossless-copy';
        } else {
          const packaged = await this.ffmpegService.packageAudio({
            inputPath: rawFilePath,
            outputPath: finalFilePath,
            outputFormat: audioFormat,
            sourceAudioCodec,
            timeoutMs: options.timeoutMs,
            signal: options.signal,
            platform: adapter.platform,
          });
          remuxMode = packaged.remuxMode;
        }
      } else {
        const videoFormat = outputFormat as VideoOutputFormat;
        const sourceVideoCodec = rawProbe.videoStreams[0]?.codec ?? null;
        const sourceAudioCodec = rawProbe.audioStreams[0]?.codec ?? null;
        const packaged = await this.ffmpegService.packageVideo({
          inputPath: rawFilePath,
          outputPath: finalFilePath,
          outputFormat: videoFormat,
          videoCodec: sourceVideoCodec,
          audioCodec: sourceAudioCodec,
          hasAudio: rawProbe.hasAudio,
          timeoutMs: options.timeoutMs,
          signal: options.signal,
          platform: adapter.platform,
        });
        remuxMode = packaged.remuxMode;
      }

      await rm(rawDir, { recursive: true, force: true });

      const finalProbe = await this.ffprobeService.probe(finalFilePath, {
        signal: options.signal,
        platform: adapter.platform,
      });

      if (finalProbe.fileSizeBytes <= 0) {
        throw new MediaExtractionError({
          code: 'FFPROBE_FAILED',
          message: 'Final media file is empty after packaging',
          platform: adapter.platform,
          retryable: false,
        });
      }

      return {
        jobDir,
        filePath: finalFilePath,
        fileName: finalFileName,
        mimeType: MIME_BY_FORMAT[outputFormat],
        remuxMode,
        metadata: this.enrichMetadataWithProbe(metadata, finalProbe),
        probed: finalProbe,
      };
    } catch (error) {
      await rm(jobDir, { recursive: true, force: true }).catch(() => undefined);
      if (error instanceof MediaExtractionError) {
        throw adapter.classifyError(error);
      }
      throw error;
    }
  }

  private parseMetadataJson(
    stdout: string,
    adapter: PlatformAdapter,
  ): RawYtdlpMetadata {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(stdout);
    } catch {
      throw new MediaExtractionError({
        code: 'EXTRACTION_FAILED',
        message: 'yt-dlp returned invalid JSON metadata',
        platform: adapter.platform,
        retryable: false,
      });
    }

    const parsed = ytdlpMetadataSchema.safeParse(parsedJson);
    if (!parsed.success) {
      throw new MediaExtractionError({
        code: 'EXTRACTION_FAILED',
        message: 'yt-dlp metadata output could not be validated',
        platform: adapter.platform,
        retryable: false,
      });
    }

    return parsed.data;
  }

  private mapMetadata(
    raw: RawYtdlpMetadata,
    adapter: PlatformAdapter,
    sourceUrl: string,
  ): ExtractedMediaMetadata {
    const formats = (raw.formats ?? [])
      .map((format) => this.mapFormat(format))
      .filter((format): format is MediaFormatInfo => format !== null);

    const hasVideo = formats.some((format) => format.hasVideo);
    const hasAudio = formats.some((format) => format.hasAudio);
    const resolutions = this.buildResolutions(formats);

    return {
      id: raw.id ?? '',
      sourceUrl,
      webpageUrl: raw.webpage_url ?? null,
      platform: adapter.platform,
      extractor: raw.extractor ?? raw.extractor_key ?? adapter.platform,
      title: raw.title ?? '',
      uploader: raw.uploader ?? null,
      channel: raw.channel ?? null,
      durationSeconds: raw.duration ?? null,
      thumbnail: this.pickThumbnail(raw),
      hasVideo,
      hasAudio,
      availableVideoFormats: hasVideo ? ['mp4', 'webm', 'mkv'] : [],
      availableAudioFormats: hasAudio ? ['mp3', 'm4a'] : [],
      supportsOriginalQuality: hasVideo,
      resolutions,
      formats,
      extractedAt: new Date().toISOString(),
    };
  }

  private mapFormat(raw: RawYtdlpFormat): MediaFormatInfo | null {
    if (raw.ext === 'mhtml' || raw.vcodec === 'images') {
      return null;
    }

    const vcodec = this.normalizeCodec(raw.vcodec);
    const acodec = this.normalizeCodec(raw.acodec);
    const width = raw.width ?? null;
    const height = raw.height ?? null;

    if (
      vcodec === null &&
      acodec === null &&
      height === null &&
      raw.resolution !== 'audio only'
    ) {
      return null;
    }

    const hasVideo =
      vcodec !== null || (width !== null && height !== null && height > 0);
    const hasAudio = acodec !== null || raw.resolution === 'audio only';

    return {
      formatId: raw.format_id,
      ext: raw.ext ?? 'unknown',
      url: this.normalizeHttpUrl(raw.url),
      resolution:
        raw.resolution ??
        (width !== null && height !== null ? `${width}x${height}` : null),
      width,
      height,
      fps:
        raw.fps !== undefined && raw.fps !== null && raw.fps > 0
          ? raw.fps
          : null,
      vcodec,
      acodec,
      hasVideo,
      hasAudio,
      isMuxed: hasVideo && hasAudio,
      filesize: raw.filesize ?? null,
      filesizeApprox: raw.filesize_approx ?? null,
      tbr: raw.tbr ?? null,
      vbr: raw.vbr ?? null,
      abr: raw.abr ?? null,
      protocol: raw.protocol ?? null,
      formatNote: raw.format_note ?? null,
    };
  }

  private buildResolutions(formats: MediaFormatInfo[]): ResolutionOption[] {
    const byKey = new Map<string, ResolutionOption>();

    for (const fmt of formats) {
      if (
        !fmt.hasVideo ||
        fmt.height === null ||
        fmt.width === null ||
        fmt.height < MIN_VIDEO_HEIGHT ||
        fmt.height > MAX_VIDEO_HEIGHT
      ) {
        continue;
      }

      const fpsPart = fmt.fps !== null ? `${Math.round(fmt.fps)}` : 'na';
      const key = `${fmt.height}x${fmt.width}:${fpsPart}:${fmt.ext}:${fmt.vcodec ?? 'unknown'}`;
      const candidate: ResolutionOption = {
        label: this.formatResolutionLabel(fmt.height, fmt.fps),
        width: fmt.width,
        height: fmt.height,
        fps: fmt.fps,
        ext: fmt.ext,
        vcodec: fmt.vcodec,
        acodec: fmt.acodec,
        hasAudio: fmt.hasAudio,
        requiresMerge: !fmt.isMuxed,
        filesize: fmt.filesize ?? fmt.filesizeApprox,
        formatId: fmt.formatId,
      };

      const existing = byKey.get(key);
      if (!existing || (!existing.hasAudio && candidate.hasAudio)) {
        byKey.set(key, candidate);
      }
    }

    return [...byKey.values()].sort((a, b) => {
      if (b.height !== a.height) {
        return b.height - a.height;
      }
      return (b.fps ?? 0) - (a.fps ?? 0);
    });
  }

  private formatResolutionLabel(height: number, fps: number | null): string {
    const suffix = fps !== null && fps >= 50 ? `${Math.round(fps)}` : '';
    if (height >= 4320) {
      return `${height}p${suffix} (8K)`;
    }
    if (height >= 2160) {
      return `${height}p${suffix} (4K)`;
    }
    return `${height}p${suffix}`;
  }

  private enrichMetadataWithProbe(
    metadata: ExtractedMediaMetadata,
    probed: DownloadedMediaResult['probed'],
  ): ExtractedMediaMetadata {
    return {
      ...metadata,
      durationSeconds: metadata.durationSeconds ?? probed.durationSeconds,
      hasVideo: metadata.hasVideo || probed.hasVideo,
      hasAudio: metadata.hasAudio || probed.hasAudio,
    };
  }

  private sanitizeFilename(rawName: string): string {
    const withoutControlChars = [...rawName]
      .filter((ch) => ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) !== 127)
      .join('');
    const cleaned = withoutControlChars
      .replace(/[<>:"/\\|?*]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100);
    return cleaned || 'mediadrop-download';
  }

  private normalizeCodec(codec?: string | null): string | null {
    if (!codec || codec === 'none') {
      return null;
    }
    return codec;
  }

  private normalizeHttpUrl(rawUrl?: string): string | null {
    if (!rawUrl) {
      return null;
    }
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return rawUrl;
      }
      return null;
    } catch {
      return null;
    }
  }

  private pickThumbnail(raw: RawYtdlpMetadata): string | null {
    if (raw.thumbnail) {
      return this.normalizeHttpUrl(raw.thumbnail);
    }
    const candidates = raw.thumbnails ?? [];
    for (let i = candidates.length - 1; i >= 0; i -= 1) {
      const url = this.normalizeHttpUrl(candidates[i]?.url);
      if (url) {
        return url;
      }
    }
    return null;
  }
}
