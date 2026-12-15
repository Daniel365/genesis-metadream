import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { WritingService } from './writing.service';

@Controller('workspaces/:id')
export class WritingController {
  constructor(private readonly svc: WritingService) {}

  @Post('writing/quote')
  quote(@Param('id') id: string, @Body() body: any) { return this.svc.quoteFor(body, id); }

  @Post('writing')
  start(@Param('id') id: string, @Body() body: any) { return this.svc.start(id, body); }

  /** 从选题/稿件跳进成稿页时，用 source_id 拉回原文（带 kind 与是否已转写） */
  @Get('writing/source/:sid')
  source(@Param('id') id: string, @Param('sid') sid: string) { return this.svc.sourcePreview(id, sid); }

  @Get('contents')
  list(@Param('id') id: string) { return this.svc.list(id); }

  @Get('contents/:cid')
  detail(@Param('id') id: string, @Param('cid') cid: string) { return this.svc.detail(cid, id); }

  @Post('contents/:cid/revisions')
  revision(@Param('id') id: string, @Param('cid') cid: string, @Body() body: any) {
    return this.svc.saveRevision(cid, body, id);
  }
}
