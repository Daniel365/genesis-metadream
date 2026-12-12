import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { WorkspacesService } from './workspaces.service';

@Controller('workspaces')
export class WorkspacesController {
  constructor(private readonly svc: WorkspacesService) {}

  @Get()
  list() { return this.svc.list(); }

  @Post()
  create(@Body() body: { name: string }) { return this.svc.create(body.name); }

  @Get(':id/profile')
  profile(@Param('id') id: string) { return this.svc.profile(id); }

  @Put(':id/profile')
  saveProfile(@Param('id') id: string, @Body() body: any) { return this.svc.saveProfile(id, body); }

  @Get(':id/editorial-profile')
  editorial(@Param('id') id: string) { return this.svc.editorial(id); }

  @Put(':id/editorial-profile')
  saveEditorial(@Param('id') id: string, @Body() body: any) { return this.svc.saveEditorial(id, body); }

  @Get(':id/members')
  members(@Param('id') id: string) { return this.svc.members(id); }

  @Put(':id/members')
  upsertMember(@Param('id') id: string, @Body() body: any) { return this.svc.upsertMember(id, body); }

  @Delete(':id/members/:mid')
  removeMember(@Param('id') id: string, @Param('mid') mid: string) { return this.svc.removeMember(id, mid); }

  @Get(':id/model')
  model(@Param('id') id: string) { return this.svc.model(id); }

  @Put(':id/model')
  saveModel(@Param('id') id: string, @Body() body: any) { return this.svc.saveModel(id, body); }

  @Get(':id/receipts')
  receipts(@Param('id') id: string) { return this.svc.receipts(id); }

}
