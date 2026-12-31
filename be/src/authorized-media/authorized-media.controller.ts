import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { diskStorage } from 'multer';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { EnvConfig } from '../config/env.schema.js';
import { ZodValidationPipe } from '../media-extraction/pipes/zod-validation.pipe.js';
import type { ExtractedMediaMetadata } from '../media-extraction/types/media-extraction.types.js';
import {
  clearOAuthStateCookie,
  setOAuthStateCookie,
  verifyOAuthStateCookie,
} from '../security/cookie-security.util.js';
import { RateLimit } from '../security/rate-limit.guard.js';
import { ResourceQuotaService } from '../security/resource-quota.service.js';
import {
  AuthorizedMediaService,
  type AuthorizedDownloadPackage,
} from './authorized-media.service.js';
import {
  OAuthAccountsService,
  type PublicConnectedAccount,
} from './oauth/oauth-accounts.service.js';
import type {
  OAuthPlatform,
  OAuthProviderCapability,
} from './providers/oauth-provider.interface.js';

const oauthPlatformSchema = z.enum(['vimeo', 'youtube']);

const authorizedExtractSchema = z
  .object({
    url: z.string().trim().min(1).max(2048),
    accountId: z.string().trim().min(1).optional(),
  })
  .strict();

const authorizedDownloadSchema = z
  .object({
    url: z.string().trim().min(1).max(2048),
    accountId: z.string().trim().min(1).optional(),
    mode: z.enum(['video', 'audio']),
    format: z.enum(['mp4', 'webm', 'mkv', 'mp3', 'm4a']),
    quality: z
      .union([z.literal('original'), z.number().int().min(144).max(4320)])
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const isAudio = data.format === 'mp3' || data.format === 'm4a';
    if (data.mode === 'audio' && !isAudio) {
      ctx.addIssue({
        code: 'custom',
        path: ['format'],
        message: 'Audio mode only supports mp3 or m4a',
      });
    }
    if (data.mode === 'video' && isAudio) {
      ctx.addIssue({
        code: 'custom',
        path: ['format'],
        message: 'Video mode only supports mp4, webm, or mkv',
      });
    }
  });

const exportUploadBodySchema = z
  .object({
    mode: z.enum(['video', 'audio']),
    format: z.enum(['mp4', 'webm', 'mkv', 'mp3', 'm4a']),
  })
  .superRefine((data, ctx) => {
    const isAudio = data.format === 'mp3' || data.format === 'm4a';
    if (data.mode === 'audio' && !isAudio) {
      ctx.addIssue({
        code: 'custom',
        path: ['format'],
        message: 'Audio mode only supports mp3 or m4a',
      });
    }
    if (data.mode === 'video' && isAudio) {
      ctx.addIssue({
        code: 'custom',
        path: ['format'],
        message: 'Video mode only supports mp4, webm, or mkv',
      });
    }
  });

const ALLOWED_EXPORT_EXTENSIONS = new Set([
  '.mp4',
  '.mov',
  '.mkv',
  '.webm',
  '.mp3',
  '.m4a',
  '.wav',
  '.ogg',
]);

@Controller('api')
export class AuthorizedMediaController {
  private readonly frontendUrl: string;
  private readonly cookieSecret: Buffer;
  private readonly isProduction: boolean;

  constructor(
    private readonly oauthAccounts: OAuthAccountsService,
    private readonly authorizedMedia: AuthorizedMediaService,
    private readonly resourceQuotaService: ResourceQuotaService,
    configService: ConfigService<EnvConfig, true>,
  ) {
    this.frontendUrl = configService
      .getOrThrow<string>('FRONTEND_URL')
      .replace(/\/+$/, '');
    this.isProduction = configService.get<string>('NODE_ENV') === 'production';
    const rawCookieSecret =
      configService.get<string>('COOKIE_SECRET') ||
      configService.get<string>('DOWNLOAD_TOKEN_SECRET') ||
      '';
    this.cookieSecret = rawCookieSecret
      ? createHash('sha256').update(rawCookieSecret, 'utf8').digest()
      : randomBytes(32);
  }

  @Get('oauth/providers')
  listProviders(): { providers: OAuthProviderCapability[] } {
    return {
      providers: this.oauthAccounts.listProviders(),
    };
  }

  @Get('oauth/accounts')
  async listAccounts(): Promise<{ accounts: PublicConnectedAccount[] }> {
    return {
      accounts: await this.oauthAccounts.listAccounts(),
    };
  }

  @Post('oauth/:platform/authorize')
  @HttpCode(HttpStatus.OK)
  @RateLimit(15, 60, 'oauth-authorize')
  async startAuthorization(
    @Param('platform', new ZodValidationPipe(oauthPlatformSchema))
    platform: OAuthPlatform,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{
    platform: OAuthPlatform;
    authorizationUrl: string;
    state: string;
  }> {
    const auth = await this.oauthAccounts.startAuthorization(platform);
    setOAuthStateCookie(
      res,
      req,
      { state: auth.state, platform: auth.platform },
      this.cookieSecret,
      this.isProduction,
    );
    return auth;
  }

  @Get('oauth/:platform/callback')
  @RateLimit(20, 60, 'oauth-callback')
  async handleCallback(
    @Param('platform', new ZodValidationPipe(oauthPlatformSchema))
    platform: OAuthPlatform,
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') oauthError: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    if (oauthError) {
      clearOAuthStateCookie(res, req, this.isProduction);
      res.redirect(
        `${this.frontendUrl}?oauthError=${encodeURIComponent(oauthError)}`,
      );
      return;
    }

    if (!code || !state) {
      throw new BadRequestException({
        error: {
          code: 'OAUTH_CALLBACK_INVALID',
          message: 'Missing OAuth code or state parameter',
        },
      });
    }

    const cookieCheck = verifyOAuthStateCookie(
      req,
      this.cookieSecret,
      state,
      platform,
    );
    clearOAuthStateCookie(res, req, this.isProduction);

    if (cookieCheck.present && !cookieCheck.valid) {
      throw new BadRequestException({
        error: {
          code: 'OAUTH_STATE_COOKIE_INVALID',
          message: 'OAuth state cookie failed CSRF verification',
        },
      });
    }

    const account = await this.oauthAccounts.handleCallback(
      platform,
      code,
      state,
    );
    res.redirect(
      `${this.frontendUrl}?oauthConnected=${encodeURIComponent(account.platform)}`,
    );
  }

  @Post('oauth/accounts/:accountId/revoke')
  @HttpCode(HttpStatus.OK)
  async revokeAccount(
    @Param('accountId') accountId: string,
  ): Promise<{ account: PublicConnectedAccount }> {
    return {
      account: await this.oauthAccounts.revokeAccount(accountId),
    };
  }

  @Delete('oauth/accounts/:accountId')
  async disconnectAccount(
    @Param('accountId') accountId: string,
  ): Promise<{ id: string; disconnected: boolean }> {
    return this.oauthAccounts.disconnectAccount(accountId);
  }

  @Post('authorized/extract')
  @HttpCode(HttpStatus.OK)
  @RateLimit(20, 60, 'authorized-extract')
  async extractAuthorized(
    @Body(new ZodValidationPipe(authorizedExtractSchema))
    body: z.infer<typeof authorizedExtractSchema>,
  ): Promise<ExtractedMediaMetadata> {
    return this.authorizedMedia.extractAuthorized(body.url, body.accountId);
  }

  @Post('authorized/download')
  @HttpCode(HttpStatus.OK)
  @RateLimit(15, 60, 'authorized-download')
  async downloadAuthorized(
    @Body(new ZodValidationPipe(authorizedDownloadSchema))
    body: z.infer<typeof authorizedDownloadSchema>,
  ): Promise<AuthorizedDownloadPackage> {
    return this.authorizedMedia.downloadAuthorized({
      url: body.url,
      accountId: body.accountId,
      mode: body.mode,
      format: body.format,
      quality: body.quality,
    });
  }

  @Post('authorized/exports/upload')
  @HttpCode(HttpStatus.OK)
  @RateLimit(15, 60, 'owner-export-upload')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (_req, _file, cb) => {
          const uploadDir = path.join(
            process.env.MEDIA_TEMP_DIR || '/tmp/mediadrop-downloads',
            'owner-uploads',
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
        if (!ALLOWED_EXPORT_EXTENSIONS.has(ext)) {
          cb(
            new BadRequestException({
              error: {
                code: 'INVALID_EXPORT_FILE',
                message: `Unsupported export file extension "${ext || 'none'}". Supported: mp4, mov, mkv, webm, mp3, m4a, wav, ogg.`,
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
  async uploadOwnerExport(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body(new ZodValidationPipe(exportUploadBodySchema))
    body: z.infer<typeof exportUploadBodySchema>,
  ): Promise<AuthorizedDownloadPackage> {
    if (!file) {
      throw new BadRequestException({
        error: {
          code: 'MISSING_EXPORT_FILE',
          message: 'Account-owner export media file is required',
        },
      });
    }

    try {
      await this.resourceQuotaService.assertTempStorageAvailable(file.size);
    } catch (error) {
      await rm(file.path, { force: true }).catch(() => undefined);
      throw error;
    }

    return this.authorizedMedia.processOwnerExport({
      uploadedFilePath: file.path,
      originalFilename: file.originalname,
      mode: body.mode,
      outputFormat: body.format,
    });
  }
}
