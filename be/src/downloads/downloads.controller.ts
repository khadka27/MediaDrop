import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  type MessageEvent,
  Param,
  Post,
  Query,
  Req,
  Res,
  Sse,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { createReadStream } from 'node:fs';
import type { Observable } from 'rxjs';
import { z } from 'zod';
import { parseHttpRangeHeader } from '../media-extraction/http/http-range.util.js';
import { ZodValidationPipe } from '../media-extraction/pipes/zod-validation.pipe.js';
import { DownloadArtifactService } from '../media-extraction/services/download-artifact.service.js';
import { RateLimit } from '../security/rate-limit.guard.js';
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
  @RateLimit(20, 60, 'downloads')
  async create(
    @Body(new ZodValidationPipe(createDownloadSchema)) body: CreateDownloadDto,
    @Req() req: Request,
  ): Promise<DownloadJobSummary> {
    const clientIp = (req.ip || req.socket?.remoteAddress || 'unknown').replace(
      /^::ffff:/,
      '',
    );
    return this.downloadsService.enqueue({ ...body, clientIp });
  }

  @Get('file/:token')
  async downloadFile(
    @Param('token') token: string,
    @Query('disposition') disposition: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const artifact = await this.downloadArtifactService.resolveArtifact(token);
    const totalSize = artifact.fileSizeBytes;
    const rangeHeader =
      typeof req.headers.range === 'string' ? req.headers.range : undefined;
    const parsedRange = parseHttpRangeHeader(rangeHeader, totalSize);

    const asciiFallback = artifact.fileName
      .replace(/[^\x20-\x7e]/g, '_')
      .replace(/["\\]/g, '_');
    const encodedName = encodeURIComponent(artifact.fileName);
    const dispType = disposition === 'inline' ? 'inline' : 'attachment';

    res.setHeader('Content-Type', artifact.mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader(
      'Content-Disposition',
      `${dispType}; filename="${asciiFallback}"; filename*=UTF-8''${encodedName}`,
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');

    if (parsedRange.kind === 'unsatisfiable') {
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      res.status(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE).end();
      return;
    }

    const streamOptions =
      parsedRange.kind === 'single'
        ? {
            start: parsedRange.start,
            end: parsedRange.end,
            highWaterMark: 256 * 1024,
          }
        : { highWaterMark: 256 * 1024 };

    if (parsedRange.kind === 'single') {
      res.status(HttpStatus.PARTIAL_CONTENT);
      res.setHeader(
        'Content-Range',
        `bytes ${parsedRange.start}-${parsedRange.end}/${totalSize}`,
      );
      res.setHeader('Content-Length', String(parsedRange.length));
    } else {
      res.status(HttpStatus.OK);
      res.setHeader('Content-Length', String(totalSize));
    }

    const stream = createReadStream(artifact.filePath, streamOptions);
    await new Promise<void>((resolve) => {
      const cleanup = (): void => {
        if (!stream.destroyed) {
          stream.destroy();
        }
        resolve();
      };
      stream.once('error', () => {
        if (!res.headersSent) {
          res.status(HttpStatus.INTERNAL_SERVER_ERROR).end();
        } else if (!res.writableEnded) {
          res.destroy();
        }
        cleanup();
      });
      res.once('finish', resolve);
      res.once('close', cleanup);
      stream.pipe(res);
    });
  }

  @Sse(':jobId/events')
  streamEvents(@Param('jobId') jobId: string): Observable<MessageEvent> {
    return this.downloadsService.streamJobEvents(jobId);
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
