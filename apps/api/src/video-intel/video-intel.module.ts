import { Module } from '@nestjs/common';
import { VideoIntelController } from './video-intel.controller';
import { VideoIntelService } from './video-intel.service';
import { SeedFixtureAdapter, UpstreamApiAdapter } from './video-intel.adapter';
import { ApifyDouyinAdapter } from './apify-douyin.adapter';
import { UpstreamProxyService } from './upstream-proxy.service';
import { TasksModule } from '../tasks/tasks.module';

@Module({
  imports: [TasksModule],
  controllers: [VideoIntelController],
  providers: [VideoIntelService, SeedFixtureAdapter, UpstreamApiAdapter, ApifyDouyinAdapter, UpstreamProxyService],
  exports: [VideoIntelService],
})
export class VideoIntelModule {}
