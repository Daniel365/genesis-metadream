import { Body, Controller, Delete, Get, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { SourcesService } from '../sources/sources.service';
import { LibraryService } from './library.service';

@Controller('library')
export class LibraryController {
  constructor(
    private readonly svc: LibraryService,
    private readonly sources: SourcesService,
  ) {}

  @Get()
  list(@Query() query: any) { return this.svc.list(query); }

  /**
   * 素材库封面代理。
   * 路径刻意不挂在 /workspaces/:id 下：素材库条目可能引用别的工作台的公开作品，
   * 挂在工作台下会被 WorkspaceGuard 按归属拦成 403，列表整片破图。
   */
  @Get(':id/cover')
  async cover(@Param('id') id: string, @Res() res: Response) {
    const { buffer, type } = await this.sources.coverBySourceId(id);
    res.setHeader('content-type', type);
    res.setHeader('content-length', String(buffer.length));
    res.setHeader('cache-control', 'public, max-age=604800');
    res.end(buffer);
  }

  @Post('import')
  importUrls(@Body() body: { urls?: string[] }) {
    return this.svc.importUrls(Array.isArray(body?.urls) ? body.urls : []);
  }

  @Get('tasks')
  tasks() { return this.svc.tasks(); }

  @Post('tasks/:id/cancel')
  cancel(@Param('id') id: string) { return this.svc.cancelTask(Number(id)); }

  @Post(':id/favorite')
  favorite(@Param('id') id: string) { return this.svc.toggleFavorite(Number(id)); }

  @Delete(':id')
  remove(@Param('id') id: string) { return this.svc.remove(Number(id)); }
}
