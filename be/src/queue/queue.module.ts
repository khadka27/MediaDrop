import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from '../config/env.schema.js';
import { MediaExtractionModule } from '../media-extraction/media-extraction.module.js';
import { DownloadProgressService } from './download-progress.service.js';
import { DownloadProcessor } from './download.processor.js';
import { DOWNLOAD_QUEUE } from './queue.constants.js';

@Module({
  imports: [
    MediaExtractionModule,
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService<EnvConfig, true>) => {
        const host = configService.getOrThrow<string>('REDIS_HOST');
        const port = configService.getOrThrow<number>('REDIS_PORT');
        const password = configService.get<string>('REDIS_PASSWORD');
        const prefix = configService.getOrThrow<string>('BULLMQ_PREFIX');

        return {
          prefix,
          connection: {
            host,
            port,
            ...(password ? { password } : {}),
            maxRetriesPerRequest: null,
          },
        };
      },
    }),
    BullModule.registerQueue({
      name: DOWNLOAD_QUEUE,
    }),
  ],
  providers: [DownloadProgressService, DownloadProcessor],
  exports: [BullModule, DownloadProgressService],
})
export class QueueModule {}
