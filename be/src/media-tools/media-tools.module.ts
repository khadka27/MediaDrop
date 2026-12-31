import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { MediaExtractionModule } from '../media-extraction/media-extraction.module.js';
import { QueueModule } from '../queue/queue.module.js';
import { MediaToolsQueueService } from './media-tools-queue.service.js';
import { MEDIA_TOOLS_QUEUE } from './media-tools.constants.js';
import { MediaToolsController } from './media-tools.controller.js';
import {
  MediaToolCancellationRegistry,
  MediaToolsProcessor,
} from './media-tools.processor.js';
import { MediaToolsService } from './media-tools.service.js';

@Module({
  imports: [
    MediaExtractionModule,
    QueueModule,
    BullModule.registerQueue({
      name: MEDIA_TOOLS_QUEUE,
    }),
  ],
  controllers: [MediaToolsController],
  providers: [
    MediaToolsService,
    MediaToolCancellationRegistry,
    MediaToolsProcessor,
    MediaToolsQueueService,
  ],
})
export class MediaToolsModule {}
