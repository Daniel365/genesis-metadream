import { Module } from '@nestjs/common';
import { RepurposeController } from './repurpose.controller';
import { RepurposeService } from './repurpose.service';
import { BillingModule } from '../billing/billing.module';
import { TasksModule } from '../tasks/tasks.module';

@Module({ imports: [BillingModule, TasksModule], controllers: [RepurposeController], providers: [RepurposeService] })
export class RepurposeModule {}
