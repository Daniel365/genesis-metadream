import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { StorageService } from '../storage/storage.service';
import { ConfigService } from '../system/config.service';
import { CollectHub } from './collect-hub.service';
import { Scene } from './channel.contract';

/**
 * 采集花费记账。
 *
 * 为什么需要：之前代码**没有任何地方统计花了多少钱**。
 * RedFox ¥0.02–0.6/次、Apify 按条计费，一轮定时任务跑满就可能几十块，
 * 而「日预算」这个开关根本不存在，出了事只能看供应商账单。
 *
 * 这里做三件事：
 *   1. 启动时把今天已花的钱读进内存（重启不清零）
 *   2. 每次付费调用落一行，带通道/场景/金额
 *   3. 超预算时只放行免费通道（CollectHub.affordable 负责拦截）
 */
@Injectable()
export class CollectLedgerService implements OnModuleInit {
  private readonly logger = new Logger(CollectLedgerService.name);
  private today = 0;
  private budget = 0;

  constructor(
    private readonly db: StorageService,
    private readonly cfg: ConfigService,
    private readonly hub: CollectHub,
  ) {}

  onModuleInit() {
    this.budget = Number(this.cfg.get('COLLECT_DAILY_BUDGET') || 0) || 0;
    this.today = this.spentToday();
    this.bind();
    this.logger.log(
      `采集记账就绪：今日已花 ¥${this.today.toFixed(2)}`
      + (this.budget > 0 ? ` · 日预算 ¥${this.budget}` : ' · 未设预算（付费通道不限）'),
    );
  }

  /** CollectHub 直接读写 ledger.today，所以给它一个指向本服务的 getter/setter */
  private bind() {
    const self = this;
    this.hub.setLedger({
      get today() { return self.today; },
      set today(v: number) { self.today = v; },
      budget: this.budget,
      record: (c: string, s: Scene, v: number) => this.record(c, s, v),
    } as any);
  }

  private day() {
    return new Date().toISOString().slice(0, 10);
  }

  private spentToday(): number {
    try {
      const row = this.db.get(
        'SELECT COALESCE(SUM(cost),0) AS n FROM collect_spend WHERE day=?',
        this.day(),
      ) as { n: number } | undefined;
      return Number(row?.n ?? 0) || 0;
    } catch {
      // 表还没建（首次启动）时按 0 算，不影响采集
      return 0;
    }
  }

  private record(channel: string, scene: Scene, cost: number) {
    try {
      this.db.run(
        `INSERT INTO collect_spend (id, day, channel, scene, cost, created_at)
         VALUES (?,?,?,?,?,?)`,
        `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        this.day(), channel, scene, cost, new Date().toISOString(),
      );
    } catch (e) {
      this.logger.warn(`记账落库失败：${(e as Error).message}`);
    }
  }

  /** 设置页展示用 */
  status() {
    return {
      day: this.day(),
      spent: Number(this.today.toFixed(4)),
      budget: this.budget,
      remaining: this.budget > 0 ? Math.max(0, Number((this.budget - this.today).toFixed(4))) : null,
    };
  }

  /** 按通道/场景的今日明细 */
  breakdown() {
    try {
      return this.db.all(
        `SELECT channel, scene, SUM(cost) AS cost, COUNT(*) AS calls
         FROM collect_spend WHERE day=? GROUP BY channel, scene ORDER BY cost DESC`,
        this.day(),
      );
    } catch {
      return [];
    }
  }
}
