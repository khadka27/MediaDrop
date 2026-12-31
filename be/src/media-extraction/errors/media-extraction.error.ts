import { HttpException, HttpStatus } from '@nestjs/common';
import type { SupportedPlatform } from '../types/media-extraction.types.js';

export type MediaErrorCode =
  | 'INVALID_URL'
  | 'UNSUPPORTED_URL'
  | 'AUTH_REQUIRED'
  | 'OAUTH_NOT_CONFIGURED'
  | 'OAUTH_STATE_INVALID'
  | 'OAUTH_EXCHANGE_FAILED'
  | 'TOKEN_EXPIRED'
  | 'TOKEN_REVOKED'
  | 'ACCESS_DENIED'
  | 'API_DOWNLOAD_RESTRICTED'
  | 'PRIVATE_MEDIA_UNSUPPORTED'
  | 'DRM_PROTECTED'
  | 'RATE_LIMITED'
  | 'UNAVAILABLE'
  | 'TIMEOUT'
  | 'CANCELLED'
  | 'BINARY_NOT_FOUND'
  | 'OUTPUT_LIMIT_EXCEEDED'
  | 'FFPROBE_FAILED'
  | 'FFMPEG_FAILED'
  | 'EXTRACTION_FAILED';

export interface MediaErrorDetails {
  exitCode?: number | null;
  signal?: string | null;
  stderr?: string;
  timeoutMs?: number;
  binary?: string;
  provider?: string;
  policyUrl?: string;
}

const ERROR_HTTP_STATUS: Record<MediaErrorCode, number> = {
  INVALID_URL: HttpStatus.BAD_REQUEST,
  UNSUPPORTED_URL: HttpStatus.UNPROCESSABLE_ENTITY,
  AUTH_REQUIRED: HttpStatus.FORBIDDEN,
  OAUTH_NOT_CONFIGURED: HttpStatus.NOT_IMPLEMENTED,
  OAUTH_STATE_INVALID: HttpStatus.BAD_REQUEST,
  OAUTH_EXCHANGE_FAILED: HttpStatus.BAD_GATEWAY,
  TOKEN_EXPIRED: HttpStatus.UNAUTHORIZED,
  TOKEN_REVOKED: HttpStatus.UNAUTHORIZED,
  ACCESS_DENIED: HttpStatus.FORBIDDEN,
  API_DOWNLOAD_RESTRICTED: HttpStatus.FORBIDDEN,
  PRIVATE_MEDIA_UNSUPPORTED: HttpStatus.FORBIDDEN,
  DRM_PROTECTED: HttpStatus.FORBIDDEN,
  RATE_LIMITED: HttpStatus.TOO_MANY_REQUESTS,
  UNAVAILABLE: HttpStatus.NOT_FOUND,
  TIMEOUT: HttpStatus.GATEWAY_TIMEOUT,
  CANCELLED: 499,
  BINARY_NOT_FOUND: HttpStatus.INTERNAL_SERVER_ERROR,
  OUTPUT_LIMIT_EXCEEDED: HttpStatus.BAD_GATEWAY,
  FFPROBE_FAILED: HttpStatus.BAD_GATEWAY,
  FFMPEG_FAILED: HttpStatus.BAD_GATEWAY,
  EXTRACTION_FAILED: HttpStatus.BAD_GATEWAY,
};

export interface StructuredMediaErrorPayload {
  error: {
    code: MediaErrorCode;
    message: string;
    platform: SupportedPlatform;
    retryable: boolean;
    details?: MediaErrorDetails;
  };
}

export class MediaExtractionError extends HttpException {
  readonly code: MediaErrorCode;
  readonly platform: SupportedPlatform;
  readonly retryable: boolean;
  readonly details?: MediaErrorDetails;

  constructor(params: {
    code: MediaErrorCode;
    message: string;
    platform?: SupportedPlatform;
    retryable?: boolean;
    details?: MediaErrorDetails;
  }) {
    const platform = params.platform ?? 'generic';
    const retryable = params.retryable ?? false;
    const status = ERROR_HTTP_STATUS[params.code];
    const payload: StructuredMediaErrorPayload = {
      error: {
        code: params.code,
        message: params.message,
        platform,
        retryable,
        ...(params.details ? { details: params.details } : {}),
      },
    };

    super(payload, status);
    this.name = 'MediaExtractionError';
    this.message = params.message;
    this.code = params.code;
    this.platform = platform;
    this.retryable = retryable;
    this.details = params.details;
  }
}
