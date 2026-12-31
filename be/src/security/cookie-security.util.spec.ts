import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import {
  OAUTH_STATE_COOKIE_NAME,
  setOAuthStateCookie,
  verifyOAuthStateCookie,
} from './cookie-security.util.js';

describe('cookie-security.util', () => {
  const secret = Buffer.from('0123456789abcdef0123456789abcdef', 'utf8');

  it('sets signed HttpOnly SameSite=Lax Secure cookies and verifies matching state/platform', () => {
    let capturedName = '';
    let capturedValue = '';
    let capturedOptions: Record<string, unknown> = {};

    const res = {
      cookie: vi.fn(
        (name: string, val: string, opts: Record<string, unknown>) => {
          capturedName = name;
          capturedValue = val;
          capturedOptions = opts;
        },
      ),
    } as unknown as Response;

    const req = {
      secure: false,
      headers: {},
    } as unknown as Request;

    setOAuthStateCookie(
      res,
      req,
      { state: 'state-123', platform: 'vimeo' },
      secret,
      true,
    );

    expect(capturedName).toBe(OAUTH_STATE_COOKIE_NAME);
    expect(capturedOptions).toMatchObject({
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      path: '/api/oauth',
    });

    const callbackReq = {
      headers: {
        cookie: `${OAUTH_STATE_COOKIE_NAME}=${encodeURIComponent(capturedValue)}`,
      },
    } as unknown as Request;

    expect(
      verifyOAuthStateCookie(callbackReq, secret, 'state-123', 'vimeo'),
    ).toEqual({ present: true, valid: true });

    expect(
      verifyOAuthStateCookie(callbackReq, secret, 'wrong-state', 'vimeo'),
    ).toEqual({ present: true, valid: false });

    const tamperedReq = {
      headers: {
        cookie: `${OAUTH_STATE_COOKIE_NAME}=${encodeURIComponent(capturedValue + 'x')}`,
      },
    } as unknown as Request;

    expect(
      verifyOAuthStateCookie(tamperedReq, secret, 'state-123', 'vimeo'),
    ).toEqual({ present: true, valid: false });
  });
});
