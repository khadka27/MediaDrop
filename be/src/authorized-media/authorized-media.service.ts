import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import { getOptionalConfig, type EnvConfig } from '../config/env.schema.js';
import { PlatformAdapterRegistry } from '../media-extraction/adapters/platform-adapter.registry.js';
import { MediaExtractionError } from '../media-extraction/errors/media-extraction.error.js';
import { DownloadArtifactService } from '../media-extraction/services/download-artifact.service.js';
import { FfmpegService } from '../media-extraction/services/ffmpeg.service.js';
import { FfprobeService } from '../media-extraction/services/ffprobe.service.js';
import { MediaPreviewService } from '../media-extraction/services/media-preview.service.js';
import type {
  AudioOutputFormat,
  DownloadedMediaResult,
  ExtractedMediaMetadata,
  OutputContainerFormat,
  ProbedMediaInfo,
  SupportedPlatform,
  VideoOutputFormat,
} from '../media-extraction/types/media-extraction.types.js';
import { ByteLimitTransform } from '../security/resource-quota.service.js';
import { SsrfGuardService } from '../security/ssrf-guard.service.js';
import { OAuthAccountsService } from './oauth/oauth-accounts.service.js';
import { VimeoOAuthProvider } from './providers/vimeo-oauth.provider.js';
import { YoutubeOAuthProvider } from './providers/youtube-oauth.provider.js';

export interface AuthorizedDownloadPackage {
  downloadPath: string;
  downloadUrl: string;
  expiresAt: string;
  fileName: string;
  mimeType: string;
  remuxMode: 'lossless-copy' | 'audio-transcode' | 'transcoded';
  probed: ProbedMediaInfo;
}

const MIME_BY_FORMAT: Record<OutputContainerFormat, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
};

const POLICY_MESSAGES: Partial<Record<SupportedPlatform, string>> = {
  instagram:
    'Instagram Graph API does not expose download endpoints for third-party or private feed media. Use Meta "Download Your Information" to export your own media and upload it under Account-Owner Exports.',
  facebook:
    'Meta Graph API does not support private media downloading. Use Facebook "Download Your Information" for account-owner exports.',
  tiktok:
    'TikTok developer APIs do not permit programmatic downloading of private videos. Use TikTok Data Portability / "Download your data" and import the exported file under Account-Owner Exports.',
  x: 'X API v2 prohibits standalone video-downloader redistribution and private media scraping.',
  reddit:
    'Reddit Data API terms prohibit unauthorized archiving/mirroring of private media.',
};

@Injectable()
export class AuthorizedMediaService {
  private readonly tempDir: string;
  private readonly downloadTimeoutMs: number;
  private readonly maxDownloadBytes: number;
  private readonly ssrfGuard: SsrfGuardService;

  constructor(
    private readonly adapterRegistry: PlatformAdapterRegistry,
    private readonly oauthAccounts: OAuthAccountsService,
    private readonly vimeoProvider: VimeoOAuthProvider,
    private readonly youtubeProvider: YoutubeOAuthProvider,
    private readonly mediaPreviewService: MediaPreviewService,
    private readonly ffmpegService: FfmpegService,
    private readonly ffprobeService: FfprobeService,
    private readonly downloadArtifactService: DownloadArtifactService,
    configService: ConfigService<EnvConfig, true>,
    @Optional() ssrfGuard?: SsrfGuardService,
  ) {
    this.tempDir = configService.getOrThrow<string>('MEDIA_TEMP_DIR');
    this.downloadTimeoutMs = configService.getOrThrow<number>(
      'DOWNLOAD_TIMEOUT_MS',
    );
    const configuredMax = getOptionalConfig(
      configService,
      'OWNER_EXPORT_MAX_BYTES',
    );
    this.maxDownloadBytes =
      typeof configuredMax === 'number' && configuredMax > 0
        ? configuredMax
        : 524288000;
    this.ssrfGuard = ssrfGuard ?? new SsrfGuardService();
  }

  async extractAuthorized(
    rawUrl: string,
    accountId?: string,
  ): Promise<ExtractedMediaMetadata> {
    const { normalizedUrl, adapter } =
      this.adapterRegistry.validateAndResolve(rawUrl);

    if (adapter.platform === 'vimeo') {
      const { accessToken } = await this.oauthAccounts.getValidAccessToken(
        'vimeo',
        accountId,
      );
      const metadata = await this.vimeoProvider.extractAuthorizedMedia(
        normalizedUrl,
        accessToken,
      );
      const preview =
        this.mediaPreviewService.registerPreviewForMetadata(metadata);
      return {
        ...metadata,
        preview,
      };
    }

    if (adapter.platform === 'youtube') {
      const { accessToken } = await this.oauthAccounts.getValidAccessToken(
        'youtube',
        accountId,
      );
      const metadata = await this.youtubeProvider.extractAuthorizedMedia(
        normalizedUrl,
        accessToken,
      );
      const preview =
        this.mediaPreviewService.registerPreviewForMetadata(metadata);
      return {
        ...metadata,
        preview: {
          ...preview,
          available: false,
          kind: 'thumbnail-only',
          streamUrl: null,
          streamPath: null,
          reason: this.youtubeProvider.policyNote,
        },
      };
    }

    throw new MediaExtractionError({
      code: 'PRIVATE_MEDIA_UNSUPPORTED',
      message:
        POLICY_MESSAGES[adapter.platform] ??
        `Official OAuth private media extraction is not available for ${adapter.displayName}. MediaDrop never collects passwords, browser cookies, or bypasses access controls.`,
      platform: adapter.platform,
    });
  }

  async downloadAuthorized(params: {
    url: string;
    accountId?: string;
    mode: 'video' | 'audio';
    format: OutputContainerFormat;
    quality?: 'original' | number;
  }): Promise<AuthorizedDownloadPackage> {
    const { normalizedUrl, adapter } = this.adapterRegistry.validateAndResolve(
      params.url,
    );

    if (adapter.platform === 'youtube') {
      throw new MediaExtractionError({
        code: 'API_DOWNLOAD_RESTRICTED',
        message: this.youtubeProvider.policyNote,
        platform: 'youtube',
        details: {
          provider: 'youtube',
          policyUrl:
            'https://developers.google.com/youtube/terms/api-services-terms-of-service',
        },
      });
    }

    if (adapter.platform !== 'vimeo') {
      throw new MediaExtractionError({
        code: 'PRIVATE_MEDIA_UNSUPPORTED',
        message:
          POLICY_MESSAGES[adapter.platform] ??
          `Authorized private media downloading is not supported for ${adapter.displayName}.`,
        platform: adapter.platform,
      });
    }

    const metadata = await this.extractAuthorized(
      normalizedUrl,
      params.accountId,
    );

    const maxHeight =
      typeof params.quality === 'number' ? params.quality : undefined;

    const matchingFormats = metadata.formats
      .filter((fmt) => Boolean(fmt.url))
      .filter((fmt) =>
        maxHeight && fmt.height ? fmt.height <= maxHeight : true,
      )
      .sort((a, b) => (b.height ?? 0) - (a.height ?? 0));

    const chosen = matchingFormats[0] ?? metadata.formats[0];
    if (!chosen?.url) {
      throw new MediaExtractionError({
        code: 'ACCESS_DENIED',
        message: 'No authorized Vimeo file URL is available for download.',
        platform: 'vimeo',
      });
    }

    const jobDir = path.join(this.tempDir, randomUUID());
    const rawDir = path.join(jobDir, 'raw');
    await mkdir(rawDir, { recursive: true });
    const rawFilePath = path.join(rawDir, 'vimeo-source.mp4');

    try {
      const response = await this.ssrfGuard.safeFetch(
        chosen.url,
        {
          method: 'GET',
        },
        {
          timeoutMs: this.downloadTimeoutMs,
          maxRedirects: 5,
        },
      );

      if (!response.ok || !response.body) {
        throw new MediaExtractionError({
          code: 'EXTRACTION_FAILED',
          message: `Authorized Vimeo file transfer failed (HTTP ${response.status})`,
          platform: 'vimeo',
        });
      }

      const nodeStream = Readable.fromWeb(
        response.body as unknown as NodeWebReadableStream,
      );
      await pipeline(
        nodeStream,
        new ByteLimitTransform(this.maxDownloadBytes),
        createWriteStream(rawFilePath),
      );

      return await this.packageAndRegister({
        jobDir,
        rawDir,
        rawFilePath,
        title: metadata.title,
        metadata,
        platform: 'vimeo',
        mode: params.mode,
        outputFormat: params.format,
      });
    } catch (error) {
      await rm(jobDir, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  }

  async processOwnerExport(params: {
    uploadedFilePath: string;
    originalFilename: string;
    mode: 'video' | 'audio';
    outputFormat: OutputContainerFormat;
  }): Promise<AuthorizedDownloadPackage> {
    const jobDir = path.join(this.tempDir, randomUUID());
    const rawDir = path.join(jobDir, 'raw');
    await mkdir(rawDir, { recursive: true });
    const movedRawPath = path.join(
      rawDir,
      this.sanitizeFilename(params.originalFilename),
    );

    try {
      await rename(params.uploadedFilePath, movedRawPath);
      const rawProbe = await this.ffprobeService.probe(movedRawPath, {
        platform: 'generic',
      });

      if (!rawProbe.hasVideo && !rawProbe.hasAudio) {
        throw new MediaExtractionError({
          code: 'FFPROBE_FAILED',
          message:
            'Uploaded account-owner export file contains no valid video or audio streams.',
          platform: 'generic',
        });
      }

      if (params.mode === 'video' && !rawProbe.hasVideo) {
        throw new MediaExtractionError({
          code: 'UNAVAILABLE',
          message:
            'Export file is audio-only; select MP3 or M4A output format.',
          platform: 'generic',
        });
      }

      if (params.mode === 'audio' && !rawProbe.hasAudio) {
        throw new MediaExtractionError({
          code: 'UNAVAILABLE',
          message: 'Export file has no audio stream to extract.',
          platform: 'generic',
        });
      }

      const baseTitle = path.parse(params.originalFilename).name || 'export';
      const metadata: ExtractedMediaMetadata = {
        id: randomUUID(),
        sourceUrl: 'owner-export://local',
        webpageUrl: null,
        platform: 'generic',
        extractor: 'account-owner-export',
        title: baseTitle,
        uploader: 'Account Owner Export',
        channel: null,
        durationSeconds: rawProbe.durationSeconds,
        thumbnail: null,
        hasVideo: rawProbe.hasVideo,
        hasAudio: rawProbe.hasAudio,
        availableVideoFormats: rawProbe.hasVideo ? ['mp4', 'webm', 'mkv'] : [],
        availableAudioFormats: rawProbe.hasAudio ? ['mp3', 'm4a'] : [],
        supportsOriginalQuality: rawProbe.hasVideo,
        resolutions: [],
        formats: [],
        extractedAt: new Date().toISOString(),
      };

      return await this.packageAndRegister({
        jobDir,
        rawDir,
        rawFilePath: movedRawPath,
        title: baseTitle,
        metadata,
        platform: 'generic',
        mode: params.mode,
        outputFormat: params.outputFormat,
      });
    } catch (error) {
      await rm(params.uploadedFilePath, { force: true }).catch(() => undefined);
      await rm(jobDir, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  }

  private async packageAndRegister(params: {
    jobDir: string;
    rawDir: string;
    rawFilePath: string;
    title: string;
    metadata: ExtractedMediaMetadata;
    platform: SupportedPlatform;
    mode: 'video' | 'audio';
    outputFormat: OutputContainerFormat;
  }): Promise<AuthorizedDownloadPackage> {
    const rawProbe = await this.ffprobeService.probe(params.rawFilePath, {
      platform: params.platform,
    });

    const safeTitle = this.sanitizeFilename(params.title || 'authorized-media');
    const finalFileName = `${safeTitle}.${params.outputFormat}`;
    const finalFilePath = path.join(params.jobDir, finalFileName);

    let remuxMode: DownloadedMediaResult['remuxMode'];

    if (params.mode === 'audio') {
      const audioFormat: AudioOutputFormat =
        params.outputFormat === 'm4a' ? 'm4a' : 'mp3';
      const packaged = await this.ffmpegService.packageAudio({
        inputPath: params.rawFilePath,
        outputPath: finalFilePath,
        outputFormat: audioFormat,
        sourceAudioCodec: rawProbe.audioStreams[0]?.codec ?? null,
        platform: params.platform,
      });
      remuxMode = packaged.remuxMode;
    } else {
      const videoFormat: VideoOutputFormat =
        params.outputFormat === 'webm' || params.outputFormat === 'mkv'
          ? params.outputFormat
          : 'mp4';
      const packaged = await this.ffmpegService.packageVideo({
        inputPath: params.rawFilePath,
        outputPath: finalFilePath,
        outputFormat: videoFormat,
        videoCodec: rawProbe.videoStreams[0]?.codec ?? null,
        audioCodec: rawProbe.audioStreams[0]?.codec ?? null,
        hasAudio: rawProbe.hasAudio,
        platform: params.platform,
      });
      remuxMode = packaged.remuxMode;
    }

    await rm(params.rawDir, { recursive: true, force: true });

    const finalProbe = await this.ffprobeService.probe(finalFilePath, {
      platform: params.platform,
    });

    const jobId = randomUUID();
    const downloadResult: DownloadedMediaResult = {
      jobDir: params.jobDir,
      filePath: finalFilePath,
      fileName: finalFileName,
      mimeType: MIME_BY_FORMAT[params.outputFormat],
      remuxMode,
      metadata: params.metadata,
      probed: finalProbe,
    };

    const issued = this.downloadArtifactService.registerArtifact(
      downloadResult,
      jobId,
    );

    return {
      downloadPath: issued.downloadPath,
      downloadUrl: issued.downloadUrl,
      expiresAt: issued.expiresAt,
      fileName: finalFileName,
      mimeType: downloadResult.mimeType,
      remuxMode,
      probed: finalProbe,
    };
  }

  private sanitizeFilename(rawName: string): string {
    let clean = '';
    for (const ch of rawName) {
      const code = ch.codePointAt(0) ?? 0;
      if (code >= 32 && code !== 127) {
        clean += ch;
      }
    }
    const result = clean
      .replace(/[<>:"/\\|?*]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100);
    return result || 'authorized-media';
  }
}
