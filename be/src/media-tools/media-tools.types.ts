import { z } from 'zod';
import type { ProbedMediaInfo } from '../media-extraction/types/media-extraction.types.js';

export const MEDIA_TOOL_IDS = [
  'video-to-mp3',
  'video-to-mp4',
  'video-compressor',
  'video-trimmer',
  'audio-extractor',
  'thumbnail-downloader',
  'video-resizer',
  'media-format-converter',
] as const;

export type MediaToolId = (typeof MEDIA_TOOL_IDS)[number];

export interface MediaToolDefinition {
  id: MediaToolId;
  name: string;
  description: string;
  requiresVideo: boolean;
  requiresAudio: boolean;
  outputFormats: string[];
}

export interface UploadedToolMedia {
  uploadToken: string;
  previewUrl: string;
  fileName: string;
  mimeType: string;
  expiresAt: string;
  probed: ProbedMediaInfo;
}

export const mediaToolJobRequestSchema = z.discriminatedUnion('tool', [
  z.object({
    uploadToken: z.string().trim().min(1),
    tool: z.literal('video-to-mp3'),
    audioBitrateKbps: z
      .union([z.literal(128), z.literal(192), z.literal(320)])
      .default(192),
  }),
  z.object({
    uploadToken: z.string().trim().min(1),
    tool: z.literal('video-to-mp4'),
  }),
  z.object({
    uploadToken: z.string().trim().min(1),
    tool: z.literal('video-compressor'),
    preset: z
      .enum(['balanced', 'compact', 'high-compression'])
      .default('balanced'),
  }),
  z
    .object({
      uploadToken: z.string().trim().min(1),
      tool: z.literal('video-trimmer'),
      startSeconds: z.number().finite().min(0),
      endSeconds: z.number().finite().positive(),
      outputFormat: z.enum(['mp4', 'mkv', 'webm', 'mp3', 'm4a']).default('mp4'),
    })
    .refine((d) => d.endSeconds > d.startSeconds, {
      message: 'endSeconds must be greater than startSeconds',
      path: ['endSeconds'],
    }),
  z.object({
    uploadToken: z.string().trim().min(1),
    tool: z.literal('audio-extractor'),
    outputFormat: z.enum(['mp3', 'm4a', 'wav', 'ogg']).default('mp3'),
    audioBitrateKbps: z
      .union([z.literal(128), z.literal(192), z.literal(320)])
      .default(192),
  }),
  z.object({
    uploadToken: z.string().trim().min(1),
    tool: z.literal('thumbnail-downloader'),
    timestampSeconds: z.number().finite().min(0).default(1),
    imageFormat: z.enum(['jpg', 'png']).default('jpg'),
  }),
  z.object({
    uploadToken: z.string().trim().min(1),
    tool: z.literal('video-resizer'),
    targetHeight: z
      .union([
        z.literal(2160),
        z.literal(1440),
        z.literal(1080),
        z.literal(720),
        z.literal(480),
        z.literal(360),
        z.literal(240),
      ])
      .default(720),
    outputFormat: z.enum(['mp4', 'webm', 'mkv']).default('mp4'),
  }),
  z.object({
    uploadToken: z.string().trim().min(1),
    tool: z.literal('media-format-converter'),
    targetFormat: z.enum([
      'mp4',
      'webm',
      'mkv',
      'mov',
      'mp3',
      'm4a',
      'wav',
      'ogg',
    ]),
  }),
]);

export type MediaToolJobRequest = z.infer<typeof mediaToolJobRequestSchema>;

export interface CompletedToolResult {
  tool: MediaToolId;
  downloadPath: string;
  downloadUrl: string;
  expiresAt: string;
  fileName: string;
  mimeType: string;
  remuxMode:
    'lossless-copy' | 'audio-transcode' | 'transcoded' | 'frame-extract';
  sourceSizeBytes: number;
  probed: ProbedMediaInfo;
}
