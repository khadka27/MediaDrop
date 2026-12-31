import {
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthorizedAccount } from '@prisma/client';
import { Redis } from 'ioredis';
import { createHash, randomBytes } from 'node:crypto';
import type { EnvConfig } from '../../config/env.schema.js';
import { MediaExtractionError } from '../../media-extraction/errors/media-extraction.error.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { REDIS_CLIENT } from '../../redis/redis.constants.js';
import { TokenCryptoService } from '../crypto/token-crypto.service.js';
import type {
  OAuthPlatform,
  OAuthProvider,
  OAuthProviderCapability,
} from '../providers/oauth-provider.interface.js';
import { VimeoOAuthProvider } from '../providers/vimeo-oauth.provider.js';
import { YoutubeOAuthProvider } from '../providers/youtube-oauth.provider.js';

export type AccountStatus = 'active' | 'expired' | 'revoked';

export interface PublicConnectedAccount {
  id: string;
  platform: OAuthPlatform;
  providerAccountId: string;
  providerDisplayName: string | null;
  scopes: string[];
  status: AccountStatus;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface StoredOAuthState {
  platform: OAuthPlatform;
  codeVerifier: string;
  createdAt: number;
}

const OAUTH_STATE_TTL_SECONDS = 600;

@Injectable()
export class OAuthAccountsService implements OnModuleDestroy {
  private readonly providers: Map<OAuthPlatform, OAuthProvider>;
  private readonly redis: Redis;
  private readonly ownsRedisClient: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: TokenCryptoService,
    vimeoProvider: VimeoOAuthProvider,
    youtubeProvider: YoutubeOAuthProvider,
    configService: ConfigService<EnvConfig, true>,
    @Optional() @Inject(REDIS_CLIENT) sharedRedis?: Redis,
  ) {
    this.providers = new Map<OAuthPlatform, OAuthProvider>([
      [vimeoProvider.platform, vimeoProvider],
      [youtubeProvider.platform, youtubeProvider],
    ]);

    if (sharedRedis) {
      this.redis = sharedRedis;
      this.ownsRedisClient = false;
    } else {
      const host = configService.getOrThrow<string>('REDIS_HOST');
      const port = configService.getOrThrow<number>('REDIS_PORT');
      const password = configService.get<string>('REDIS_PASSWORD') ?? '';
      this.redis = new Redis({
        host,
        port,
        ...(password ? { password } : {}),
        maxRetriesPerRequest: null,
      });
      this.ownsRedisClient = true;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.ownsRedisClient) {
      await this.redis.quit().catch(() => undefined);
    }
  }

  listProviders(): OAuthProviderCapability[] {
    return [...this.providers.values()].map((provider) =>
      provider.getCapability(),
    );
  }

  getProvider(platform: OAuthPlatform): OAuthProvider {
    const provider = this.providers.get(platform);
    if (!provider) {
      throw new MediaExtractionError({
        code: 'UNSUPPORTED_URL',
        message: `OAuth provider "${platform}" is not supported`,
        retryable: false,
      });
    }
    return provider;
  }

  async startAuthorization(platform: OAuthPlatform): Promise<{
    platform: OAuthPlatform;
    authorizationUrl: string;
    state: string;
  }> {
    const provider = this.getProvider(platform);
    const state = randomBytes(24).toString('base64url');
    const codeVerifier = randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');

    const authorizationUrl = provider.buildAuthorizeUrl(state, codeChallenge);
    const statePayload: StoredOAuthState = {
      platform,
      codeVerifier,
      createdAt: Date.now(),
    };

    await this.redis.set(
      this.getStateKey(state),
      JSON.stringify(statePayload),
      'EX',
      OAUTH_STATE_TTL_SECONDS,
    );

    return {
      platform,
      authorizationUrl,
      state,
    };
  }

  async handleCallback(
    platform: OAuthPlatform,
    code: string,
    state: string,
  ): Promise<PublicConnectedAccount> {
    const stateKey = this.getStateKey(state);
    const rawState = await this.redis.get(stateKey);
    await this.redis.del(stateKey);

    if (!rawState) {
      throw new MediaExtractionError({
        code: 'OAUTH_STATE_INVALID',
        message: 'OAuth state is missing, expired, or already used',
        platform,
      });
    }

    let parsedState: StoredOAuthState;
    try {
      parsedState = JSON.parse(rawState) as StoredOAuthState;
    } catch {
      throw new MediaExtractionError({
        code: 'OAUTH_STATE_INVALID',
        message: 'OAuth state payload was corrupted',
        platform,
      });
    }

    if (parsedState.platform !== platform) {
      throw new MediaExtractionError({
        code: 'OAUTH_STATE_INVALID',
        message: 'OAuth state platform mismatch',
        platform,
      });
    }

    const provider = this.getProvider(platform);
    const exchanged = await provider.exchangeCode(
      code,
      parsedState.codeVerifier,
    );

    const encryptedAccessToken = this.crypto.encrypt(exchanged.accessToken);
    const encryptedRefreshToken = exchanged.refreshToken
      ? this.crypto.encrypt(exchanged.refreshToken)
      : null;

    const record = await this.prisma.authorizedAccount.upsert({
      where: {
        platform_providerAccountId: {
          platform,
          providerAccountId: exchanged.providerAccountId,
        },
      },
      create: {
        platform,
        providerAccountId: exchanged.providerAccountId,
        providerDisplayName: exchanged.providerDisplayName,
        encryptedAccessToken,
        encryptedRefreshToken,
        tokenType: exchanged.tokenType,
        scopes: exchanged.scopes,
        expiresAt: exchanged.expiresAt,
        revokedAt: null,
      },
      update: {
        providerDisplayName: exchanged.providerDisplayName,
        encryptedAccessToken,
        encryptedRefreshToken,
        tokenType: exchanged.tokenType,
        scopes: exchanged.scopes,
        expiresAt: exchanged.expiresAt,
        revokedAt: null,
      },
    });

    return this.toPublicAccount(record);
  }

  async listAccounts(): Promise<PublicConnectedAccount[]> {
    const records = await this.prisma.authorizedAccount.findMany({
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        platform: true,
        providerAccountId: true,
        providerDisplayName: true,
        scopes: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    return records.map((record) => this.toPublicAccount(record));
  }

  async getValidAccessToken(
    platform: OAuthPlatform,
    accountId?: string,
  ): Promise<{ account: PublicConnectedAccount; accessToken: string }> {
    const record = accountId
      ? await this.prisma.authorizedAccount.findFirst({
          where: { id: accountId, platform },
        })
      : await this.prisma.authorizedAccount.findFirst({
          where: { platform, revokedAt: null },
          orderBy: { updatedAt: 'desc' },
        });

    if (!record) {
      throw new MediaExtractionError({
        code: 'AUTH_REQUIRED',
        message: `No connected ${platform} account found. Connect an authorized account via official OAuth first.`,
        platform,
      });
    }

    if (record.revokedAt) {
      throw new MediaExtractionError({
        code: 'TOKEN_REVOKED',
        message: `The ${platform} OAuth connection has been revoked. Reconnect via official OAuth.`,
        platform,
      });
    }

    const isExpired =
      record.expiresAt !== null &&
      record.expiresAt.getTime() <= Date.now() + 30_000;

    if (!isExpired) {
      return {
        account: this.toPublicAccount(record),
        accessToken: this.crypto.decrypt(record.encryptedAccessToken),
      };
    }

    const provider = this.getProvider(platform);
    if (!record.encryptedRefreshToken || !provider.refreshAccessToken) {
      throw new MediaExtractionError({
        code: 'TOKEN_EXPIRED',
        message: `The ${platform} OAuth token has expired. Reconnect your account via official OAuth.`,
        platform,
      });
    }

    const refreshToken = this.crypto.decrypt(record.encryptedRefreshToken);
    const refreshed = await provider.refreshAccessToken(refreshToken);
    const updated = await this.prisma.authorizedAccount.update({
      where: { id: record.id },
      data: {
        encryptedAccessToken: this.crypto.encrypt(refreshed.accessToken),
        ...(refreshed.refreshToken
          ? {
              encryptedRefreshToken: this.crypto.encrypt(
                refreshed.refreshToken,
              ),
            }
          : {}),
        expiresAt: refreshed.expiresAt,
        ...(refreshed.scopes ? { scopes: refreshed.scopes } : {}),
      },
    });

    return {
      account: this.toPublicAccount(updated),
      accessToken: refreshed.accessToken,
    };
  }

  async revokeAccount(accountId: string): Promise<PublicConnectedAccount> {
    const record = await this.prisma.authorizedAccount.findUnique({
      where: { id: accountId },
    });

    if (!record) {
      throw new NotFoundException({
        error: {
          code: 'ACCOUNT_NOT_FOUND',
          message: `Connected account "${accountId}" was not found`,
        },
      });
    }

    if (!record.revokedAt && record.encryptedAccessToken !== 'REVOKED') {
      const provider = this.providers.get(record.platform as OAuthPlatform);
      if (provider) {
        try {
          const accessToken = this.crypto.decrypt(record.encryptedAccessToken);
          await provider.revokeToken(accessToken);
        } catch {
          // Proceed with local revocation even if upstream token already expired
        }
      }
    }

    const updated = await this.prisma.authorizedAccount.update({
      where: { id: accountId },
      data: {
        revokedAt: record.revokedAt ?? new Date(),
        encryptedAccessToken: 'REVOKED',
        encryptedRefreshToken: null,
      },
    });

    return this.toPublicAccount(updated);
  }

  async disconnectAccount(
    accountId: string,
  ): Promise<{ id: string; disconnected: boolean }> {
    const record = await this.prisma.authorizedAccount.findUnique({
      where: { id: accountId },
    });

    if (!record) {
      throw new NotFoundException({
        error: {
          code: 'ACCOUNT_NOT_FOUND',
          message: `Connected account "${accountId}" was not found`,
        },
      });
    }

    if (!record.revokedAt && record.encryptedAccessToken !== 'REVOKED') {
      const provider = this.providers.get(record.platform as OAuthPlatform);
      if (provider) {
        try {
          const accessToken = this.crypto.decrypt(record.encryptedAccessToken);
          await provider.revokeToken(accessToken);
        } catch {
          // Proceed with disconnecting locally
        }
      }
    }

    await this.prisma.authorizedAccount.delete({
      where: { id: accountId },
    });

    return { id: accountId, disconnected: true };
  }

  toPublicAccount(
    record: Pick<
      AuthorizedAccount,
      | 'id'
      | 'platform'
      | 'providerAccountId'
      | 'providerDisplayName'
      | 'scopes'
      | 'expiresAt'
      | 'revokedAt'
      | 'createdAt'
      | 'updatedAt'
    >,
  ): PublicConnectedAccount {
    let status: AccountStatus = 'active';
    if (record.revokedAt) {
      status = 'revoked';
    } else if (
      record.expiresAt !== null &&
      record.expiresAt.getTime() <= Date.now()
    ) {
      status = 'expired';
    }

    return {
      id: record.id,
      platform: record.platform as OAuthPlatform,
      providerAccountId: record.providerAccountId,
      providerDisplayName: record.providerDisplayName,
      scopes: record.scopes,
      status,
      expiresAt: record.expiresAt ? record.expiresAt.toISOString() : null,
      revokedAt: record.revokedAt ? record.revokedAt.toISOString() : null,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private getStateKey(state: string): string {
    return `mediadrop:oauth:state:${state}`;
  }
}
