import { Module } from '@nestjs/common';
import { ResourcesController } from './resources.controller';
import { ResourcesService } from './resources.service';
import { CollectModule } from '../collect/collect.module';

@Module({
  // 解析/主页采集走统一采集层：直连优先，供应商兜底
  imports: [CollectModule],
  controllers: [ResourcesController],
  providers: [ResourcesService],
  exports: [ResourcesService],
})
export class ResourcesModule {}
