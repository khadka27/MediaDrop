import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { createReadStream } from 'node:fs';
import { z } from 'zod';
import { ZodValidationPipe } from '../media-extraction/pipes/zod-validation.pipe.js';
import { DownloadArtifactService } from '../media-extraction/services/download-artifact.service.js';
import {
  DownloadsService,
  type DownloadJobSummary,
} from './downloads.service.js';

const createDownloadSchema = z
  .object({
    url: z.string().trim().min(1, 'url is required').max(2048),
    mode: z.enum(['video', 'audio']),
    format: z.enum(['mp4', 'webm', 'mkv', 'mp3', 'm4a']),
    quality: z
      .union([z.literal('original'), z.number().int().min(144).max(4320)])
      .optional(),
    formatId: z.string().trim().min(1).max(64).optional(),
  })
  .superRefine((data, ctx) => {
    const isAudioFormat = data.format === 'mp3' || data.format === 'm4a';
    if (data.mode === 'audio' && !isAudioFormat) {
      ctx.addIssue({
        code: 'custom',
        path: ['format'],
        message: 'Audio mode only supports mp3 or m4a formats',
      });
    }
    if (data.mode === 'video' && isAudioFormat) {
      ctx.addIssue({
        code: 'custom',
        path: ['format'],
        message: 'Video mode only supports mp4, webm, or mkv formats',
      });
    }
  });

type CreateDownloadDto = z.infer<typeof createDownloadSchema>;

@Controller('api/downloads')
export class DownloadsController {
  constructor(
    private readonly downloadsService: DownloadsService,
    private readonly downloadArtifactService: DownloadArtifactService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  async create(
    @Body(new ZodValidationPipe(createDownloadSchema)) body: CreateDownloadDto,
  ): Promise<DownloadJobSummary> {
    return this.downloadsService.enqueue(body);
  }

  @Get('file/:token')
  async downloadFile(
    @Param('token') token: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const artifact = await this.downloadArtifactService.resolveArtifact(token);
    const asciiFallback = artifact.fileName
      .replace(/[^\x20-\x7e]/g, '_')
      .replace(/["\\]/g, '_');
    const encodedName = encodeURIComponent(artifact.fileName);

    res.set({
      'Content-Type': artifact.mimeType,
      'Content-Length': String(artifact.fileSizeBytes),
      'Content-Disposition': `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedName}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });

    const stream = createReadStream(artifact.filePath);
    return new StreamableFile(stream);
  }

  @Get(':jobId')
  async getStatus(@Param('jobId') jobId: string): Promise<DownloadJobSummary> {
    return this.downloadsService.getStatus(jobId);
  }

  @Post(':jobId/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(
    @Param('jobId') jobId: string,
  ): Promise<{ jobId: string; cancelled: boolean }> {
    return this.downloadsService.cancel(jobId);
  }
}
