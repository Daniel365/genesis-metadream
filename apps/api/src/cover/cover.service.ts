import { BadRequestException, Injectable } from '@nestjs/common';
import { StorageService } from '../storage/storage.service';
import { AiService } from '../common/ai.service';
import { BillingService } from '../billing/billing.service';
import { JobsService } from '../tasks/jobs.service';
import { quote, scaleQuote } from '../common/pricing';
import { ModelRegistry } from '../models/registry.service';
import {
  SCENE_CONFIG, allowedModelsForScene, modelAllowsRatioFor, modelAllowsResolutionFor, resolveModelDef,
  type ModelKey, type RatioKey, type ResolutionKey,
} from '../common/catalog/catalog';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { randomUUID } from 'node:crypto';

const uid = () => randomUUID().replace(/-/g, '');
const now = () => new Date().toISOString();

@Injectable()
export class CoverService {
  constructor(
    private readonly db: StorageService,
    private readonly ai: AiService,
    private readonly billing: BillingService,
    private readonly jobs: JobsService,
    private readonly workspaces: WorkspacesService,
    private readonly registry: ModelRegistry,
  ) {}

  list(workspaceId: string) {
    const rows = this.db.all('SELECT * FROM cover_projects WHERE workspace_id=? ORDER BY created_at DESC LIMIT 30', workspaceId);
    const out: any[] = [];
    for (const r of rows) {
      const payload = JSON.parse(r.payload || '{}');
      const images = JSON.parse(r.images ?? '[]');
      for (const img of images) {
        out.push({
          id: `${r.id}-${img.index}`,
          project_id: r.id,
          title: img.title ?? payload.title ?? '封面标题',
          ratio: img.ratio ?? SCENE_CONFIG.cover.defaults.ratio,
          caption: img.caption ?? '',
          focus: payload.focus ?? '',
          portrait: payload.portrait ?? '',
          created_at: r.created_at,
        });
      }
    }
    return out;
  }

  async titles(body: { text?: string }) {
    const titles = await this.ai.coverTitles(body.text ?? '');
    return { titles };
  }

  quoteFor(workspaceId = '') {
    const base = quote('video_cover', {});
    // 倍率跟 cover 环节的生图模型走：用自带/桥接模型时不扣平台积分
    const m = this.registry.multiplierFor('cover', workspaceId, 'image');
    return scaleQuote(base, m.multiplier, m.mode === 'bridge' ? '本机 Agent' : m.mode === 'byok' ? '自带 Key' : '');
  }

  start(workspaceId: string, body: any) {
    // 有效场景 = 目录全集 ∩ 工作台 platform_config.scene 收窄；缺省取工作台默认值
    const coverScene = this.workspaces.effectiveScene(workspaceId, 'cover');
    const defaultRatio = coverScene.defaults.ratio;
    const requestedRatios: string[] = Array.isArray(body?.ratios) && body.ratios.length
      ? body.ratios.map((r: any) => String(r))
      : body?.ratio !== undefined && body?.ratio !== null && String(body.ratio).trim() !== ''
        ? [String(body.ratio)]
        : [defaultRatio];
    for (const r of requestedRatios) {
      if (!coverScene.ratios.includes(r as RatioKey)) {
        throw new BadRequestException(`ratio 不支持：${r}。可选：${coverScene.ratios.join(' / ')}`);
      }
    }
    const ratios = requestedRatios as RatioKey[];
    const rawResolution = body?.resolution === undefined || body?.resolution === null || String(body.resolution).trim() === ''
      ? coverScene.defaults.resolution
      : String(body.resolution).trim().toLowerCase();
    const resolution = rawResolution as ResolutionKey;
    const coverResolutions = [
      ...(coverScene.resolutions.video ?? []),
      ...(coverScene.resolutions.image ?? []),
    ];
    if (!coverResolutions.includes(resolution)) {
      throw new BadRequestException(`resolution 不支持：${rawResolution}。可选：${Array.from(new Set(coverResolutions)).join(' / ')}`);
    }
    const rawModel = body?.model === undefined || body?.model === null || String(body.model).trim() === ''
      ? coverScene.defaults.model
      : String(body.model).trim();
    const modelKey = rawModel as ModelKey;
    const customModels = this.workspaces.getCustomModels(workspaceId);
    const allowedModels = coverScene.models;
    if (!allowedModels.includes(modelKey)) {
      throw new BadRequestException(`model 不支持：${rawModel}。可选：${allowedModels.join(' / ')}`);
    }
    const modelDef = resolveModelDef(modelKey, customModels);
    if (!modelDef) throw new BadRequestException(`model 不支持：${rawModel}`);
    for (const ratio of ratios) {
      if (!modelAllowsRatioFor(modelDef, ratio, 'cover')) {
        throw new BadRequestException(`ratio 不支持：模型 ${modelDef.label} 不支持比例 ${ratio}`);
      }
    }
    if (!modelAllowsResolutionFor(modelDef, resolution, 'cover')) {
      throw new BadRequestException(`resolution 不支持：模型 ${modelDef.label} 不支持清晰度 ${resolution}`);
    }
    const normalizedBody = {
      ...body,
      ratios,
      resolution,
      model: modelKey,
    };
    const q = this.quoteFor(workspaceId);
    this.billing.charge('video_cover', '视频封面生图', q.credits, '', workspaceId);
    const id = uid();
    const job = this.jobs.enqueue({
      workspaceId,
      type: 'cover',
      label: '视频封面',
      credits: q.credits,
      payload: { title: body.title, resolution, model: modelKey, ratios },
      run: () => {
        const images = ratios.map((r, i) => ({
          index: i + 1,
          ratio: r,
          resolution,
          model: modelKey,
          url: '',
          title: body.title ?? '封面标题',
          caption: ['深色背景 + 大字压边', '浅色纸张 + 手写标注'][i % 2],
          placeholder: true,
        }));
        this.db.run(
          'INSERT INTO cover_projects (id,workspace_id,payload,images,created_at) VALUES (?,?,?,?,?)',
          id,
          workspaceId,
          JSON.stringify(normalizedBody),
          JSON.stringify(images),
          now(),
        );
        return { project_id: id, images };
      },
    });
    return { job_id: job.id, project_id: id, credits: q.credits, breakdown: q.breakdown };
  }

  portraits(workspaceId: string) {
    return [];
  }
}
