import { Module } from '@nestjs/common';
import { CoverController } from './cover.controller';
import { CoverService } from './cover.service';
import { BillingModule } from '../billing/billing.module';
import { TasksModule } from '../tasks/tasks.module';

@Module({ imports: [BillingModule, TasksModule], controllers: [CoverController], providers: [CoverService] })
export class CoverModule {}
