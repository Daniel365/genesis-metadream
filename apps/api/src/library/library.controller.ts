import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { LibraryService } from './library.service';

@Controller('library')
export class LibraryController {
  constructor(private readonly svc: LibraryService) {}

  @Get()
  list(@Query() query: any) { return this.svc.list(query); }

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
