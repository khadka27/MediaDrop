import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  SetMetadata,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { Redis } from 'ioredis';
import type { EnvConfig } from '../config/env.schema.js';
import { REDIS_CLIENT } from '../redis/redis.constants.js';

export const RATE_LIMIT_METADATA_KEY = 'mediadrop:rate_limit';
export const SKIP_RATE_LIMIT_METADATA_KEY = 'mediadrop:skip_rate_limit';

export interface RateLimitRule {
  maxRequests?: number;
  windowSeconds?: number;
  bucket?: string;
}

export const RateLimit = (
  maxRequests: number,
  windowSeconds = 60,
  bucket = 'custom',
) =>
  SetMetadata(RATE_LIMIT_METADATA_KEY, {
    maxRequests,
    windowSeconds,
    bucket,
  } satisfies RateLimitRule);

export const SkipRateLimit = () =>
  SetMetadata(SKIP_RATE_LIMIT_METADATA_KEY, true);

const INCREMENT_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('TTL', KEYS[1])
return { current, ttl }
`;

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly logger = new Logger(RateLimitGuard.name);
  private readonly defaultMaxRequests: number;
  private readonly defaultWindowSeconds: number;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly reflector: Reflector,
    configService: ConfigService<EnvConfig, true>,
  ) {
    this.defaultMaxRequests = configService.getOrThrow<number>(
      'RATE_LIMIT_MAX_REQUESTS',
    );
    this.defaultWindowSeconds = configService.getOrThrow<number>(
      'RATE_LIMIT_WINDOW_SEC',
    );
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const skip = this.reflector.getAllAndOverride<boolean>(
      SKIP_RATE_LIMIT_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (skip) {
      return true;
    }

    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();

    const rule = this.reflector.getAllAndOverride<RateLimitRule>(
      RATE_LIMIT_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    );

    const limit = rule?.maxRequests ?? this.defaultMaxRequests;
    const windowSec = rule?.windowSeconds ?? this.defaultWindowSeconds;
    const bucket = rule?.bucket ?? 'global';
    const clientIp = this.extractClientIp(req);
    const key = `mediadrop:ratelimit:${bucket}:${clientIp}`;

    let count: number;
    let ttl: number;

    try {
      const result = (await this.redis.eval(
        INCREMENT_SCRIPT,
        1,
        key,
        String(windowSec),
      )) as [number, number];
      count = Number(result[0] ?? 1);
      ttl = Math.max(1, Number(result[1] ?? windowSec));
    } catch (error) {
      this.logger.warn(
        `Redis rate limit check failed open: ${error instanceof Error ? error.message : String(error)}`,
      );
      return true;
    }

    const remaining = Math.max(0, limit - count);
    res.setHeader('X-RateLimit-Limit', String(limit));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(ttl));

    if (count > limit) {
      res.setHeader('Retry-After', String(ttl));
      throw new HttpException(
        {
          error: {
            code: 'RATE_LIMITED',
            message: `Rate limit exceeded (${limit} requests per ${windowSec}s). Retry in ${ttl}s.`,
          },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }

  private extractClientIp(req: Request): string {
    return (req.ip || req.socket?.remoteAddress || 'unknown').replace(
      /^::ffff:/,
      '',
    );
  }
}
