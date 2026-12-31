import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import { z } from 'zod';
import { RateLimit } from '../security/rate-limit.guard.js';
import { MediaExtractionService } from './media-extraction.service.js';
import { ZodValidationPipe } from './pipes/zod-validation.pipe.js';
import { MediaPreviewService } from './services/media-preview.service.js';
import type {
  ExtractedMediaMetadata,
  PlatformCapabilitySummary,
} from './types/media-extraction.types.js';

const extractRequestSchema = z.object({
  url: z.string().trim().min(1, 'url is required').max(2048),
  timeoutMs: z.number().int().min(1000).max(120000).optional(),
});

type ExtractRequestDto = z.infer<typeof extractRequestSchema>;

@Controller('api/media')
export class MediaExtractionController {
  constructor(
    private readonly mediaExtractionService: MediaExtractionService,
    private readonly mediaPreviewService: MediaPreviewService,
  ) {}

  @Get('platforms')
  listPlatforms(): { platforms: PlatformCapabilitySummary[] } {
    return {
      platforms: this.mediaExtractionService.listPlatforms(),
    };
  }

  @Post('extract')
  @HttpCode(200)
  @RateLimit(30, 60, 'extract')
  async extract(
    @Body(new ZodValidationPipe(extractRequestSchema)) body: ExtractRequestDto,
    @Req() req: Request,
  ): Promise<ExtractedMediaMetadata> {
    const controller = new AbortController();
    const onClose = (): void => {
      if (!req.res?.writableEnded) {
        controller.abort();
      }
    };

    req.on('close', onClose);
    try {
      return await this.mediaExtractionService.extractMetadata(body.url, {
        timeoutMs: body.timeoutMs,
        signal: controller.signal,
      });
    } finally {
      req.off('close', onClose);
    }
  }

  @Get('thumbnail/:token')
  async getThumbnail(
    @Param('token') token: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const controller = new AbortController();
    const onClose = (): void => {
      if (!res.writableEnded) {
        controller.abort();
      }
    };
    req.on('close', onClose);

    try {
      const { buffer, contentType } =
        await this.mediaPreviewService.fetchThumbnail(token, controller.signal);

      res.set({
        'Content-Type': contentType,
        'Content-Length': String(buffer.byteLength),
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      });
      res.status(200).send(buffer);
    } finally {
      req.off('close', onClose);
    }
  }

  @Get('preview/stream/:token')
  async streamPreview(
    @Param('token') token: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const controller = new AbortController();
    const onClose = (): void => {
      if (!res.writableEnded) {
        controller.abort();
      }
    };
    req.on('close', onClose);

    try {
      const rangeHeader =
        typeof req.headers.range === 'string' ? req.headers.range : undefined;
      const { entry, response } =
        await this.mediaPreviewService.openPreviewStream(
          token,
          rangeHeader,
          controller.signal,
        );

      const contentType =
        response.headers.get('content-type') || entry.mimeType;
      const contentLength = response.headers.get('content-length');
      const contentRange = response.headers.get('content-range');
      const acceptRanges = response.headers.get('accept-ranges') || 'bytes';

      res.status(response.status);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', acceptRanges);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (contentLength) {
        res.setHeader('Content-Length', contentLength);
      }
      if (contentRange) {
        res.setHeader('Content-Range', contentRange);
      }

      if (!response.body) {
        req.off('close', onClose);
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(
        response.body as unknown as NodeWebReadableStream,
      );
      await new Promise<void>((resolve) => {
        const cleanup = (): void => {
          req.off('close', onClose);
          resolve();
        };

        nodeStream.once('error', () => {
          if (!res.writableEnded) {
            res.destroy();
          }
          cleanup();
        });
        res.once('finish', cleanup);
        res.once('close', cleanup);
        nodeStream.pipe(res);
      });
    } catch (error) {
      req.off('close', onClose);
      throw error;
    }
  }
}
