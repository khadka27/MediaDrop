import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service.js';
import { SkipRateLimit } from './security/rate-limit.guard.js';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @SkipRateLimit()
  getInfo() {
    return this.appService.getInfo();
  }
}
