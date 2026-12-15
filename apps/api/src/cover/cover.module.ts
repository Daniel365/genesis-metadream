import { Module } from '@nestjs/common';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { CoverController } from './cover.controller';
import { CoverService } from './cover.service';
import { BillingModule } from '../billing/billing.module';
import { TasksModule } from '../tasks/tasks.module';

@Module({ imports: [BillingModule, TasksModule, WorkspacesModule], controllers: [CoverController], providers: [CoverService] })
export class CoverModule {}
