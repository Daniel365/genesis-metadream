import { Injectable, Logger } from '@nestjs/common';
import { StorageService } from '../storage/storage.service';
import { AgentPlan } from './schema';

/**
 * Saga plan 的序列化形态：把 PlanState 里的 Map/Set 摊平成 JSON 可存结构。
 * 反序列化由 SagaCoordinator.fromPersisted 负责（它知道 RuntimeStep 的形状）。
 */
export interface PersistedPlanState {
  plan: AgentPlan;
  runtime: Array<[string, { action: any; applied: boolean; confirmed: boolean; result?: any }]>;
  order: string[];
  seen: string[];
  messages: Array<{ role: string; content: string; tool_call_id?: string }>;
  maxSteps: number;
}

/** 持久化后端抽象：默认 SQLite；将来可换 Redis（实现同一接口即可）。 */
export interface SagaStore {
  loadAll(): Array<[string, PersistedPlanState]>;
  load(planId: string): PersistedPlanState | undefined;
  save(planId: string, state: PersistedPlanState): void;
  remove(planId: string): void;
}

/**
 * 基于现有 node:sqlite 的 Saga 持久化。
 * 复用全局 StorageService，不引入 Redis/BullMQ 依赖；plan 整体 JSON 存单行，
 * 单 plan 体量小（steps≤8、history 有限），读写开销可忽略。
 */
@Injectable()
export class SqliteSagaStore implements SagaStore {
  private readonly logger = new Logger(SqliteSagaStore.name);
  private ready = false;

  constructor(private readonly db: StorageService) {}

  private ensure(): void {
    if (this.ready) return;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS agent_plans (
        plan_id TEXT PRIMARY KEY,
        user_id TEXT,
        status TEXT,
        payload TEXT,
        updated_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_agent_plans_user ON agent_plans(user_id);
    `);
    this.ready = true;
  }

  loadAll(): Array<[string, PersistedPlanState]> {
    this.ensure();
    const rows = this.db.all<{ plan_id: string; payload: string }>(
      'SELECT plan_id, payload FROM agent_plans',
    );
    const out: Array<[string, PersistedPlanState]> = [];
    for (const row of rows) {
      try {
        out.push([row.plan_id, JSON.parse(row.payload) as PersistedPlanState]);
      } catch {
        this.logger.warn(`跳过损坏的 plan 记录：${row.plan_id}`);
      }
    }
    return out;
  }

  load(planId: string): PersistedPlanState | undefined {
    this.ensure();
    const row = this.db.get<{ payload: string }>(
      'SELECT payload FROM agent_plans WHERE plan_id = ?',
      planId,
    );
    if (!row?.payload) return undefined;
    try {
      return JSON.parse(row.payload) as PersistedPlanState;
    } catch {
      return undefined;
    }
  }

  save(planId: string, state: PersistedPlanState): void {
    this.ensure();
    const payload = JSON.stringify(state);
    this.db.run(
      `INSERT INTO agent_plans (plan_id, user_id, status, payload, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(plan_id) DO UPDATE SET
         user_id = excluded.user_id,
         status = excluded.status,
         payload = excluded.payload,
         updated_at = excluded.updated_at`,
      planId,
      state.plan?.userId ?? '',
      state.plan?.status ?? '',
      payload,
      new Date().toISOString(),
    );
  }

  remove(planId: string): void {
    this.ensure();
    this.db.run('DELETE FROM agent_plans WHERE plan_id = ?', planId);
  }
}
