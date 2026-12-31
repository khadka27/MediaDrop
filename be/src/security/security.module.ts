import { Global, Module } from '@nestjs/common';
import { MediaExtractionModule } from '../media-extraction/media-extraction.module.js';
import { RateLimitGuard } from './rate-limit.guard.js';
import { ResourceQuotaService } from './resource-quota.service.js';
import { SsrfGuardService } from './ssrf-guard.service.js';

@Global()
@Module({
  imports: [MediaExtractionModule],
  providers: [SsrfGuardService, RateLimitGuard, ResourceQuotaService],
  exports: [SsrfGuardService, RateLimitGuard, ResourceQuotaService],
})
export class SecurityModule {}
