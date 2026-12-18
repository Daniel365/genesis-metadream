import { Module } from '@nestjs/common';
import { VideoIntelController } from './video-intel.controller';
import { VideoIntelService } from './video-intel.service';
import { SeedFixtureAdapter } from './video-intel.adapter';
import { TasksModule } from '../tasks/tasks.module';
import { CollectModule } from '../collect/collect.module';

@Module({
  imports: [TasksModule, CollectModule],
  controllers: [VideoIntelController],
  // providers 已按 §2.2 收缩：只留 seed_fixture + service，真实采集全部经 gateway
  providers: [VideoIntelService, SeedFixtureAdapter],
  // 重导出 CollectModule：SourcesModule 经 VideoIntelModule 拿到 GatewayProxyService
  exports: [VideoIntelService, CollectModule],
})
export class VideoIntelModule {}
