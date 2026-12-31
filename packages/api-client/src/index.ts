import {
  AdminDashboardStatsDto,
  ApiErrorResponse,
  ConversionJobDto,
  DownloadJobDto,
  MediaMetadataDto,
  PlatformInfoDto,
  PreviewDto,
  ProgressEventDto,
} from '@mediadrop/shared';

export class ApiClientError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly errorCode: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export class MediaDropApiClient {
  constructor(private readonly baseUrl: string) {}

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      credentials: 'include',
      headers: {
        ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(init?.headers ?? {}),
      },
    });

    if (!res.ok) {
      let body: Partial<ApiErrorResponse> = {};
      try {
        body = (await res.json()) as Partial<ApiErrorResponse>;
      } catch {
        // ignore JSON parse failure
      }
      throw new ApiClientError(
        res.status,
        body.errorCode || 'REQUEST_FAILED',
        body.message || `Request failed with status ${res.status}`,
        body.details,
      );
    }

    if (res.status === 204) {
      return undefined as T;
    }
    return (await res.json()) as T;
  }

  analyzeMedia(url: string, platformHint?: string): Promise<MediaMetadataDto> {
    return this.request<MediaMetadataDto>('/media/analyze', {
      method: 'POST',
      body: JSON.stringify({ url, platformHint }),
    });
  }

  getMedia(id: string): Promise<MediaMetadataDto> {
    return this.request<MediaMetadataDto>(`/media/${encodeURIComponent(id)}`);
  }

  requestPreview(mediaId: string): Promise<PreviewDto> {
    return this.request<PreviewDto>(`/media/${encodeURIComponent(mediaId)}/preview`, {
      method: 'POST',
    });
  }

  getPreview(previewId: string): Promise<PreviewDto> {
    return this.request<PreviewDto>(`/previews/${encodeURIComponent(previewId)}`);
  }

  createDownload(payload: {
    analysisId: string;
    formatOptionId: string;
    mediaKind: 'video' | 'audio' | 'thumbnail' | 'carousel';
    outputFormat: string;
    audioBitrate?: number;
    includeSubtitles?: boolean;
    subtitleLang?: string;
    authorizedConfirmed: boolean;
  }): Promise<DownloadJobDto> {
    return this.request<DownloadJobDto>('/downloads', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  getDownload(id: string): Promise<DownloadJobDto> {
    return this.request<DownloadJobDto>(`/downloads/${encodeURIComponent(id)}`);
  }

  retryDownload(id: string): Promise<DownloadJobDto> {
    return this.request<DownloadJobDto>(`/downloads/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
    });
  }

  cancelDownload(id: string): Promise<{ cancelled: boolean }> {
    return this.request<{ cancelled: boolean }>(`/downloads/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  getDownloadHistory(): Promise<{ items: DownloadJobDto[] }> {
    return this.request<{ items: DownloadJobDto[] }>('/downloads/history');
  }

  uploadFile(file: File): Promise<{
    uploadId: string;
    fileName: string;
    fileSizeBytes: number;
    mimeType: string;
    durationSeconds: number | null;
    width: number | null;
    height: number | null;
    hasAudio: boolean;
    hasVideo: boolean;
  }> {
    const form = new FormData();
    form.append('file', file);
    return this.request('/uploads', {
      method: 'POST',
      body: form,
    });
  }

  createConversion(payload: {
    uploadId: string;
    tool: string;
    outputFormat: string;
    audioBitrate?: number;
    crf?: number;
    startTimeSeconds?: number;
    endTimeSeconds?: number;
    targetWidth?: number;
    targetHeight?: number;
  }): Promise<ConversionJobDto> {
    return this.request<ConversionJobDto>('/conversions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  getConversion(id: string): Promise<ConversionJobDto> {
    return this.request<ConversionJobDto>(`/conversions/${encodeURIComponent(id)}`);
  }

  getPlatforms(): Promise<{ items: PlatformInfoDto[] }> {
    return this.request<{ items: PlatformInfoDto[] }>('/platforms');
  }

  getPlatform(slug: string): Promise<PlatformInfoDto> {
    return this.request<PlatformInfoDto>(`/platforms/${encodeURIComponent(slug)}`);
  }

  submitAbuseReport(payload: {
    targetUrl: string;
    category: string;
    reporterEmail: string;
    description: string;
  }): Promise<{ id: string; status: string }> {
    return this.request('/legal/abuse-reports', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  login(email: string, password: string): Promise<{
    user: { id: string; email: string; name: string | null; role: string };
  }> {
    return this.request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  }

  register(email: string, password: string, name: string): Promise<{
    user: { id: string; email: string; name: string | null; role: string };
  }> {
    return this.request('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, name }),
    });
  }

  logout(): Promise<{ ok: boolean }> {
    return this.request('/auth/logout', { method: 'POST' });
  }

  me(): Promise<{
    user: { id: string; email: string; name: string | null; role: string } | null;
  }> {
    return this.request('/auth/me');
  }

  getAdminStats(): Promise<AdminDashboardStatsDto> {
    return this.request('/admin/stats');
  }

  getAdminDownloads(page = 1): Promise<{ items: DownloadJobDto[]; total: number }> {
    return this.request(`/admin/downloads?page=${page}`);
  }

  getAdminPlatforms(): Promise<{ items: PlatformInfoDto[] }> {
    return this.request('/admin/platforms');
  }

  toggleAdminPlatform(slug: string, enabled: boolean): Promise<PlatformInfoDto> {
    return this.request(`/admin/platforms/${encodeURIComponent(slug)}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    });
  }

  getAdminSettings(): Promise<{ items: Array<{ key: string; value: string; description: string | null }> }> {
    return this.request('/admin/settings');
  }

  updateAdminSetting(key: string, value: string): Promise<{ key: string; value: string }> {
    return this.request(`/admin/settings/${encodeURIComponent(key)}`, {
      method: 'PATCH',
      body: JSON.stringify({ value }),
    });
  }

  getAdminErrors(): Promise<{ items: Array<Record<string, unknown>> }> {
    return this.request('/admin/errors');
  }

  getAdminAuditLogs(): Promise<{ items: Array<Record<string, unknown>> }> {
    return this.request('/admin/audit-logs');
  }

  getAdminAbuseReports(): Promise<{ items: Array<Record<string, unknown>> }> {
    return this.request('/admin/abuse-reports');
  }

  updateAbuseReport(id: string, status: string): Promise<Record<string, unknown>> {
    return this.request(`/admin/abuse-reports/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  }

  getAdminUsers(): Promise<{ items: Array<Record<string, unknown>> }> {
    return this.request('/admin/users');
  }

  getAdminWorkers(): Promise<{
    queues: Record<string, Record<string, number>>;
    binaries: Record<string, string | null>;
    storage: { usedBytes: number; freeBytes: number; quotaBytes: number };
  }> {
    return this.request('/admin/workers');
  }

  cancelAdminJob(id: string): Promise<{ cancelled: boolean }> {
    return this.request(`/admin/downloads/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
    });
  }

  subscribeDownloadEvents(
    jobId: string,
    onEvent: (ev: ProgressEventDto) => void,
    onError?: () => void,
  ): () => void {
    const es = new EventSource(`${this.baseUrl}/downloads/${encodeURIComponent(jobId)}/events`, {
      withCredentials: true,
    });
    es.onmessage = (message) => {
      try {
        const parsed = JSON.parse(message.data) as ProgressEventDto;
        onEvent(parsed);
      } catch {
        // ignore malformed heartbeat
      }
    };
    es.onerror = () => {
      if (onError) onError();
    };
    return () => {
      es.close();
    };
  }
}
