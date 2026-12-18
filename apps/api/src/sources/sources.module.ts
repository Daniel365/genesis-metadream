import { Module } from '@nestjs/common';
import { SourcesController } from './sources.controller';
import { SourcesService } from './sources.service';
import { SourceAnalysisService } from './source-analysis.service';
import { BillingModule } from '../billing/billing.module';
import { TasksModule } from '../tasks/tasks.module';
import { VideoIntelModule } from '../video-intel/video-intel.module';
import { UpstreamProxyService } from '../video-intel/upstream-proxy.service';
import { ApifyDouyinAdapter } from '../video-intel/apify-douyin.adapter';

/**
 * VideoIntelModule 只为拿到预览接口里的评论样本（文案分析的「评论需求」段）。
 * 单向依赖：sources → video-intel，video-intel 不认识 sources，不存在循环。
 */
@Module({
  imports: [BillingModule, TasksModule, VideoIntelModule],
  controllers: [SourcesController],
  providers: [SourcesService, SourceAnalysisService, UpstreamProxyService, ApifyDouyinAdapter],
  exports: [SourcesService],
})
export class SourcesModule {}
