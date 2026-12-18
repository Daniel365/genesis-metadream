import { Body, Controller, Delete, Get, Param, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { DigitalHumanService } from './digital-human.service';

/**
 * 数字人档案。挂在 /digital-humans 而不是 /workspaces/:id 下，理由和 resources 一样：
 * 数字人可以是全局的（workspace_id=''），挂工作台路径会被 WorkspaceGuard 按归属拦掉，
 * 全局形象在别的工作台就 403。记录里存 workspace_id，列表按当前工作台过滤。
 *
 * `default` / `drivers` 必须排在 `:id` 之前，否则会被当成 id='default'。
 */
@Controller('digital-humans')
export class DigitalHumanController {
  constructor(private readonly svc: DigitalHumanService) {}

  @Get()
  list(@Query('workspace_id') ws?: string) {
    return { items: this.svc.list(ws ?? '').map((r) => this.svc.serialize(r)) };
  }

  /** 驱动清单 + 实时可用性：不可用的驱动前端要置灰并给出原因 */
  @Get('drivers')
  drivers() {
    return { items: this.svc.driverList() };
  }

  /* ---- 默认形象：放在 :id 之前 ---- */

  @Get('default')
  getDefault(@Query('workspace_id') ws?: string) {
    return this.svc.resolveDefault(ws ?? '');
  }

  @Put('default')
  setDefault(@Body() body: { workspace_id?: string; id?: string }) {
    return this.svc.setDefault(body?.workspace_id ?? '', body?.id ?? '');
  }

  /* ---- 图片 ---- */

  @Get(':id/image')
  image(@Param('id') id: string, @Res() res: Response) {
    return this.svc.serveImage(id, res);
  }

  /* ---- CRUD ---- */

  @Post()
  create(@Body() body: any) {
    return this.svc.create(String(body?.workspace_id ?? ''), body);
  }

  @Put(':id')
  update(@Param('id') id: string, @Body() body: any) {
    return this.svc.update(id, body);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.svc.remove(id);
  }
}
