import { Module } from '@nestjs/common';
import { IntakeController } from './intake.controller';
import { IntakeService } from './intake.service';
import { SourcesModule } from '../sources/sources.module';
import { BillingModule } from '../billing/billing.module';
import { TasksModule } from '../tasks/tasks.module';

/**
 * 导入素材模块（PRD §6 的 A1 / A2）。
 *
 * 单向依赖：intake → sources。链接解析与「提取全文」只在 SourcesService 里实现过一次，
 * 这里注入它复用；反过来 sources 不认识 intake，不存在循环。
 * Billing / Tasks 是记账与排队要用的基础模块，没有它们 job 就跑不起来。
 */
@Module({
  imports: [SourcesModule, BillingModule, TasksModule],
  controllers: [IntakeController],
  providers: [IntakeService],
  exports: [IntakeService],
})
export class IntakeModule {}
