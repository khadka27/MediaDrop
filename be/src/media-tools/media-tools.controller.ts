import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  type MessageEvent,
  Param,
  Post,
  Req,
  Sse,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { diskStorage } from 'multer';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { Observable } from 'rxjs';
import { ZodValidationPipe } from '../media-extraction/pipes/zod-validation.pipe.js';
import { RateLimit } from '../security/rate-limit.guard.js';
import { ResourceQuotaService } from '../security/resource-quota.service.js';
import {
  MediaToolsQueueService,
  type MediaToolJobSummary,
} from './media-tools-queue.service.js';
import { MediaToolsService } from './media-tools.service.js';
import {
  mediaToolJobRequestSchema,
  type MediaToolDefinition,
  type MediaToolJobRequest,
  type UploadedToolMedia,
} from './media-tools.types.js';

const ALLOWED_TOOL_EXTENSIONS = new Set([
  '.mp4',
  '.mov',
  '.mkv',
  '.webm',
  '.avi',
  '.flv',
  '.m4v',
  '.mp3',
  '.m4a',
  '.wav',
  '.ogg',
  '.flac',
  '.aac',
]);

@Controller('api/media-tools')
export class MediaToolsController {
  constructor(
    private readonly mediaToolsService: MediaToolsService,
    private readonly queueService: MediaToolsQueueService,
    private readonly resourceQuotaService: ResourceQuotaService,
  ) {}

  @Get()
  listTools(): { tools: MediaToolDefinition[] } {
    return {
      tools: this.mediaToolsService.listTools(),
    };
  }

  @Post('upload')
  @HttpCode(HttpStatus.OK)
  @RateLimit(20, 60, 'media-tools-upload')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (_req, _file, cb) => {
          const uploadDir = path.join(
            process.env.MEDIA_TEMP_DIR || '/tmp/mediadrop-downloads',
            'tool-uploads',
          );
          mkdirSync(uploadDir, { recursive: true });
          cb(null, uploadDir);
        },
        filename: (_req, file, cb) => {
          const ext = path.extname(file.originalname).toLowerCase();
          cb(null, `${randomUUID()}${ext}`);
        },
      }),
      limits: {
        fileSize: Number(process.env.OWNER_EXPORT_MAX_BYTES || 524288000),
        files: 1,
      },
      fileFilter: (_req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        if (!ALLOWED_TOOL_EXTENSIONS.has(ext)) {
          cb(
            new BadRequestException({
              error: {
                code: 'INVALID_MEDIA_FILE',
                message: `Unsupported file extension "${ext || 'none'}". Upload a valid video or audio file.`,
              },
            }),
            false,
          );
          return;
        }
        cb(null, true);
      },
    }),
  )
  async uploadMedia(
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<UploadedToolMedia> {
    if (!file) {
      throw new BadRequestException({
        error: {
          code: 'MISSING_MEDIA_FILE',
          message: 'Media file is required',
        },
      });
    }

    try {
      await this.resourceQuotaService.assertTempStorageAvailable(file.size);
    } catch (error) {
      await rm(file.path, { force: true }).catch(() => undefined);
      throw error;
    }

    return this.mediaToolsService.registerUploadedMedia(
      file.path,
      file.originalname,
    );
  }

  @Post('jobs')
  @HttpCode(HttpStatus.ACCEPTED)
  @RateLimit(20, 60, 'media-tools-jobs')
  async enqueueJob(
    @Body(new ZodValidationPipe(mediaToolJobRequestSchema))
    body: MediaToolJobRequest,
    @Req() req: Request,
  ): Promise<MediaToolJobSummary> {
    const clientIp = (req.ip || req.socket?.remoteAddress || 'unknown').replace(
      /^::ffff:/,
      '',
    );
    return this.queueService.enqueue(body, clientIp);
  }

  @Get('jobs/:jobId')
  async getJob(@Param('jobId') jobId: string): Promise<MediaToolJobSummary> {
    return this.queueService.getStatus(jobId);
  }

  @Sse('jobs/:jobId/events')
  streamEvents(@Param('jobId') jobId: string): Observable<MessageEvent> {
    return this.queueService.streamJobEvents(jobId);
  }

  @Post('jobs/:jobId/cancel')
  @HttpCode(HttpStatus.OK)
  async cancelJob(
    @Param('jobId') jobId: string,
  ): Promise<{ jobId: string; cancelled: boolean }> {
    return this.queueService.cancel(jobId);
  }
}
