import type { ConfigService } from '@nestjs/config';
import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'production', 'test'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3001),
  FRONTEND_URL: z.string().url().default('http://localhost:3000'),
  BACKEND_PUBLIC_URL: z.string().url().default('http://localhost:3001'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_HOST: z.string().min(1).default('localhost'),
  REDIS_PORT: z.coerce.number().int().positive().default(6379),
  REDIS_PASSWORD: z.string().optional().default(''),
  BULLMQ_PREFIX: z.string().min(1).default('bull'),
  DOWNLOAD_QUEUE_NAME: z.string().min(1).default('media-downloads'),
  YTDLP_BIN: z.string().min(1).default('yt-dlp'),
  FFMPEG_BIN: z.string().min(1).default('ffmpeg'),
  FFPROBE_BIN: z.string().min(1).default('ffprobe'),
  YTDLP_JS_RUNTIMES: z.string().optional().default('node'),
  MEDIA_TEMP_DIR: z.string().min(1).default('/tmp/mediadrop-downloads'),
  EXTRACTION_TIMEOUT_MS: z.coerce.number().int().positive().default(45000),
  DOWNLOAD_TIMEOUT_MS: z.coerce.number().int().positive().default(300000),
  DOWNLOAD_LINK_TTL_MS: z.coerce.number().int().positive().default(900000),
  CLEANUP_INTERVAL_MS: z.coerce.number().int().positive().default(60000),
  DOWNLOAD_TOKEN_SECRET: z.string().optional().default(''),
  TOKEN_ENCRYPTION_KEY: z.string().optional().default(''),
  VIMEO_CLIENT_ID: z.string().optional().default(''),
  VIMEO_CLIENT_SECRET: z.string().optional().default(''),
  VIMEO_REDIRECT_URI: z.string().optional().default(''),
  GOOGLE_CLIENT_ID: z.string().optional().default(''),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(''),
  GOOGLE_REDIRECT_URI: z.string().optional().default(''),
  OWNER_EXPORT_MAX_BYTES: z.coerce.number().int().positive().default(524288000),
  MEDIA_MAX_TEMP_DIR_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(10737418240),
  MAX_QUEUED_JOBS_PER_CLIENT: z.coerce.number().int().positive().default(5),
  RATE_LIMIT_WINDOW_SEC: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(120),
  RATE_LIMIT_HEAVY_MAX: z.coerce.number().int().positive().default(30),
  METADATA_CACHE_TTL_SEC: z.coerce.number().int().nonnegative().default(120),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  TOOLS_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  FFMPEG_THREADS: z.coerce.number().int().min(1).max(16).default(2),
  TRUST_PROXY: z.coerce.boolean().default(false),
  COOKIE_SECRET: z.string().optional().default(''),
  OBSERVE_APP_KEY: z.string().optional(),
  OBSERVE_APP_SECRET: z.string().optional(),
});

export type EnvConfig = z.infer<typeof envSchema>;

export function getOptionalConfig<K extends keyof EnvConfig>(
  configService: ConfigService<EnvConfig, true>,
  key: K,
): EnvConfig[K] | undefined {
  const candidate = configService as {
    get?: (propertyPath: K) => EnvConfig[K] | undefined;
  };
  return typeof candidate.get === 'function' ? candidate.get(key) : undefined;
}

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  return parsed.data;
}
