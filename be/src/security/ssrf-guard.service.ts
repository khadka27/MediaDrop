import { Injectable } from '@nestjs/common';
import { lookup } from 'node:dns/promises';
import net from 'node:net';
import { MediaExtractionError } from '../media-extraction/errors/media-extraction.error.js';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
  '169.254.169.254',
]);

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export interface SafeFetchOptions {
  maxRedirects?: number;
  timeoutMs?: number;
  allowDnsLookup?: boolean;
}

@Injectable()
export class SsrfGuardService {
  /**
   * Synchronous syntactic and literal-IP SSRF check.
   */
  isSafeExternalHttpUrlSync(rawUrl: string): boolean {
    const parsed = this.parseExternalUrl(rawUrl);
    if (!parsed) {
      return false;
    }

    const hostname = this.normalizeHostname(parsed.hostname);
    if (!hostname || this.isBlockedHostname(hostname)) {
      return false;
    }

    const ipVersion = net.isIP(hostname);
    if (ipVersion === 4) {
      return !this.isPrivateOrReservedIpv4(hostname);
    }
    if (ipVersion === 6) {
      return !this.isPrivateOrReservedIpv6(hostname);
    }

    // Reject single-label hostnames (e.g. "redis", "postgres", "metadata")
    if (!hostname.includes('.')) {
      return false;
    }

    return true;
  }

  /**
   * Full URL + DNS resolution check to prevent DNS rebinding and internal network access.
   */
  async assertSafePublicUrl(
    rawUrl: string,
    options?: { skipDnsLookup?: boolean },
  ): Promise<URL> {
    const parsed = this.parseExternalUrl(rawUrl);
    if (!parsed) {
      throw new MediaExtractionError({
        code: 'INVALID_URL',
        message: 'Provided URL is invalid or uses an unsupported scheme',
        retryable: false,
      });
    }

    const hostname = this.normalizeHostname(parsed.hostname);
    if (!hostname || this.isBlockedHostname(hostname)) {
      throw new MediaExtractionError({
        code: 'INVALID_URL',
        message: 'Target host is blocked by SSRF security policy',
        retryable: false,
      });
    }

    const ipVersion = net.isIP(hostname);
    if (ipVersion === 4) {
      if (this.isPrivateOrReservedIpv4(hostname)) {
        throw new MediaExtractionError({
          code: 'INVALID_URL',
          message: 'Private or reserved IPv4 target is not permitted',
          retryable: false,
        });
      }
      return parsed;
    }

    if (ipVersion === 6) {
      if (this.isPrivateOrReservedIpv6(hostname)) {
        throw new MediaExtractionError({
          code: 'INVALID_URL',
          message: 'Private or reserved IPv6 target is not permitted',
          retryable: false,
        });
      }
      return parsed;
    }

    if (!hostname.includes('.')) {
      throw new MediaExtractionError({
        code: 'INVALID_URL',
        message: 'Single-label internal hostnames are not permitted',
        retryable: false,
      });
    }

    if (options?.skipDnsLookup) {
      return parsed;
    }

    let records: Array<{ address: string; family: number }>;
    try {
      records = await lookup(hostname, { all: true, verbatim: true });
    } catch {
      throw new MediaExtractionError({
        code: 'INVALID_URL',
        message: `DNS resolution failed for host "${hostname}"`,
        retryable: false,
      });
    }

    if (records.length === 0) {
      throw new MediaExtractionError({
        code: 'INVALID_URL',
        message: `Host "${hostname}" did not resolve to any IP address`,
        retryable: false,
      });
    }

    for (const record of records) {
      const addr = this.normalizeHostname(record.address);
      const family = net.isIP(addr);
      const blocked =
        family === 4
          ? this.isPrivateOrReservedIpv4(addr)
          : family === 6
            ? this.isPrivateOrReservedIpv6(addr)
            : true;

      if (blocked) {
        throw new MediaExtractionError({
          code: 'INVALID_URL',
          message: `Resolved address for "${hostname}" points to a private or reserved network`,
          retryable: false,
        });
      }
    }

    return parsed;
  }

  /**
   * Executes an HTTP fetch with manual redirect validation against SSRF on every hop.
   */
  async safeFetch(
    rawUrl: string,
    init: RequestInit = {},
    options: SafeFetchOptions = {},
  ): Promise<Response> {
    const maxRedirects = options.maxRedirects ?? 5;
    const allowDnsLookup = options.allowDnsLookup ?? true;

    let currentUrl = rawUrl;
    let currentHeaders = this.toHeaderRecord(init.headers);
    let method = init.method ?? 'GET';
    let body = init.body;

    const timeoutController = options.timeoutMs
      ? this.createCombinedController(
          init.signal ?? undefined,
          options.timeoutMs,
        )
      : null;
    const signal = timeoutController?.signal ?? init.signal ?? undefined;

    for (
      let redirectCount = 0;
      redirectCount <= maxRedirects;
      redirectCount++
    ) {
      const validatedUrl = await this.assertSafePublicUrl(currentUrl, {
        skipDnsLookup: !allowDnsLookup,
      });

      const response = await fetch(validatedUrl.toString(), {
        ...init,
        method,
        body,
        headers: currentHeaders,
        signal,
        redirect: 'manual',
      });

      if (!REDIRECT_STATUSES.has(response.status)) {
        return response;
      }

      // Discard redirect response body before following
      await response.body?.cancel().catch(() => undefined);

      const location = response.headers.get('location');
      if (!location) {
        return response;
      }

      if (redirectCount === maxRedirects) {
        throw new MediaExtractionError({
          code: 'INVALID_URL',
          message: `Exceeded maximum redirect hops (${maxRedirects})`,
          retryable: false,
        });
      }

      const nextUrl = new URL(location, validatedUrl);
      if (nextUrl.origin !== validatedUrl.origin) {
        delete currentHeaders['authorization'];
        delete currentHeaders['Authorization'];
        delete currentHeaders['cookie'];
        delete currentHeaders['Cookie'];
      }

      if (response.status === 303 && method !== 'GET' && method !== 'HEAD') {
        method = 'GET';
        body = undefined;
      }

      currentUrl = nextUrl.toString();
      currentHeaders = { ...currentHeaders };
    }

    throw new MediaExtractionError({
      code: 'INVALID_URL',
      message: 'Redirect handling terminated unexpectedly',
      retryable: false,
    });
  }

  private parseExternalUrl(rawUrl: string): URL | null {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl.trim());
    } catch {
      return null;
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }

    if (parsed.username || parsed.password) {
      return null;
    }

    return parsed;
  }

  private normalizeHostname(hostname: string): string {
    return hostname
      .trim()
      .toLowerCase()
      .replace(/^\[/, '')
      .replace(/\]$/, '')
      .replace(/\.+$/, '');
  }

  private isBlockedHostname(hostname: string): boolean {
    if (BLOCKED_HOSTNAMES.has(hostname)) {
      return true;
    }
    return (
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      hostname.endsWith('.localdomain') ||
      hostname.endsWith('.home.arpa')
    );
  }

  private isPrivateOrReservedIpv4(ip: string): boolean {
    const parts = ip.split('.').map(Number);
    if (
      parts.length !== 4 ||
      parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
    ) {
      return true;
    }

    const [a, b, c] = parts;
    if (a === undefined || b === undefined || c === undefined) {
      return true;
    }

    return (
      a === 0 || // 0.0.0.0/8 "this network"
      a === 10 || // 10.0.0.0/8 RFC1918
      (a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10 CGNAT
      a === 127 || // 127.0.0.0/8 loopback
      (a === 169 && b === 254) || // 169.254.0.0/16 link-local / cloud metadata
      (a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12 RFC1918
      (a === 192 && b === 0 && c === 0) || // 192.0.0.0/24 IETF protocol
      (a === 192 && b === 0 && c === 2) || // 192.0.2.0/24 TEST-NET-1
      (a === 192 && b === 168) || // 192.168.0.0/16 RFC1918
      (a === 198 && (b === 18 || b === 19)) || // 198.18.0.0/15 benchmarking
      (a === 198 && b === 51 && c === 100) || // 198.51.100.0/24 TEST-NET-2
      (a === 203 && b === 0 && c === 113) || // 203.0.113.0/24 TEST-NET-3
      a >= 224 // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved/broadcast
    );
  }

  private isPrivateOrReservedIpv6(ip: string): boolean {
    const withoutZone = ip.split('%')[0]?.toLowerCase() ?? '';
    if (!withoutZone) {
      return true;
    }

    if (
      withoutZone === '::' ||
      withoutZone === '::1' ||
      withoutZone === '0:0:0:0:0:0:0:0' ||
      withoutZone === '0:0:0:0:0:0:0:1'
    ) {
      return true;
    }

    // Handle IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
    if (withoutZone.startsWith('::ffff:')) {
      const mapped = withoutZone.slice(7);
      if (net.isIPv4(mapped)) {
        return this.isPrivateOrReservedIpv4(mapped);
      }
      const hexParts = mapped.split(':');
      if (hexParts.length === 2) {
        const hi = Number.parseInt(hexParts[0] ?? '', 16);
        const lo = Number.parseInt(hexParts[1] ?? '', 16);
        if (Number.isFinite(hi) && Number.isFinite(lo)) {
          const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
          return this.isPrivateOrReservedIpv4(ipv4);
        }
      }
      return true;
    }

    return (
      withoutZone.startsWith('fc') ||
      withoutZone.startsWith('fd') || // ULA fc00::/7
      withoutZone.startsWith('fe8') ||
      withoutZone.startsWith('fe9') ||
      withoutZone.startsWith('fea') ||
      withoutZone.startsWith('feb') || // Link-local fe80::/10
      withoutZone.startsWith('ff') || // Multicast ff00::/8
      withoutZone.startsWith('2001:db8:') || // Documentation
      withoutZone.startsWith('100:') || // Discard-only
      withoutZone.startsWith('64:ff9b:') // NAT64
    );
  }

  private toHeaderRecord(headers?: HeadersInit): Record<string, string> {
    if (!headers) {
      return {};
    }
    if (headers instanceof Headers) {
      const record: Record<string, string> = {};
      headers.forEach((value, key) => {
        record[key] = value;
      });
      return record;
    }
    if (Array.isArray(headers)) {
      const record: Record<string, string> = {};
      for (const [key, value] of headers) {
        record[key] = value;
      }
      return record;
    }
    return { ...headers };
  }

  private createCombinedController(
    externalSignal: AbortSignal | undefined,
    timeoutMs: number,
  ): AbortController {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    timer.unref();

    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', () => controller.abort(), {
          once: true,
        });
      }
    }

    return controller;
  }
}
