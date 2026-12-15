import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { ModelsService } from './models.service';
import { ModelRegistry } from './registry.service';
import type { ModelKind, ModelMode } from './models.entity';

/**
 * 模型中心。全局路由，不绑 workspace id：
 * 模型本身可以是全局的（workspace_id=''），也可以是某工作台私有的。
 * 工作台视角的入口仍在 /workspaces/:id/models（兼容旧前端）。
 */
@Controller('models')
export class ModelsController {
  constructor(
    private readonly svc: ModelsService,
    private readonly registry: ModelRegistry,
  ) {}

  @Get()
  list(
    @Query('workspace_id') workspaceId?: string,
    @Query('kind') kind?: ModelKind,
    @Query('mode') mode?: ModelMode,
  ) {
    return { models: this.svc.list(workspaceId ?? '', kind, mode) };
  }

  /* ---- 场景路由：放在 :id 之前，避免被当成模型 id ---- */

  @Get('scene-routes')
  sceneRoutes(@Query('workspace_id') workspaceId?: string) {
    return { routes: this.svc.sceneRoutes(workspaceId ?? '') };
  }

  @Put('scene-routes')
  setSceneRoute(
    @Body() body: { workspace_id?: string; surface: string; kind: string; model_key: string },
  ) {
    return this.svc.setSceneRoute(body?.workspace_id ?? '', body?.surface, body?.kind, body?.model_key ?? '');
  }

  @Delete('scene-routes/:surface/:kind')
  clearSceneRoute(
    @Param('surface') surface: string,
    @Param('kind') kind: string,
    @Query('workspace_id') workspaceId?: string,
  ) {
    return this.svc.setSceneRoute(workspaceId ?? '', surface, kind, '');
  }

  @Post('scene-routes/batch')
  batch(@Body() body: { workspace_id?: string; model_key: string; surfaces?: string[] }) {
    return this.svc.batchSetSceneRoutes(body?.workspace_id ?? '', body?.model_key, {
      surfaces: body?.surfaces,
    });
  }

  /* ---- 模型 CRUD ---- */

  @Get(':id')
  detail(@Param('id') id: string) {
    return this.svc.detail(id);
  }

  @Get(':id/usage')
  usage(@Param('id') id: string) {
    const m = this.svc.detail(id);
    return { usages: this.svc.usages(m.workspace_id, m.key) };
  }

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

  /** 连通性探测 + （bridge/byok）顺带返回发现到的模型目录 */
  @Post(':id/probe')
  async probe(@Param('id') id: string) {
    const resolved = this.registry.findModel(this.svc.detail(id).key, this.svc.detail(id).workspace_id);
    if (!resolved) return { probe: { ok: false, latencyMs: 0, detail: '模型不存在' } };
    const adapter = this.registry.adapterOf(resolved.mode);
    return { probe: await adapter.probe(resolved) };
  }

  /**
   * 拉目录：给「新增桥接模型」时填充候选列表用，不落库。
   * body: { mode: 'bridge'|'byok', endpoint?, provider?, api_key? }
   */
  @Post('discover')
  async discover(@Body() body: { mode?: string; endpoint?: string; provider?: string; api_key?: string }) {
    const mode = (body?.mode === 'byok' ? 'byok' : 'bridge') as 'bridge' | 'byok';
    const fake = {
      id: '__discover__',
      key: '__discover__',
      label: 'discover',
      mode,
      kind: 'text' as const,
      provider: String(body?.provider ?? ''),
      endpoint: String(body?.endpoint ?? ''),
      model_id: '',
      secret_ref: '',
      capabilities: '{}',
      credit_multiplier: 1,
      enabled: 1,
      workspace_id: '',
      sort_order: 0,
      source: 'discover',
      created_at: '',
      updated_at: '',
    };
    // byok 需要临时密钥：存一把一次性的，用完立即删
    if (mode === 'byok' && body?.api_key) {
      let tempId = '';
      try {
        tempId = this.svc.stashSecret(body.api_key);
        fake.secret_ref = tempId;
        const adapter = this.registry.adapterOf('byok');
        return { models: await adapter.listModels(fake as any) };
      } catch (e) {
        return { models: [], error: (e as Error).message };
      } finally {
        this.svc.dropSecret(tempId);
      }
    }
    const adapter = this.registry.adapterOf(mode);
    return { models: await adapter.listModels(fake as any) };
  }
}
