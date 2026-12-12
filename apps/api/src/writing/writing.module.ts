import { Module } from '@nestjs/common';
import { WritingController } from './writing.controller';
import { WritingService } from './writing.service';
import { BillingModule } from '../billing/billing.module';
import { TasksModule } from '../tasks/tasks.module';
import { AiModule } from '../common/ai.module';

@Module({ imports: [BillingModule, TasksModule, AiModule], controllers: [WritingController], providers: [WritingService] })
export class WritingModule {}
