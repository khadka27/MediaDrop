import { Module } from '@nestjs/common';
import { MediaExtractionModule } from '../media-extraction/media-extraction.module.js';
import { AuthorizedMediaController } from './authorized-media.controller.js';
import { AuthorizedMediaService } from './authorized-media.service.js';
import { TokenCryptoService } from './crypto/token-crypto.service.js';
import { OAuthAccountsService } from './oauth/oauth-accounts.service.js';
import { VimeoOAuthProvider } from './providers/vimeo-oauth.provider.js';
import { YoutubeOAuthProvider } from './providers/youtube-oauth.provider.js';

@Module({
  imports: [MediaExtractionModule],
  controllers: [AuthorizedMediaController],
  providers: [
    TokenCryptoService,
    VimeoOAuthProvider,
    YoutubeOAuthProvider,
    OAuthAccountsService,
    AuthorizedMediaService,
  ],
  exports: [OAuthAccountsService, AuthorizedMediaService],
})
export class AuthorizedMediaModule {}
