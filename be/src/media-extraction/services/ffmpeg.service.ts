import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getOptionalConfig, type EnvConfig } from '../../config/env.schema.js';
import { ProcessRunnerService } from '../process/process-runner.service.js';
import type {
  AudioOutputFormat,
  ExtractionOptions,
  SupportedPlatform,
  VideoOutputFormat,
} from '../types/media-extraction.types.js';

export type RemuxMode = 'lossless-copy' | 'audio-transcode' | 'transcoded';

const MP4_VIDEO_CODECS = new Set(['h264', 'hevc', 'h265', 'av1', 'mpeg4']);
const MP4_AUDIO_CODECS = new Set(['aac', 'mp3', 'ac3', 'eac3', 'alac']);
const WEBM_VIDEO_CODECS = new Set(['vp8', 'vp9', 'av1']);
const WEBM_AUDIO_CODECS = new Set(['opus', 'vorbis']);

@Injectable()
export class FfmpegService {
  private readonly ffmpegBin: string;
  private readonly defaultTimeoutMs: number;
  private readonly threads: number;

  constructor(
    private readonly processRunner: ProcessRunnerService,
    configService: ConfigService<EnvConfig, true>,
  ) {
    this.ffmpegBin = configService.getOrThrow<string>('FFMPEG_BIN');
    this.defaultTimeoutMs = configService.getOrThrow<number>(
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

  async packageVideo(params: {
    inputPath: string;
    audioInputPath?: string;
    outputPath: string;
    outputFormat: VideoOutputFormat;
    videoCodec: string | null;
    audioCodec: string | null;
    hasAudio: boolean;
    timeoutMs?: number;
    signal?: AbortSignal;
    platform?: SupportedPlatform;
  }): Promise<{ outputPath: string; remuxMode: RemuxMode }> {
    const inputArgs = params.audioInputPath
      ? [
          '-i',
          params.inputPath,
          '-i',
          params.audioInputPath,
          '-map',
          '0:v:0',
          '-map',
          '1:a:0',
        ]
      : ['-i', params.inputPath, '-map', '0:v:0', '-map', '0:a?'];

    const { codecArgs, remuxMode, containerArgs } = this.selectVideoPackArgs(
      params.outputFormat,
      params.videoCodec,
      params.audioCodec,
      params.hasAudio,
    );

    await this.processRunner.run(
      this.ffmpegBin,
      [
        '-y',
        '-v',
        'error',
        '-protocol_whitelist',
        'file,pipe',
        '-threads',
        String(this.threads),
        ...inputArgs,
        ...codecArgs,
        ...containerArgs,
        '-max_muxing_queue_size',
        '1024',
        params.outputPath,
      ],
      {
        timeoutMs: params.timeoutMs ?? this.defaultTimeoutMs,
        signal: params.signal,
        platform: params.platform ?? 'generic',
        errorCodeOnFailure: 'FFMPEG_FAILED',
      },
    );

    return { outputPath: params.outputPath, remuxMode };
  }

  async packageAudio(params: {
    inputPath: string;
    outputPath: string;
    outputFormat: AudioOutputFormat;
    sourceAudioCodec: string | null;
    audioBitrateKbps?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
    platform?: SupportedPlatform;
  }): Promise<{ outputPath: string; remuxMode: RemuxMode }> {
    const codec = params.sourceAudioCodec?.toLowerCase() ?? null;
    const bitrate = `${params.audioBitrateKbps ?? 192}k`;

    let codecArgs: string[];
    let containerArgs: string[] = [];
    let remuxMode: RemuxMode;

    if (params.outputFormat === 'mp3' && codec === 'mp3') {
      codecArgs = ['-c:a', 'copy'];
      remuxMode = 'lossless-copy';
    } else if (params.outputFormat === 'm4a' && codec === 'aac') {
      codecArgs = ['-c:a', 'copy'];
      containerArgs = ['-movflags', '+faststart'];
      remuxMode = 'lossless-copy';
    } else if (params.outputFormat === 'mp3') {
      codecArgs = ['-c:a', 'libmp3lame', '-b:a', bitrate];
      remuxMode = 'audio-transcode';
    } else {
      codecArgs = ['-c:a', 'aac', '-b:a', bitrate];
      containerArgs = ['-movflags', '+faststart'];
      remuxMode = 'audio-transcode';
    }

    await this.processRunner.run(
      this.ffmpegBin,
      [
        '-y',
        '-v',
        'error',
        '-protocol_whitelist',
        'file,pipe',
        '-threads',
        String(this.threads),
        '-i',
        params.inputPath,
        '-vn',
        ...codecArgs,
        ...containerArgs,
        '-max_muxing_queue_size',
        '1024',
        params.outputPath,
      ],
      {
        timeoutMs: params.timeoutMs ?? this.defaultTimeoutMs,
        signal: params.signal,
        platform: params.platform ?? 'generic',
        errorCodeOnFailure: 'FFMPEG_FAILED',
      },
    );

    return { outputPath: params.outputPath, remuxMode };
  }

  async extractAudio(
    inputPath: string,
    outputPath: string,
    format: AudioOutputFormat,
    options?: ExtractionOptions & {
      audioBitrateKbps?: number;
      platform?: SupportedPlatform;
    },
  ): Promise<string> {
    const result = await this.packageAudio({
      inputPath,
      outputPath,
      outputFormat: format,
      sourceAudioCodec: null,
      audioBitrateKbps: options?.audioBitrateKbps,
      timeoutMs: options?.timeoutMs,
      signal: options?.signal,
      platform: options?.platform,
    });
    return result.outputPath;
  }

  async remuxFaststart(
    inputPath: string,
    outputPath: string,
    options?: ExtractionOptions & { platform?: SupportedPlatform },
  ): Promise<string> {
    await this.processRunner.run(
      this.ffmpegBin,
      [
        '-y',
        '-v',
        'error',
        '-protocol_whitelist',
        'file,pipe',
        '-threads',
        String(this.threads),
        '-i',
        inputPath,
        '-c',
        'copy',
        '-movflags',
        '+faststart',
        outputPath,
      ],
      {
        timeoutMs: options?.timeoutMs ?? this.defaultTimeoutMs,
        signal: options?.signal,
        platform: options?.platform ?? 'generic',
        errorCodeOnFailure: 'FFMPEG_FAILED',
      },
    );

    return outputPath;
  }

  private selectVideoPackArgs(
    outputFormat: VideoOutputFormat,
    videoCodec: string | null,
    audioCodec: string | null,
    hasAudio: boolean,
  ): {
    codecArgs: string[];
    containerArgs: string[];
    remuxMode: RemuxMode;
  } {
    const vCodec = videoCodec?.toLowerCase() ?? null;
    const aCodec = audioCodec?.toLowerCase() ?? null;

    if (outputFormat === 'mkv') {
      return {
        codecArgs: ['-c', 'copy'],
        containerArgs: [],
        remuxMode: 'lossless-copy',
      };
    }

    if (outputFormat === 'mp4') {
      const videoCompatible = vCodec !== null && MP4_VIDEO_CODECS.has(vCodec);
      const audioCompatible =
        !hasAudio || (aCodec !== null && MP4_AUDIO_CODECS.has(aCodec));

      if (videoCompatible && audioCompatible) {
        return {
          codecArgs: ['-c', 'copy'],
          containerArgs: ['-movflags', '+faststart'],
          remuxMode: 'lossless-copy',
        };
      }

      if (videoCompatible && hasAudio) {
        return {
          codecArgs: ['-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k'],
          containerArgs: ['-movflags', '+faststart'],
          remuxMode: 'audio-transcode',
        };
      }

      return {
        codecArgs: [
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '20',
          ...(hasAudio
            ? audioCompatible
              ? ['-c:a', 'copy']
              : ['-c:a', 'aac', '-b:a', '192k']
            : []),
        ],
        containerArgs: ['-movflags', '+faststart'],
        remuxMode: 'transcoded',
      };
    }

    // WebM container
    const videoCompatible = vCodec !== null && WEBM_VIDEO_CODECS.has(vCodec);
    const audioCompatible =
      !hasAudio || (aCodec !== null && WEBM_AUDIO_CODECS.has(aCodec));

    if (videoCompatible && audioCompatible) {
      return {
        codecArgs: ['-c', 'copy'],
        containerArgs: [],
        remuxMode: 'lossless-copy',
      };
    }

    if (videoCompatible && hasAudio) {
      return {
        codecArgs: ['-c:v', 'copy', '-c:a', 'libopus', '-b:a', '160k'],
        containerArgs: [],
        remuxMode: 'audio-transcode',
      };
    }

    return {
      codecArgs: [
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
        ...(hasAudio
          ? audioCompatible
            ? ['-c:a', 'copy']
            : ['-c:a', 'libopus', '-b:a', '160k']
          : []),
      ],
      containerArgs: [],
      remuxMode: 'transcoded',
    };
  }
}
