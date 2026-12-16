import { Body, Controller, Delete, Get, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ResourcesService } from './resources.service';

/**
 * 资源模块（侧栏「资源」）：解析作品链接 → 去水印原片 → 下载到本机。
 *
 * 路径不挂 /workspaces/:id：资源解析与下载记录和具体工作台无关，
 * 挂在工作台下会被 WorkspaceGuard 按归属拦掉，跨台复用同一批原片就 403。
 * 记录里仍存 workspace_id，列表按当前工作台过滤。
 */
@Controller('resources')
export class ResourcesController {
  constructor(private readonly svc: ResourcesService) {}

  @Get('platforms')
  platforms() { return { items: this.svc.platforms() }; }

  @Post('resolve')
  resolve(@Body() body: any) { return this.svc.resolve(body?.url, body?.workspace_id); }

  @Get('resolves')
  resolves(@Query('workspace_id') ws?: string, @Query('limit') limit?: string) {
    return { items: this.svc.listResolves(ws, Math.min(100, Number(limit) || 30)) };
  }

  @Post('download')
  download(@Body() body: any) { return this.svc.startDownload(body, body?.workspace_id); }

  @Get('downloads')
  downloads(@Query('workspace_id') ws?: string, @Query('limit') limit?: string) {
    return { items: this.svc.list(ws, Math.min(200, Number(limit) || 50)) };
  }

  @Get('downloads/:id')
  status(@Param('id') id: string) { return this.svc.status(id); }

  @Delete('downloads/:id')
  remove(@Param('id') id: string) { return this.svc.remove(id); }

  /** 内置播放：Range 分片 */
  @Get('downloads/:id/stream')
  stream(@Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    return this.svc.stream(id, req, res);
  }

  /** 另存为：带 content-disposition 的整文件下载 */
  @Get('downloads/:id/file')
  file(@Param('id') id: string, @Res() res: Response) { return this.svc.serve(id, res); }
}
