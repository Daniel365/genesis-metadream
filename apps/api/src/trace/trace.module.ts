import 'reflect-metadata';
import { Global, Module } from '@nestjs/common';
import { TraceService } from './trace.service';

/** 全局 Trace 模块：注册后全应用可注入 TraceService */
@Global()
@Module({
  providers: [TraceService],
  exports: [TraceService],
})
export class TraceModule {}
