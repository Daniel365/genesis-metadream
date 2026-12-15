import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { SkillService } from './skill.service';
import { GithubSearchQueryDto, InstallGithubDto, InstallSkillDto, MountSkillDto } from './dto/skill.dto';

/** Skill 运行时 HTTP 入口，与插件管理独立。全局路由，不绑 workspace。 */
@Controller('skills')
export class SkillController {
  constructor(private readonly svc: SkillService) {}

  /** ?surface=writing 时只返回该环节可用（已启用 + 已挂载，含 global）的技能 */
  @Get()
  list(@Query('surface') surface?: string) {
    return { skills: this.svc.list(surface) };
  }

  /** 人工精选目录（curated: true）。实时搜索走 GET /skills/github/search。 */
  @Get('market')
  market() {
    return { items: this.svc.market() };
  }

  /**
   * GitHub 仓库搜索（不引入新依赖，服务端 fetch + 60s 缓存）。
   * 失败返回 { items: [], error }，绝不抛 500。
   */
  @Get('github/search')
  async githubSearch(@Query() query: GithubSearchQueryDto) {
    return this.svc.searchGithub(query?.q, query?.sort === 'updated' ? 'updated' : 'stars', Number(query?.page ?? 1));
  }

  /** ai.service.ts 注入用：?surface=writing 返回 name+description 摘要 */
  @Get('context')
  context(@Query('surface') surface?: string) {
    return { skills: this.svc.context(surface) };
  }

  /**
   * 调试/验收用：返回「勾选这些技能后，模型 system 末尾实际会收到什么」。
   * 让「技能是否真的生效」从阅读代码变成可断言的事实。
   */
  @Get('inject-preview')
  injectPreview(@Query('surface') surface?: string, @Query('ids') ids?: string) {
    const picked = String(ids ?? '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    const text = this.svc.injectPreview(surface ?? 'writing', picked);
    return { surface: surface ?? 'writing', picked, length: text.length, text };
  }

  @Get('mounts')
  mounts() {
    return { mounts: this.svc.mounts() };
  }

  @Get(':id')
  detail(@Param('id') id: string) {
    return { skill: this.svc.detail(id) };
  }

  /** 模拟安装（保持原行为，不联网）：旧调用方继续可用。 */
  @Post('install')
  install(@Body() dto: InstallSkillDto) {
    return { skill: this.svc.install(dto) };
  }

  /** 真实安装：从 raw.githubusercontent.com 拉 SKILL.md 并落 sha256。失败返回 ok:false。 */
  @Post('install-github')
  installGithub(@Body() dto: InstallGithubDto) {
    return this.svc.installFromGithub(dto);
  }

  @Post(':id/enable')
  enable(@Param('id') id: string) {
    return { skill: this.svc.setEnabled(id, true) };
  }

  @Post(':id/disable')
  disable(@Param('id') id: string) {
    return { skill: this.svc.setEnabled(id, false) };
  }

  @Post(':id/mount')
  mount(@Param('id') id: string, @Body() dto: MountSkillDto) {
    return { skill: this.svc.setMount(id, dto?.surface, dto?.enabled !== false) };
  }

  @Delete(':id')
  uninstall(@Param('id') id: string) {
    return { skill: this.svc.remove(id) };
  }
}
