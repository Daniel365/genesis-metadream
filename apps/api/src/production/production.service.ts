import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { StorageService } from '../storage/storage.service';
import {
  SCENE_CONFIG, allowedModelsForScene, modelAllowsRatioFor, modelAllowsResolutionFor, resolveModelDef,
  type ModelKey, type RatioKey, type ResolutionKey,
} from '../common/catalog/catalog';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { TtsService } from '../tts/tts.service';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

const uid = () => randomUUID().replace(/-/g, '');
const now = () => new Date().toISOString();

export interface CreateProductionDto {
  script: string;
  title?: string;
  ratio?: RatioKey;
  /** 清晰度（即梦口径）：'auto' | '480p' | '720p' | '1080p'，缺省 'auto' */
  resolution?: ResolutionKey;
  /** 视频模型：SEEDANCE_VIDEO_MODELS，缺省 'seedance-2-5' */
  model?: ModelKey;
  voice?: string;
  source_id?: string;
  /** 来源类型：topic=选题 / content=成稿 / writing=成稿页直发 / sentence=一句话成片 */
  source_type?: string;
  /** 成稿 ID（与 source_type=content|writing 搭配） */
  content_id?: string;
  /** 选题 ID（与 source_type=topic 搭配） */
  topic_id?: string;
}

interface JobRow {
  id: string;
  workspace_id: string;
  title: string;
  script: string;
  ratio: string;
  resolution: string;
  model: string;
  voice: string;
  source_id: string;
  status: string;
  progress: number;
  output_name: string;
  srt_name: string;
  error: string;
  result: string;
  created_at: string;
  updated_at: string;
}

@Injectable()
export class ProductionService implements OnModuleInit {
  private readonly logger = new Logger(ProductionService.name);

  constructor(
    private readonly db: StorageService,
    private readonly workspaces: WorkspacesService,
    private readonly tts: TtsService,
  ) {}

  onModuleInit() {
    // production_jobs 表与 resolution/model 列由 StorageService 建表 + 迁移统一维护（此处只兜底索引）
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_production_jobs_ws ON production_jobs(workspace_id, created_at);');

    // 崩溃/重启恢复：渲染循环跑在进程内，进程一死这些任务就永远停在中间进度，
    // 前端只会看到一个不动 32% 的进度条，用户不知道该等还是该重试。
    // 启动时把残留的 running 任务标记成可重试的失败态（产物已落盘的除外）。
    try {
      const stale = this.db.all(
        `SELECT id, workspace_id, output_name FROM production_jobs WHERE status IN ('running','queued')`,
      ) as Array<{ id: string; workspace_id: string; output_name: string }>;
      let marked = 0;
      for (const job of stale) {
        const output = job.output_name
          ? path.join(this.workspaceDir(job.workspace_id), job.output_name)
          : '';
        if (output && fs.existsSync(output) && fs.statSync(output).size > 100_000) {
          // 产物其实已经渲染完了，只是没来得及写库：直接补成成功，别让用户白等。
          this.patch(job.workspace_id, job.id, {
            status: 'success',
            progress: 100,
            error: '',
            result: JSON.stringify({ recovered: true, output }),
          });
          marked += 1;
          continue;
        }
        this.patch(job.workspace_id, job.id, {
          status: 'failed',
          error: '渲染进程在任务进行中被重启，这条任务已中断。请重新发起成片（脚本与素材仍在）。',
        });
        marked += 1;
      }
      if (marked) this.logger.warn(`启动恢复：处理了 ${marked} 条残留渲染任务`);
    } catch (err) {
      this.logger.error(`启动恢复残留渲染任务失败：${String(err)}`);
    }
  }

  private dataRoot() {
    return path.resolve(__dirname, '../../data/production');
  }

  private workspaceDir(workspaceId: string) {
    return path.join(this.dataRoot(), workspaceId);
  }

  private workDir(workspaceId: string, jobId: string) {
    return path.join(this.workspaceDir(workspaceId), '.work', jobId);
  }

  create(workspaceId: string, body: CreateProductionDto) {
    const script = String(body?.script ?? '').trim();
    if (!script) throw new Error('口播稿不能为空');
    const id = uid();
    // 有效场景 = 目录全集 ∩ 工作台 platform_config.scene 收窄；缺省取工作台默认值
    const videoScene = this.workspaces.effectiveScene(workspaceId, 'video');
    const rawRatio = body.ratio === undefined || body.ratio === null || String(body.ratio).trim() === ''
      ? videoScene.defaults.ratio
      : String(body.ratio).trim();
    const ratio = rawRatio as RatioKey;
    if (!videoScene.ratios.includes(ratio)) {
      throw new BadRequestException(`ratio 不支持：${rawRatio}。可选：${videoScene.ratios.join(' / ')}`);
    }
    const rawResolution = body.resolution === undefined || body.resolution === null || String(body.resolution).trim() === ''
      ? videoScene.defaults.resolution
      : String(body.resolution).trim().toLowerCase();
    const resolution = rawResolution as ResolutionKey;
    const videoResolutions = videoScene.resolutions.video ?? [];
    if (!videoResolutions.includes(resolution)) {
      throw new BadRequestException(`resolution 不支持：${rawResolution}。可选：${videoResolutions.join(' / ')}`);
    }
    const rawModel = body.model === undefined || body.model === null || String(body.model).trim() === ''
      ? videoScene.defaults.model
      : String(body.model).trim();
    const modelKey = rawModel as ModelKey;
    const customModels = this.workspaces.getCustomModels(workspaceId);
    const allowedModels = videoScene.models;
    if (!allowedModels.includes(modelKey)) {
      throw new BadRequestException(`model 不支持：${rawModel}。可选：${allowedModels.join(' / ')}`);
    }
    const modelDef = resolveModelDef(modelKey, customModels);
    if (!modelDef) throw new BadRequestException(`model 不支持：${rawModel}`);
    if (!modelAllowsRatioFor(modelDef, ratio, 'video')) {
      throw new BadRequestException(`ratio 不支持：模型 ${modelDef.label} 不支持比例 ${ratio}`);
    }
    if (!modelAllowsResolutionFor(modelDef, resolution, 'video')) {
      throw new BadRequestException(`resolution 不支持：模型 ${modelDef.label} 不支持清晰度 ${resolution}`);
    }
    const title = String(body.title ?? '').trim() || script.split(/\r?\n/)[0].slice(0, 30) || '未命名成片';
    // 音色：没传就用工作台默认（→ 全局 → 内置兜底）；传了必须存在且启用，
    // 否则等任务跑起来 say 失败再降级才发现，用户已经白等一轮。
    const voice = String(body.voice ?? '').trim() || this.tts.resolveDefault(workspaceId).key;
    this.tts.assertEnabled(workspaceId, voice);
    const sourceId = String(body.source_id ?? '').trim()
      || String(body.content_id ?? '').trim()
      || String(body.topic_id ?? '').trim();
    const ts = now();
    this.db.run(
      `INSERT INTO production_jobs
       (id,workspace_id,title,script,ratio,resolution,model,voice,source_id,status,progress,output_name,srt_name,error,result,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, workspaceId, title, script, ratio, resolution, modelKey, voice, sourceId, 'queued', 0,
      `${id}.mp4`, `${id}.srt`, '', '', ts, ts,
    );
    const sourceMeta = {
      source_type: body.source_type || undefined,
      content_id: body.content_id || undefined,
      topic_id: body.topic_id || undefined,
    };
    setImmediate(() => this.runJob(workspaceId, id, sourceMeta));
    return this.detail(workspaceId, id);
  }

  list(workspaceId: string) {
    const rows = this.db.all<JobRow>(
      'SELECT * FROM production_jobs WHERE workspace_id=? ORDER BY created_at DESC LIMIT 100',
      workspaceId,
    );
    return rows.map((r) => this.serialize(r));
  }

  detail(workspaceId: string, jobId: string) {
    const row = this.db.get<JobRow>(
      'SELECT * FROM production_jobs WHERE id=? AND workspace_id=?',
      jobId, workspaceId,
    );
    if (!row) throw new NotFoundException('成片任务不存在');
    return this.serialize(row);
  }

  private serialize(r: JobRow) {
    return {
      id: r.id,
      title: r.title,
      status: r.status,
      progress: Number(r.progress || 0),
      ratio: r.ratio,
      resolution: r.resolution || SCENE_CONFIG.video.defaults.resolution,
      model: r.model || SCENE_CONFIG.video.defaults.model,
      voice: r.voice,
      source_id: r.source_id || undefined,
      output_name: r.output_name || undefined,
      srt_name: r.srt_name || undefined,
      output_url: r.status === 'success' ? `/api/workspaces/${r.workspace_id}/production/output/${r.output_name}` : undefined,
      srt_url: r.status === 'success' ? `/api/workspaces/${r.workspace_id}/production/output/${r.srt_name}` : undefined,
      error: r.error || undefined,
      result: r.result ? JSON.parse(r.result) : null,
      created_at: r.created_at,
      updated_at: r.updated_at,
    };
  }

  /** 解析产物路径：只接受本工作台输出目录内的普通文件，防目录穿越 */
  resolveOutput(workspaceId: string, name: string): string {
    const safe = path.basename(String(name || ''));
    if (!safe || safe !== String(name) || !/^[A-Za-z0-9_.-]+$/.test(safe)) {
      throw new NotFoundException('产物不存在');
    }
    const root = path.resolve(this.workspaceDir(workspaceId));
    const target = path.resolve(root, safe);
    if (target !== root && !target.startsWith(root + path.sep)) {
      throw new NotFoundException('产物不存在');
    }
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
      throw new NotFoundException('产物不存在');
    }
    return target;
  }

  remove(workspaceId: string, jobId: string) {
    const row = this.db.get<JobRow>(
      'SELECT * FROM production_jobs WHERE id=? AND workspace_id=?',
      jobId, workspaceId,
    );
    if (!row) throw new NotFoundException('成片任务不存在');
    this.db.run('DELETE FROM production_jobs WHERE id=? AND workspace_id=?', jobId, workspaceId);
    for (const name of [row.output_name, row.srt_name]) {
      if (!name) continue;
      try {
        const p = path.resolve(this.workspaceDir(workspaceId), path.basename(name));
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch (e) {
        this.logger.warn(`删除产物失败: ${(e as Error).message}`);
      }
    }
    try {
      fs.rmSync(this.workDir(workspaceId, jobId), { recursive: true, force: true });
    } catch (e) {
      this.logger.warn(`删除工作目录失败: ${(e as Error).message}`);
    }
    return { ok: true };
  }

  private patch(workspaceId: string, jobId: string, fields: Record<string, any>) {
    const keys = Object.keys(fields);
    const sql = `UPDATE production_jobs SET ${keys.map((k) => `${k}=?`).join(',')}, updated_at=? WHERE id=? AND workspace_id=?`;
    this.db.run(sql, ...keys.map((k) => fields[k]), now(), jobId, workspaceId);
  }

  private runJob(
    workspaceId: string,
    jobId: string,
    sourceMeta: { source_type?: string; content_id?: string; topic_id?: string } = {},
  ) {
    const row = this.db.get<JobRow>(
      'SELECT * FROM production_jobs WHERE id=? AND workspace_id=?',
      jobId, workspaceId,
    );
    if (!row) return;
    const outDir = this.workspaceDir(workspaceId);
    const workDir = this.workDir(workspaceId, jobId);
    fs.mkdirSync(outDir, { recursive: true });
    fs.mkdirSync(workDir, { recursive: true });

    const jobSpec = {
      job_id: jobId,
      workspace_id: workspaceId,
      script: row.script,
      title: row.title,
      ratio: row.ratio,
      resolution: row.resolution || SCENE_CONFIG.video.defaults.resolution,
      model: row.model || SCENE_CONFIG.video.defaults.model,
      voice: row.voice,
      source_id: row.source_id || undefined,
      source_type: sourceMeta.source_type || undefined,
      content_id: sourceMeta.content_id || undefined,
      topic_id: sourceMeta.topic_id || undefined,
      output: path.join(outDir, `${jobId}.mp4`),
      srt: path.join(outDir, `${jobId}.srt`),
      workdir: workDir,
    };
    const specFile = path.join(workDir, 'job.json');
    fs.writeFileSync(specFile, JSON.stringify(jobSpec, null, 2), 'utf8');

    this.patch(workspaceId, jobId, { status: 'running', progress: 3 });
    const script = path.resolve(__dirname, '../../scripts/production_render.py');
    const python = process.env.PYTHON_BIN || '/usr/bin/python3';
    const child = spawn(python, [script, specFile], {
      cwd: path.resolve(__dirname, '../..'),
      env: { ...process.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.stdout.on('data', (chunk) => {
      for (const line of chunk.toString().split(/\r?\n/)) {
        const m = line.match(/PROGRESS:(\d+)/);
        if (m) {
          const p = Math.max(3, Math.min(99, Number(m[1])));
          this.patch(workspaceId, jobId, { progress: p });
        }
      }
    });
    child.on('error', (e) => {
      this.patch(workspaceId, jobId, { status: 'failed', error: e.message, progress: 0 });
    });
    child.on('close', (code) => {
      let result: any = null;
      try {
        const f = path.join(workDir, 'result.json');
        if (fs.existsSync(f)) result = JSON.parse(fs.readFileSync(f, 'utf8'));
      } catch (e) {
        this.logger.warn(`读取成片结果失败: ${(e as Error).message}`);
      }
      if (code === 0 && result?.status === 'success') {
        this.patch(workspaceId, jobId, {
          status: 'success', progress: 100, result: JSON.stringify(result), error: '',
        });
        this.logger.log(`production job ${jobId} success: ${result.output}`);
      } else {
        const msg = result?.error || stderr.trim().slice(-800) || `合成进程退出码 ${code}`;
        this.patch(workspaceId, jobId, { status: 'failed', error: msg, progress: 0 });
        this.logger.error(`production job ${jobId} failed: ${msg}`);
      }
    });
  }
}
