import { Module } from '@nestjs/common';
import { AgenticController } from './agentic.controller';
import { AgenticService } from './agentic.service';
import { SagaCoordinator } from './saga.coordinator';
import { SqliteSagaStore } from './saga.store';
import { HarnessClient } from './harness.client';

@Module({
  controllers: [AgenticController],
  providers: [
    AgenticService,
    SagaCoordinator,
    HarnessClient,
    // SagaCoordinator 用 @Inject('SAGA_STORE') 注入；注册 SQLite 实现即启用真持久化。
    // 移除此 provider 会降级为纯内存（SagaStore 是 @Optional）。
    { provide: 'SAGA_STORE', useClass: SqliteSagaStore },
  ],
  exports: [AgenticService, SagaCoordinator],
})
export class AgenticModule {}
