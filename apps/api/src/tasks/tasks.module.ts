import { Module } from '@nestjs/common';
import { TasksController } from './tasks.controller';
import { JobsService } from './jobs.service';
import { BillingModule } from '../billing/billing.module';

@Module({ imports: [BillingModule], controllers: [TasksController], providers: [JobsService], exports: [JobsService] })
export class TasksModule {}
