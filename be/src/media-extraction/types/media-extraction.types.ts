export type SupportedPlatform =
  | 'youtube'
  | 'tiktok'
  | 'instagram'
  | 'x'
  | 'facebook'
  | 'reddit'
  | 'vimeo'
  | 'dailymotion'
  | 'peertube'
  | 'soundcloud'
  | 'generic';

export type VideoOutputFormat = 'mp4' | 'webm' | 'mkv';
export type AudioOutputFormat = 'mp3' | 'm4a';
export type OutputContainerFormat = VideoOutputFormat | AudioOutputFormat;

export interface MediaFormatInfo {
  formatId: string;
  ext: string;
  url: string | null;
  httpHeaders?: Record<string, string>;
  resolution: string | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  vcodec: string | null;
  acodec: string | null;
  hasVideo: boolean;
  hasAudio: boolean;
  isMuxed: boolean;
  filesize: number | null;
  filesizeApprox: number | null;
  tbr: number | null;
  vbr: number | null;
  abr: number | null;
  protocol: string | null;
  formatNote: string | null;
}

export interface MediaPreviewInfo {
  available: boolean;
  kind: 'video' | 'audio' | 'thumbnail-only';
  streamUrl: string | null;
  streamPath: string | null;
  mimeType: string | null;
  thumbnailUrl: string | null;
  thumbnailPath: string | null;
  expiresAt: string | null;
  reason: string | null;
}

export interface ResolutionOption {
  label: string;
  width: number | null;
  height: number;
  fps: number | null;
  ext: string;
  vcodec: string | null;
  acodec: string | null;
  hasAudio: boolean;
  requiresMerge: boolean;
  filesize: number | null;
  formatId: string;
}

export interface ExtractedMediaMetadata {
  id: string;
  sourceUrl: string;
  webpageUrl: string | null;
  platform: SupportedPlatform;
  extractor: string;
  title: string;
  uploader: string | null;
  channel: string | null;
  durationSeconds: number | null;
  thumbnail: string | null;
  hasVideo: boolean;
  hasAudio: boolean;
  availableVideoFormats: VideoOutputFormat[];
  availableAudioFormats: AudioOutputFormat[];
  supportsOriginalQuality: boolean;
  preview?: MediaPreviewInfo;
  resolutions: ResolutionOption[];
  formats: MediaFormatInfo[];
  extractedAt: string;
}

export interface ProbedVideoStream {
  index: number;
  codec: string;
  width: number;
  height: number;
  fps: number | null;
  bitRate: number | null;
}

export interface ProbedAudioStream {
  index: number;
  codec: string;
  sampleRate: number | null;
  channels: number | null;
  bitRate: number | null;
}

export interface ProbedMediaInfo {
  filePath: string;
  formatName: string;
  durationSeconds: number | null;
  fileSizeBytes: number;
  bitRate: number | null;
  hasVideo: boolean;
  hasAudio: boolean;
  videoStreams: ProbedVideoStream[];
  audioStreams: ProbedAudioStream[];
}

export interface ExtractionOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

export type DownloadStage =
  | 'queued'
  | 'extracting'
  | 'downloading'
  | 'merging'
  | 'probing'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface DownloadProgressReport {
  stage: DownloadStage;
  percentage: number | null;
  downloadedBytes: number | null;
  totalBytes: number | null;
  speedBytesPerSec: number | null;
  etaSeconds: number | null;
  streamLabel: string | null;
}

export interface DownloadOptions {
  formatId?: string;
  maxHeight?: number;
  originalQuality?: boolean;
  outputFormat?: OutputContainerFormat;
  audioOnly?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
  onProgress?: (progress: DownloadProgressReport) => void;
}

export interface DownloadedMediaResult {
  jobDir: string;
  filePath: string;
  fileName: string;
  mimeType: string;
  remuxMode: 'lossless-copy' | 'audio-transcode' | 'transcoded';
  metadata: ExtractedMediaMetadata;
  probed: ProbedMediaInfo;
}

export interface PlatformCapabilitySummary {
  platform: SupportedPlatform;
  displayName: string;
  domains: string[];
  requiresJsRuntime: boolean;
}
