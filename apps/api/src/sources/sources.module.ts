import { Module } from '@nestjs/common';
import { SourcesController } from './sources.controller';
import { SourcesService } from './sources.service';
import { BillingModule } from '../billing/billing.module';
import { TasksModule } from '../tasks/tasks.module';

@Module({ imports: [BillingModule, TasksModule], controllers: [SourcesController], providers: [SourcesService] })
export class SourcesModule {}
