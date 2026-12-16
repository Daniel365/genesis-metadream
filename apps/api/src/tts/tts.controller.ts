import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { TtsService } from './tts.service';

/**
 * 音色中心。全局路由，与 models 同构：
 * 音色可以是全局的（workspace_id=''），也可以是某工作台私有的。
 *
 * `default` 这条路由必须放在 `:id` 之前，否则 PUT /tts-voices/default 会被当成 id='default'。
 */
@Controller('tts-voices')
export class TtsController {
  constructor(private readonly svc: TtsService) {}

  @Get()
  list(@Query('workspace_id') workspaceId?: string) {
    return { voices: this.svc.list(workspaceId ?? '') };
  }

  /* ---- 默认音色：放在 :id 之前 ---- */

  @Get('default')
  getDefault(@Query('workspace_id') workspaceId?: string) {
    return this.svc.resolveDefault(workspaceId ?? '');
  }

  @Put('default')
  setDefault(@Body() body: { workspace_id?: string; key?: string }) {
    return this.svc.setDefault(body?.workspace_id ?? '', body?.key ?? '');
  }

  /* ---- CRUD ---- */

  @Post()
  create(@Body() body: any) {
    return this.svc.create(String(body?.workspace_id ?? ''), body);
  }

  @Put(':id')
  update(@Param('id') id: string, @Body() body: any) {
    return this.svc.update(id, body);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.svc.remove(id);
  }
}
