import { ConfigService } from '@nestjs/config';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { EnvConfig } from '../../config/env.schema.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { TokenCryptoService } from '../crypto/token-crypto.service.js';
import type { VimeoOAuthProvider } from '../providers/vimeo-oauth.provider.js';
import type { YoutubeOAuthProvider } from '../providers/youtube-oauth.provider.js';
import { OAuthAccountsService } from './oauth-accounts.service.js';

describe('OAuthAccountsService', () => {
  const createdServices: OAuthAccountsService[] = [];

  afterAll(async () => {
    await Promise.all(createdServices.map((s) => s.onModuleDestroy()));
  });

  function createHarness() {
    const config = {
      get: (key: string) => {
        if (key === 'TOKEN_ENCRYPTION_KEY') {
          return '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
        }
        if (key === 'NODE_ENV') {
          return 'test';
        }
        if (key === 'REDIS_PASSWORD') {
          return '';
        }
        return undefined;
      },
      getOrThrow: (key: string) => {
        if (key === 'REDIS_HOST') {
          return 'localhost';
        }
        if (key === 'REDIS_PORT') {
          return 6379;
        }
        return '';
      },
    } as unknown as ConfigService<EnvConfig, true>;

    const crypto = new TokenCryptoService(config);

    const store = new Map<string, Record<string, unknown>>();
    const prisma = {
      authorizedAccount: {
        findFirst: vi.fn(
          ({ where }: { where: { id?: string; platform?: string } }) => {
            for (const row of store.values()) {
              if (where.id && row.id !== where.id) {
                continue;
              }
              if (where.platform && row.platform !== where.platform) {
                continue;
              }
              return Promise.resolve(row);
            }
            return Promise.resolve(null);
          },
        ),
        findUnique: vi.fn(({ where }: { where: { id: string } }) =>
          Promise.resolve(store.get(where.id) ?? null),
        ),
        findMany: vi.fn(() => Promise.resolve([...store.values()])),
        update: vi.fn(
          ({
            where,
            data,
          }: {
            where: { id: string };
            data: Record<string, unknown>;
          }) => {
            const existing = store.get(where.id);
            if (!existing) {
              return Promise.resolve(null);
            }
            const next = { ...existing, ...data, updatedAt: new Date() };
            store.set(where.id, next);
            return Promise.resolve(next);
          },
        ),
        delete: vi.fn(({ where }: { where: { id: string } }) => {
          const existing = store.get(where.id);
          store.delete(where.id);
          return Promise.resolve(existing);
        }),
      },
    } as unknown as PrismaService;

    const vimeoRevokeSpy = vi.fn().mockResolvedValue(undefined);
    const vimeoProvider = {
      platform: 'vimeo',
      displayName: 'Vimeo',
      getCapability: vi.fn(),
      revokeToken: vimeoRevokeSpy,
    } as unknown as VimeoOAuthProvider;

    const youtubeRefreshSpy = vi.fn().mockResolvedValue({
      accessToken: 'fresh-access-token',
      refreshToken: 'fresh-refresh-token',
      expiresAt: new Date(Date.now() + 3600_000),
    });
    const youtubeRevokeSpy = vi.fn().mockResolvedValue(undefined);
    const youtubeProvider = {
      platform: 'youtube',
      displayName: 'YouTube',
      getCapability: vi.fn(),
      refreshAccessToken: youtubeRefreshSpy,
      revokeToken: youtubeRevokeSpy,
    } as unknown as YoutubeOAuthProvider;

    const service = new OAuthAccountsService(
      prisma,
      crypto,
      vimeoProvider,
      youtubeProvider,
      config,
    );
    createdServices.push(service);

    return {
      service,
      store,
      crypto,
      vimeoRevokeSpy,
      youtubeRefreshSpy,
    };
  }

  it('auto-refreshes expired YouTube tokens and re-encrypts them', async () => {
    const { service, store, crypto, youtubeRefreshSpy } = createHarness();
    store.set('acc-yt', {
      id: 'acc-yt',
      platform: 'youtube',
      providerAccountId: 'chan-1',
      providerDisplayName: 'Owner Channel',
      encryptedAccessToken: crypto.encrypt('old-access'),
      encryptedRefreshToken: crypto.encrypt('old-refresh'),
      tokenType: 'Bearer',
      scopes: ['youtube.readonly'],
      expiresAt: new Date(Date.now() - 10_000),
      revokedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = await service.getValidAccessToken('youtube', 'acc-yt');
    expect(result.accessToken).toBe('fresh-access-token');
    expect(youtubeRefreshSpy).toHaveBeenCalledWith('old-refresh');
    const updatedRow = store.get('acc-yt')!;
    expect(crypto.decrypt(updatedRow.encryptedAccessToken as string)).toBe(
      'fresh-access-token',
    );
  });

  it('throws TOKEN_EXPIRED when expired and no refresh token exists', async () => {
    const { service, store, crypto } = createHarness();
    store.set('acc-vimeo', {
      id: 'acc-vimeo',
      platform: 'vimeo',
      providerAccountId: 'v-1',
      providerDisplayName: 'Vimeo Owner',
      encryptedAccessToken: crypto.encrypt('vimeo-secret'),
      encryptedRefreshToken: null,
      tokenType: 'bearer',
      scopes: ['private'],
      expiresAt: new Date(Date.now() - 5000),
      revokedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await expect(
      service.getValidAccessToken('vimeo', 'acc-vimeo'),
    ).rejects.toMatchObject({
      code: 'TOKEN_EXPIRED',
    });
  });

  it('revokes upstream token, scrubs stored ciphertexts, and disconnects cleanly', async () => {
    const { service, store, crypto, vimeoRevokeSpy } = createHarness();
    store.set('acc-vimeo', {
      id: 'acc-vimeo',
      platform: 'vimeo',
      providerAccountId: 'v-1',
      providerDisplayName: 'Vimeo Owner',
      encryptedAccessToken: crypto.encrypt('vimeo-secret'),
      encryptedRefreshToken: null,
      tokenType: 'bearer',
      scopes: ['private'],
      expiresAt: null,
      revokedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const revoked = await service.revokeAccount('acc-vimeo');
    expect(revoked.status).toBe('revoked');
    expect(vimeoRevokeSpy).toHaveBeenCalledWith('vimeo-secret');
    expect(store.get('acc-vimeo')?.encryptedAccessToken).toBe('REVOKED');

    await expect(
      service.getValidAccessToken('vimeo', 'acc-vimeo'),
    ).rejects.toMatchObject({
      code: 'TOKEN_REVOKED',
    });

    const disconnected = await service.disconnectAccount('acc-vimeo');
    expect(disconnected).toEqual({ id: 'acc-vimeo', disconnected: true });
    expect(store.has('acc-vimeo')).toBe(false);
  });
});
