import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { getOptionalConfig, type EnvConfig } from '../config/env.schema.js';
import { MediaExtractionError } from '../media-extraction/errors/media-extraction.error.js';
import { ProcessRunnerService } from '../media-extraction/process/process-runner.service.js';
import { DownloadArtifactService } from '../media-extraction/services/download-artifact.service.js';
import { FfprobeService } from '../media-extraction/services/ffprobe.service.js';
import type {
  DownloadedMediaResult,
  DownloadProgressReport,
  ProbedMediaInfo,
} from '../media-extraction/types/media-extraction.types.js';
import type {
  CompletedToolResult,
  MediaToolDefinition,
  MediaToolJobRequest,
  UploadedToolMedia,
} from './media-tools.types.js';

export interface FfmpegToolExecutionPlan {
  args: string[];
  outputFileName: string;
  outputPath: string;
  mimeType: string;
  remuxMode: CompletedToolResult['remuxMode'];
  expectedDurationSeconds: number | null;
}

const MIME_BY_EXT: Record<string, string> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  jpg: 'image/jpeg',
  png: 'image/png',
};

const MP4_MOV_VIDEO_CODECS = new Set(['h264', 'hevc', 'h265', 'av1', 'mpeg4']);
const MP4_MOV_AUDIO_CODECS = new Set(['aac', 'mp3', 'ac3', 'eac3', 'alac']);
const WEBM_VIDEO_CODECS = new Set(['vp8', 'vp9', 'av1']);
const WEBM_AUDIO_CODECS = new Set(['opus', 'vorbis']);

const TOOL_DEFINITIONS: readonly MediaToolDefinition[] = [
  {
    id: 'video-to-mp3',
    name: 'Video to MP3',
    description:
      'Convert uploaded video files into clean MP3 audio tracks with selectable bitrate.',
    requiresVideo: true,
    requiresAudio: true,
    outputFormats: ['mp3'],
  },
  {
    id: 'video-to-mp4',
    name: 'Video to MP4',
    description:
      'Remux compatible video/audio streams losslessly into MP4 (+faststart) or transcode to H.264/AAC.',
    requiresVideo: true,
    requiresAudio: false,
    outputFormats: ['mp4'],
  },
  {
    id: 'video-compressor',
    name: 'Video Compressor',
    description:
      'Reduce video file size using tuned H.264 CRF presets while preserving sharp playback.',
    requiresVideo: true,
    requiresAudio: false,
    outputFormats: ['mp4'],
  },
  {
    id: 'video-trimmer',
    name: 'Video Trimmer',
    description:
      'Trim uploaded video or audio to exact start and end timestamps with frame-accurate output.',
    requiresVideo: false,
    requiresAudio: false,
    outputFormats: ['mp4', 'mkv', 'webm', 'mp3', 'm4a'],
  },
  {
    id: 'audio-extractor',
    name: 'Audio Extractor',
    description:
      'Extract audio tracks in MP3, M4A (lossless AAC copy when compatible), WAV, or OGG.',
    requiresVideo: false,
    requiresAudio: true,
    outputFormats: ['mp3', 'm4a', 'wav', 'ogg'],
  },
  {
    id: 'thumbnail-downloader',
    name: 'Thumbnail Downloader',
    description:
      'Capture a full-resolution still frame at any timestamp as JPG or PNG.',
    requiresVideo: true,
    requiresAudio: false,
    outputFormats: ['jpg', 'png'],
  },
  {
    id: 'video-resizer',
    name: 'Video Resizer',
    description:
      'Scale video cleanly to 240p–2160p (4K) while preserving aspect ratio and even dimensions.',
    requiresVideo: true,
    requiresAudio: false,
    outputFormats: ['mp4', 'webm', 'mkv'],
  },
  {
    id: 'media-format-converter',
    name: 'Media Format Converter',
    description:
      'Convert between MP4, WebM, MKV, MOV, MP3, M4A, WAV, and OGG with lossless copy when compatible.',
    requiresVideo: false,
    requiresAudio: false,
    outputFormats: ['mp4', 'webm', 'mkv', 'mov', 'mp3', 'm4a', 'wav', 'ogg'],
  },
];

@Injectable()
export class MediaToolsService {
  private readonly ffmpegBin: string;
  private readonly tempDir: string;
  private readonly downloadTimeoutMs: number;
  private readonly threads: number;

  constructor(
    private readonly processRunner: ProcessRunnerService,
    private readonly ffprobeService: FfprobeService,
    private readonly downloadArtifactService: DownloadArtifactService,
    configService: ConfigService<EnvConfig, true>,
  ) {
    this.ffmpegBin = configService.getOrThrow<string>('FFMPEG_BIN');
    this.tempDir = configService.getOrThrow<string>('MEDIA_TEMP_DIR');
    this.downloadTimeoutMs = configService.getOrThrow<number>(
      'DOWNLOAD_TIMEOUT_MS',
    );
    const configuredThreads = getOptionalConfig(
      configService,
      'FFMPEG_THREADS',
    );
    this.threads =
      typeof configuredThreads === 'number' && configuredThreads > 0
        ? configuredThreads
        : 2;
  }

  listTools(): MediaToolDefinition[] {
    return [...TOOL_DEFINITIONS];
  }

  async registerUploadedMedia(
    uploadedFilePath: string,
    originalFilename: string,
  ): Promise<UploadedToolMedia> {
    const jobDir = path.join(this.tempDir, randomUUID());
    await mkdir(jobDir, { recursive: true });

    const safeName = this.sanitizeFilename(originalFilename);
    const storedPath = path.join(jobDir, safeName);

    try {
      await rename(uploadedFilePath, storedPath);
      const probed = await this.ffprobeService.probe(storedPath, {
        platform: 'generic',
      });

      if (!probed.hasVideo && !probed.hasAudio) {
        throw new MediaExtractionError({
          code: 'FFPROBE_FAILED',
          message: 'Uploaded file contains no valid video or audio streams.',
          platform: 'generic',
        });
      }

      const ext = path.extname(safeName).slice(1).toLowerCase();
      const mimeType =
        MIME_BY_EXT[ext] ?? (probed.hasVideo ? 'video/mp4' : 'audio/mpeg');

      const uploadId = randomUUID();
      const dummyResult = this.buildArtifactDescriptor(
        jobDir,
        storedPath,
        safeName,
        mimeType,
        probed,
      );
      const issued = this.downloadArtifactService.registerArtifact(
        dummyResult,
        uploadId,
      );

      return {
        uploadToken: issued.token,
        previewUrl: `${issued.downloadUrl}?disposition=inline`,
        fileName: safeName,
        mimeType,
        expiresAt: issued.expiresAt,
        probed,
      };
    } catch (error) {
      await rm(uploadedFilePath, { force: true }).catch(() => undefined);
      await rm(jobDir, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  }

  async executeToolJob(params: {
    request: MediaToolJobRequest;
    signal?: AbortSignal;
    onProgress?: (report: DownloadProgressReport) => void;
  }): Promise<CompletedToolResult> {
    const sourceArtifact = await this.downloadArtifactService.resolveArtifact(
      params.request.uploadToken,
    );

    params.onProgress?.({
      stage: 'probing',
      percentage: null,
      downloadedBytes: null,
      totalBytes: null,
      speedBytesPerSec: null,
      etaSeconds: null,
      streamLabel: params.request.tool,
    });

    const sourceProbe = await this.ffprobeService.probe(
      sourceArtifact.filePath,
      {
        signal: params.signal,
        platform: 'generic',
      },
    );

    const outputDir = path.join(this.tempDir, randomUUID());
    await mkdir(outputDir, { recursive: true });

    const baseTitle =
      path.parse(sourceArtifact.fileName).name || 'grabora-output';
    const plan = this.buildExecutionPlan(
      params.request,
      sourceProbe,
      sourceArtifact.filePath,
      outputDir,
      baseTitle,
    );

    let lastSpeedMultiplier: number | null = null;

    try {
      params.onProgress?.({
        stage: 'merging',
        percentage: 0,
        downloadedBytes: null,
        totalBytes: null,
        speedBytesPerSec: null,
        etaSeconds: null,
        streamLabel: params.request.tool,
      });

      const ffmpegArgs =
        plan.remuxMode === 'frame-extract'
          ? plan.args
          : [
              ...plan.args.slice(0, -1),
              '-max_muxing_queue_size',
              '1024',
              plan.outputPath,
            ];

      await this.processRunner.run(this.ffmpegBin, ffmpegArgs, {
        timeoutMs: this.downloadTimeoutMs,
        signal: params.signal,
        platform: 'generic',
        errorCodeOnFailure: 'FFMPEG_FAILED',
        onStdoutLine: (line) => {
          if (line.startsWith('speed=')) {
            const rawSpeed = line.slice(6).trim().replace(/x$/i, '');
            const parsedSpeed = Number(rawSpeed);
            if (Number.isFinite(parsedSpeed) && parsedSpeed > 0) {
              lastSpeedMultiplier = parsedSpeed;
            }
            return;
          }

          if (line.startsWith('out_time_us=')) {
            const us = Number(line.slice(12).trim());
            if (
              !Number.isFinite(us) ||
              us < 0 ||
              !plan.expectedDurationSeconds ||
              plan.expectedDurationSeconds <= 0
            ) {
              return;
            }

            const processedSec = us / 1_000_000;
            const pct = Math.min(
              99.9,
              Math.max(
                0,
                Math.round(
                  (processedSec / plan.expectedDurationSeconds) * 1000,
                ) / 10,
              ),
            );
            const remainingMediaSec = Math.max(
              0,
              plan.expectedDurationSeconds - processedSec,
            );
            const etaSeconds =
              lastSpeedMultiplier && lastSpeedMultiplier > 0
                ? Math.round(remainingMediaSec / lastSpeedMultiplier)
                : null;

            params.onProgress?.({
              stage: 'merging',
              percentage: pct,
              downloadedBytes: null,
              totalBytes: null,
              speedBytesPerSec: lastSpeedMultiplier,
              etaSeconds,
              streamLabel: params.request.tool,
            });
          }
        },
      });

      params.onProgress?.({
        stage: 'probing',
        percentage: 99.9,
        downloadedBytes: null,
        totalBytes: null,
        speedBytesPerSec: null,
        etaSeconds: 0,
        streamLabel: params.request.tool,
      });

      const finalProbe = await this.ffprobeService.probe(plan.outputPath, {
        signal: params.signal,
        platform: 'generic',
      });

      if (finalProbe.fileSizeBytes <= 0) {
        throw new MediaExtractionError({
          code: 'FFPROBE_FAILED',
          message: 'FFmpeg produced an empty output file',
          platform: 'generic',
        });
      }

      const artifactId = randomUUID();
      const issued = this.downloadArtifactService.registerArtifact(
        this.buildArtifactDescriptor(
          outputDir,
          plan.outputPath,
          plan.outputFileName,
          plan.mimeType,
          finalProbe,
        ),
        artifactId,
      );

      return {
        tool: params.request.tool,
        downloadPath: issued.downloadPath,
        downloadUrl: issued.downloadUrl,
        expiresAt: issued.expiresAt,
        fileName: plan.outputFileName,
        mimeType: plan.mimeType,
        remuxMode: plan.remuxMode,
        sourceSizeBytes: sourceProbe.fileSizeBytes,
        probed: finalProbe,
      };
    } catch (error) {
      await rm(outputDir, { recursive: true, force: true }).catch(
        () => undefined,
      );
      throw error;
    }
  }

  buildExecutionPlan(
    request: MediaToolJobRequest,
    sourceProbe: ProbedMediaInfo,
    inputPath: string,
    outputDir: string,
    baseTitle: string,
  ): FfmpegToolExecutionPlan {
    const vCodec = sourceProbe.videoStreams[0]?.codec.toLowerCase() ?? null;
    const aCodec = sourceProbe.audioStreams[0]?.codec.toLowerCase() ?? null;
    const baseArgs = [
      '-y',
      '-v',
      'error',
      '-protocol_whitelist',
      'file,pipe',
      '-threads',
      String(this.threads),
      '-progress',
      'pipe:1',
      '-nostats',
    ];

    switch (request.tool) {
      case 'video-to-mp3': {
        this.assertHasVideo(sourceProbe, request.tool);
        this.assertHasAudio(sourceProbe, request.tool);
        const outName = `${baseTitle}.mp3`;
        const outPath = path.join(outputDir, outName);
        return {
          args: [
            ...baseArgs,
            '-i',
            inputPath,
            '-vn',
            '-c:a',
            'libmp3lame',
            '-b:a',
            `${request.audioBitrateKbps}k`,
            outPath,
          ],
          outputFileName: outName,
          outputPath: outPath,
          mimeType: MIME_BY_EXT.mp3,
          remuxMode: aCodec === 'mp3' ? 'lossless-copy' : 'audio-transcode',
          expectedDurationSeconds: sourceProbe.durationSeconds,
        };
      }

      case 'video-to-mp4': {
        this.assertHasVideo(sourceProbe, request.tool);
        return this.buildContainerConversionPlan({
          baseArgs,
          inputPath,
          outputDir,
          fileName: `${baseTitle}.mp4`,
          targetFormat: 'mp4',
          vCodec,
          aCodec,
          hasAudio: sourceProbe.hasAudio,
          durationSeconds: sourceProbe.durationSeconds,
        });
      }

      case 'video-compressor': {
        this.assertHasVideo(sourceProbe, request.tool);
        const crfByPreset = {
          balanced: '24',
          compact: '28',
          'high-compression': '32',
        } as const;
        const outName = `${baseTitle}-compressed.mp4`;
        const outPath = path.join(outputDir, outName);
        return {
          args: [
            ...baseArgs,
            '-i',
            inputPath,
            '-c:v',
            'libx264',
            '-preset',
            'medium',
            '-crf',
            crfByPreset[request.preset],
            ...(sourceProbe.hasAudio
              ? ['-c:a', 'aac', '-b:a', '128k']
              : ['-an']),
            '-movflags',
            '+faststart',
            outPath,
          ],
          outputFileName: outName,
          outputPath: outPath,
          mimeType: MIME_BY_EXT.mp4,
          remuxMode: 'transcoded',
          expectedDurationSeconds: sourceProbe.durationSeconds,
        };
      }

      case 'video-trimmer': {
        const duration = sourceProbe.durationSeconds;
        if (duration !== null && request.startSeconds >= duration) {
          throw new MediaExtractionError({
            code: 'INVALID_URL',
            message: `Start timestamp (${request.startSeconds}s) exceeds media duration (${duration.toFixed(1)}s).`,
            platform: 'generic',
          });
        }
        const effectiveEnd =
          duration !== null
            ? Math.min(request.endSeconds, duration)
            : request.endSeconds;
        if (effectiveEnd <= request.startSeconds) {
          throw new MediaExtractionError({
            code: 'INVALID_URL',
            message: 'End timestamp must be greater than start timestamp.',
            platform: 'generic',
          });
        }

        const isAudioOut =
          request.outputFormat === 'mp3' || request.outputFormat === 'm4a';
        if (!isAudioOut) {
          this.assertHasVideo(sourceProbe, request.tool);
        } else {
          this.assertHasAudio(sourceProbe, request.tool);
        }

        const outName = `${baseTitle}-trimmed.${request.outputFormat}`;
        const outPath = path.join(outputDir, outName);
        const trimDuration = effectiveEnd - request.startSeconds;

        const codecArgs = isAudioOut
          ? request.outputFormat === 'mp3'
            ? ['-vn', '-c:a', 'libmp3lame', '-b:a', '192k']
            : ['-vn', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart']
          : request.outputFormat === 'webm'
            ? [
                '-c:v',
                'libvpx-vp9',
                '-crf',
                '30',
                '-b:v',
                '0',
                '-deadline',
                'realtime',
                '-cpu-used',
                '4',
                ...(sourceProbe.hasAudio
                  ? ['-c:a', 'libopus', '-b:a', '160k']
                  : []),
              ]
            : [
                '-c:v',
                'libx264',
                '-preset',
                'veryfast',
                '-crf',
                '20',
                ...(sourceProbe.hasAudio
                  ? ['-c:a', 'aac', '-b:a', '192k']
                  : []),
                ...(request.outputFormat === 'mp4'
                  ? ['-movflags', '+faststart']
                  : []),
              ];

        return {
          args: [
            ...baseArgs,
            '-ss',
            String(request.startSeconds),
            '-to',
            String(effectiveEnd),
            '-i',
            inputPath,
            ...codecArgs,
            outPath,
          ],
          outputFileName: outName,
          outputPath: outPath,
          mimeType: MIME_BY_EXT[request.outputFormat] ?? 'video/mp4',
          remuxMode: 'transcoded',
          expectedDurationSeconds: trimDuration,
        };
      }

      case 'audio-extractor': {
        this.assertHasAudio(sourceProbe, request.tool);
        return this.buildAudioExtractionPlan({
          baseArgs,
          inputPath,
          outputDir,
          fileName: `${baseTitle}.${request.outputFormat}`,
          outputFormat: request.outputFormat,
          audioBitrateKbps: request.audioBitrateKbps,
          sourceAudioCodec: aCodec,
          durationSeconds: sourceProbe.durationSeconds,
        });
      }

      case 'thumbnail-downloader': {
        this.assertHasVideo(sourceProbe, request.tool);
        const maxTs =
          sourceProbe.durationSeconds !== null &&
          sourceProbe.durationSeconds > 0.2
            ? Math.max(0, sourceProbe.durationSeconds - 0.1)
            : 0;
        const clampedTs = Math.min(request.timestampSeconds, maxTs);
        const ext = request.imageFormat;
        const outName = `${baseTitle}-thumb.${ext}`;
        const outPath = path.join(outputDir, outName);

        return {
          args: [
            ...baseArgs,
            '-ss',
            clampedTs.toFixed(2),
            '-i',
            inputPath,
            '-frames:v',
            '1',
            ...(ext === 'jpg' ? ['-q:v', '2'] : []),
            outPath,
          ],
          outputFileName: outName,
          outputPath: outPath,
          mimeType: MIME_BY_EXT[ext],
          remuxMode: 'frame-extract',
          expectedDurationSeconds: null,
        };
      }

      case 'video-resizer': {
        this.assertHasVideo(sourceProbe, request.tool);
        const outName = `${baseTitle}-${request.targetHeight}p.${request.outputFormat}`;
        const outPath = path.join(outputDir, outName);

        const videoEncoderArgs =
          request.outputFormat === 'webm'
            ? [
                '-c:v',
                'libvpx-vp9',
                '-crf',
                '30',
                '-b:v',
                '0',
                '-deadline',
                'realtime',
                '-cpu-used',
                '4',
                ...(sourceProbe.hasAudio
                  ? ['-c:a', 'libopus', '-b:a', '160k']
                  : ['-an']),
              ]
            : [
                '-c:v',
                'libx264',
                '-preset',
                'veryfast',
                '-crf',
                '21',
                ...(sourceProbe.hasAudio
                  ? ['-c:a', 'aac', '-b:a', '192k']
                  : ['-an']),
                ...(request.outputFormat === 'mp4'
                  ? ['-movflags', '+faststart']
                  : []),
              ];

        return {
          args: [
            ...baseArgs,
            '-i',
            inputPath,
            '-vf',
            `scale=-2:${request.targetHeight}`,
            ...videoEncoderArgs,
            outPath,
          ],
          outputFileName: outName,
          outputPath: outPath,
          mimeType: MIME_BY_EXT[request.outputFormat] ?? 'video/mp4',
          remuxMode: 'transcoded',
          expectedDurationSeconds: sourceProbe.durationSeconds,
        };
      }

      case 'media-format-converter': {
        const fmt = request.targetFormat;
        if (fmt === 'mp3' || fmt === 'm4a' || fmt === 'wav' || fmt === 'ogg') {
          this.assertHasAudio(sourceProbe, request.tool);
          return this.buildAudioExtractionPlan({
            baseArgs,
            inputPath,
            outputDir,
            fileName: `${baseTitle}.${fmt}`,
            outputFormat: fmt,
            audioBitrateKbps: 192,
            sourceAudioCodec: aCodec,
            durationSeconds: sourceProbe.durationSeconds,
          });
        }

        this.assertHasVideo(sourceProbe, request.tool);
        return this.buildContainerConversionPlan({
          baseArgs,
          inputPath,
          outputDir,
          fileName: `${baseTitle}.${fmt}`,
          targetFormat: fmt,
          vCodec,
          aCodec,
          hasAudio: sourceProbe.hasAudio,
          durationSeconds: sourceProbe.durationSeconds,
        });
      }
    }
  }

  private buildAudioExtractionPlan(params: {
    baseArgs: string[];
    inputPath: string;
    outputDir: string;
    fileName: string;
    outputFormat: 'mp3' | 'm4a' | 'wav' | 'ogg';
    audioBitrateKbps: number;
    sourceAudioCodec: string | null;
    durationSeconds: number | null;
  }): FfmpegToolExecutionPlan {
    const outPath = path.join(params.outputDir, params.fileName);
    const bitrate = `${params.audioBitrateKbps}k`;

    let codecArgs: string[];
    let remuxMode: CompletedToolResult['remuxMode'];

    if (params.outputFormat === 'mp3') {
      if (params.sourceAudioCodec === 'mp3') {
        codecArgs = ['-vn', '-c:a', 'copy'];
        remuxMode = 'lossless-copy';
      } else {
        codecArgs = ['-vn', '-c:a', 'libmp3lame', '-b:a', bitrate];
        remuxMode = 'audio-transcode';
      }
    } else if (params.outputFormat === 'm4a') {
      if (params.sourceAudioCodec === 'aac') {
        codecArgs = ['-vn', '-c:a', 'copy', '-movflags', '+faststart'];
        remuxMode = 'lossless-copy';
      } else {
        codecArgs = [
          '-vn',
          '-c:a',
          'aac',
          '-b:a',
          bitrate,
          '-movflags',
          '+faststart',
        ];
        remuxMode = 'audio-transcode';
      }
    } else if (params.outputFormat === 'wav') {
      codecArgs = ['-vn', '-c:a', 'pcm_s16le'];
      remuxMode = 'audio-transcode';
    } else {
      codecArgs = ['-vn', '-c:a', 'libopus', '-b:a', bitrate];
      remuxMode = 'audio-transcode';
    }

    return {
      args: [...params.baseArgs, '-i', params.inputPath, ...codecArgs, outPath],
      outputFileName: params.fileName,
      outputPath: outPath,
      mimeType: MIME_BY_EXT[params.outputFormat] ?? 'audio/mpeg',
      remuxMode,
      expectedDurationSeconds: params.durationSeconds,
    };
  }

  private buildContainerConversionPlan(params: {
    baseArgs: string[];
    inputPath: string;
    outputDir: string;
    fileName: string;
    targetFormat: 'mp4' | 'webm' | 'mkv' | 'mov';
    vCodec: string | null;
    aCodec: string | null;
    hasAudio: boolean;
    durationSeconds: number | null;
  }): FfmpegToolExecutionPlan {
    const outPath = path.join(params.outputDir, params.fileName);

    if (params.targetFormat === 'mkv') {
      return {
        args: [
          ...params.baseArgs,
          '-i',
          params.inputPath,
          '-c',
          'copy',
          outPath,
        ],
        outputFileName: params.fileName,
        outputPath: outPath,
        mimeType: MIME_BY_EXT.mkv,
        remuxMode: 'lossless-copy',
        expectedDurationSeconds: params.durationSeconds,
      };
    }

    if (params.targetFormat === 'mp4' || params.targetFormat === 'mov') {
      const vOk =
        params.vCodec !== null && MP4_MOV_VIDEO_CODECS.has(params.vCodec);
      const aOk =
        !params.hasAudio ||
        (params.aCodec !== null && MP4_MOV_AUDIO_CODECS.has(params.aCodec));

      const faststart =
        params.targetFormat === 'mp4' ? ['-movflags', '+faststart'] : [];

      if (vOk && aOk) {
        return {
          args: [
            ...params.baseArgs,
            '-i',
            params.inputPath,
            '-c',
            'copy',
            ...faststart,
            outPath,
          ],
          outputFileName: params.fileName,
          outputPath: outPath,
          mimeType: MIME_BY_EXT[params.targetFormat],
          remuxMode: 'lossless-copy',
          expectedDurationSeconds: params.durationSeconds,
        };
      }

      if (vOk && params.hasAudio) {
        return {
          args: [
            ...params.baseArgs,
            '-i',
            params.inputPath,
            '-c:v',
            'copy',
            '-c:a',
            'aac',
            '-b:a',
            '192k',
            ...faststart,
            outPath,
          ],
          outputFileName: params.fileName,
          outputPath: outPath,
          mimeType: MIME_BY_EXT[params.targetFormat],
          remuxMode: 'audio-transcode',
          expectedDurationSeconds: params.durationSeconds,
        };
      }

      return {
        args: [
          ...params.baseArgs,
          '-i',
          params.inputPath,
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '20',
          ...(params.hasAudio
            ? aOk
              ? ['-c:a', 'copy']
              : ['-c:a', 'aac', '-b:a', '192k']
            : []),
          ...faststart,
          outPath,
        ],
        outputFileName: params.fileName,
        outputPath: outPath,
        mimeType: MIME_BY_EXT[params.targetFormat],
        remuxMode: 'transcoded',
        expectedDurationSeconds: params.durationSeconds,
      };
    }

    // WebM
    const vOk = params.vCodec !== null && WEBM_VIDEO_CODECS.has(params.vCodec);
    const aOk =
      !params.hasAudio ||
      (params.aCodec !== null && WEBM_AUDIO_CODECS.has(params.aCodec));

    if (vOk && aOk) {
      return {
        args: [
          ...params.baseArgs,
          '-i',
          params.inputPath,
          '-c',
          'copy',
          outPath,
        ],
        outputFileName: params.fileName,
        outputPath: outPath,
        mimeType: MIME_BY_EXT.webm,
        remuxMode: 'lossless-copy',
        expectedDurationSeconds: params.durationSeconds,
      };
    }

    if (vOk && params.hasAudio) {
      return {
        args: [
          ...params.baseArgs,
          '-i',
          params.inputPath,
          '-c:v',
          'copy',
          '-c:a',
          'libopus',
          '-b:a',
          '160k',
          outPath,
        ],
        outputFileName: params.fileName,
        outputPath: outPath,
        mimeType: MIME_BY_EXT.webm,
        remuxMode: 'audio-transcode',
        expectedDurationSeconds: params.durationSeconds,
      };
    }

    return {
      args: [
        ...params.baseArgs,
        '-i',
        params.inputPath,
        '-c:v',
        'libvpx-vp9',
        '-crf',
        '30',
        '-b:v',
        '0',
        '-deadline',
        'realtime',
        '-cpu-used',
        '4',
        ...(params.hasAudio
          ? aOk
            ? ['-c:a', 'copy']
            : ['-c:a', 'libopus', '-b:a', '160k']
          : []),
        outPath,
      ],
      outputFileName: params.fileName,
      outputPath: outPath,
      mimeType: MIME_BY_EXT.webm,
      remuxMode: 'transcoded',
      expectedDurationSeconds: params.durationSeconds,
    };
  }

  private assertHasVideo(probe: ProbedMediaInfo, tool: string): void {
    if (!probe.hasVideo) {
      throw new MediaExtractionError({
        code: 'UNAVAILABLE',
        message: `Tool "${tool}" requires a video stream, but the uploaded file is audio-only.`,
        platform: 'generic',
      });
    }
  }

  private assertHasAudio(probe: ProbedMediaInfo, tool: string): void {
    if (!probe.hasAudio) {
      throw new MediaExtractionError({
        code: 'UNAVAILABLE',
        message: `Tool "${tool}" requires an audio stream, but the uploaded file has no audio track.`,
        platform: 'generic',
      });
    }
  }

  private buildArtifactDescriptor(
    jobDir: string,
    filePath: string,
    fileName: string,
    mimeType: string,
    probed: ProbedMediaInfo,
  ): DownloadedMediaResult {
    return {
      jobDir,
      filePath,
      fileName,
      mimeType,
      remuxMode: 'lossless-copy',
      metadata: {
        id: path.parse(fileName).name,
        sourceUrl: 'upload://local',
        webpageUrl: null,
        platform: 'generic',
        extractor: 'ffmpeg-media-tools',
        title: path.parse(fileName).name,
        uploader: null,
        channel: null,
        durationSeconds: probed.durationSeconds,
        thumbnail: null,
        hasVideo: probed.hasVideo,
        hasAudio: probed.hasAudio,
        availableVideoFormats: probed.hasVideo ? ['mp4', 'webm', 'mkv'] : [],
        availableAudioFormats: probed.hasAudio ? ['mp3', 'm4a'] : [],
        supportsOriginalQuality: probed.hasVideo,
        resolutions: [],
        formats: [],
        extractedAt: new Date().toISOString(),
      },
      probed,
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
    return result || 'media-upload.mp4';
  }
}
