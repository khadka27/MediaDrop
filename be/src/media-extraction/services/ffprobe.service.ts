import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { EnvConfig } from '../../config/env.schema.js';
import { MediaExtractionError } from '../errors/media-extraction.error.js';
import { ProcessRunnerService } from '../process/process-runner.service.js';
import type {
  ExtractionOptions,
  ProbedAudioStream,
  ProbedMediaInfo,
  ProbedVideoStream,
  SupportedPlatform,
} from '../types/media-extraction.types.js';

const ffprobeStreamSchema = z
  .object({
    index: z.number().int().nonnegative(),
    codec_type: z.string().optional(),
    codec_name: z.string().optional(),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    r_frame_rate: z.string().optional(),
    avg_frame_rate: z.string().optional(),
    bit_rate: z.coerce.number().finite().positive().optional(),
    sample_rate: z.coerce.number().finite().positive().optional(),
    channels: z.number().int().positive().optional(),
  })
  .passthrough();

const ffprobeOutputSchema = z.object({
  format: z
    .object({
      format_name: z.string().optional(),
      duration: z.coerce.number().finite().nonnegative().optional(),
      size: z.coerce.number().int().nonnegative().optional(),
      bit_rate: z.coerce.number().finite().positive().optional(),
    })
    .passthrough()
    .optional(),
  streams: z.array(ffprobeStreamSchema).default([]),
});

@Injectable()
export class FfprobeService {
  private readonly ffprobeBin: string;
  private readonly defaultTimeoutMs: number;

  constructor(
    private readonly processRunner: ProcessRunnerService,
    configService: ConfigService<EnvConfig, true>,
  ) {
    this.ffprobeBin = configService.getOrThrow<string>('FFPROBE_BIN');
    this.defaultTimeoutMs = configService.getOrThrow<number>(
      'EXTRACTION_TIMEOUT_MS',
    );
  }

  async probe(
    filePath: string,
    options?: ExtractionOptions & { platform?: SupportedPlatform },
  ): Promise<ProbedMediaInfo> {
    const platform = options?.platform ?? 'generic';
    if (!filePath || filePath.includes('\0')) {
      throw new MediaExtractionError({
        code: 'FFPROBE_FAILED',
        message: 'Invalid file path supplied for probing',
        platform,
        retryable: false,
      });
    }

    const resolvedPath = path.resolve(filePath);
    const fileStats = await stat(resolvedPath).catch(() => null);
    if (!fileStats || !fileStats.isFile()) {
      throw new MediaExtractionError({
        code: 'FFPROBE_FAILED',
        message: `Media file not found for probing: ${resolvedPath}`,
        platform,
        retryable: false,
      });
    }

    const result = await this.processRunner.run(
      this.ffprobeBin,
      [
        '-v',
        'quiet',
        '-protocol_whitelist',
        'file,pipe',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        resolvedPath,
      ],
      {
        timeoutMs: options?.timeoutMs ?? this.defaultTimeoutMs,
        signal: options?.signal,
        platform,
        errorCodeOnFailure: 'FFPROBE_FAILED',
      },
    );

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(result.stdout);
    } catch {
      throw new MediaExtractionError({
        code: 'FFPROBE_FAILED',
        message: 'ffprobe returned invalid JSON output',
        platform,
        retryable: false,
      });
    }

    const parsed = ffprobeOutputSchema.safeParse(parsedJson);
    if (!parsed.success) {
      throw new MediaExtractionError({
        code: 'FFPROBE_FAILED',
        message: 'ffprobe output did not match expected schema',
        platform,
        retryable: false,
      });
    }

    const videoStreams: ProbedVideoStream[] = [];
    const audioStreams: ProbedAudioStream[] = [];

    for (const stream of parsed.data.streams) {
      if (
        stream.codec_type === 'video' &&
        stream.width !== undefined &&
        stream.height !== undefined
      ) {
        videoStreams.push({
          index: stream.index,
          codec: stream.codec_name ?? 'unknown',
          width: stream.width,
          height: stream.height,
          fps:
            this.parseFrameRate(stream.avg_frame_rate) ??
            this.parseFrameRate(stream.r_frame_rate),
          bitRate: stream.bit_rate ?? null,
        });
      } else if (stream.codec_type === 'audio') {
        audioStreams.push({
          index: stream.index,
          codec: stream.codec_name ?? 'unknown',
          sampleRate: stream.sample_rate ?? null,
          channels: stream.channels ?? null,
          bitRate: stream.bit_rate ?? null,
        });
      }
    }

    return {
      filePath: resolvedPath,
      formatName: parsed.data.format?.format_name ?? 'unknown',
      durationSeconds: parsed.data.format?.duration ?? null,
      fileSizeBytes: parsed.data.format?.size ?? fileStats.size,
      bitRate: parsed.data.format?.bit_rate ?? null,
      hasVideo: videoStreams.length > 0,
      hasAudio: audioStreams.length > 0,
      videoStreams,
      audioStreams,
    };
  }

  private parseFrameRate(raw?: string): number | null {
    if (!raw || raw === '0/0') {
      return null;
    }
    const parts = raw.split('/');
    if (parts.length === 2) {
      const num = Number(parts[0]);
      const den = Number(parts[1]);
      if (Number.isFinite(num) && Number.isFinite(den) && den > 0 && num > 0) {
        return Math.round((num / den) * 100) / 100;
      }
      return null;
    }
    const value = Number(raw);
    return Number.isFinite(value) && value > 0
      ? Math.round(value * 100) / 100
      : null;
  }
}
