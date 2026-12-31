import type { ExtractedMediaMetadata } from '../../media-extraction/types/media-extraction.types.js';

export type OAuthPlatform = 'vimeo' | 'youtube';

export interface OAuthTokenExchangeResult {
  accessToken: string;
  refreshToken: string | null;
  tokenType: string;
  scopes: string[];
  expiresAt: Date | null;
  providerAccountId: string;
  providerDisplayName: string | null;
}

export interface OAuthTokenRefreshResult {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
  scopes?: string[];
}

export interface OAuthProviderCapability {
  platform: OAuthPlatform;
  displayName: string;
  configured: boolean;
  scopes: string[];
  supportsMetadata: boolean;
  supportsPrivateDownload: boolean;
  policyNote: string;
}

export interface OAuthProvider {
  readonly platform: OAuthPlatform;
  readonly displayName: string;
  readonly scopes: readonly string[];
  readonly supportsMetadata: boolean;
  readonly supportsPrivateDownload: boolean;
  readonly policyNote: string;

  isConfigured(): boolean;
  getCapability(): OAuthProviderCapability;
  buildAuthorizeUrl(state: string, codeChallenge: string): string;
  exchangeCode(
    code: string,
    codeVerifier: string,
  ): Promise<OAuthTokenExchangeResult>;
  refreshAccessToken?(refreshToken: string): Promise<OAuthTokenRefreshResult>;
  revokeToken(accessToken: string): Promise<void>;
  extractAuthorizedMedia(
    url: string,
    accessToken: string,
  ): Promise<ExtractedMediaMetadata>;
}
