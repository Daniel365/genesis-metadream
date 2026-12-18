import { Global, Module } from '@nestjs/common';
import { DigitalHumanController } from './digital-human.controller';
import { DigitalHumanService } from './digital-human.service';
import { DriverRegistry } from './drivers/registry.service';

/**
 * 数字人档案 + 驱动注册表。
 *
 * Global 的理由和 TtsModule 一样：production 要注入 DigitalHumanService 校验 avatar_id，
 * agentic / mcp 后续也要用，做成全局免得各模块反复 import。
 */
@Global()
@Module({
  controllers: [DigitalHumanController],
  providers: [DigitalHumanService, DriverRegistry],
  exports: [DigitalHumanService, DriverRegistry],
})
export class DigitalHumanModule {}
