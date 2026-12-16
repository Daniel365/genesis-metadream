import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ConfigService } from './config.service';
import { ScheduleService } from './schedule.service';
import { VideoIntelService } from '../video-intel/video-intel.service';
import { AiService } from '../common/ai.service';
import { StorageService } from '../storage/storage.service';

/**
 * 系统管理 · 系统配置。
 *
 * 全局配置（不属于某个工作台），与 /workspaces/:id/settings 分工：
 *   /system/*        → 环境变量、自动采集调度、服务状态
 *   /workspaces/:id  → 工作台自己的规则、模型、平台清单
 */
@Controller('system')
export class SystemController {
  constructor(
    private readonly config: ConfigService,
    private readonly schedule: ScheduleService,
    private readonly vi: VideoIntelService,
    private readonly ai: AiService,
    private readonly db: StorageService,
  ) {}

  /** 全量生效配置（分好组），系统配置页与「服务连接」tab 共用 */
  @Get('config')
  effective() { return this.config.effective(); }

  /** 敏感项明文：只在你点「显示」时单独取 */
  @Get('config/reveal/:key')
  reveal(@Param('key') key: string) { return { key, value: this.config.reveal(key) }; }

  @Post('config')
  save(@Body() body: Record<string, string>) { return this.config.setMany(body ?? {}); }

  @Post('config/:key/reset')
  reset(@Param('key') key: string) { return this.config.reset(key); }

  /** 三路通道的实时状态：模型 / 采集 / 存储 */
  @Get('status')
  status(@Query('workspace') workspace?: string) {
    const ws = workspace
      || (this.db.db.prepare("SELECT id FROM workspaces WHERE id NOT LIKE 'demo%' LIMIT 1").get() as any)?.id
      || '';
    const feed = ws ? this.vi.feed(ws) : null;
    return {
      model: {
        configured: this.ai.live,
        model: this.config.get('OPENAI_MODEL'),
        base_url: this.config.get('OPENAI_BASE_URL'),
        local_agent: this.config.get('AI_LOCAL_AGENT'),
      },
      collect: feed?.channel ?? null,
      workspace: ws,
      schedule: this.schedule.status(),
    };
  }

  @Get('schedule')
  scheduleStatus() { return this.schedule.status(); }

  /** 立即执行一次（页面按钮） */
  @Post('schedule/run')
  runNow() { return this.schedule.run('manual'); }
}
