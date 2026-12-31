import { Module } from '@nestjs/common';
import { DailymotionAdapter } from './adapters/dailymotion.adapter.js';
import { FacebookAdapter } from './adapters/facebook.adapter.js';
import { GenericAdapter } from './adapters/generic.adapter.js';
import { InstagramAdapter } from './adapters/instagram.adapter.js';
import { PeerTubeAdapter } from './adapters/peertube.adapter.js';
import { PlatformAdapterRegistry } from './adapters/platform-adapter.registry.js';
import { RedditAdapter } from './adapters/reddit.adapter.js';
import { SoundCloudAdapter } from './adapters/soundcloud.adapter.js';
import { TiktokAdapter } from './adapters/tiktok.adapter.js';
import { VimeoAdapter } from './adapters/vimeo.adapter.js';
import { XAdapter } from './adapters/x.adapter.js';
import { YoutubeAdapter } from './adapters/youtube.adapter.js';
import { MediaExtractionController } from './media-extraction.controller.js';
import { MediaExtractionService } from './media-extraction.service.js';
import { ProcessRunnerService } from './process/process-runner.service.js';
import { DownloadArtifactService } from './services/download-artifact.service.js';
import { FfmpegService } from './services/ffmpeg.service.js';
import { FfprobeService } from './services/ffprobe.service.js';
import { MediaPreviewService } from './services/media-preview.service.js';
import { YtdlpService } from './services/ytdlp.service.js';

@Module({
  controllers: [MediaExtractionController],
  providers: [
    ProcessRunnerService,
    FfprobeService,
    FfmpegService,
    YtdlpService,
    DownloadArtifactService,
    MediaPreviewService,
    YoutubeAdapter,
    TiktokAdapter,
    InstagramAdapter,
    XAdapter,
    FacebookAdapter,
    RedditAdapter,
    VimeoAdapter,
    DailymotionAdapter,
    PeerTubeAdapter,
    SoundCloudAdapter,
    GenericAdapter,
    PlatformAdapterRegistry,
    MediaExtractionService,
  ],
  exports: [
    MediaExtractionService,
    PlatformAdapterRegistry,
    DownloadArtifactService,
    MediaPreviewService,
    ProcessRunnerService,
    FfmpegService,
    FfprobeService,
  ],
})
export class MediaExtractionModule {}
