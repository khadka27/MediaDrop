'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  CheckCircle2,
  Clock,
  Film,
  Gauge,
  Image as ImageIcon,
  Link2,
  Loader2,
  Music,
  Play,
  Search,
  Sparkles,
  Timer,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';

type VideoOutputFormat = 'mp4' | 'webm' | 'mkv';
type AudioOutputFormat = 'mp3' | 'm4a';
type OutputFormat = VideoOutputFormat | AudioOutputFormat;
type DownloadStage =
  | 'queued'
  | 'extracting'
  | 'downloading'
  | 'merging'
  | 'probing'
  | 'completed'
  | 'failed'
  | 'cancelled';

interface ResolutionOption {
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

interface MediaPreviewInfo {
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

interface ExtractedMediaMetadata {
  id: string;
  sourceUrl: string;
  platform: string;
  extractor: string;
  title: string;
  uploader: string | null;
  durationSeconds: number | null;
  thumbnail: string | null;
  hasVideo: boolean;
  hasAudio: boolean;
  availableVideoFormats: VideoOutputFormat[];
  availableAudioFormats: AudioOutputFormat[];
  supportsOriginalQuality: boolean;
  preview?: MediaPreviewInfo;
  resolutions: ResolutionOption[];
}

interface ProbedMediaInfo {
  formatName: string;
  durationSeconds: number | null;
  fileSizeBytes: number;
  hasVideo: boolean;
  hasAudio: boolean;
  videoStreams: Array<{
    codec: string;
    width: number;
    height: number;
    fps: number | null;
  }>;
  audioStreams: Array<{
    codec: string;
    sampleRate: number | null;
    channels: number | null;
  }>;
}

interface CompletedDownloadResult {
  downloadPath: string;
  downloadUrl: string;
  expiresAt: string;
  fileName: string;
  mimeType: string;
  remuxMode: 'lossless-copy' | 'audio-transcode' | 'transcoded';
  probed: ProbedMediaInfo;
}

interface DownloadProgressEvent {
  jobId: string;
  stage: DownloadStage;
  percentage: number | null;
  downloadedBytes: number | null;
  totalBytes: number | null;
  speedBytesPerSec: number | null;
  etaSeconds: number | null;
  streamLabel: string | null;
  updatedAt: string;
  result?: CompletedDownloadResult;
  error?: {
    code?: string;
    message: string;
  };
}

interface DownloadJobSummary {
  jobId: string;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  stage: DownloadStage;
  progress: number | null;
  format: OutputFormat;
  quality: 'original' | number | null;
  result?: CompletedDownloadResult;
  error?: {
    message: string;
  };
}

interface ApiErrorResponse {
  error?: {
    code?: string;
    message?: string;
  };
  message?: string;
}

const STAGE_LABELS: Record<DownloadStage, string> = {
  queued: 'Queued in BullMQ',
  extracting: 'Extracting stream metadata',
  downloading: 'Downloading media stream',
  merging: 'Merging / packaging with FFmpeg',
  probing: 'Verifying output with FFprobe',
  completed: 'Completed & verified',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

function formatBytes(bytes: number | null): string {
  if (bytes === null || bytes <= 0) {
    return 'Size unknown';
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function formatSpeed(bytesPerSec: number | null): string {
  if (bytesPerSec === null || bytesPerSec <= 0) {
    return '—';
  }
  return `${formatBytes(bytesPerSec)}/s`;
}

function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) {
    return '—';
  }
  const total = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function MediaDropShell() {
  const [url, setUrl] = useState('');
  const [isExtracting, setIsExtracting] = useState(false);
  const [metadata, setMetadata] = useState<ExtractedMediaMetadata | null>(null);
  const [selectedFormat, setSelectedFormat] = useState<OutputFormat | null>(
    null,
  );
  const [selectedQuality, setSelectedQuality] = useState<'original' | number>(
    'original',
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [job, setJob] = useState<DownloadJobSummary | null>(null);
  const [liveProgress, setLiveProgress] =
    useState<DownloadProgressEvent | null>(null);
  const [isSubmittingDownload, setIsSubmittingDownload] = useState(false);
  const [previewPlaybackFailed, setPreviewPlaybackFailed] = useState(false);
  const [thumbnailFailed, setThumbnailFailed] = useState(false);

  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

  const genuineFormats = useMemo<OutputFormat[]>(() => {
    if (!metadata) {
      return [];
    }
    return [
      ...metadata.availableVideoFormats,
      ...metadata.availableAudioFormats,
    ];
  }, [metadata]);

  const genuineHeights = useMemo(() => {
    if (!metadata) {
      return [];
    }
    const byHeight = new Map<number, ResolutionOption>();
    for (const option of metadata.resolutions) {
      if (!byHeight.has(option.height)) {
        byHeight.set(option.height, option);
      }
    }
    return [...byHeight.values()].sort((a, b) => b.height - a.height);
  }, [metadata]);

  const isAudioFormatSelected =
    selectedFormat === 'mp3' || selectedFormat === 'm4a';

  useEffect(() => {
    if (
      !job ||
      job.status === 'COMPLETED' ||
      job.status === 'FAILED' ||
      job.status === 'CANCELLED'
    ) {
      return;
    }

    const eventSource = new EventSource(
      `${apiUrl}/api/downloads/${job.jobId}/events`,
    );

    const handleProgressEvent = (rawEvent: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(rawEvent.data) as DownloadProgressEvent;
        setLiveProgress(parsed);

        if (parsed.stage === 'completed') {
          setJob((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'COMPLETED',
                  stage: 'completed',
                  progress: 100,
                  result: parsed.result,
                }
              : prev,
          );
          eventSource.close();
        } else if (parsed.stage === 'failed') {
          setJob((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'FAILED',
                  stage: 'failed',
                  error: parsed.error,
                }
              : prev,
          );
          eventSource.close();
        } else if (parsed.stage === 'cancelled') {
          setJob((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'CANCELLED',
                  stage: 'cancelled',
                  error: parsed.error,
                }
              : prev,
          );
          eventSource.close();
        } else {
          setJob((prev) =>
            prev
              ? {
                  ...prev,
                  status: parsed.stage === 'queued' ? 'PENDING' : 'PROCESSING',
                  stage: parsed.stage,
                  progress: parsed.percentage,
                }
              : prev,
          );
        }
      } catch {
        // Ignore malformed SSE payload
      }
    };

    eventSource.addEventListener('progress', handleProgressEvent);
    eventSource.onmessage = handleProgressEvent;

    return () => {
      eventSource.removeEventListener('progress', handleProgressEvent);
      eventSource.close();
    };
  }, [apiUrl, job]);

  async function handleExtract(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = url.trim();
    if (!trimmed) {
      setErrorMessage('Paste a valid public video or audio URL to analyze.');
      return;
    }

    setErrorMessage(null);
    setMetadata(null);
    setJob(null);
    setLiveProgress(null);
    setPreviewPlaybackFailed(false);
    setThumbnailFailed(false);
    setIsExtracting(true);

    try {
      const response = await fetch(`${apiUrl}/api/media/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });

      const payload = (await response.json()) as
        ExtractedMediaMetadata | ApiErrorResponse;

      if (!response.ok) {
        const errPayload = payload as ApiErrorResponse;
        setErrorMessage(
          errPayload.error?.message ??
            errPayload.message ??
            `Extraction failed (HTTP ${response.status})`,
        );
        return;
      }

      const extracted = payload as ExtractedMediaMetadata;
      setMetadata(extracted);

      const defaultFormat: OutputFormat | null =
        extracted.availableVideoFormats[0] ??
        extracted.availableAudioFormats[0] ??
        null;
      setSelectedFormat(defaultFormat);
      setSelectedQuality(
        extracted.supportsOriginalQuality
          ? 'original'
          : (extracted.resolutions[0]?.height ?? 'original'),
      );
    } catch {
      setErrorMessage(`Unable to connect to backend API at ${apiUrl}`);
    } finally {
      setIsExtracting(false);
    }
  }

  async function handleStartDownload() {
    if (!metadata || !selectedFormat) {
      return;
    }

    setErrorMessage(null);
    setLiveProgress(null);
    setIsSubmittingDownload(true);

    const mode =
      selectedFormat === 'mp3' || selectedFormat === 'm4a' ? 'audio' : 'video';

    try {
      const response = await fetch(`${apiUrl}/api/downloads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: metadata.sourceUrl,
          mode,
          format: selectedFormat,
          ...(mode === 'video' ? { quality: selectedQuality } : {}),
        }),
      });

      const payload = (await response.json()) as
        DownloadJobSummary | ApiErrorResponse;

      if (!response.ok) {
        const errPayload = payload as ApiErrorResponse;
        setErrorMessage(
          errPayload.error?.message ??
            errPayload.message ??
            `Failed to start download (HTTP ${response.status})`,
        );
        return;
      }

      setJob(payload as DownloadJobSummary);
    } catch {
      setErrorMessage(`Unable to connect to backend API at ${apiUrl}`);
    } finally {
      setIsSubmittingDownload(false);
    }
  }

  async function handleCancelDownload() {
    if (!job) {
      return;
    }
    try {
      await fetch(`${apiUrl}/api/downloads/${job.jobId}/cancel`, {
        method: 'POST',
      });
    } catch {
      // SSE stream will update cancelled state when processed
    }
  }

  const effectiveThumbnail =
    metadata?.preview?.thumbnailUrl ?? metadata?.thumbnail ?? null;

  const canPlayInlinePreview =
    Boolean(metadata?.preview?.available) &&
    Boolean(metadata?.preview?.streamUrl) &&
    !previewPlaybackFailed;

  const currentStage: DownloadStage =
    liveProgress?.stage ?? job?.stage ?? 'queued';
  const isJobActive = job?.status === 'PENDING' || job?.status === 'PROCESSING';

  return (
    <main className="flex flex-1 flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-3xl space-y-6">
        <div className="space-y-3 text-center">
          <Badge variant="secondary" className="gap-1.5">
            <Sparkles className="size-3.5" />
            All-in-One Social Media Downloader
          </Badge>
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
            MediaDrop
          </h1>
          <p className="text-muted-foreground text-base sm:text-lg">
            Preview authorized streams with HTTP Range support, merge audio &
            video losslessly with FFmpeg, and track real-time progress via SSE.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Analyze media URL</CardTitle>
            <CardDescription>
              Only genuinely available formats, resolutions, and playable
              previews are offered.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form
              onSubmit={(e) => void handleExtract(e)}
              className="flex flex-col gap-3 sm:flex-row"
            >
              <div className="relative flex-1">
                <Link2 className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
                <Input
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=..."
                  aria-label="Social media video URL"
                  className="pl-9"
                />
              </div>
              <Button type="submit" disabled={isExtracting} className="gap-2">
                {isExtracting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    Analyzing...
                  </>
                ) : (
                  <>
                    <Search className="size-4" />
                    Analyze URL
                  </>
                )}
              </Button>
            </form>

            {errorMessage ? (
              <div className="border-destructive/50 bg-destructive/10 text-destructive flex items-start gap-2 rounded-md border px-3 py-2 text-sm">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            ) : null}
          </CardContent>
        </Card>

        {metadata ? (
          <Card>
            <CardHeader>
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge>{metadata.platform}</Badge>
                  {metadata.hasVideo ? (
                    <Badge variant="secondary" className="gap-1">
                      <Film className="size-3" /> Video
                    </Badge>
                  ) : null}
                  {metadata.hasAudio ? (
                    <Badge variant="secondary" className="gap-1">
                      <Music className="size-3" /> Audio
                    </Badge>
                  ) : null}
                  <Badge variant="outline" className="gap-1">
                    <Clock className="size-3" />
                    {formatDuration(metadata.durationSeconds)}
                  </Badge>
                </div>
                <CardTitle className="text-lg leading-snug">
                  {metadata.title || 'Untitled media'}
                </CardTitle>
                {metadata.uploader ? (
                  <CardDescription>{metadata.uploader}</CardDescription>
                ) : null}
              </div>
            </CardHeader>

            <CardContent className="space-y-6">
              {/* Authorized Preview / Thumbnail-Only Fallback */}
              <div className="space-y-2 rounded-lg border p-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    {canPlayInlinePreview ? (
                      <>
                        <Play className="size-4" />
                        Authorized Media Preview
                      </>
                    ) : (
                      <>
                        <ImageIcon className="size-4" />
                        Thumbnail Preview
                      </>
                    )}
                  </span>
                  {metadata.preview?.kind ? (
                    <Badge variant="outline">
                      {previewPlaybackFailed
                        ? 'thumbnail-only'
                        : metadata.preview.kind}
                    </Badge>
                  ) : null}
                </div>

                {canPlayInlinePreview &&
                metadata.preview?.kind === 'video' &&
                metadata.preview.streamUrl ? (
                  <video
                    controls
                    preload="metadata"
                    poster={
                      !thumbnailFailed && effectiveThumbnail
                        ? effectiveThumbnail
                        : undefined
                    }
                    src={metadata.preview.streamUrl}
                    onError={() => setPreviewPlaybackFailed(true)}
                    className="max-h-72 w-full rounded-md bg-black"
                  />
                ) : canPlayInlinePreview &&
                  metadata.preview?.kind === 'audio' &&
                  metadata.preview.streamUrl ? (
                  <div className="space-y-3">
                    {!thumbnailFailed && effectiveThumbnail ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={effectiveThumbnail}
                        alt={metadata.title || 'Audio cover thumbnail'}
                        onError={() => setThumbnailFailed(true)}
                        className="max-h-52 w-full rounded-md border object-cover"
                      />
                    ) : null}
                    <audio
                      controls
                      preload="metadata"
                      src={metadata.preview.streamUrl}
                      onError={() => setPreviewPlaybackFailed(true)}
                      className="w-full"
                    />
                  </div>
                ) : (
                  <div className="space-y-2">
                    {!thumbnailFailed && effectiveThumbnail ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={effectiveThumbnail}
                        alt={metadata.title || 'Media thumbnail'}
                        onError={() => setThumbnailFailed(true)}
                        className="max-h-64 w-full rounded-md border object-cover"
                      />
                    ) : (
                      <div className="text-muted-foreground flex h-32 items-center justify-center rounded-md border border-dashed text-sm">
                        Thumbnail unavailable
                      </div>
                    )}
                    <p className="text-muted-foreground text-xs">
                      {previewPlaybackFailed
                        ? 'Playback preview failed in this browser; showing thumbnail-only fallback.'
                        : (metadata.preview?.reason ??
                          'Inline playback unavailable; showing thumbnail-only fallback.')}
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <p className="text-sm font-medium">Available output formats</p>
                <div className="flex flex-wrap gap-2">
                  {genuineFormats.map((fmt) => (
                    <Button
                      key={fmt}
                      type="button"
                      size="sm"
                      variant={selectedFormat === fmt ? 'default' : 'outline'}
                      onClick={() => setSelectedFormat(fmt)}
                    >
                      {fmt.toUpperCase()}
                    </Button>
                  ))}
                </div>
              </div>

              {!isAudioFormatSelected && metadata.hasVideo ? (
                <div className="space-y-2">
                  <p className="text-sm font-medium">
                    Available source resolutions
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {metadata.supportsOriginalQuality ? (
                      <Button
                        type="button"
                        size="sm"
                        variant={
                          selectedQuality === 'original' ? 'default' : 'outline'
                        }
                        onClick={() => setSelectedQuality('original')}
                      >
                        Original Quality
                      </Button>
                    ) : null}
                    {genuineHeights.map((option) => (
                      <Button
                        key={option.height}
                        type="button"
                        size="sm"
                        variant={
                          selectedQuality === option.height
                            ? 'default'
                            : 'outline'
                        }
                        onClick={() => setSelectedQuality(option.height)}
                        title={
                          option.width
                            ? `${option.width}x${option.height} (${option.vcodec ?? 'unknown'})`
                            : `${option.height}p (${option.vcodec ?? 'progressive'})`
                        }
                      >
                        {option.label}
                        {option.filesize ? (
                          <span className="text-xs opacity-75">
                            ({formatBytes(option.filesize)})
                          </span>
                        ) : null}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  disabled={
                    !selectedFormat || isSubmittingDownload || isJobActive
                  }
                  onClick={() => void handleStartDownload()}
                  className="gap-2"
                >
                  {isSubmittingDownload || isJobActive ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      {STAGE_LABELS[currentStage]}
                    </>
                  ) : (
                    <>
                      <ArrowDownToLine className="size-4" />
                      Download {selectedFormat?.toUpperCase()}
                    </>
                  )}
                </Button>

                {isJobActive ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void handleCancelDownload()}
                    className="gap-1.5"
                  >
                    <XCircle className="size-4" />
                    Cancel
                  </Button>
                ) : null}
              </div>

              {job ? (
                <div className="space-y-3 rounded-lg border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="font-medium">
                      Stage: {STAGE_LABELS[currentStage]}
                    </span>
                    <span className="text-muted-foreground font-mono">
                      {liveProgress?.percentage !== null &&
                      liveProgress?.percentage !== undefined
                        ? `${liveProgress.percentage.toFixed(1)}%`
                        : job.status === 'COMPLETED'
                          ? '100%'
                          : 'Working...'}
                    </span>
                  </div>

                  <Progress
                    value={
                      liveProgress?.percentage ??
                      (job.status === 'COMPLETED' ? 100 : 0)
                    }
                  />

                  <div className="text-muted-foreground grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
                    <div className="flex items-center gap-1.5">
                      <Gauge className="size-3.5" />
                      <span>
                        Speed:{' '}
                        {formatSpeed(liveProgress?.speedBytesPerSec ?? null)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Timer className="size-3.5" />
                      <span>
                        Remaining:{' '}
                        {formatDuration(liveProgress?.etaSeconds ?? null)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <ArrowDownToLine className="size-3.5" />
                      <span>
                        Transferred:{' '}
                        {liveProgress?.downloadedBytes !== null &&
                        liveProgress?.downloadedBytes !== undefined
                          ? formatBytes(liveProgress.downloadedBytes)
                          : '—'}
                        {liveProgress?.totalBytes
                          ? ` / ${formatBytes(liveProgress.totalBytes)}`
                          : ''}
                      </span>
                    </div>
                  </div>

                  {(job.status === 'FAILED' || job.status === 'CANCELLED') &&
                  job.error ? (
                    <p className="text-destructive text-sm">
                      {job.error.message}
                    </p>
                  ) : null}

                  {job.status === 'COMPLETED' && job.result ? (
                    <div className="space-y-4 border-t pt-3">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <CheckCircle2 className="size-4 text-emerald-600" />
                        <span className="font-medium">
                          Verified via FFprobe
                        </span>
                        <Badge variant="outline">{job.result.remuxMode}</Badge>
                        <Badge variant="secondary">
                          {formatBytes(job.result.probed.fileSizeBytes)}
                        </Badge>
                        {job.result.probed.videoStreams[0] ? (
                          <Badge variant="outline">
                            {job.result.probed.videoStreams[0].width}x
                            {job.result.probed.videoStreams[0].height}{' '}
                            {job.result.probed.videoStreams[0].codec}
                          </Badge>
                        ) : null}
                        {job.result.probed.audioStreams[0] ? (
                          <Badge variant="outline">
                            {job.result.probed.audioStreams[0].codec}
                          </Badge>
                        ) : null}
                      </div>

                      {job.result.probed.hasVideo ? (
                        <video
                          controls
                          preload="metadata"
                          src={`${job.result.downloadUrl}?disposition=inline`}
                          className="max-h-64 w-full rounded-md bg-black"
                        />
                      ) : job.result.probed.hasAudio ? (
                        <audio
                          controls
                          preload="metadata"
                          src={`${job.result.downloadUrl}?disposition=inline`}
                          className="w-full"
                        />
                      ) : null}

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <a
                          href={job.result.downloadUrl}
                          download={job.result.fileName}
                          className="bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-9 items-center gap-2 rounded-md px-4 text-sm font-medium transition-colors"
                        >
                          <ArrowDownToLine className="size-4" />
                          Save {job.result.fileName}
                        </a>
                        <span className="text-muted-foreground text-xs">
                          Expires:{' '}
                          {new Date(job.result.expiresAt).toLocaleTimeString()}
                        </span>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </main>
  );
}
