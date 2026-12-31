'use client';

import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useMutation } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowDownToLine,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  Film,
  Gauge,
  HardDrive,
  Image as ImageIcon,
  Link2,
  Loader2,
  Music,
  Play,
  Shield,
  Timer,
  Wrench,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import { AuthorizedMediaPanel } from '@/components/authorized-media-panel';
import { HomepageSections } from '@/components/homepage-sections';
import {
  type MediaToolId,
  MediaToolsPanel,
} from '@/components/media-tools-panel';
import { ThemeToggle } from '@/components/theme-toggle';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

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

interface MediaFormatInfo {
  formatId: string;
  ext: string;
  height: number | null;
  hasVideo: boolean;
  hasAudio: boolean;
  filesize: number | null;
  filesizeApprox: number | null;
}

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
  formats: MediaFormatInfo[];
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

const PLATFORM_OPTIONS = [
  {
    value: 'auto',
    label: 'Auto-detect',
    placeholder:
      'Paste a YouTube, TikTok, Instagram, X, PeerTube, or SoundCloud URL...',
  },
  {
    value: 'youtube',
    label: 'YouTube',
    placeholder: 'https://www.youtube.com/watch?v=...',
  },
  {
    value: 'tiktok',
    label: 'TikTok',
    placeholder: 'https://www.tiktok.com/@username/video/...',
  },
  {
    value: 'instagram',
    label: 'Instagram',
    placeholder: 'https://www.instagram.com/reel/...',
  },
  {
    value: 'x',
    label: 'X (Twitter)',
    placeholder: 'https://x.com/username/status/...',
  },
  {
    value: 'dailymotion',
    label: 'Dailymotion',
    placeholder: 'https://www.dailymotion.com/video/...',
  },
  {
    value: 'peertube',
    label: 'PeerTube',
    placeholder: 'https://video.blender.org/videos/watch/...',
  },
  {
    value: 'soundcloud',
    label: 'SoundCloud',
    placeholder: 'https://soundcloud.com/artist/track',
  },
  {
    value: 'vimeo',
    label: 'Vimeo (OAuth)',
    placeholder: 'https://vimeo.com/...',
  },
] as const;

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
    return '—';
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

function AnalysisSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Analyzing media URL"
      className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]"
    >
      <div className="bg-card space-y-5 rounded-xl border p-5">
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <Skeleton className="h-5 w-20 rounded-full" />
            <Skeleton className="h-5 w-16 rounded-full" />
            <Skeleton className="h-4 w-28" />
          </div>
          <Skeleton className="h-5 w-4/5" />
        </div>
        <Separator />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Skeleton className="h-9 w-40 rounded-lg" />
          <div className="flex gap-2">
            <Skeleton className="h-8 w-16" />
            <Skeleton className="h-8 w-16" />
            <Skeleton className="h-8 w-16" />
          </div>
        </div>
        <div className="space-y-2">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
        <div className="flex items-center justify-between border-t pt-4">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-9 w-36" />
        </div>
      </div>

      <div className="bg-card space-y-3 rounded-xl border p-4">
        <div className="flex items-center justify-between">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
        <Skeleton className="aspect-video w-full rounded-lg" />
        <Skeleton className="h-4 w-3/4" />
      </div>
    </div>
  );
}

export interface GraboraWorkspaceProps {
  initialPlatform?: string;
  initialTab?: 'public' | 'tools' | 'authorized';
  initialTool?: MediaToolId;
  heroTitle?: string;
  heroDescription?: string;
  breadcrumbSlot?: ReactNode;
  belowFoldSlot?: ReactNode;
  hideHomepageSections?: boolean;
}

export function GraboraWorkspace({
  initialPlatform = 'auto',
  initialTab = 'public',
  initialTool = 'video-to-mp3',
  heroTitle = 'Social media video & audio downloader',
  heroDescription = 'Analyze real streams, preview inline, and download FFprobe-verified files with lossless FFmpeg remuxing.',
  breadcrumbSlot,
  belowFoldSlot,
  hideHomepageSections = false,
}: GraboraWorkspaceProps = {}) {
  const urlInputRef = useRef<HTMLInputElement>(null);
  const [workspaceTab, setWorkspaceTab] = useState<
    'public' | 'tools' | 'authorized'
  >(initialTab);
  const [selectedToolId, setSelectedToolId] =
    useState<MediaToolId>(initialTool);
  const [selectedPlatform, setSelectedPlatform] =
    useState<string>(initialPlatform);
  const [url, setUrl] = useState('');
  const [metadata, setMetadata] = useState<ExtractedMediaMetadata | null>(null);
  const [mediaMode, setMediaMode] = useState<'video' | 'audio'>('video');
  const [selectedFormat, setSelectedFormat] = useState<OutputFormat>('mp4');
  const [selectedQuality, setSelectedQuality] = useState<'original' | number>(
    'original',
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [job, setJob] = useState<DownloadJobSummary | null>(null);
  const [liveProgress, setLiveProgress] =
    useState<DownloadProgressEvent | null>(null);
  const [previewPlaybackFailed, setPreviewPlaybackFailed] = useState(false);
  const [thumbnailFailed, setThumbnailFailed] = useState(false);

  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

  const currentPlatformOption =
    PLATFORM_OPTIONS.find((p) => p.value === selectedPlatform) ??
    PLATFORM_OPTIONS[0];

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

  const estimatedFileSizeBytes = useMemo(() => {
    if (!metadata) {
      return null;
    }

    if (mediaMode === 'audio') {
      const audioFmt = metadata.formats.find(
        (f) => f.hasAudio && !f.hasVideo && f.ext === selectedFormat,
      );
      const anyAudio = metadata.formats.find((f) => f.hasAudio && !f.hasVideo);
      return (
        audioFmt?.filesize ??
        audioFmt?.filesizeApprox ??
        anyAudio?.filesize ??
        anyAudio?.filesizeApprox ??
        null
      );
    }

    const targetOption =
      selectedQuality === 'original'
        ? genuineHeights[0]
        : genuineHeights.find((opt) => opt.height === selectedQuality);

    if (!targetOption) {
      return null;
    }

    const videoBytes = targetOption.filesize;
    if (videoBytes === null) {
      return null;
    }

    if (!targetOption.requiresMerge) {
      return videoBytes;
    }

    const bestAudio = metadata.formats
      .filter((f) => f.hasAudio && !f.hasVideo)
      .sort(
        (a, b) =>
          (b.filesize ?? b.filesizeApprox ?? 0) -
          (a.filesize ?? a.filesizeApprox ?? 0),
      )[0];

    const audioBytes = bestAudio?.filesize ?? bestAudio?.filesizeApprox ?? 0;
    return videoBytes + audioBytes;
  }, [genuineHeights, mediaMode, metadata, selectedFormat, selectedQuality]);

  const extractMutation = useMutation({
    mutationFn: async (targetUrl: string) => {
      const response = await fetch(`${apiUrl}/api/media/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl }),
      });

      const payload = (await response.json()) as
        ExtractedMediaMetadata | ApiErrorResponse;

      if (!response.ok) {
        const errPayload = payload as ApiErrorResponse;
        throw new Error(
          errPayload.error?.message ??
            errPayload.message ??
            `Extraction failed (HTTP ${response.status})`,
        );
      }

      return payload as ExtractedMediaMetadata;
    },
    onSuccess: (extracted) => {
      setMetadata(extracted);
      setSelectedPlatform(
        PLATFORM_OPTIONS.some((p) => p.value === extracted.platform)
          ? extracted.platform
          : 'auto',
      );
      if (extracted.availableVideoFormats.length > 0) {
        setMediaMode('video');
        setSelectedFormat(extracted.availableVideoFormats[0] ?? 'mp4');
      } else if (extracted.availableAudioFormats.length > 0) {
        setMediaMode('audio');
        setSelectedFormat(extracted.availableAudioFormats[0] ?? 'mp3');
      }
      setSelectedQuality(
        extracted.supportsOriginalQuality
          ? 'original'
          : (extracted.resolutions[0]?.height ?? 'original'),
      );
      toast.success(`Analyzed ${extracted.platform} media`);
    },
    onError: (err: Error) => {
      setErrorMessage(err.message);
      toast.error(err.message);
    },
  });

  const enqueueMutation = useMutation({
    mutationFn: async () => {
      if (!metadata) {
        throw new Error('Analyze a URL first');
      }
      const response = await fetch(`${apiUrl}/api/downloads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: metadata.sourceUrl,
          mode: mediaMode,
          format: selectedFormat,
          ...(mediaMode === 'video' ? { quality: selectedQuality } : {}),
        }),
      });

      const payload = (await response.json()) as
        DownloadJobSummary | ApiErrorResponse;

      if (!response.ok) {
        const errPayload = payload as ApiErrorResponse;
        throw new Error(
          errPayload.error?.message ??
            errPayload.message ??
            `Failed to start download (HTTP ${response.status})`,
        );
      }

      return payload as DownloadJobSummary;
    },
    onSuccess: (created) => {
      setLiveProgress(null);
      setJob(created);
    },
    onError: (err: Error) => {
      setErrorMessage(err.message);
      toast.error(err.message);
    },
  });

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
          toast.success('Download ready and verified with FFprobe.');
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
          if (parsed.error?.message) {
            toast.error(parsed.error.message);
          }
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
          toast.info('Download cancelled.');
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

  function handleAnalyzeSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = url.trim();
    if (!trimmed) {
      toast.error('Paste a valid public video or audio URL.');
      return;
    }

    setErrorMessage(null);
    setMetadata(null);
    setJob(null);
    setLiveProgress(null);
    setPreviewPlaybackFailed(false);
    setThumbnailFailed(false);
    extractMutation.mutate(trimmed);
  }

  async function handlePasteClipboard() {
    if (!navigator.clipboard?.readText) {
      toast.info('Clipboard access is unavailable; paste with Ctrl+V.');
      return;
    }
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) {
        setUrl(text.trim());
        toast.success('URL pasted from clipboard');
      } else {
        toast.info('Clipboard is empty');
      }
    } catch {
      toast.info('Clipboard permission denied; paste with Ctrl+V.');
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
      toast.error('Failed to send cancellation request');
    }
  }

  function handleModeSwitch(nextMode: 'video' | 'audio') {
    setMediaMode(nextMode);
    if (!metadata) {
      return;
    }
    if (nextMode === 'video' && metadata.availableVideoFormats[0]) {
      setSelectedFormat(metadata.availableVideoFormats[0]);
    } else if (nextMode === 'audio' && metadata.availableAudioFormats[0]) {
      setSelectedFormat(metadata.availableAudioFormats[0]);
    }
  }

  function handleSelectPlatformFromSection(platform: string) {
    if (platform === 'vimeo') {
      setWorkspaceTab('authorized');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setWorkspaceTab('public');
    setSelectedPlatform(
      PLATFORM_OPTIONS.some((p) => p.value === platform) ? platform : 'auto',
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => urlInputRef.current?.focus(), 250);
  }

  function handleSelectTool(toolId: MediaToolId) {
    setSelectedToolId(toolId);
    setWorkspaceTab('tools');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleTabChange(value: string) {
    if (value === 'authorized' || value === 'tools' || value === 'public') {
      setWorkspaceTab(value);
    } else {
      setWorkspaceTab('public');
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

  const qualitySelectValue =
    selectedQuality === 'original' ? 'original' : String(selectedQuality);

  return (
    <div className="flex min-h-screen flex-col">
      {/* Clean Header */}
      <header className="bg-card/85 sticky top-0 z-30 border-b backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2.5">
              <div className="bg-primary text-primary-foreground flex size-7 items-center justify-center rounded-md">
                <ArrowDownToLine className="size-4" />
              </div>
              <span className="text-sm font-semibold tracking-tight">
                Grabora
              </span>
            </Link>

            <nav
              aria-label="Primary navigation"
              className="hidden items-center gap-4 text-xs md:flex"
            >
              <Link
                href="/downloaders"
                className="text-muted-foreground hover:text-foreground transition-colors"
              >
                Downloaders
              </Link>
              <Link
                href="/tools"
                className="text-muted-foreground hover:text-foreground transition-colors"
              >
                Media Tools
              </Link>
              <a
                href="#how-it-works"
                className="text-muted-foreground hover:text-foreground transition-colors"
              >
                How It Works
              </a>
              <a
                href="#faq"
                className="text-muted-foreground hover:text-foreground transition-colors"
              >
                FAQs
              </a>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <Tabs value={workspaceTab} onValueChange={handleTabChange}>
              <TabsList className="h-8">
                <TabsTrigger value="public">Downloader</TabsTrigger>
                <TabsTrigger value="tools" className="gap-1">
                  <Wrench className="size-3" />
                  Tools
                </TabsTrigger>
                <TabsTrigger value="authorized" className="gap-1">
                  <Shield className="size-3" />
                  Authorized
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-8 sm:px-6 sm:py-10">
        {breadcrumbSlot ? <div className="mb-4">{breadcrumbSlot}</div> : null}
        <Tabs
          value={workspaceTab}
          onValueChange={handleTabChange}
          className="space-y-6"
        >
          <TabsContent value="public" className="space-y-6">
            {/* Above-the-Fold Downloader */}
            <section
              id="downloader"
              aria-labelledby="downloader-heading"
              className="space-y-4"
            >
              <div className="space-y-1">
                <h1
                  id="downloader-heading"
                  className="text-xl font-semibold tracking-[-0.025em] sm:text-2xl"
                >
                  {heroTitle}
                </h1>
                <p className="text-muted-foreground text-sm">
                  {heroDescription}
                </p>
              </div>

              <form
                onSubmit={handleAnalyzeSubmit}
                className="bg-card flex flex-col gap-2 rounded-xl border p-2 md:flex-row md:items-center"
              >
                <Select
                  value={selectedPlatform}
                  onValueChange={(val) => {
                    setSelectedPlatform(val);
                    if (val === 'vimeo') {
                      toast.info(
                        'Vimeo requires official OAuth — use the Authorized tab for private Vimeo videos.',
                      );
                    }
                  }}
                >
                  <SelectTrigger
                    aria-label="Select platform"
                    className="h-10 w-full shrink-0 md:w-44"
                  >
                    <SelectValue placeholder="Platform" />
                  </SelectTrigger>
                  <SelectContent>
                    {PLATFORM_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <div className="relative flex flex-1 items-center">
                  <Link2 className="text-muted-foreground pointer-events-none absolute left-3 size-4" />
                  <Input
                    ref={urlInputRef}
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder={currentPlatformOption.placeholder}
                    aria-label="Media URL"
                    className="h-10 pr-20 pl-9"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => void handlePasteClipboard()}
                    aria-label="Paste URL from clipboard"
                    className="text-muted-foreground hover:text-foreground absolute right-1.5 h-7 gap-1 px-2 text-xs"
                  >
                    <ClipboardPaste className="size-3.5" />
                    Paste
                  </Button>
                </div>

                <Button
                  type="submit"
                  disabled={extractMutation.isPending}
                  className="min-h-10 shrink-0 gap-2 px-5"
                >
                  {extractMutation.isPending ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Analyzing
                    </>
                  ) : (
                    <>
                      <ArrowDownToLine className="size-4" />
                      Analyze
                    </>
                  )}
                </Button>
              </form>

              {errorMessage ? (
                <div
                  role="alert"
                  className="border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-xs"
                >
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              ) : null}
            </section>

            {/* Skeleton Loading State */}
            {extractMutation.isPending ? <AnalysisSkeleton /> : null}

            {/* Analysis Output: Real Video Preview, Thumbnail, Title, Duration, Quality/Format Selectors, Size, Download */}
            {metadata && !extractMutation.isPending ? (
              <motion.section
                aria-label="Analyzed media details"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
                className="space-y-4"
              >
                <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
                  {/* Left: Title, Thumbnail + Duration Header, Quality & Format Selectors, Estimated File Size, Download */}
                  <div className="bg-card flex flex-col justify-between rounded-xl border">
                    <div>
                      <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start">
                        {!thumbnailFailed && effectiveThumbnail ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={effectiveThumbnail}
                            alt={metadata.title || 'Media thumbnail'}
                            onError={() => setThumbnailFailed(true)}
                            className="aspect-video w-full shrink-0 rounded-lg border object-cover sm:w-36"
                          />
                        ) : null}

                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge className="capitalize">
                              {metadata.platform}
                            </Badge>
                            <Badge
                              variant="outline"
                              className="gap-1 font-mono text-[11px]"
                            >
                              <Clock className="size-3" />
                              {formatDuration(metadata.durationSeconds)}
                            </Badge>
                            {metadata.uploader ? (
                              <span className="text-muted-foreground truncate text-xs">
                                {metadata.uploader}
                              </span>
                            ) : null}
                          </div>
                          <h2 className="text-base leading-snug font-semibold tracking-tight">
                            {metadata.title || 'Untitled media'}
                          </h2>
                        </div>
                      </div>

                      <Separator />

                      <div className="space-y-5 p-5">
                        {/* Format Selector */}
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div className="space-y-1.5">
                            <label className="text-xs font-medium">
                              Media Type
                            </label>
                            <Tabs
                              value={mediaMode}
                              onValueChange={(v) =>
                                handleModeSwitch(
                                  v === 'audio' ? 'audio' : 'video',
                                )
                              }
                            >
                              <TabsList className="w-full">
                                <TabsTrigger
                                  value="video"
                                  disabled={
                                    metadata.availableVideoFormats.length === 0
                                  }
                                  className="gap-1.5"
                                >
                                  <Film className="size-3.5" />
                                  Video
                                </TabsTrigger>
                                <TabsTrigger
                                  value="audio"
                                  disabled={
                                    metadata.availableAudioFormats.length === 0
                                  }
                                  className="gap-1.5"
                                >
                                  <Music className="size-3.5" />
                                  Audio
                                </TabsTrigger>
                              </TabsList>
                            </Tabs>
                          </div>

                          <div className="space-y-1.5">
                            <label className="text-xs font-medium">
                              Output Format
                            </label>
                            <Select
                              value={selectedFormat}
                              onValueChange={(val) =>
                                setSelectedFormat(val as OutputFormat)
                              }
                            >
                              <SelectTrigger
                                aria-label="Select output format"
                                className="w-full font-mono uppercase"
                              >
                                <SelectValue placeholder="Format" />
                              </SelectTrigger>
                              <SelectContent>
                                {(mediaMode === 'video'
                                  ? metadata.availableVideoFormats
                                  : metadata.availableAudioFormats
                                ).map((fmt) => (
                                  <SelectItem
                                    key={fmt}
                                    value={fmt}
                                    className="font-mono uppercase"
                                  >
                                    {fmt.toUpperCase()}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        </div>

                        {/* Quality Selector (genuine source resolutions only) */}
                        {mediaMode === 'video' && metadata.hasVideo ? (
                          <div className="space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="text-xs font-medium">
                                Quality Selector
                              </label>
                              <span className="text-muted-foreground font-mono text-[11px]">
                                {genuineHeights.length} genuine resolution(s)
                              </span>
                            </div>

                            <Select
                              value={qualitySelectValue}
                              onValueChange={(val) =>
                                setSelectedQuality(
                                  val === 'original' ? 'original' : Number(val),
                                )
                              }
                            >
                              <SelectTrigger
                                aria-label="Select video quality"
                                className="w-full"
                              >
                                <SelectValue placeholder="Select quality" />
                              </SelectTrigger>
                              <SelectContent>
                                {metadata.supportsOriginalQuality ? (
                                  <SelectItem value="original">
                                    Original Quality (Highest available)
                                  </SelectItem>
                                ) : null}
                                {genuineHeights.map((opt) => (
                                  <SelectItem
                                    key={opt.height}
                                    value={String(opt.height)}
                                  >
                                    {opt.label}
                                    {opt.width
                                      ? ` · ${opt.width}x${opt.height}`
                                      : ''}
                                    {opt.filesize
                                      ? ` · ${formatBytes(opt.filesize)}`
                                      : ''}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>

                            <div className="max-h-48 divide-y overflow-y-auto rounded-lg border">
                              {genuineHeights.map((option) => {
                                const isSelected =
                                  selectedQuality === option.height;
                                return (
                                  <button
                                    key={option.height}
                                    type="button"
                                    onClick={() =>
                                      setSelectedQuality(option.height)
                                    }
                                    className={`hover:bg-accent/60 flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                                      isSelected ? 'bg-primary/8' : ''
                                    }`}
                                  >
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-mono font-medium tabular-nums">
                                        {option.label}
                                      </span>
                                      {option.width ? (
                                        <span className="text-muted-foreground font-mono text-[11px] tabular-nums">
                                          {option.width}x{option.height}
                                        </span>
                                      ) : null}
                                      {option.vcodec ? (
                                        <Badge
                                          variant="outline"
                                          className="font-mono text-[10px]"
                                        >
                                          {option.vcodec.split('.')[0]}
                                        </Badge>
                                      ) : null}
                                      {option.requiresMerge ? (
                                        <span className="text-muted-foreground text-[11px]">
                                          FFmpeg merge
                                        </span>
                                      ) : null}
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <span className="text-muted-foreground font-mono text-[11px] tabular-nums">
                                        {formatBytes(option.filesize)}
                                      </span>
                                      {isSelected ? (
                                        <Check className="text-primary size-3.5" />
                                      ) : null}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div className="bg-muted/40 flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3.5">
                      <div className="text-muted-foreground flex items-center gap-2 font-mono text-xs">
                        <HardDrive className="size-3.5" />
                        <span>
                          Estimated size:{' '}
                          <strong className="text-foreground font-medium">
                            {estimatedFileSizeBytes !== null
                              ? formatBytes(estimatedFileSizeBytes)
                              : 'Calculated on merge'}
                          </strong>
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {isJobActive ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void handleCancelDownload()}
                            className="gap-1"
                          >
                            <X className="size-3.5" />
                            Cancel
                          </Button>
                        ) : null}

                        <Button
                          type="button"
                          disabled={enqueueMutation.isPending || isJobActive}
                          onClick={() => enqueueMutation.mutate()}
                          className="min-h-10 gap-2 sm:min-h-9"
                        >
                          {enqueueMutation.isPending || isJobActive ? (
                            <>
                              <Loader2 className="size-4 animate-spin" />
                              {STAGE_LABELS[currentStage]}
                            </>
                          ) : (
                            <>
                              <ArrowDownToLine className="size-4" />
                              Download {selectedFormat.toUpperCase()}
                            </>
                          )}
                        </Button>
                      </div>
                    </div>
                  </div>

                  {/* Right: Authorized Video/Audio Preview + Thumbnail Fallback */}
                  <aside className="bg-card flex flex-col justify-between rounded-xl border p-4">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-xs font-medium">
                          {canPlayInlinePreview ? (
                            <>
                              <Play className="size-3.5" />
                              Real Stream Preview
                            </>
                          ) : (
                            <>
                              <ImageIcon className="size-3.5" />
                              Thumbnail Preview
                            </>
                          )}
                        </span>
                        <Badge
                          variant="outline"
                          className="font-mono text-[10px]"
                        >
                          {previewPlaybackFailed
                            ? 'thumbnail-only'
                            : (metadata.preview?.kind ?? 'thumbnail-only')}
                        </Badge>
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
                          className="aspect-video w-full rounded-lg border bg-black object-contain"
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
                              className="aspect-video w-full rounded-lg border object-cover"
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
                        <div className="space-y-2.5">
                          {!thumbnailFailed && effectiveThumbnail ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={effectiveThumbnail}
                              alt={metadata.title || 'Media thumbnail'}
                              onError={() => setThumbnailFailed(true)}
                              className="aspect-video w-full rounded-lg border object-cover"
                            />
                          ) : (
                            <div className="text-muted-foreground flex aspect-video items-center justify-center rounded-lg border border-dashed text-xs">
                              Thumbnail unavailable
                            </div>
                          )}
                          <p className="text-muted-foreground text-xs leading-relaxed">
                            {previewPlaybackFailed
                              ? 'Inline playback failed in this browser; showing thumbnail-only fallback.'
                              : (metadata.preview?.reason ??
                                'Inline playback unavailable for this stream; showing thumbnail-only fallback.')}
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="text-muted-foreground mt-4 border-t pt-3 text-[11px]">
                      HTTP Range (206 Partial Content) enabled for seeking.
                    </div>
                  </aside>
                </div>

                {/* Live SSE Job Progress Bar */}
                {job ? (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.14 }}
                    className="bg-card space-y-3 rounded-xl border p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={
                            job.status === 'FAILED' ||
                            job.status === 'CANCELLED'
                              ? 'destructive'
                              : 'secondary'
                          }
                        >
                          {STAGE_LABELS[currentStage]}
                        </Badge>
                        {liveProgress?.streamLabel ? (
                          <span className="text-muted-foreground font-mono text-xs">
                            {liveProgress.streamLabel}
                          </span>
                        ) : null}
                      </div>

                      <span className="font-mono text-xs tabular-nums">
                        {liveProgress?.percentage !== null &&
                        liveProgress?.percentage !== undefined
                          ? `${liveProgress.percentage.toFixed(1)}%`
                          : job.status === 'COMPLETED'
                            ? '100%'
                            : 'Active'}
                      </span>
                    </div>

                    <Progress
                      value={
                        liveProgress?.percentage ??
                        (job.status === 'COMPLETED' ? 100 : 0)
                      }
                    />

                    <div className="text-muted-foreground grid grid-cols-1 gap-2 font-mono text-xs tabular-nums sm:grid-cols-3">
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
                          ETA:{' '}
                          {formatDuration(liveProgress?.etaSeconds ?? null)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <ArrowDownToLine className="size-3.5" />
                        <span>
                          Data:{' '}
                          {formatBytes(liveProgress?.downloadedBytes ?? null)}
                          {liveProgress?.totalBytes
                            ? ` / ${formatBytes(liveProgress.totalBytes)}`
                            : ''}
                        </span>
                      </div>
                    </div>

                    {(job.status === 'FAILED' || job.status === 'CANCELLED') &&
                    job.error ? (
                      <p className="text-destructive text-xs">
                        {job.error.message}
                      </p>
                    ) : null}

                    {job.status === 'COMPLETED' && job.result ? (
                      <div className="space-y-4 border-t pt-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <CheckCircle2 className="size-4 text-emerald-600" />
                            <span className="font-medium">
                              FFprobe verified
                            </span>
                            <Badge
                              variant="outline"
                              className="font-mono text-[11px]"
                            >
                              {job.result.remuxMode}
                            </Badge>
                            <Badge
                              variant="secondary"
                              className="font-mono text-[11px]"
                            >
                              {formatBytes(job.result.probed.fileSizeBytes)}
                            </Badge>
                            {job.result.probed.videoStreams[0] ? (
                              <Badge
                                variant="outline"
                                className="font-mono text-[11px]"
                              >
                                {job.result.probed.videoStreams[0].width}x
                                {job.result.probed.videoStreams[0].height}{' '}
                                {job.result.probed.videoStreams[0].codec}
                              </Badge>
                            ) : null}
                            {job.result.probed.audioStreams[0] ? (
                              <Badge
                                variant="outline"
                                className="font-mono text-[11px]"
                              >
                                {job.result.probed.audioStreams[0].codec}
                              </Badge>
                            ) : null}
                          </div>

                          <div className="flex items-center gap-3">
                            <span className="text-muted-foreground font-mono text-[11px]">
                              Expires{' '}
                              {new Date(
                                job.result.expiresAt,
                              ).toLocaleTimeString()}
                            </span>
                            <a
                              href={job.result.downloadUrl}
                              download={job.result.fileName}
                              className="bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-9 items-center gap-1.5 rounded-md px-4 text-xs font-medium transition-colors"
                            >
                              <ArrowDownToLine className="size-3.5" />
                              Save File
                            </a>
                          </div>
                        </div>

                        {job.result.probed.hasVideo ? (
                          <video
                            controls
                            preload="metadata"
                            src={`${job.result.downloadUrl}?disposition=inline`}
                            className="max-h-64 w-full rounded-lg border bg-black"
                          />
                        ) : job.result.probed.hasAudio ? (
                          <audio
                            controls
                            preload="metadata"
                            src={`${job.result.downloadUrl}?disposition=inline`}
                            className="w-full"
                          />
                        ) : null}
                      </div>
                    ) : null}
                  </motion.div>
                ) : null}
              </motion.section>
            ) : null}

            {!hideHomepageSections ? (
              <HomepageSections
                apiUrl={apiUrl}
                onSelectPlatform={handleSelectPlatformFromSection}
                onSelectTool={handleSelectTool}
              />
            ) : null}
          </TabsContent>

          <TabsContent value="tools">
            <MediaToolsPanel
              apiUrl={apiUrl}
              selectedTool={selectedToolId}
              onSelectTool={setSelectedToolId}
            />
          </TabsContent>

          <TabsContent value="authorized">
            <AuthorizedMediaPanel apiUrl={apiUrl} />
          </TabsContent>
        </Tabs>

        {belowFoldSlot ? <div className="mt-10">{belowFoldSlot}</div> : null}
      </main>
    </div>
  );
}
