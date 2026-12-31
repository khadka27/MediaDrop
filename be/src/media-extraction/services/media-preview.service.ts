import {
  BadGatewayException,
  GoneException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import type { EnvConfig } from '../../config/env.schema.js';
import { SsrfGuardService } from '../../security/ssrf-guard.service.js';
import type {
  ExtractedMediaMetadata,
  MediaFormatInfo,
  MediaPreviewInfo,
} from '../types/media-extraction.types.js';

interface RegisteredPreviewEntry {
  tokenId: string;
  targetUrl: string;
  kind: 'thumbnail' | 'video' | 'audio';
  mimeType: string;
  headers: Record<string, string>;
  expiresAtMs: number;
}

const PROGRESSIVE_PROTOCOLS = new Set(['http', 'https']);
const ALLOWED_FORWARD_HEADERS = new Set(['user-agent', 'referer', 'accept']);
const MAX_THUMBNAIL_BYTES = 10 * 1024 * 1024;
const PREVIEW_FETCH_TIMEOUT_MS = 15000;

@Injectable()
export class MediaPreviewService implements OnModuleInit, OnModuleDestroy {
  private readonly entries = new Map<string, RegisteredPreviewEntry>();
  private readonly tokenSecret: Buffer;
  private readonly ttlMs: number;
  private readonly cleanupIntervalMs: number;
  private readonly backendPublicUrl: string;
  private readonly ssrfGuard: SsrfGuardService;
  private cleanupTimer: NodeJS.Timeout | undefined;

  constructor(
    configService: ConfigService<EnvConfig, true>,
    @Optional() ssrfGuard?: SsrfGuardService,
  ) {
    this.ssrfGuard = ssrfGuard ?? new SsrfGuardService();
    const configuredSecret = configService.get<string>('DOWNLOAD_TOKEN_SECRET');
    this.tokenSecret = configuredSecret
      ? Buffer.from(configuredSecret, 'utf8')
      : randomBytes(32);
    this.ttlMs = configService.getOrThrow<number>('DOWNLOAD_LINK_TTL_MS');
    this.cleanupIntervalMs = configService.getOrThrow<number>(
      'CLEANUP_INTERVAL_MS',
    );
    this.backendPublicUrl = configService
      .getOrThrow<string>('BACKEND_PUBLIC_URL')
      .replace(/\/+$/, '');
  }

  onModuleInit(): void {
    this.cleanupTimer = setInterval(() => {
      this.cleanupExpired();
    }, this.cleanupIntervalMs);
    this.cleanupTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = undefined;
    }
  }

  registerPreviewForMetadata(
    metadata: ExtractedMediaMetadata,
  ): MediaPreviewInfo {
    const expiresAtMs = Date.now() + this.ttlMs;
    const expiresAt = new Date(expiresAtMs).toISOString();

    let thumbnailPath: string | null = null;
    let thumbnailUrl: string | null = null;

    if (metadata.thumbnail && this.isSafeExternalHttpUrl(metadata.thumbnail)) {
      const thumbToken = this.registerEntry({
        targetUrl: metadata.thumbnail,
        kind: 'thumbnail',
        mimeType: 'image/jpeg',
        headers: {},
        expiresAtMs,
      });
      thumbnailPath = `/api/media/thumbnail/${thumbToken}`;
      thumbnailUrl = `${this.backendPublicUrl}${thumbnailPath}`;
    }

    const candidate = this.pickPlayablePreviewFormat(metadata);
    if (!candidate) {
      return {
        available: false,
        kind: 'thumbnail-only',
        streamUrl: null,
        streamPath: null,
        mimeType: null,
        thumbnailUrl,
        thumbnailPath,
        expiresAt: thumbnailUrl ? expiresAt : null,
        reason:
          'No browser-compatible progressive stream is available for inline playback; showing thumbnail preview.',
      };
    }

    const streamToken = this.registerEntry({
      targetUrl: candidate.url,
      kind: candidate.kind,
      mimeType: candidate.mimeType,
      headers: candidate.headers,
      expiresAtMs,
    });
    const streamPath = `/api/media/preview/stream/${streamToken}`;

    return {
      available: true,
      kind: candidate.kind,
      streamUrl: `${this.backendPublicUrl}${streamPath}`,
      streamPath,
      mimeType: candidate.mimeType,
      thumbnailUrl,
      thumbnailPath,
      expiresAt,
      reason: null,
    };
  }

  resolveEntry(
    token: string,
    expectedKind: 'thumbnail' | 'stream',
  ): RegisteredPreviewEntry {
    const verified = this.verifyToken(token);
    if (!verified) {
      throw new NotFoundException({
        error: {
          code: 'INVALID_PREVIEW_TOKEN',
          message: 'Preview link is invalid',
        },
      });
    }

    const entry = this.entries.get(verified.tokenId);
    if (Date.now() > verified.expiresAtMs) {
      if (entry) {
        this.entries.delete(entry.tokenId);
      }
      throw new GoneException({
        error: {
          code: 'PREVIEW_LINK_EXPIRED',
          message: 'Preview link has expired',
        },
      });
    }

    if (!entry) {
      throw new NotFoundException({
        error: {
          code: 'PREVIEW_NOT_FOUND',
          message: 'Preview resource is no longer available',
        },
      });
    }

    const matchesKind =
      expectedKind === 'thumbnail'
        ? entry.kind === 'thumbnail'
        : entry.kind === 'video' || entry.kind === 'audio';

    if (!matchesKind) {
      throw new NotFoundException({
        error: {
          code: 'PREVIEW_NOT_FOUND',
          message: 'Preview resource type mismatch',
        },
      });
    }

    return entry;
  }

  async fetchThumbnail(
    token: string,
    signal?: AbortSignal,
  ): Promise<{ buffer: Buffer; contentType: string }> {
    const entry = this.resolveEntry(token, 'thumbnail');

    let response: Response;
    try {
      response = await this.ssrfGuard.safeFetch(
        entry.targetUrl,
        {
          method: 'GET',
          headers: {
            ...entry.headers,
            Accept: 'image/*',
          },
          signal,
        },
        { timeoutMs: PREVIEW_FETCH_TIMEOUT_MS, maxRedirects: 4 },
      );
    } catch {
      throw new BadGatewayException({
        error: {
          code: 'THUMBNAIL_FETCH_FAILED',
          message: 'Failed to retrieve media thumbnail from origin',
        },
      });
    }

    if (!response.ok) {
      throw new BadGatewayException({
        error: {
          code: 'THUMBNAIL_FETCH_FAILED',
          message: `Origin returned HTTP ${response.status} for thumbnail`,
        },
      });
    }

    const contentType =
      response.headers.get('content-type')?.split(';')[0]?.trim() ||
      'image/jpeg';
    if (!contentType.startsWith('image/')) {
      throw new BadGatewayException({
        error: {
          code: 'INVALID_THUMBNAIL_CONTENT',
          message: 'Origin did not return a valid image content type',
        },
      });
    }

    const declaredLength = Number(response.headers.get('content-length') ?? '');
    if (
      Number.isFinite(declaredLength) &&
      declaredLength > MAX_THUMBNAIL_BYTES
    ) {
      await response.body?.cancel().catch(() => undefined);
      throw new BadGatewayException({
        error: {
          code: 'INVALID_THUMBNAIL_SIZE',
          message: 'Thumbnail payload exceeded size limit',
        },
      });
    }

    const buffer = await this.readStreamWithCap(
      response.body,
      MAX_THUMBNAIL_BYTES,
    );
    if (buffer.byteLength === 0) {
      throw new BadGatewayException({
        error: {
          code: 'INVALID_THUMBNAIL_SIZE',
          message: 'Thumbnail payload was empty',
        },
      });
    }

    return {
      buffer,
      contentType,
    };
  }

  async openPreviewStream(
    token: string,
    rangeHeader: string | undefined,
    signal?: AbortSignal,
  ): Promise<{
    entry: RegisteredPreviewEntry;
    response: Response;
  }> {
    const entry = this.resolveEntry(token, 'stream');

    const requestHeaders: Record<string, string> = {
      ...entry.headers,
    };
    if (rangeHeader && /^bytes=(\d+-\d*|-\d+)$/.test(rangeHeader.trim())) {
      requestHeaders['Range'] = rangeHeader.trim();
    }

    let response: Response;
    try {
      response = await this.ssrfGuard.safeFetch(
        entry.targetUrl,
        {
          method: 'GET',
          headers: requestHeaders,
          signal,
        },
        { timeoutMs: PREVIEW_FETCH_TIMEOUT_MS, maxRedirects: 4 },
      );
    } catch {
      throw new BadGatewayException({
        error: {
          code: 'PREVIEW_STREAM_FAILED',
          message: 'Failed to connect to upstream media preview stream',
        },
      });
    }

    if (!response.ok && response.status !== 206 && response.status !== 416) {
      throw new BadGatewayException({
        error: {
          code: 'PREVIEW_STREAM_FAILED',
          message: `Upstream media preview returned HTTP ${response.status}`,
        },
      });
    }

    return { entry, response };
  }

  cleanupExpired(): number {
    const now = Date.now();
    let removed = 0;
    for (const [tokenId, entry] of this.entries.entries()) {
      if (now > entry.expiresAtMs) {
        this.entries.delete(tokenId);
        removed += 1;
      }
    }
    return removed;
  }

  isSafeExternalHttpUrl(rawUrl: string): boolean {
    return this.ssrfGuard.isSafeExternalHttpUrlSync(rawUrl);
  }

  private async readStreamWithCap(
    body: ReadableStream<Uint8Array> | null,
    maxBytes: number,
  ): Promise<Buffer> {
    if (!body) {
      return Buffer.alloc(0);
    }

    const reader = body.getReader();
    const chunks: Buffer[] = [];
    let total = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel().catch(() => undefined);
            throw new BadGatewayException({
              error: {
                code: 'INVALID_THUMBNAIL_SIZE',
                message: 'Thumbnail payload exceeded size limit',
              },
            });
          }
          chunks.push(Buffer.from(value));
        }
      }
      return Buffer.concat(chunks, total);
    } finally {
      reader.releaseLock();
    }
  }

  private pickPlayablePreviewFormat(metadata: ExtractedMediaMetadata): {
    url: string;
    kind: 'video' | 'audio';
    mimeType: string;
    headers: Record<string, string>;
  } | null {
    // 1. Prefer progressive muxed MP4/WebM video with browser-compatible codecs
    const videoCandidates = metadata.formats
      .filter((fmt) => {
        if (!fmt.url || !this.isSafeExternalHttpUrl(fmt.url)) {
          return false;
        }
        if (fmt.protocol && !PROGRESSIVE_PROTOCOLS.has(fmt.protocol)) {
          return false;
        }
        if (!fmt.hasVideo || !fmt.hasAudio) {
          return false;
        }
        if (fmt.ext !== 'mp4' && fmt.ext !== 'webm') {
          return false;
        }
        const vcodec = fmt.vcodec?.toLowerCase() ?? null;
        if (
          vcodec &&
          (vcodec.startsWith('hev') ||
            vcodec.startsWith('hvc') ||
            vcodec.includes('hevc') ||
            vcodec.includes('265'))
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Prefer ~360p-720p for fast inline preview startup
        const aHeight = a.height ?? 480;
        const bHeight = b.height ?? 480;
        const aScore = Math.abs(aHeight - 480);
        const bScore = Math.abs(bHeight - 480);
        return aScore - bScore;
      });

    const bestVideo = videoCandidates[0];
    if (bestVideo?.url) {
      return {
        url: bestVideo.url,
        kind: 'video',
        mimeType: bestVideo.ext === 'webm' ? 'video/webm' : 'video/mp4',
        headers: this.sanitizeHeaders(bestVideo.httpHeaders),
      };
    }

    if (metadata.hasVideo) {
      return null;
    }

    // 2. Progressive audio-only preview for audio-only media (e.g. SoundCloud)
    const audioCandidates = metadata.formats.filter((fmt: MediaFormatInfo) => {
      if (!fmt.url || !this.isSafeExternalHttpUrl(fmt.url)) {
        return false;
      }
      if (fmt.protocol && !PROGRESSIVE_PROTOCOLS.has(fmt.protocol)) {
        return false;
      }
      if (!fmt.hasAudio || fmt.hasVideo) {
        return false;
      }
      return fmt.ext === 'mp3' || fmt.ext === 'm4a' || fmt.ext === 'webm';
    });

    const bestAudio = audioCandidates[0];
    if (bestAudio?.url) {
      const mimeType =
        bestAudio.ext === 'mp3'
          ? 'audio/mpeg'
          : bestAudio.ext === 'webm'
            ? 'audio/webm'
            : 'audio/mp4';
      return {
        url: bestAudio.url,
        kind: 'audio',
        mimeType,
        headers: this.sanitizeHeaders(bestAudio.httpHeaders),
      };
    }

    return null;
  }

  private sanitizeHeaders(
    raw?: Record<string, string>,
  ): Record<string, string> {
    if (!raw) {
      return {};
    }
    const clean: Record<string, string> = {};
    for (const [key, value] of Object.entries(raw)) {
      const lower = key.toLowerCase();
      if (ALLOWED_FORWARD_HEADERS.has(lower) && typeof value === 'string') {
        clean[key] = value;
      }
    }
    return clean;
  }

  private registerEntry(
    entry: Omit<RegisteredPreviewEntry, 'tokenId'>,
  ): string {
    const tokenId = randomUUID();
    this.entries.set(tokenId, {
      ...entry,
      tokenId,
    });
    return this.signToken(tokenId, entry.expiresAtMs);
  }

  private signToken(tokenId: string, expiresAtMs: number): string {
    const payload = `${tokenId}.${expiresAtMs}`;
    const signature = createHmac('sha256', this.tokenSecret)
      .update(payload)
      .digest('hex');
    return `${payload}.${signature}`;
  }

  private verifyToken(
    token: string,
  ): { tokenId: string; expiresAtMs: number } | null {
    const parts = token.split('.');
    if (parts.length !== 3) {
      return null;
    }

    const [tokenId, expiresRaw, signatureHex] = parts;
    if (
      !tokenId ||
      !expiresRaw ||
      !signatureHex ||
      !/^[0-9a-f]{64}$/i.test(signatureHex)
    ) {
      return null;
    }

    const expiresAtMs = Number(expiresRaw);
    if (!Number.isSafeInteger(expiresAtMs) || expiresAtMs <= 0) {
      return null;
    }

    const payload = `${tokenId}.${expiresRaw}`;
    const expectedHex = createHmac('sha256', this.tokenSecret)
      .update(payload)
      .digest('hex');

    const providedBuf = Buffer.from(signatureHex, 'hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');

    if (
      providedBuf.length !== expectedBuf.length ||
      !timingSafeEqual(providedBuf, expectedBuf)
    ) {
      return null;
    }

    return { tokenId, expiresAtMs };
  }
}
