import { Module } from '@nestjs/common';
import { MediaExtractionModule } from '../media-extraction/media-extraction.module.js';
import { QueueModule } from '../queue/queue.module.js';
import { DownloadsController } from './downloads.controller.js';
import { DownloadsService } from './downloads.service.js';

@Module({
  imports: [MediaExtractionModule, QueueModule],
  controllers: [DownloadsController],
  providers: [DownloadsService],
})
export class DownloadsModule {}
