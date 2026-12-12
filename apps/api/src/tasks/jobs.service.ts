import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { StorageService, DEMO_USER_ID } from '../storage/storage.service';
import { BillingService } from '../billing/billing.service';
import { randomUUID } from 'node:crypto';

const uid = () => randomUUID().replace(/-/g, '');
const now = () => new Date().toISOString();

export type JobType =
  | 'writing'
  | 'writing_variants'
  | 'transcription'
  | 'collection'
  | 'knowledge_analysis'
  | 'deep_article'
  | 'xhs'
  | 'cover'
  | 'review';

@Injectable()
export class JobsService {
  private readonly logger = new Logger(JobsService.name);
  constructor(
    private readonly db: StorageService,
    private readonly billing: BillingService,
  ) {}

  /**
   * 建任务并异步执行。执行前已扣分；失败/取消自动退分。
   */
  enqueue(params: {
    workspaceId: string;
    type: JobType;
    label: string;
    credits: number;
    payload: any;
    run: () => Promise<any> | any;
  }) {
    const id = uid();
    this.db.run(
      'INSERT INTO jobs (id,workspace_id,user_id,type,status,credits,refunded,payload,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      id,
      params.workspaceId,
      DEMO_USER_ID,
      params.type,
      'queued',
      params.credits,
      0,
      JSON.stringify({ ...params.payload, __label: params.label }),
      now(),
    );
    const registry = this.registry;
    registry.set(id, params.run);
    setImmediate(() => this.execute(id));
    return { id, credits: params.credits, status: 'queued' };
  }

  private registry = new Map<string, () => Promise<any> | any>();

  private async execute(id: string) {
    const job = this.db.get('SELECT * FROM jobs WHERE id = ?', id);
    if (!job) return;
    this.db.run('UPDATE jobs SET status=? WHERE id=?', 'running', id);
    const run = this.registry.get(id);
    try {
      if (!run) throw new Error('任务执行器缺失');
      const result = await run();
      this.db.run(
        'UPDATE jobs SET status=?, result=?, finished_at=? WHERE id=?',
        'success',
        JSON.stringify(result ?? {}),
        now(),
        id,
      );
    } catch (e: any) {
      const label = (JSON.parse(job.payload || '{}').__label as string) || '任务';
      this.db.tx(() => {
        this.db.run(
          'UPDATE jobs SET status=?, error=?, refunded=1, finished_at=? WHERE id=?',
          'failed',
          e?.message ?? String(e),
          now(),
          id,
        );
        this.billing.refund('refund', `${label} 失败自动退分`, job.credits, id, job.workspace_id);
      });
    } finally {
      this.registry.delete(id);
    }
  }

  cancel(id: string, workspaceId?: string) {
    const job = workspaceId
      ? this.db.get('SELECT * FROM jobs WHERE id = ? AND workspace_id = ?', id, workspaceId)
      : this.db.get('SELECT * FROM jobs WHERE id = ?', id);
    if (!job) throw new NotFoundException('任务不存在');
    if (job.status === 'success' || job.status === 'failed') return this.detail(id, workspaceId);
    const label = (JSON.parse(job.payload || '{}').__label as string) || '任务';
    this.db.tx(() => {
      this.db.run(
        'UPDATE jobs SET status=?, error=?, refunded=1, finished_at=? WHERE id=?',
        'cancelled',
        '用户中断',
        now(),
        id,
      );
      this.billing.refund('refund', `${label} 用户中断退分`, job.credits, id, job.workspace_id);
    });
    return this.detail(id, workspaceId);
  }

  detail(id: string, workspaceId?: string) {
    const job = workspaceId
      ? this.db.get('SELECT * FROM jobs WHERE id = ? AND workspace_id = ?', id, workspaceId)
      : this.db.get('SELECT * FROM jobs WHERE id = ?', id);
    if (!job) throw new NotFoundException('任务不存在');
    return {
      id: job.id,
      type: job.type,
      status: job.status,
      credits: job.credits,
      refunded: !!job.refunded,
      error: job.error,
      payload: JSON.parse(job.payload || '{}'),
      result: job.result ? JSON.parse(job.result) : null,
      created_at: job.created_at,
      finished_at: job.finished_at,
    };
  }

  list(workspaceId: string, type?: string) {
    const rows = type
      ? this.db.all('SELECT * FROM jobs WHERE workspace_id=? AND type=? ORDER BY created_at DESC LIMIT 100', workspaceId, type)
      : this.db.all('SELECT * FROM jobs WHERE workspace_id=? ORDER BY created_at DESC LIMIT 100', workspaceId);
    return rows.map((j) => {
      const payload = JSON.parse(j.payload || '{}');
      return {
        id: j.id,
        type: j.type,
        status: j.status,
        credits: j.credits,
        refunded: !!j.refunded,
        error: j.error,
        label: payload.__label ?? '',
        payload,
        result: j.result ? JSON.parse(j.result) : null,
        created_at: j.created_at,
        finished_at: j.finished_at,
      };
    });
  }
}
