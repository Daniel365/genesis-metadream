import { Injectable, Logger } from '@nestjs/common';
import {
  ChannelHealth,
  CollectChannel,
  Platform,
  Scene,
  canRun,
} from './channel.contract';

/**
 * 统一采集层。
 *
 * 之前的问题不是「没有 adapter」，而是**只有 video-intel 一个模块享受到了抽象**：
 * 资源解析、主页采集各写一套直连，供应商 key 散在三个变量里，失败各自处理。
 *
 * CollectHub 收敛三件事：
 *   1. 排序：按「场景 × 平台」给通道排优先级，而不是全局一条链
 *   2. 执行：逐条试，通道级故障自动降级，全挂才 degraded
 *   3. 预算：付费通道按 costPerCall 记账，超预算只走免费通道
 *
 * 它本身无状态、不碰 DB —— 入库交给调用方，将来要拆成独立服务可以直接抽走。
 */

/** 场景 × 平台的优先链。按 name 匹配 CollectChannel.name */
const PRIORITY: Record<Scene, string[]> = {
  // 免费直连在抖音的 url/profile/download 场景永远第一：这是成本纪律
  url: ['direct_douyin', 'genesis_gateway', 'tikhub', 'redfox', 'apify_douyin', 'upstream_proxy'],
  download: ['direct_douyin', 'genesis_gateway', 'tikhub', 'redfox', 'upstream_proxy'],
  profile: ['direct_douyin', 'genesis_gateway', 'tikhub', 'redfox', 'upstream_proxy'],
  // 热榜场景要的是「作品」，不是「词」。
  // direct_douyin 的热榜免签名、免费、实时，但它只给词，包成作品形状后
  // aweme_id 是 hot_xxx、作者与视频地址全空——那不是内容，喂给选题流只会污染库存
  // （曾一次性落库 30 条这种行）。自建网关的热榜是组合场景：内部出词→逐词搜→去重，
  // 返回的是真作品，所以排第一；direct 退到网关之后当兜底。
  hot: ['genesis_gateway', 'direct_douyin', 'redfox', 'tikhub', 'apify_douyin', 'upstream_proxy', 'seed_fixture'],
  // 自建网关排在第三方上游之前：同一个平台有两条路时优先走自己的，
  // 因为 gateway 的计费、配额、审计都在自己手里，上游 token 随时可能过期。
  search: ['genesis_gateway', 'tikhub', 'redfox', 'apify_douyin', 'upstream_proxy'],
  accounts: ['genesis_gateway', 'tikhub', 'redfox', 'apify_douyin', 'upstream_proxy'],
  comments: ['genesis_gateway', 'tikhub', 'redfox', 'apify_douyin'],
};

export interface SpendLedger {
  /** 今日已花费（元） */
  today: number;
  /** 日预算（元），0 = 不限 */
  budget: number;
  /** 记账回调：调用方写 DB */
  record: (channel: string, scene: Scene, cost: number) => void;
}

export interface CollectResult<T> {
  items: T;
  channel: string;
  /** 降级路径：前面的通道为什么失败 */
  fallback_from?: string[];
  /** 付费通道且预算不足时被跳过 */
  skipped_paid?: string[];
}

@Injectable()
export class CollectHub {
  private readonly logger = new Logger(CollectHub.name);
  private ledger: SpendLedger | null = null;

  /** 调用方注入记账能力（CollectHub 不碰 DB） */
  setLedger(ledger: SpendLedger) {
    this.ledger = ledger;
  }

  /**
   * 候选通道：能力面匹配 + 按场景优先级排序。
   *
   * 能力面过滤是关键——RedFox 没有 download 就不实现它，
   * 这里自然跳过，不需要任何 if 特判。
   */
  candidates(channels: CollectChannel[], platform: Platform, scene: Scene): CollectChannel[] {
    const order = PRIORITY[scene] ?? [];
    const usable = channels.filter((c) => canRun(c, platform, scene));
    return usable.sort((a, b) => {
      const ai = order.indexOf(a.name);
      const bi = order.indexOf(b.name);
      // 不在优先链里的通道排最后，但保留（新接入的通道不用改 PRIORITY 也能跑）
      return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
    });
  }

  /** 预算是否放行这个通道 */
  private affordable(ch: CollectChannel): boolean {
    const cost = ch.costPerCall ?? 0;
    if (cost <= 0) return true; // 免费通道永远放行
    if (!this.ledger) return true;
    if (this.ledger.budget <= 0) return true;
    return this.ledger.today + cost <= this.ledger.budget;
  }

  /**
   * 统一执行入口。
   *
   * 逐条试：通道级故障（key 无效/额度耗尽）换下一条，
   * 非通道级错误（解析 bug）直接抛——不能被下一条通道掩盖。
   */
  async exec<T>(
    channels: CollectChannel[],
    platform: Platform,
    scene: Scene,
    fn: (ch: CollectChannel) => Promise<T>,
  ): Promise<CollectResult<T>> {
    const all = this.candidates(channels, platform, scene);
    if (!all.length) {
      throw new Error(`没有通道支持 ${platform} 的 ${scene} 场景：请检查采集配置`);
    }

    const errors: string[] = [];
    const skippedPaid: string[] = [];

    for (const ch of all) {
      if (!this.affordable(ch)) {
        skippedPaid.push(ch.name);
        this.logger.warn(`跳过付费通道 ${ch.name}（¥${ch.costPerCall}/次）：超出日预算`);
        continue;
      }
      // 明确已知不可用的跳过，除非它是最后一条（最后一条也要试一次，拿到真实错误）
      const h = ch.health();
      if (!h.available && ch !== all[all.length - 1]) {
        errors.push(`${ch.name}: ${h.reason}`);
        continue;
      }

      try {
        const items = await fn(ch);
        this.charge(ch, scene);
        return errors.length
          ? { items, channel: ch.name, fallback_from: errors, skipped_paid: skippedPaid }
          : { items, channel: ch.name, skipped_paid: skippedPaid };
      } catch (e) {
        const msg = (e as Error).message;
        errors.push(`${ch.name}: ${msg}`);
        // 通道仍然「可用」说明这不是通道级故障，是调用方的 bug，不该降级掩盖
        if (ch.health().available) throw e;
        this.logger.warn(`通道 ${ch.name} 故障，降级：${msg}`);
      }
    }

    const reason = errors.join('；') || '所有通道被预算拦截';
    this.logger.warn(`全部通道不可用：${reason}`);
    throw new Error(reason);
  }

  private charge(ch: CollectChannel, scene: Scene) {
    const cost = ch.costPerCall ?? 0;
    if (cost <= 0 || !this.ledger) return;
    this.ledger.today += cost;
    this.ledger.record(ch.name, scene, cost);
  }

  /** 通道全貌，供设置页展示「谁能干什么」 */
  describe(channels: Array<CollectChannel | any>) {
    return channels.map((c) => ({
      name: c.name,
      cost_per_call: c.costPerCall ?? 0,
      supports: c.supports,
      // 兼容两种形态：新契约是 health()，旧 adapter 的只读视图直接是属性
      ...(typeof c.health === 'function' ? c.health() : c),
    }));
  }

  /** 场景矩阵：每个场景下哪些通道能接、按什么顺序 */
  matrix(channels: Array<CollectChannel | any>) {
    const scenes: Scene[] = ['hot', 'search', 'accounts', 'url', 'comments', 'profile', 'download'];
    return scenes.map((scene) => ({
      scene,
      order: (PRIORITY[scene] ?? []).filter((n) => channels.some((c) => c.name === n)),
    }));
  }
}
