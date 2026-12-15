import { Body, Controller, Get, Param, Post, Query, Res } from '@nestjs/common';
import { RepurposeService } from './repurpose.service';

@Controller('workspaces/:id/repurpose')
export class RepurposeController {
  constructor(private readonly svc: RepurposeService) {}

  @Get()
  list(@Param('id') id: string, @Query('format') format?: string) { return this.svc.list(id, format); }

  @Post('quote')
  quote(@Param('id') id: string, @Body() body: any) { return this.svc.quoteFor({ ...body, workspaceId: id }); }

  @Post()
  start(@Param('id') id: string, @Body() body: any) { return this.svc.start(id, body); }

  @Get(':rid')
  detail(@Param('id') id: string, @Param('rid') rid: string) { return this.svc.detail(rid, id); }

  @Post(':rid/theme')
  theme(@Param('id') id: string, @Param('rid') rid: string, @Body() body: { theme: string }) { return this.svc.saveTheme(rid, body.theme, id); }

  @Get(':rid/preview')
  preview(@Param('id') id: string, @Param('rid') rid: string, @Query('theme') theme: string, @Res() res: any) {
    res.type('text/html').send(this.svc.renderHtml(rid, theme, id));
  }
}
