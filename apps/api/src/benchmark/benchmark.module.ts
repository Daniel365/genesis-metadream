import { Module } from '@nestjs/common';
import { BenchmarkController } from './benchmark.controller';
import { SectorMapService } from './sector-map.service';
import { AccountMonitorService } from './account-monitor.service';
import { VideoIntelModule } from '../video-intel/video-intel.module';

@Module({
  imports: [VideoIntelModule],
  controllers: [BenchmarkController],
  providers: [SectorMapService, AccountMonitorService],
  exports: [SectorMapService, AccountMonitorService],
})
export class BenchmarkModule {}
