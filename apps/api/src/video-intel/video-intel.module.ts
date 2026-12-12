import { Module } from '@nestjs/common';
import { VideoIntelController } from './video-intel.controller';
import { VideoIntelService } from './video-intel.service';
import { SeedFixtureAdapter, UpstreamApiAdapter } from './video-intel.adapter';
import { TasksModule } from '../tasks/tasks.module';

@Module({
  imports: [TasksModule],
  controllers: [VideoIntelController],
  providers: [VideoIntelService, SeedFixtureAdapter, UpstreamApiAdapter],
  exports: [VideoIntelService],
})
export class VideoIntelModule {}
