import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { MediaExtractionService } from './media-extraction.service.js';
import { ZodValidationPipe } from './pipes/zod-validation.pipe.js';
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
  ) {}

  @Get('platforms')
  listPlatforms(): { platforms: PlatformCapabilitySummary[] } {
    return {
      platforms: this.mediaExtractionService.listPlatforms(),
    };
  }

  @Post('extract')
  @HttpCode(200)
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
}
