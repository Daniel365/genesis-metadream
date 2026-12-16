/**
 * Nonce 去重：防重放攻击。
 *
 * 为什么需要：现有签名只验证「这个请求是持密钥方签的」，
 * 但**不验证「这个请求是不是第一次发」**。攻击者抓到一次请求
 * （含完整 X-Signature），在时间窗口内原样重放，验签照样通过。
 *
 * 签名里带了 nonce，只要服务端记住用过的 nonce，重放就失效。
 *
 * 存储选型：
 *   - 单实例：内存 Map 足够（本项目当前就是单实例）
 *   - 多实例：换成 Redis `SET key 1 NX EX <ttl>`，接口保持不变
 *
 * 清理策略：懒清理 + 定期扫描。TTL 必须 > 签名时间窗口，
 * 否则窗口内的重放会漏网（窗口 300s，这里默认 600s）。
 */

export interface NonceStoreOptions {
  /** 记录保留时长（秒），必须大于签名时间窗口 */
  ttlSeconds?: number;
  /** 定期清理间隔（秒）；0 表示只在写入时懒清理 */
  sweepSeconds?: number;
}

interface Entry {
  /** 过期时间戳（毫秒） */
  expireAt: number;
}

export class NonceStore {
  private readonly map = new Map<string, Entry>();
  private readonly ttlMs: number;
  private readonly sweepMs: number;
  private lastSweep = 0;

  constructor(options: NonceStoreOptions = {}) {
    const ttl = options.ttlSeconds ?? 600;
    this.ttlMs = Math.max(1, ttl) * 1000;
    this.sweepMs = Math.max(0, options.sweepSeconds ?? 60) * 1000;
  }

  /**
   * 登记一个 nonce。
   * @returns true = 首次出现（放行）；false = 已用过（重放，拒绝）
   */
  claim(key: string): boolean {
    const now = Date.now();
    this.sweepIfDue(now);

    const hit = this.map.get(key);
    if (hit) {
      // 已过期但还没被清理：视作首次，覆盖记录
      if (hit.expireAt <= now) {
        this.map.set(key, { expireAt: now + this.ttlMs });
        return true;
      }
      return false;
    }
    this.map.set(key, { expireAt: now + this.ttlMs });
    return true;
  }

  /** 当前记录数（测试与监控用） */
  size(): number {
    return this.map.size;
  }

  /** 手动清理过期项；返回清掉的条数 */
  sweep(): number {
    const now = Date.now();
    let removed = 0;
    for (const [k, v] of this.map) {
      if (v.expireAt <= now) {
        this.map.delete(k);
        removed++;
      }
    }
    this.lastSweep = now;
    return removed;
  }

  clear() {
    this.map.clear();
    this.lastSweep = 0;
  }

  private sweepIfDue(now: number) {
    if (this.sweepMs <= 0) return;
    if (now - this.lastSweep < this.sweepMs) return;
    this.sweep();
  }
}

/**
 * nonce 去重的键。
 *
 * 为什么要带 kid：不同调用方（不同 kid）各自独立的 nonce 空间，
 * 一个 kid 的 nonce 撞车不该影响另一个。也防止攻击者用 A 的 nonce
 * 去试探 B 的记录。
 */
export function nonceKey(kid: string | null | undefined, nonce: string): string {
  return `${kid || '-'}:${nonce}`;
}

/** 进程级单例：签名验证是全局行为，不需要每个请求 new 一个 */
export const globalNonceStore = new NonceStore({
  ttlSeconds: Number(process.env.SIGNATURE_NONCE_TTL_SECONDS ?? 600) || 600,
});
