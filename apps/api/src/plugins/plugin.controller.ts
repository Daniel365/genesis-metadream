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

  /** 重新扫描本地插件目录（放新插件后无需重启）。放在 :id 路由之前，避免被当成 id。 */
  @Post('rescan')
  rescan() {
    this.svc.scan();
    return { plugins: this.svc.list() };
  }

  /** 单插件详情（含 manifest、enabled、config、installed_at）；不存在返回 plugin: null */
  @Get(':id')
  detail(@Param('id') id: string) {
    return { plugin: this.svc.detail(id) };
  }

  /**
   * 探测桥接：返回 { probe: { ok, online, latencyMs, detail, url?, agents?, observedAt } }。
   * ok/online 同义（online 为兼容旧前端保留）；插件不存在返回 probe: null。
   * 失败一律 ok:false，不抛 5xx。
   */
  @Post(':id/probe')
  async probePost(@Param('id') id: string) {
    return { probe: await this.svc.probe(id) };
  }

  /** 兼容旧的 GET 探测（页面 onMounted 直接探测用） */
  @Get(':id/probe')
  async probe(@Param('id') id: string) {
    return { probe: await this.svc.probe(id) };
  }

  /** 最近事件（probe / scan / toggle / settings），内存环形缓冲，重启清空 */
  @Get(':id/events')
  events(@Param('id') id: string) {
    return { events: this.svc.events(id) };
  }

  @Post(':id/toggle')
  toggle(@Param('id') id: string, @Body() body: { enabled: boolean }) {
    return { plugin: this.svc.toggle(id, !!body?.enabled) };
  }

  /** 原样保存 config（不校验），保留给桥接 host/port 这类非 schema 字段 */
  @Post(':id/config')
  saveConfig(@Param('id') id: string, @Body() body: { config: Record<string, any> }) {
    return { plugin: this.svc.saveConfig(id, body?.config ?? {}) };
  }

  /**
   * 按 manifest.settings 校验后保存：body { settings: {...} } 或直接扁平 { key: value }。
   * 返回 { plugin, errors }；errors 非空时 plugin.config 保持旧值。
   */
  @Post(':id/settings')
  saveSettings(@Param('id') id: string, @Body() body: Record<string, any>) {
    const values = (body?.settings ?? body ?? {}) as Record<string, any>;
    delete (values as any).settings;
    return this.svc.saveSettings(id, values);
  }
}
