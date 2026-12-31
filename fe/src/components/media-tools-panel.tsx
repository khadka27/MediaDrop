'use client';

import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  FileAudio,
  FileVideo,
  Gauge,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Minimize2,
  Music,
  Scissors,
  Timer,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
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

export type MediaToolId =
  | 'video-to-mp3'
  | 'video-to-mp4'
  | 'video-compressor'
  | 'video-trimmer'
  | 'audio-extractor'
  | 'thumbnail-downloader'
  | 'video-resizer'
  | 'media-format-converter';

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

interface UploadedToolMedia {
  uploadToken: string;
  previewUrl: string;
  fileName: string;
  mimeType: string;
  expiresAt: string;
  probed: ProbedMediaInfo;
}

interface CompletedToolResult {
  tool: MediaToolId;
  downloadPath: string;
  downloadUrl: string;
  expiresAt: string;
  fileName: string;
  mimeType: string;
  remuxMode: string;
  sourceSizeBytes: number;
  probed: ProbedMediaInfo;
}

interface ToolJobSummary {
  jobId: string;
  tool: MediaToolId;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  stage: string;
  progress: number | null;
  toolResult?: CompletedToolResult;
  error?: { message: string };
}

interface ToolProgressEvent {
  jobId: string;
  stage: string;
  percentage: number | null;
  speedBytesPerSec: number | null;
  etaSeconds: number | null;
  toolResult?: CompletedToolResult;
  error?: { message: string };
}

interface ApiErrorPayload {
  error?: { message?: string };
  message?: string;
}

const TOOL_CARDS: Array<{
  id: MediaToolId;
  label: string;
  shortDesc: string;
  icon: typeof Music;
}> = [
  {
    id: 'video-to-mp3',
    label: 'Video to MP3',
    shortDesc: 'Extract clean MP3 audio',
    icon: Music,
  },
  {
    id: 'video-to-mp4',
    label: 'Video to MP4',
    shortDesc: 'Lossless remux / H.264',
    icon: FileVideo,
  },
  {
    id: 'video-compressor',
    label: 'Video Compressor',
    shortDesc: 'Shrink size with CRF',
    icon: Minimize2,
  },
  {
    id: 'video-trimmer',
    label: 'Video Trimmer',
    shortDesc: 'Cut start & end time',
    icon: Scissors,
  },
  {
    id: 'audio-extractor',
    label: 'Audio Extractor',
    shortDesc: 'MP3, M4A, WAV, or OGG',
    icon: FileAudio,
  },
  {
    id: 'thumbnail-downloader',
    label: 'Thumbnail Downloader',
    shortDesc: 'Export JPG/PNG frame',
    icon: ImageIcon,
  },
  {
    id: 'video-resizer',
    label: 'Video Resizer',
    shortDesc: 'Scale 240p to 4K',
    icon: Maximize2,
  },
  {
    id: 'media-format-converter',
    label: 'Format Converter',
    shortDesc: 'MP4, WebM, MKV, MOV, audio',
    icon: ArrowRightLeft,
  },
];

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

export function MediaToolsPanel({
  apiUrl,
  selectedTool,
  onSelectTool,
}: {
  apiUrl: string;
  selectedTool: MediaToolId;
  onSelectTool: (toolId: MediaToolId) => void;
}) {
  const [uploaded, setUploaded] = useState<UploadedToolMedia | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [job, setJob] = useState<ToolJobSummary | null>(null);
  const [liveProgress, setLiveProgress] = useState<ToolProgressEvent | null>(
    null,
  );

  // Tool parameters
  const [bitrate, setBitrate] = useState<128 | 192 | 320>(192);
  const [compressPreset, setCompressPreset] = useState<
    'balanced' | 'compact' | 'high-compression'
  >('balanced');
  const [trimStart, setTrimStart] = useState('0');
  const [trimEnd, setTrimEnd] = useState('5');
  const [trimFormat, setTrimFormat] = useState<
    'mp4' | 'mkv' | 'webm' | 'mp3' | 'm4a'
  >('mp4');
  const [audioFormat, setAudioFormat] = useState<'mp3' | 'm4a' | 'wav' | 'ogg'>(
    'mp3',
  );
  const [thumbTimestamp, setThumbTimestamp] = useState('1');
  const [thumbFormat, setThumbFormat] = useState<'jpg' | 'png'>('jpg');
  const [resizeHeight, setResizeHeight] = useState<
    2160 | 1440 | 1080 | 720 | 480 | 360 | 240
  >(720);
  const [resizeFormat, setResizeFormat] = useState<'mp4' | 'webm' | 'mkv'>(
    'mp4',
  );
  const [convertFormat, setConvertFormat] = useState<
    'mp4' | 'webm' | 'mkv' | 'mov' | 'mp3' | 'm4a' | 'wav' | 'ogg'
  >('mp4');

  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append('file', file);

      const response = await fetch(`${apiUrl}/api/media-tools/upload`, {
        method: 'POST',
        body: formData,
      });

      const payload = (await response.json()) as
        UploadedToolMedia | ApiErrorPayload;

      if (!response.ok) {
        const err = payload as ApiErrorPayload;
        throw new Error(
          err.error?.message ??
            err.message ??
            `Upload failed (HTTP ${response.status})`,
        );
      }

      return payload as UploadedToolMedia;
    },
    onSuccess: (data) => {
      setUploaded(data);
      setJob(null);
      setLiveProgress(null);
      setErrorMessage(null);
      if (data.probed.durationSeconds && data.probed.durationSeconds > 0) {
        const dur = Math.max(
          0.5,
          Number(data.probed.durationSeconds.toFixed(1)),
        );
        setTrimStart('0');
        setTrimEnd(String(Math.min(10, dur)));
        setThumbTimestamp(String(Math.min(1, Math.floor(dur / 2))));
      }
      toast.success(`Uploaded & verified "${data.fileName}"`);
    },
    onError: (err: Error) => {
      setErrorMessage(err.message);
      toast.error(err.message);
    },
  });

  const runToolMutation = useMutation({
    mutationFn: async () => {
      if (!uploaded) {
        throw new Error('Upload a media file first.');
      }

      let body: Record<string, unknown>;
      switch (selectedTool) {
        case 'video-to-mp3':
          body = {
            uploadToken: uploaded.uploadToken,
            tool: 'video-to-mp3',
            audioBitrateKbps: bitrate,
          };
          break;
        case 'video-to-mp4':
          body = { uploadToken: uploaded.uploadToken, tool: 'video-to-mp4' };
          break;
        case 'video-compressor':
          body = {
            uploadToken: uploaded.uploadToken,
            tool: 'video-compressor',
            preset: compressPreset,
          };
          break;
        case 'video-trimmer':
          body = {
            uploadToken: uploaded.uploadToken,
            tool: 'video-trimmer',
            startSeconds: Number(trimStart),
            endSeconds: Number(trimEnd),
            outputFormat: trimFormat,
          };
          break;
        case 'audio-extractor':
          body = {
            uploadToken: uploaded.uploadToken,
            tool: 'audio-extractor',
            outputFormat: audioFormat,
            audioBitrateKbps: bitrate,
          };
          break;
        case 'thumbnail-downloader':
          body = {
            uploadToken: uploaded.uploadToken,
            tool: 'thumbnail-downloader',
            timestampSeconds: Number(thumbTimestamp),
            imageFormat: thumbFormat,
          };
          break;
        case 'video-resizer':
          body = {
            uploadToken: uploaded.uploadToken,
            tool: 'video-resizer',
            targetHeight: resizeHeight,
            outputFormat: resizeFormat,
          };
          break;
        case 'media-format-converter':
          body = {
            uploadToken: uploaded.uploadToken,
            tool: 'media-format-converter',
            targetFormat: convertFormat,
          };
          break;
      }

      const response = await fetch(`${apiUrl}/api/media-tools/jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const payload = (await response.json()) as
        ToolJobSummary | ApiErrorPayload;

      if (!response.ok) {
        const err = payload as ApiErrorPayload;
        throw new Error(
          err.error?.message ??
            err.message ??
            `Failed to start tool (HTTP ${response.status})`,
        );
      }

      return payload as ToolJobSummary;
    },
    onSuccess: (created) => {
      setErrorMessage(null);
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
      `${apiUrl}/api/media-tools/jobs/${job.jobId}/events`,
    );

    const onEvent = (raw: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(raw.data) as ToolProgressEvent;
        setLiveProgress(parsed);

        if (parsed.stage === 'completed') {
          setJob((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'COMPLETED',
                  stage: 'completed',
                  progress: 100,
                  toolResult: parsed.toolResult,
                }
              : prev,
          );
          toast.success('Media tool completed and verified with FFprobe.');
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
            setErrorMessage(parsed.error.message);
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
          toast.info('Processing cancelled.');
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
        // Ignore malformed SSE event
      }
    };

    eventSource.addEventListener('progress', onEvent);
    eventSource.onmessage = onEvent;

    return () => {
      eventSource.removeEventListener('progress', onEvent);
      eventSource.close();
    };
  }, [apiUrl, job]);

  async function handleCancel() {
    if (!job) {
      return;
    }
    await fetch(`${apiUrl}/api/media-tools/jobs/${job.jobId}/cancel`, {
      method: 'POST',
    }).catch(() => undefined);
  }

  const isRunning = job?.status === 'PENDING' || job?.status === 'PROCESSING';

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
          FFmpeg Media Tools
        </h2>
        <p className="text-muted-foreground text-sm">
          Upload video or audio, preview locally over HTTP Range, process with
          real-time FFmpeg progress over SSE, and download verified outputs.
        </p>
      </div>

      {/* Tool Selector Grid */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {TOOL_CARDS.map((tool) => {
          const Icon = tool.icon;
          const active = selectedTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => onSelectTool(tool.id)}
              className={`hover:bg-accent/60 focus-visible:ring-ring/40 flex flex-col gap-1.5 rounded-xl border p-3.5 text-left transition-colors outline-none focus-visible:ring-[3px] cursor-pointer ${
                active ? 'border-primary bg-primary/6' : 'bg-card'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <Icon
                  className={`size-4 ${
                    active ? 'text-primary' : 'text-muted-foreground'
                  }`}
                />
                {active ? <Badge className="text-[10px]">Active</Badge> : null}
              </div>
              <span className="text-xs font-semibold">{tool.label}</span>
              <span className="text-muted-foreground text-[11px]">
                {tool.shortDesc}
              </span>
            </button>
          );
        })}
      </div>

      {/* Upload & Preview Workspace */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="bg-card flex flex-col justify-between rounded-xl border">
          <div className="space-y-5 p-5">
            {/* Step 1: Upload File */}
            <div className="space-y-2">
              <label className="text-xs font-medium">
                1. Upload Media File (MP4, MOV, MKV, WebM, MP3, M4A, WAV, OGG)
              </label>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Input
                  type="file"
                  accept=".mp4,.mov,.mkv,.webm,.avi,.flv,.m4v,.mp3,.m4a,.wav,.ogg,.flac,.aac"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      if (file.size > 500 * 1024 * 1024) {
                        toast.error('File exceeds the 500 MB upload limit.');
                        return;
                      }
                      uploadMutation.mutate(file);
                    }
                  }}
                />
                {uploadMutation.isPending ? (
                  <Badge variant="secondary" className="gap-1.5 py-1.5">
                    <Loader2 className="size-3.5 animate-spin" />
                    Probing...
                  </Badge>
                ) : null}
              </div>
            </div>

            <Separator />

            {/* Step 2: Tool Parameters */}
            <div className="space-y-3">
              <span className="text-xs font-medium">
                2. Configure{' '}
                {TOOL_CARDS.find((t) => t.id === selectedTool)?.label}
              </span>

              {selectedTool === 'video-to-mp3' ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-muted-foreground text-xs">
                    MP3 Bitrate:
                  </span>
                  {([128, 192, 320] as const).map((kbps) => (
                    <Button
                      key={kbps}
                      type="button"
                      size="sm"
                      variant={bitrate === kbps ? 'default' : 'outline'}
                      onClick={() => setBitrate(kbps)}
                      className="font-mono"
                    >
                      {kbps} kbps
                    </Button>
                  ))}
                </div>
              ) : null}

              {selectedTool === 'video-to-mp4' ? (
                <p className="text-muted-foreground text-xs">
                  Remuxes H.264/HEVC/AV1 + AAC streams losslessly (-c copy
                  +faststart) or transcodes cleanly if source codecs are
                  incompatible.
                </p>
              ) : null}

              {selectedTool === 'video-compressor' ? (
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ['balanced', 'Balanced (CRF 24)'],
                      ['compact', 'Compact (CRF 28)'],
                      ['high-compression', 'Smallest (CRF 32)'],
                    ] as const
                  ).map(([val, label]) => (
                    <Button
                      key={val}
                      type="button"
                      size="sm"
                      variant={compressPreset === val ? 'default' : 'outline'}
                      onClick={() => setCompressPreset(val)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              ) : null}

              {selectedTool === 'video-trimmer' ? (
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <label className="text-muted-foreground text-xs">
                      Start (sec)
                    </label>
                    <Input
                      type="number"
                      min={0}
                      step="0.1"
                      value={trimStart}
                      onChange={(e) => setTrimStart(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-muted-foreground text-xs">
                      End (sec)
                    </label>
                    <Input
                      type="number"
                      min={0.1}
                      step="0.1"
                      value={trimEnd}
                      onChange={(e) => setTrimEnd(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-muted-foreground text-xs">
                      Output
                    </label>
                    <Select
                      value={trimFormat}
                      onValueChange={(v) =>
                        setTrimFormat(v as typeof trimFormat)
                      }
                    >
                      <SelectTrigger className="w-full font-mono uppercase">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(['mp4', 'mkv', 'webm', 'mp3', 'm4a'] as const).map(
                          (f) => (
                            <SelectItem
                              key={f}
                              value={f}
                              className="font-mono uppercase"
                            >
                              {f}
                            </SelectItem>
                          ),
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              ) : null}

              {selectedTool === 'audio-extractor' ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-muted-foreground text-xs">
                      Audio Format
                    </label>
                    <Select
                      value={audioFormat}
                      onValueChange={(v) =>
                        setAudioFormat(v as typeof audioFormat)
                      }
                    >
                      <SelectTrigger className="w-full font-mono uppercase">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(['mp3', 'm4a', 'wav', 'ogg'] as const).map((f) => (
                          <SelectItem
                            key={f}
                            value={f}
                            className="font-mono uppercase"
                          >
                            {f}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-muted-foreground text-xs">
                      Bitrate
                    </label>
                    <div className="flex gap-1.5">
                      {([128, 192, 320] as const).map((kbps) => (
                        <Button
                          key={kbps}
                          type="button"
                          size="sm"
                          variant={bitrate === kbps ? 'default' : 'outline'}
                          onClick={() => setBitrate(kbps)}
                          className="font-mono"
                        >
                          {kbps}k
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              {selectedTool === 'thumbnail-downloader' ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-muted-foreground text-xs">
                      Timestamp (sec)
                    </label>
                    <Input
                      type="number"
                      min={0}
                      step="0.1"
                      value={thumbTimestamp}
                      onChange={(e) => setThumbTimestamp(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-muted-foreground text-xs">
                      Image Format
                    </label>
                    <div className="flex gap-2">
                      {(['jpg', 'png'] as const).map((fmt) => (
                        <Button
                          key={fmt}
                          type="button"
                          size="sm"
                          variant={thumbFormat === fmt ? 'default' : 'outline'}
                          onClick={() => setThumbFormat(fmt)}
                          className="font-mono uppercase"
                        >
                          {fmt}
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              {selectedTool === 'video-resizer' ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-muted-foreground text-xs">
                      Target Height
                    </label>
                    <Select
                      value={String(resizeHeight)}
                      onValueChange={(v) =>
                        setResizeHeight(Number(v) as typeof resizeHeight)
                      }
                    >
                      <SelectTrigger className="w-full font-mono">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {([2160, 1440, 1080, 720, 480, 360, 240] as const).map(
                          (h) => (
                            <SelectItem key={h} value={String(h)}>
                              {h}p {h === 2160 ? '(4K)' : ''}
                            </SelectItem>
                          ),
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-muted-foreground text-xs">
                      Container
                    </label>
                    <Select
                      value={resizeFormat}
                      onValueChange={(v) =>
                        setResizeFormat(v as typeof resizeFormat)
                      }
                    >
                      <SelectTrigger className="w-full font-mono uppercase">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(['mp4', 'webm', 'mkv'] as const).map((f) => (
                          <SelectItem
                            key={f}
                            value={f}
                            className="font-mono uppercase"
                          >
                            {f}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              ) : null}

              {selectedTool === 'media-format-converter' ? (
                <div className="space-y-1">
                  <label className="text-muted-foreground text-xs">
                    Target Format
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        'mp4',
                        'webm',
                        'mkv',
                        'mov',
                        'mp3',
                        'm4a',
                        'wav',
                        'ogg',
                      ] as const
                    ).map((fmt) => (
                      <Button
                        key={fmt}
                        type="button"
                        size="sm"
                        variant={convertFormat === fmt ? 'default' : 'outline'}
                        onClick={() => setConvertFormat(fmt)}
                        className="font-mono uppercase"
                      >
                        {fmt}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <div className="bg-muted/40 flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3.5">
            <span className="text-muted-foreground font-mono text-xs">
              {uploaded
                ? `Source: ${formatBytes(uploaded.probed.fileSizeBytes)}`
                : 'Upload a file to enable processing'}
            </span>

            <div className="flex items-center gap-2">
              {isRunning ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleCancel()}
                  className="gap-1"
                >
                  <X className="size-3.5" />
                  Cancel
                </Button>
              ) : null}
              <Button
                type="button"
                disabled={!uploaded || runToolMutation.isPending || isRunning}
                onClick={() => runToolMutation.mutate()}
                className="gap-2"
              >
                {runToolMutation.isPending || isRunning ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    Processing
                  </>
                ) : (
                  <>
                    <Upload className="size-4" />
                    Run Tool
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>

        {/* Right Column: Uploaded File FFprobe Details & Range Preview */}
        <aside className="bg-card rounded-xl border p-4">
          {uploadMutation.isPending ? (
            <div className="space-y-3">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="aspect-video w-full rounded-lg" />
              <Skeleton className="h-4 w-48" />
            </div>
          ) : uploaded ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-medium">
                  {uploaded.fileName}
                </span>
                <Badge variant="secondary" className="font-mono text-[10px]">
                  FFprobe verified
                </Badge>
              </div>

              {uploaded.probed.hasVideo ? (
                <video
                  controls
                  preload="metadata"
                  src={uploaded.previewUrl}
                  className="aspect-video w-full rounded-lg border bg-black"
                />
              ) : (
                <audio
                  controls
                  preload="metadata"
                  src={uploaded.previewUrl}
                  className="w-full"
                />
              )}

              <div className="text-muted-foreground flex flex-wrap gap-2 font-mono text-[11px]">
                <span className="flex items-center gap-1">
                  <Clock className="size-3" />
                  {formatDuration(uploaded.probed.durationSeconds)}
                </span>
                <span className="flex items-center gap-1">
                  <HardDrive className="size-3" />
                  {formatBytes(uploaded.probed.fileSizeBytes)}
                </span>
                {uploaded.probed.videoStreams[0] ? (
                  <span>
                    {uploaded.probed.videoStreams[0].width}x
                    {uploaded.probed.videoStreams[0].height}{' '}
                    {uploaded.probed.videoStreams[0].codec}
                  </span>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="text-muted-foreground flex aspect-video items-center justify-center rounded-lg border border-dashed p-6 text-center text-xs">
              Upload a video or audio file to preview it here with HTTP Range
              seeking before processing.
            </div>
          )}
        </aside>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-4 py-3 text-xs"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {/* Tool SSE Progress & Output Result */}
      {job ? (
        <div className="bg-card space-y-3 rounded-xl border p-5">
          <div className="flex items-center justify-between text-xs">
            <Badge
              variant={
                job.status === 'FAILED' || job.status === 'CANCELLED'
                  ? 'destructive'
                  : 'secondary'
              }
            >
              {liveProgress?.stage ?? job.stage}
            </Badge>
            <span className="font-mono tabular-nums">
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
              liveProgress?.percentage ?? (job.status === 'COMPLETED' ? 100 : 0)
            }
          />

          <div className="text-muted-foreground flex flex-wrap gap-4 font-mono text-xs">
            <span className="flex items-center gap-1">
              <Gauge className="size-3.5" />
              Speed:{' '}
              {liveProgress?.speedBytesPerSec
                ? `${liveProgress.speedBytesPerSec.toFixed(1)}x`
                : '—'}
            </span>
            <span className="flex items-center gap-1">
              <Timer className="size-3.5" />
              ETA: {formatDuration(liveProgress?.etaSeconds ?? null)}
            </span>
          </div>

          {job.status === 'COMPLETED' && job.toolResult ? (
            <div className="space-y-4 border-t pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <CheckCircle2 className="size-4 text-emerald-600" />
                  <span className="font-medium">{job.toolResult.fileName}</span>
                  <Badge variant="outline" className="font-mono text-[11px]">
                    {job.toolResult.remuxMode}
                  </Badge>
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    {formatBytes(job.toolResult.sourceSizeBytes)} →{' '}
                    {formatBytes(job.toolResult.probed.fileSizeBytes)}
                  </Badge>
                </div>

                <a
                  href={job.toolResult.downloadUrl}
                  download={job.toolResult.fileName}
                  className="bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-9 items-center gap-1.5 rounded-md px-4 text-xs font-medium transition-colors"
                >
                  <ArrowDownToLine className="size-3.5" />
                  Download Result
                </a>
              </div>

              {job.toolResult.mimeType.startsWith('image/') ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`${job.toolResult.downloadUrl}?disposition=inline`}
                  alt={job.toolResult.fileName}
                  className="max-h-72 rounded-lg border object-contain"
                />
              ) : job.toolResult.probed.hasVideo ? (
                <video
                  controls
                  preload="metadata"
                  src={`${job.toolResult.downloadUrl}?disposition=inline`}
                  className="max-h-64 w-full rounded-lg border bg-black"
                />
              ) : (
                <audio
                  controls
                  preload="metadata"
                  src={`${job.toolResult.downloadUrl}?disposition=inline`}
                  className="w-full"
                />
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
