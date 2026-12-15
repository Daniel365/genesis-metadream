import { Global, Module } from '@nestjs/common';
import { ModelsService } from './models.service';
import { ModelsController } from './models.controller';
import { ModelRegistry } from './registry.service';
import { SecretsService } from './secrets.service';
import { BuiltinAdapter } from './adapters/builtin.adapter';
import { ByokAdapter } from './adapters/byok.adapter';
import { BridgeAdapter } from './adapters/bridge.adapter';

/**
 * 模型中心。Global 是因为 AiService 需要注入 ModelRegistry，
 * 而 AiModule 又被其它模块普遍依赖——做成全局模块避免循环依赖。
 */
@Global()
@Module({
  controllers: [ModelsController],
  providers: [
    SecretsService,
    BuiltinAdapter,
    ByokAdapter,
    BridgeAdapter,
    ModelRegistry,
    ModelsService,
  ],
  exports: [ModelRegistry, ModelsService, SecretsService],
})
export class ModelsModule {}
