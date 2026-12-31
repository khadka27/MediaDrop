import { z } from 'zod';
import { AudioContainer, OutputFormat, VideoContainer } from '@mediadrop/shared';

export const QUEUE_NAMES = {
  ANALYSIS: 'media-analysis',
  PREVIEW: 'media-preview',
  DOWNLOAD: 'media-download',
  CONVERSION: 'media-conversion',
  CLEANUP: 'file-cleanup',
} as const;

export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  WEB_PORT: z.coerce.number().int().positive().default(3000),
  API_PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  APP_URL: z.string().url().default('http://localhost:3000'),
  API_URL: z.string().url().default('http://localhost:4000'),
  NEXT_PUBLIC_API_URL: z.string().url().default('http://localhost:4000/api/v1'),
  JWT_SECRET: z.string().min(16),
  SESSION_SECRET: z.string().min(16),
  TOKEN_ENCRYPTION_KEY: z.string().min(32),
  DOWNLOAD_SIGNING_SECRET: z.string().min(16),
  YTDLP_PATH: z.string().min(1).default('/usr/local/bin/yt-dlp'),
  FFMPEG_PATH: z.string().min(1).default('/usr/bin/ffmpeg'),
  FFPROBE_PATH: z.string().min(1).default('/usr/bin/ffprobe'),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_PATH: z.string().min(1).default('/app/storage'),
  MAX_FILE_SIZE_MB: z.coerce.number().int().min(10).max(4096).default(500),
  MAX_VIDEO_DURATION_SECONDS: z.coerce.number().int().min(30).max(14400).default(1800),
  FILE_RETENTION_MINUTES: z.coerce.number().int().min(1).max(1440).default(30),
  METADATA_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(600),
  DOWNLOAD_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  CONVERSION_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(1),
  ANALYSIS_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(4),
  PREVIEW_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
  MAX_ACTIVE_JOBS_PER_GUEST: z.coerce.number().int().min(1).max(10).default(1),
  JOB_TIMEOUT_SECONDS: z.coerce.number().int().min(30).max(3600).default(600),
  ENABLE_PRIVATE_MEDIA: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  ENABLE_USER_UPLOADS: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  ENABLE_ADMIN_DASHBOARD: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  ALLOW_LOCAL_TEST_URLS: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  S3_ENDPOINT: z.string().optional().default(''),
  S3_BUCKET: z.string().optional().default(''),
  S3_ACCESS_KEY: z.string().optional().default(''),
  S3_SECRET_KEY: z.string().optional().default(''),
  S3_REGION: z.string().optional().default('us-east-1'),
  ADMIN_EMAIL: z.string().email().optional().default('admin@mediadrop.local'),
  ADMIN_PASSWORD: z.string().optional().default('ChangeMe123!'),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function loadValidatedEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  if (parsed.data.NODE_ENV === 'production') {
    const insecure = ['replace-with', 'dev-jwt', 'dev-session', 'dev-download', 'ChangeMe123!'];
    for (const key of ['JWT_SECRET', 'SESSION_SECRET', 'DOWNLOAD_SIGNING_SECRET'] as const) {
      if (insecure.some((prefix) => parsed.data[key].includes(prefix))) {
        throw new Error(`Insecure default secret configured for ${key} in production.`);
      }
    }
  }
  return parsed.data;
}

export interface SafeContainerSpec {
  format: OutputFormat;
  ffmpegFormat: string;
  mimeType: string;
  isAudioOnly: boolean;
  defaultVideoCodec?: string;
  defaultAudioCodec: string;
}

export const SAFE_CONTAINER_SPECS: Record<
  VideoContainer | AudioContainer,
  SafeContainerSpec
> = {
  mp4: {
    format: 'mp4',
    ffmpegFormat: 'mp4',
    mimeType: 'video/mp4',
    isAudioOnly: false,
    defaultVideoCodec: 'libx264',
    defaultAudioCodec: 'aac',
  },
  webm: {
    format: 'webm',
    ffmpegFormat: 'webm',
    mimeType: 'video/webm',
    isAudioOnly: false,
    defaultVideoCodec: 'libvpx',
    defaultAudioCodec: 'libopus',
  },
  mkv: {
    format: 'mkv',
    ffmpegFormat: 'matroska',
    mimeType: 'video/x-matroska',
    isAudioOnly: false,
    defaultVideoCodec: 'libx264',
    defaultAudioCodec: 'aac',
  },
  mov: {
    format: 'mov',
    ffmpegFormat: 'mov',
    mimeType: 'video/quicktime',
    isAudioOnly: false,
    defaultVideoCodec: 'libx264',
    defaultAudioCodec: 'aac',
  },
  mp3: {
    format: 'mp3',
    ffmpegFormat: 'mp3',
    mimeType: 'audio/mpeg',
    isAudioOnly: true,
    defaultAudioCodec: 'libmp3lame',
  },
  m4a: {
    format: 'm4a',
    ffmpegFormat: 'ipod',
    mimeType: 'audio/mp4',
    isAudioOnly: true,
    defaultAudioCodec: 'aac',
  },
  wav: {
    format: 'wav',
    ffmpegFormat: 'wav',
    mimeType: 'audio/wav',
    isAudioOnly: true,
    defaultAudioCodec: 'pcm_s16le',
  },
  aac: {
    format: 'aac',
    ffmpegFormat: 'adts',
    mimeType: 'audio/aac',
    isAudioOnly: true,
    defaultAudioCodec: 'aac',
  },
  flac: {
    format: 'flac',
    ffmpegFormat: 'flac',
    mimeType: 'audio/flac',
    isAudioOnly: true,
    defaultAudioCodec: 'flac',
  },
  ogg: {
    format: 'ogg',
    ffmpegFormat: 'ogg',
    mimeType: 'audio/ogg',
    isAudioOnly: true,
    defaultAudioCodec: 'libvorbis',
  },
};

export const AUDIO_BITRATES = [64, 96, 128, 192, 256, 320] as const;

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes) || bytes <= 0) {
    return 'Unknown';
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[idx]}`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds) || seconds < 0) {
    return '--:--';
  }
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}
