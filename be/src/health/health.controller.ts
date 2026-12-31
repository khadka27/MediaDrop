import { InjectQueue } from '@nestjs/bullmq';
import { Controller, Get } from '@nestjs/common';
import { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service.js';
import { DOWNLOAD_QUEUE } from '../queue/queue.constants.js';
import { SkipRateLimit } from '../security/rate-limit.guard.js';

interface HealthCheckResponse {
  status: 'ok' | 'degraded';
  service: string;
  timestamp: string;
  checks: {
    postgres: 'up' | 'down';
    redis: 'up' | 'down';
  };
}

@Controller('api/health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(DOWNLOAD_QUEUE) private readonly downloadQueue: Queue,
  ) {}

  @Get()
  @SkipRateLimit()
  async check(): Promise<HealthCheckResponse> {
    const postgres = await this.checkPostgres();
    const redis = await this.checkRedis();

    return {
      status: postgres === 'up' && redis === 'up' ? 'ok' : 'degraded',
      service: 'media-drop-be',
      timestamp: new Date().toISOString(),
      checks: {
        postgres,
        redis,
      },
    };
  }

  private async checkPostgres(): Promise<'up' | 'down'> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return 'up';
    } catch {
      return 'down';
    }
  }

  private async checkRedis(): Promise<'up' | 'down'> {
    try {
      await this.downloadQueue.getJobCounts();
      return 'up';
    } catch {
      return 'down';
    }
  }
}
