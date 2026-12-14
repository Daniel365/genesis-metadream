import { Body, Controller, Get, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { SourcesService } from './sources.service';

@Controller('workspaces/:id/sources')
export class SourcesController {
  constructor(private readonly svc: SourcesService) {}

  @Get()
  list(@Param('id') id: string, @Query() q: any) { return this.svc.list(id, q); }

  @Get('stats')
  stats(@Param('id') id: string) { return this.svc.stats(id); }

  @Get('rising')
  rising(@Param('id') id: string) { return this.svc.rising(id); }

  @Post()
  create(@Param('id') id: string, @Body() body: any) { return this.svc.create(id, body); }

  @Post('import')
  importUrls(@Param('id') id: string, @Body() body: { urls: string[] }) {
    return this.svc.importUrls(id, Array.isArray(body?.urls) ? body.urls : []);
  }

  /** 封面代理：服务端拉取并缓存，浏览器不直连会过期的平台签名直链 */
  @Get(':sid/cover')
  async cover(@Param('id') id: string, @Param('sid') sid: string, @Res() res: Response) {
    const { buffer, type } = await this.svc.cover(id, sid);
    res.setHeader('content-type', type);
    res.setHeader('content-length', String(buffer.length));
    res.setHeader('cache-control', 'public, max-age=604800');
    res.end(buffer);
  }

  @Get(':sid')
  detail(@Param('id') id: string, @Param('sid') sid: string) { return this.svc.detail(sid, id); }

  @Post(':sid/save')
  save(@Param('id') id: string, @Param('sid') sid: string) { return this.svc.toggleSave(sid, id); }

  @Post(':sid/extract/quote')
  extractQuote(@Body() body: any) { return this.svc.extractQuote(body); }

  @Post(':sid/extract')
  extract(@Param('id') id: string, @Param('sid') sid: string, @Body() body: any) {
    return this.svc.extract(id, sid, body?.seconds ?? 300);
  }

  @Post('topics/quote')
  topicsQuote() { return this.svc.topicsQuote(); }

  @Post('topics')
  topics(@Param('id') id: string) { return this.svc.topics(id); }

  @Post('collect/quote')
  collectQuote(@Param('id') id: string, @Body() body: any) { return this.svc.collectQuote(id, body); }

  @Post('collect')
  collect(@Param('id') id: string, @Body() body: any) { return this.svc.collect(id, body); }
}
