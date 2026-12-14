import { Module } from '@nestjs/common';
import { SourcesController } from './sources.controller';
import { SourcesService } from './sources.service';
import { BillingModule } from '../billing/billing.module';
import { TasksModule } from '../tasks/tasks.module';
import { UpstreamProxyService } from '../video-intel/upstream-proxy.service';
import { ApifyDouyinAdapter } from '../video-intel/apify-douyin.adapter';

@Module({ imports: [BillingModule, TasksModule], controllers: [SourcesController], providers: [SourcesService, UpstreamProxyService, ApifyDouyinAdapter], exports: [SourcesService] })
export class SourcesModule {}
