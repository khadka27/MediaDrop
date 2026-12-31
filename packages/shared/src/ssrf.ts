import * as net from 'node:net';

export class SsrfValidationError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'SsrfValidationError';
  }
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  '169.254.169.254',
  '100.100.100.200',
  '0.0.0.0',
]);

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    throw new SsrfValidationError('INVALID_IP', 'Invalid IPv4 address.');
  }
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

function inIpv4Cidr(ipInt: number, baseIp: string, prefix: number): boolean {
  const baseInt = ipv4ToInt(baseIp);
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

const PRIVATE_IPV4_CIDRS: Array<[string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, '').split('%')[0];
  const version = net.isIP(ip);
  if (version === 4) {
    const ipInt = ipv4ToInt(ip);
    return PRIVATE_IPV4_CIDRS.some(([base, prefix]) => inIpv4Cidr(ipInt, base, prefix));
  }
  if (version === 6) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') {
      return true;
    }
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice(7);
      if (net.isIPv4(mapped)) {
        return isPrivateOrReservedIp(mapped);
      }
      const hexMatch = mapped.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
      if (hexMatch) {
        const hi = parseInt(hexMatch[1], 16);
        const lo = parseInt(hexMatch[2], 16);
        const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateOrReservedIp(v4);
      }
    }
    const firstHextet = parseInt(lower.split(':')[0] || '0', 16);
    // fc00::/7 (Unique local), fe80::/10 (Link local), ff00::/8 (Multicast)
    if ((firstHextet & 0xfe00) === 0xfc00) return true;
    if ((firstHextet & 0xffc0) === 0xfe80) return true;
    if ((firstHextet & 0xff00) === 0xff00) return true;
    return false;
  }
  return true;
}

export function validateExternalUrlSyntax(rawUrl: string): URL {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new SsrfValidationError('EMPTY_URL', 'Please enter a valid media URL.');
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length > 2048) {
    throw new SsrfValidationError('URL_TOO_LONG', 'URL exceeds maximum allowed length (2048 characters).');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new SsrfValidationError('INVALID_URL', 'The provided URL is not a valid HTTP or HTTPS web address.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SsrfValidationError(
      'UNSUPPORTED_PROTOCOL',
      'Only HTTP and HTTPS URLs are allowed.',
    );
  }

  if (parsed.username || parsed.password) {
    throw new SsrfValidationError(
      'EMBEDDED_CREDENTIALS',
      'URLs containing embedded username or password credentials are rejected.',
    );
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    throw new SsrfValidationError('INVALID_URL', 'URL hostname is missing.');
  }

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new SsrfValidationError(
      'SSRF_BLOCKED_HOST',
      'Access to local or internal network hosts is forbidden.',
    );
  }

  if (net.isIP(host) !== 0 && isPrivateOrReservedIp(host)) {
    throw new SsrfValidationError(
      'SSRF_PRIVATE_IP',
      'Access to private, loopback, or reserved IP addresses is forbidden.',
    );
  }

  if (parsed.port && !['80', '443', '8080', '8443'].includes(parsed.port)) {
    throw new SsrfValidationError(
      'RESTRICTED_PORT',
      'Non-standard destination ports are not permitted.',
    );
  }

  return parsed;
}

export function sanitizeFilename(rawName: string, fallback = 'mediadrop-media'): string {
  const cleaned = rawName
    .normalize('NFKD')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  return cleaned || fallback;
}
