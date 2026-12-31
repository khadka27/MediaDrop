export type PlatformSlug =
  | 'instagram'
  | 'facebook'
  | 'tiktok'
  | 'youtube'
  | 'twitter'
  | 'reddit'
  | 'vimeo'
  | 'dailymotion'
  | 'pinterest'
  | 'threads'
  | 'twitch'
  | 'telegram'
  | 'direct'
  | 'upload';

export type PlatformSupportLevel =
  | 'verified'
  | 'experimental'
  | 'auth_required'
  | 'unsupported'
  | 'disabled';

export type JobStatus =
  | 'QUEUED'
  | 'ANALYZING'
  | 'READY'
  | 'DOWNLOADING'
  | 'MERGING'
  | 'CONVERTING'
  | 'VERIFYING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED'
  | 'EXPIRED';

export type MediaKind = 'video' | 'audio' | 'thumbnail' | 'carousel';

export type VideoContainer = 'mp4' | 'webm' | 'mkv' | 'mov';
export type AudioContainer = 'mp3' | 'm4a' | 'wav' | 'aac' | 'flac' | 'ogg';
export type OutputFormat = VideoContainer | AudioContainer | 'jpg' | 'png' | 'webp';

export type AudioBitrate = 64 | 96 | 128 | 192 | 256 | 320;
export type QualityPreset = 'best' | 'compatible' | 'smallest' | 'original' | 'custom';

export type PreviewMode = 'generated_clip' | 'embed' | 'direct_stream' | 'thumbnail_only';

export interface SubtitleTrackDto {
  lang: string;
  label: string;
  ext: string;
}

export interface MediaFormatOptionDto {
  id: string;
  label: string;
  kind: 'video' | 'audio';
  qualityLabel: string;
  width: number | null;
  height: number | null;
  fps: number | null;
  vcodec: string | null;
  acodec: string | null;
  container: string;
  hasVideo: boolean;
  hasAudio: boolean;
  filesizeBytes: number | null;
  estimatedSizeBytes: number | null;
  tbrKbps: number | null;
  abrKbps: number | null;
  isOriginal: boolean;
  isRecommended: boolean;
  needsMerge: boolean;
  note?: string;
}

export interface MediaMetadataDto {
  analysisId: string;
  status: JobStatus;
  platform: PlatformSlug;
  canonicalUrl: string;
  title: string;
  description: string | null;
  authorName: string | null;
  authorUrl: string | null;
  durationSeconds: number | null;
  thumbnailUrl: string | null;
  width: number | null;
  height: number | null;
  aspectRatio: string | null;
  fps: number | null;
  vcodec: string | null;
  acodec: string | null;
  container: string | null;
  hasAudio: boolean;
  hasSubtitles: boolean;
  subtitles: SubtitleTrackDto[];
  previewAvailable: boolean;
  previewMode: PreviewMode;
  downloadPermitted: boolean;
  permissionReason: string | null;
  formats: MediaFormatOptionDto[];
  recommendedFormatId: string | null;
  supportedOutputFormats: OutputFormat[];
  expiresAt: string;
  errorCode?: string | null;
  errorMessage?: string | null;
}

export interface PreviewDto {
  id: string;
  analysisId: string;
  status: JobStatus;
  mode: PreviewMode;
  streamUrl: string | null;
  embedUrl: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  expiresAt: string;
  unavailableReason: string | null;
}

export interface DownloadJobDto {
  id: string;
  analysisId: string | null;
  platform: PlatformSlug;
  title: string;
  mediaKind: MediaKind;
  outputFormat: OutputFormat;
  qualityLabel: string | null;
  audioBitrate: AudioBitrate | null;
  status: JobStatus;
  progressPercent: number | null;
  indeterminate: boolean;
  downloadedBytes: number;
  totalBytes: number | null;
  speedBytesPerSec: number | null;
  etaSeconds: number | null;
  stageMessage: string | null;
  fileName: string | null;
  fileSizeBytes: number | null;
  downloadUrl: string | null;
  expiresAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConversionJobDto {
  id: string;
  tool:
    | 'video-to-mp3'
    | 'video-to-mp4'
    | 'compress'
    | 'trim'
    | 'audio-extract'
    | 'resize'
    | 'convert'
    | 'inspect';
  status: JobStatus;
  inputFileName: string;
  outputFormat: OutputFormat;
  progressPercent: number | null;
  stageMessage: string | null;
  fileName: string | null;
  fileSizeBytes: number | null;
  downloadUrl: string | null;
  metadata?: Record<string, unknown> | null;
  expiresAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface ProgressEventDto {
  jobId: string;
  jobType: 'analysis' | 'preview' | 'download' | 'conversion';
  status: JobStatus;
  stage: string;
  downloadedBytes: number;
  totalBytes: number | null;
  percentage: number | null;
  indeterminate: boolean;
  speedBytesPerSec: number | null;
  etaSeconds: number | null;
  conversionProgress: number | null;
  downloadUrl?: string | null;
  fileName?: string | null;
  fileSizeBytes?: number | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  timestamp: string;
}

export interface PlatformInfoDto {
  slug: PlatformSlug;
  name: string;
  shortName: string;
  description: string;
  supportLevel: PlatformSupportLevel;
  enabled: boolean;
  requiresAuth: boolean;
  supportsVideo: boolean;
  supportsAudio: boolean;
  supportsPreview: boolean;
  supportsSubtitles: boolean;
  landingPath: string;
  exampleUrl: string;
  notes: string;
  healthStatus: 'healthy' | 'degraded' | 'unavailable' | 'untested';
  lastCheckedAt: string | null;
  successRate24h: number | null;
}

export interface AnalyzeInput {
  url: string;
  canonicalUrl: string;
  platform: PlatformSlug;
  userId?: string;
}

export interface DownloadInput {
  jobId: string;
  url: string;
  formatId: string;
  outputFormat: OutputFormat;
  audioBitrate?: AudioBitrate;
  workDir: string;
}

export interface PreviewResult {
  mode: PreviewMode;
  filePath?: string;
  embedUrl?: string;
  unavailableReason?: string;
}

export interface DownloadResult {
  filePath: string;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
}

export interface MediaExtractor {
  supports(url: URL): boolean;
  analyze(input: AnalyzeInput): Promise<Omit<MediaMetadataDto, 'analysisId' | 'expiresAt'>>;
  getFormats(mediaId: string): Promise<MediaFormatOptionDto[]>;
  getPreview(mediaId: string): Promise<PreviewResult>;
  download(input: DownloadInput): Promise<DownloadResult>;
}

export interface ApiErrorResponse {
  statusCode: number;
  errorCode: string;
  message: string;
  details?: unknown;
  timestamp: string;
  path: string;
}

export interface AdminDashboardStatsDto {
  totalAnalyses: number;
  totalDownloads: number;
  successfulDownloads: number;
  failedDownloads: number;
  activeJobs: number;
  queueDepth: Record<string, number>;
  avgProcessingSeconds: number;
  totalBandwidthBytes: number;
  storageUsedBytes: number;
  storageQuotaBytes: number;
  platformBreakdown: Array<{
    platform: string;
    total: number;
    succeeded: number;
    failed: number;
    successRate: number;
  }>;
  errorCategories: Array<{
    code: string;
    count: number;
  }>;
  dailySeries: Array<{
    date: string;
    analyses: number;
    downloads: number;
    failures: number;
    bytesServed: number;
  }>;
}
