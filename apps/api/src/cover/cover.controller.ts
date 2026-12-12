import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { CoverService } from './cover.service';

@Controller('workspaces/:id')
export class CoverController {
  constructor(private readonly svc: CoverService) {}

  @Get('video-covers')
  list(@Param('id') id: string) { return this.svc.list(id); }

  @Post('video-covers/titles')
  titles(@Body() body: any) { return this.svc.titles(body); }

  @Post('video-covers/quote')
  quote() { return this.svc.quoteFor(); }

  @Post('video-covers')
  start(@Param('id') id: string, @Body() body: any) { return this.svc.start(id, body); }

  @Get('visual-studio/cover-portraits')
  portraits(@Param('id') id: string) { return this.svc.portraits(id); }
}
