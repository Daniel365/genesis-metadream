import { Module } from '@nestjs/common';
import { SourcesModule } from '../sources/sources.module';
import { WritingModule } from '../writing/writing.module';
import { ProductionModule } from '../production/production.module';
import { SecurityModule } from '../security';
import { McpService } from './mcp.service';
import { McpController } from './mcp.controller';

/**
 * MCP 门面模块：把 Sources/Writing/Production 的真实写能力收口给 Python AI Agent。
 * 依赖的业务模块在各自文件里已 exports 对应 Service，这里直接 imports。
 */
@Module({
  imports: [SourcesModule, WritingModule, ProductionModule, SecurityModule],
  controllers: [McpController],
  providers: [McpService],
  exports: [McpService],
})
export class McpModule {}
