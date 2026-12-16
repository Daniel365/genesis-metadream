import { Module } from '@nestjs/common';
import { VideoIntelController } from './video-intel.controller';
import { VideoIntelService } from './video-intel.service';
import { SeedFixtureAdapter, UpstreamApiAdapter } from './video-intel.adapter';
import { ApifyDouyinAdapter } from './apify-douyin.adapter';
import { TikHubAdapter } from './tikhub.adapter';
import { UpstreamProxyService } from './upstream-proxy.service';
import { TasksModule } from '../tasks/tasks.module';
import { CollectModule } from '../collect/collect.module';

@Module({
  imports: [TasksModule, CollectModule],
  controllers: [VideoIntelController],
  providers: [VideoIntelService, SeedFixtureAdapter, UpstreamApiAdapter, ApifyDouyinAdapter, TikHubAdapter, UpstreamProxyService],
  exports: [VideoIntelService, TikHubAdapter],
})
export class VideoIntelModule {}
