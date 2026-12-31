import { z } from 'zod';

export const AnalyzeMediaSchema = z.object({
  url: z.string().trim().min(1, 'Please enter a video URL').max(2048),
  platformHint: z
    .enum([
      'instagram',
      'facebook',
      'tiktok',
      'youtube',
      'twitter',
      'reddit',
      'vimeo',
      'dailymotion',
      'pinterest',
      'threads',
      'twitch',
      'telegram',
      'direct',
      'upload',
    ])
    .optional(),
});

export const OutputFormatSchema = z.enum([
  'mp4',
  'webm',
  'mkv',
  'mov',
  'mp3',
  'm4a',
  'wav',
  'aac',
  'flac',
  'ogg',
  'jpg',
  'png',
  'webp',
]);

export const AudioBitrateSchema = z.union([
  z.literal(64),
  z.literal(96),
  z.literal(128),
  z.literal(192),
  z.literal(256),
  z.literal(320),
]);

export const CreateDownloadSchema = z.object({
  analysisId: z.string().min(1),
  formatOptionId: z.string().min(1),
  mediaKind: z.enum(['video', 'audio', 'thumbnail', 'carousel']).default('video'),
  outputFormat: OutputFormatSchema.default('mp4'),
  audioBitrate: AudioBitrateSchema.optional(),
  includeSubtitles: z.boolean().optional().default(false),
  subtitleLang: z.string().max(16).optional(),
  authorizedConfirmed: z.boolean().refine((v) => v === true, {
    message: 'You must confirm you are authorized to download this media.',
  }),
});

export const CreateConversionSchema = z.object({
  uploadId: z.string().min(1),
  tool: z.enum([
    'video-to-mp3',
    'video-to-mp4',
    'compress',
    'trim',
    'audio-extract',
    'resize',
    'convert',
    'inspect',
  ]),
  outputFormat: OutputFormatSchema.default('mp4'),
  audioBitrate: AudioBitrateSchema.optional(),
  crf: z.number().int().min(18).max(36).optional(),
  startTimeSeconds: z.number().min(0).optional(),
  endTimeSeconds: z.number().min(0).optional(),
  targetWidth: z.number().int().min(128).max(3840).optional(),
  targetHeight: z.number().int().min(128).max(2160).optional(),
});

export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});

export const RegisterSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(2).max(80),
});

export const CreateAbuseReportSchema = z.object({
  targetUrl: z.string().trim().min(1).max(2048),
  category: z.enum(['copyright', 'unauthorized_private', 'illegal_content', 'abuse', 'other']),
  reporterEmail: z.string().email(),
  description: z.string().trim().min(15).max(3000),
});
