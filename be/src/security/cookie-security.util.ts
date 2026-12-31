import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';

export const OAUTH_STATE_COOKIE_NAME = 'mediadrop_oauth_state';

interface OAuthStateCookiePayload {
  state: string;
  platform: string;
  issuedAt: number;
}

export function signCookieValue(value: string, secret: Buffer): string {
  const sig = createHmac('sha256', secret).update(value).digest('base64url');
  return `${value}.${sig}`;
}

export function verifySignedCookieValue(
  signedValue: string,
  secret: Buffer,
): string | null {
  const dotIdx = signedValue.lastIndexOf('.');
  if (dotIdx <= 0) {
    return null;
  }
  const value = signedValue.slice(0, dotIdx);
  const providedSig = signedValue.slice(dotIdx + 1);
  if (!value || !providedSig) {
    return null;
  }
  const expectedSig = createHmac('sha256', secret)
    .update(value)
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return null;
  }
  return value;
}

export function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.cookie;
  if (!raw) {
    return {};
  }
  const result: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) {
      continue;
    }
    const name = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (name) {
      result[name] = decodeURIComponent(val);
    }
  }
  return result;
}

export function setOAuthStateCookie(
  res: Response,
  req: Request,
  payload: { state: string; platform: string },
  secret: Buffer,
  isProduction: boolean,
): void {
  const encoded = Buffer.from(
    JSON.stringify({
      state: payload.state,
      platform: payload.platform,
      issuedAt: Date.now(),
    } satisfies OAuthStateCookiePayload),
    'utf8',
  ).toString('base64url');

  const signed = signCookieValue(encoded, secret);
  const isSecure =
    isProduction || req.secure || req.headers['x-forwarded-proto'] === 'https';

  res.cookie(OAUTH_STATE_COOKIE_NAME, signed, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure,
    path: '/api/oauth',
    maxAge: 600_000,
  });
}

export function verifyOAuthStateCookie(
  req: Request,
  secret: Buffer,
  expectedState: string,
  expectedPlatform: string,
): { present: boolean; valid: boolean } {
  const cookies = parseCookies(req);
  const rawCookie = cookies[OAUTH_STATE_COOKIE_NAME];
  if (!rawCookie) {
    return { present: false, valid: true };
  }

  const verifiedEncoded = verifySignedCookieValue(rawCookie, secret);
  if (!verifiedEncoded) {
    return { present: true, valid: false };
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(verifiedEncoded, 'base64url').toString('utf8'),
    ) as OAuthStateCookiePayload;
    const valid =
      parsed.state === expectedState &&
      parsed.platform === expectedPlatform &&
      Date.now() - parsed.issuedAt <= 600_000;
    return { present: true, valid };
  } catch {
    return { present: true, valid: false };
  }
}

export function clearOAuthStateCookie(
  res: Response,
  req: Request,
  isProduction: boolean,
): void {
  const isSecure =
    isProduction || req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.clearCookie(OAUTH_STATE_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure,
    path: '/api/oauth',
  });
}
