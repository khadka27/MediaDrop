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
  OBSERVE_APP_KEY: z.string().optional(),
  OBSERVE_APP_SECRET: z.string().optional(),
});

export type EnvConfig = z.infer<typeof envSchema>;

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
