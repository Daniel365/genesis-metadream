import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { ComplianceService } from './compliance.service';
import { COMPLIANCE_PLATFORMS, PLATFORM_LABEL } from './compliance.rules';

/** 违禁词检测：不绑 workspace 的「词库元信息」与绑 workspace 的「检测」分开。 */
@Controller()
export class ComplianceController {
  constructor(private readonly svc: ComplianceService) {}

  /** 平台清单 + 词库规模，给前端渲染筛选项 */
  @Get('compliance/meta')
  meta() {
    return {
      platforms: COMPLIANCE_PLATFORMS.map((p) => ({ key: p, label: PLATFORM_LABEL[p] ?? p })),
      rules: this.svc.rules().length,
      words: this.svc.rules().reduce((n, r) => n + (r.words?.length ?? 0), 0),
    };
  }

  /** 规则清单（可按分类过滤），给运营看词库覆盖了什么 */
  @Get('compliance/rules')
  rules(@Query('category') category?: string) {
    const all = this.svc.rules();
    const list = category ? all.filter((r) => r.category === category) : all;
    return {
      rules: list.map((r) => ({
        id: r.id,
        category: r.category,
        label: r.label,
        level: r.level,
        count: r.words?.length ?? 0,
        regex: r.regex ?? '',
        suggestion: r.suggestion,
        platforms: r.platforms ?? [],
      })),
    };
  }

  /** 检测正文。platforms 逗号分隔；不传则按全平台取并集 */
  @Post('workspaces/:id/compliance/check')
  check(@Param('id') id: string, @Body() body: any) {
    const platforms = String(body?.platforms ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return this.svc.check(id, String(body?.text ?? ''), {
      platforms,
      contentId: body?.content_id,
    });
  }

  /** 对已保存稿件检测（发布前复核） */
  @Post('workspaces/:id/compliance/check-content/:cid')
  checkContent(@Param('id') id: string, @Param('cid') cid: string, @Body() body: any) {
    const platforms = String(body?.platforms ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return this.svc.checkContent(id, cid, platforms, String(body?.text ?? ''));
  }

  @Get('workspaces/:id/compliance/stats')
  stats(@Param('id') id: string) {
    return this.svc.stats(id);
  }

  /** 自定义规则：追加一条（运营补词，不改代码） */
  @Post('workspaces/:id/compliance/rules')
  addRule(@Param('id') id: string, @Body() body: any) {
    return this.svc.addCustomRule(id, body);
  }

  @Delete('workspaces/:id/compliance/rules/:rid')
  removeRule(@Param('id') id: string, @Param('rid') rid: string) {
    return this.svc.removeCustomRule(id, rid);
  }
}
