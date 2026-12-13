import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { PluginService } from './plugin.service';

/** 插件运行时 HTTP 入口。全局路由，不绑 workspace id（工作台规则由前端 slot 自己判断）。 */
@Controller('plugins')
export class PluginController {
  constructor(private readonly svc: PluginService) {}

  @Get()
  list() {
    return { plugins: this.svc.list() };
  }

  /** 侧栏聚合：?section=flow|studio|resources，缺省返回全部 */
  @Get('ui-slots')
  uiSlots() {
    return { slots: this.svc.uiSlots() };
  }

  @Get('capabilities')
  capabilities() {
    return { capabilities: this.svc.capabilities() };
  }

  @Get(':id/probe')
  async probe(@Param('id') id: string) {
    return { probe: await this.svc.probe(id) };
  }

  @Get(':id')
  detail(@Param('id') id: string) {
    return { plugin: this.svc.detail(id) };
  }

  @Post(':id/toggle')
  toggle(@Param('id') id: string, @Body() body: { enabled: boolean }) {
    return { plugin: this.svc.toggle(id, !!body?.enabled) };
  }

  @Post(':id/config')
  saveConfig(@Param('id') id: string, @Body() body: { config: Record<string, any> }) {
    return { plugin: this.svc.saveConfig(id, body?.config ?? {}) };
  }

  /** 重新扫描本地插件目录（放新插件后无需重启） */
  @Post('rescan')
  rescan() {
    this.svc.scan();
    return { plugins: this.svc.list() };
  }
}
