import { Module } from '@nestjs/common';
import { AgenticController } from './agentic.controller';
import { AgenticService } from './agentic.service';
import { SagaCoordinator } from './saga.coordinator';

@Module({
  controllers: [AgenticController],
  providers: [AgenticService, SagaCoordinator],
  exports: [AgenticService, SagaCoordinator],
})
export class AgenticModule {}
