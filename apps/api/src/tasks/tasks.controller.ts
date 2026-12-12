import { Controller, Get, Param, Post, Query } from '@nestjs/common';
import { JobsService } from './jobs.service';

@Controller('workspaces/:id/jobs')
export class TasksController {
  constructor(private readonly svc: JobsService) {}

  @Get()
  list(@Param('id') id: string, @Query('type') type?: string) { return this.svc.list(id, type); }

  @Get(':jid')
  detail(@Param('id') id: string, @Param('jid') jid: string) { return this.svc.detail(jid, id); }

  @Post(':jid/cancel')
  cancel(@Param('id') id: string, @Param('jid') jid: string) { return this.svc.cancel(jid, id); }
}
