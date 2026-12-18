import { Module } from '@nestjs/common';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { RepurposeController } from './repurpose.controller';
import { RepurposeService } from './repurpose.service';
import { BillingModule } from '../billing/billing.module';
import { TasksModule } from '../tasks/tasks.module';

@Module({ imports: [BillingModule, TasksModule, WorkspacesModule], controllers: [RepurposeController], providers: [RepurposeService], exports: [RepurposeService] })
export class RepurposeModule {}
