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

  /** 文案分析：钩子 / 结构节奏 / 价值内核 / 评论需求 */
  @Post(':sid/analysis/copy')
  analyzeCopy(@Param('id') id: string, @Param('sid') sid: string) {
    return this.svc.analyzeCopy(id, sid);
  }

  /** 选题拆解：从这条素材衍生可拍切口 */
  @Post(':sid/analysis/angles')
  analyzeAngles(@Param('id') id: string, @Param('sid') sid: string, @Body() body: any) {
    return this.svc.analyzeAngles(id, sid, body ?? {});
  }

  /**
   * 已经跑过的分析结果；没跑过返回 null。
   * `?mode=viral|hotspot` 可选：选题拆解按模式取最近一份，不带就取最近一份。
   */
  @Get(':sid/analysis/:kind')
  analysis(
    @Param('id') id: string,
    @Param('sid') sid: string,
    @Param('kind') kind: string,
    @Query('mode') mode?: string,
  ) {
    return this.svc.analysis(id, sid, kind, mode ? String(mode) : undefined);
  }

  /** 批量提取全文：一次排队多条，前端不用逐条点 */
  @Post('extract/batch')
  extractBatch(@Param('id') id: string, @Body() body: { source_ids?: string[]; seconds?: number }) {
    return this.svc.extractBatch(id, Array.isArray(body?.source_ids) ? body.source_ids : [], body?.seconds ?? 1800);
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
