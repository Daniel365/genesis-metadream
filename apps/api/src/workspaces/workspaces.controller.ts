import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { WorkspacesService } from './workspaces.service';

@Controller('workspaces')
export class WorkspacesController {
  constructor(private readonly svc: WorkspacesService) {}

  @Get()
  list() { return this.svc.list(); }

  /** 建台向导：可选模板 */
  @Get('templates')
  templates() { return this.svc.templates(); }

  @Post()
  create(@Body() body: { name: string; template?: string; theme?: string; track?: string }) {
    return this.svc.create(body.name, body.template, { theme: body.theme, track: body.track });
  }

  /** 一套完整规则：阶段开关 + 五组阶段规则 */
  @Get(':id/settings')
  settings(@Param('id') id: string) { return this.svc.settings(id); }

  @Put(':id/settings')
  saveSettings(@Param('id') id: string, @Body() body: any) { return this.svc.saveSettings(id, body); }

  /** 用另一套模板重置规则（不动数据） */
  @Post(':id/apply-template')
  applyTemplate(@Param('id') id: string, @Body() body: { template: string }) {
    return this.svc.applyTemplate(id, body.template);
  }

  @Post(':id/duplicate')
  duplicate(@Param('id') id: string, @Body() body: { name?: string; with_data?: boolean; track?: string }) {
    return this.svc.duplicate(id, body?.name, Boolean(body?.with_data), { track: body?.track });
  }

  @Delete(':id')
  remove(@Param('id') id: string) { return this.svc.remove(id); }

  @Get(':id/profile')
  profile(@Param('id') id: string) { return this.svc.profile(id); }

  @Put(':id/profile')
  saveProfile(@Param('id') id: string, @Body() body: any) { return this.svc.saveProfile(id, body); }

  @Get(':id/editorial-profile')
  editorial(@Param('id') id: string) { return this.svc.editorial(id); }

  @Put(':id/editorial-profile')
  saveEditorial(@Param('id') id: string, @Body() body: any) { return this.svc.saveEditorial(id, body); }

  @Get(':id/members')
  members(@Param('id') id: string) { return this.svc.members(id); }

  @Put(':id/members')
  upsertMember(@Param('id') id: string, @Body() body: any) { return this.svc.upsertMember(id, body); }

  @Delete(':id/members/:mid')
  removeMember(@Param('id') id: string, @Param('mid') mid: string) { return this.svc.removeMember(id, mid); }

  @Get(':id/model')
  model(@Param('id') id: string) { return this.svc.model(id); }

  @Put(':id/model')
  saveModel(@Param('id') id: string, @Body() body: any) { return this.svc.saveModel(id, body); }

  @Get(':id/receipts')
  receipts(@Param('id') id: string) { return this.svc.receipts(id); }

}
