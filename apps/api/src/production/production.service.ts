import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { StorageService } from '../storage/storage.service';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

const uid = () => randomUUID().replace(/-/g, '');
const now = () => new Date().toISOString();

export interface CreateProductionDto {
  script: string;
  title?: string;
  ratio?: '9:16' | '16:9';
  voice?: string;
  source_id?: string;
}

interface JobRow {
  id: string;
  workspace_id: string;
  title: string;
  script: string;
  ratio: string;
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

  constructor(private readonly db: StorageService) {}

  onModuleInit() {
    // 主线 StorageService 已提供 public exec(sql)；此处只建自己的表，不碰 storage.service.ts
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS production_jobs (
        id TEXT PRIMARY KEY,
        workspace_id TEXT,
        title TEXT,
        script TEXT,
        ratio TEXT,
        voice TEXT,
        source_id TEXT,
        status TEXT,
        progress INTEGER DEFAULT 0,
        output_name TEXT,
        srt_name TEXT,
        error TEXT,
        result TEXT,
        created_at TEXT,
        updated_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_production_jobs_ws ON production_jobs(workspace_id, created_at);
    `);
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
    const ratio = body.ratio === '16:9' ? '16:9' : '9:16';
    const title = String(body.title ?? '').trim() || script.split(/\r?\n/)[0].slice(0, 30) || '未命名成片';
    const voice = String(body.voice ?? 'Tingting').trim() || 'Tingting';
    const sourceId = String(body.source_id ?? '').trim();
    const ts = now();
    this.db.run(
      `INSERT INTO production_jobs
       (id,workspace_id,title,script,ratio,voice,source_id,status,progress,output_name,srt_name,error,result,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, workspaceId, title, script, ratio, voice, sourceId, 'queued', 0,
      `${id}.mp4`, `${id}.srt`, '', '', ts, ts,
    );
    setImmediate(() => this.runJob(workspaceId, id));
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

  private runJob(workspaceId: string, jobId: string) {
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
      voice: row.voice,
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
