import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { VideoIntelService } from './video-intel.service';

@Controller('workspaces/:id/video-intel')
export class VideoIntelController {
  constructor(private readonly svc: VideoIntelService) {}

  @Get('feed')
  feed(@Param('id') id: string) { return this.svc.feed(id); }

  @Post('fetch/hot-board')
  fetchHotBoard(@Param('id') id: string, @Body() body: any) { return this.svc.fetchHotBoard(id, body); }

  @Post('fetch/keywords')
  fetchKeywords(@Param('id') id: string, @Body() body: any) { return this.svc.fetchKeywords(id, body); }

  @Post('fetch/accounts')
  fetchAccounts(@Param('id') id: string, @Body() body: any) { return this.svc.fetchAccounts(id, body); }

  @Post('fetch/url')
  fetchUrl(@Param('id') id: string, @Body() body: any) { return this.svc.fetchUrl(id, body); }

  @Get('fetch/status/:jid')
  jobStatus(@Param('id') id: string, @Param('jid') jid: string) { return this.svc.jobDetail(id, jid); }

  @Post('keywords')
  addKeyword(@Param('id') id: string, @Body() body: any) { return this.svc.addKeyword(id, body); }

  @Patch('keywords/:kid')
  updateKeyword(@Param('id') id: string, @Param('kid') kid: string, @Body() body: any) {
    return this.svc.updateKeyword(id, kid, body);
  }

  @Delete('keywords/:kid')
  deleteKeyword(@Param('id') id: string, @Param('kid') kid: string) { return this.svc.deleteKeyword(id, kid); }

  @Post('accounts')
  addAccount(@Param('id') id: string, @Body() body: any) { return this.svc.addAccount(id, body); }

  @Delete('accounts/:aid')
  deleteAccount(@Param('id') id: string, @Param('aid') aid: string) { return this.svc.deleteAccount(id, aid); }

  @Post('videos/:vid/summary')
  summary(@Param('id') id: string, @Param('vid') vid: string) { return this.svc.summary(id, vid); }

  @Post('videos/:vid/breakdown')
  breakdown(@Param('id') id: string, @Param('vid') vid: string) { return this.svc.breakdown(id, vid); }

  @Post('videos/:vid/to-inspiration')
  toInspiration(@Param('id') id: string, @Param('vid') vid: string) { return this.svc.toInspiration(id, vid); }

  @Get('cover/:vid')
  cover(@Param('id') id: string, @Param('vid') vid: string) { return this.svc.cover(id, vid); }
}
