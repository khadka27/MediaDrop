'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  CheckCircle2,
  Clock,
  Film,
  Link2,
  Loader2,
  Music,
  Search,
  Sparkles,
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

interface ResolutionOption {
  label: string;
  width: number;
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

interface DownloadJobSummary {
  jobId: string;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  progress: number;
  format: OutputFormat;
  quality: 'original' | number | null;
  result?: {
    downloadPath: string;
    downloadUrl: string;
    expiresAt: string;
    fileName: string;
    mimeType: string;
    remuxMode: 'lossless-copy' | 'audio-transcode' | 'transcoded';
    probed: ProbedMediaInfo;
  };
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

function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) {
    return 'Unknown';
  }
  const total = Math.round(seconds);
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
  const [isSubmittingDownload, setIsSubmittingDownload] = useState(false);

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
    if (!job || job.status === 'COMPLETED' || job.status === 'FAILED') {
      return;
    }

    const timer = setInterval(() => {
      void (async () => {
        try {
          const response = await fetch(`${apiUrl}/api/downloads/${job.jobId}`);
          if (!response.ok) {
            return;
          }
          const updated = (await response.json()) as DownloadJobSummary;
          setJob(updated);
        } catch {
          // Ignore transient polling failures
        }
      })();
    }, 1000);

    return () => clearInterval(timer);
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
    setIsExtracting(true);

    try {
      const response = await fetch(`${apiUrl}/api/media/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });

      const payload = (await response.json()) as
        | ExtractedMediaMetadata
        | ApiErrorResponse;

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
        | DownloadJobSummary
        | ApiErrorResponse;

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
      setJob(null);
    } catch {
      // Ignore cancel errors
    }
  }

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
            Analyze real media streams, merge audio & video losslessly with
            FFmpeg, and download verified files via expiring links.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Analyze media URL</CardTitle>
            <CardDescription>
              Only genuinely available formats and resolutions for the source
              media will be offered.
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
              <div className="flex flex-col gap-4 sm:flex-row">
                {metadata.thumbnail ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={metadata.thumbnail}
                    alt={metadata.title || 'Media thumbnail'}
                    referrerPolicy="no-referrer"
                    className="h-28 w-full rounded-lg border object-cover sm:w-48"
                  />
                ) : null}
                <div className="min-w-0 flex-1 space-y-2">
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
                  <CardTitle className="line-clamp-2 text-lg leading-snug">
                    {metadata.title || 'Untitled media'}
                  </CardTitle>
                  {metadata.uploader ? (
                    <CardDescription>{metadata.uploader}</CardDescription>
                  ) : null}
                </div>
              </div>
            </CardHeader>

            <CardContent className="space-y-5">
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
                        title={`${option.width}x${option.height} (${option.vcodec ?? 'unknown'})`}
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
                    !selectedFormat ||
                    isSubmittingDownload ||
                    job?.status === 'PENDING' ||
                    job?.status === 'PROCESSING'
                  }
                  onClick={() => void handleStartDownload()}
                  className="gap-2"
                >
                  {isSubmittingDownload ||
                  job?.status === 'PENDING' ||
                  job?.status === 'PROCESSING' ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Preparing {selectedFormat?.toUpperCase()}...
                    </>
                  ) : (
                    <>
                      <ArrowDownToLine className="size-4" />
                      Download {selectedFormat?.toUpperCase()}
                    </>
                  )}
                </Button>

                {job &&
                (job.status === 'PENDING' || job.status === 'PROCESSING') ? (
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
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium">Status: {job.status}</span>
                    <span className="text-muted-foreground">
                      {job.progress}%
                    </span>
                  </div>
                  <Progress value={job.progress} />

                  {job.status === 'FAILED' && job.error ? (
                    <p className="text-destructive text-sm">
                      {job.error.message}
                    </p>
                  ) : null}

                  {job.status === 'COMPLETED' && job.result ? (
                    <div className="space-y-3 pt-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <CheckCircle2 className="size-4 text-emerald-600" />
                        <span className="font-medium">
                          Verified via FFprobe
                        </span>
                        <Badge variant="outline">
                          {job.result.remuxMode}
                        </Badge>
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
