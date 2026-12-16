import { Injectable, Logger, Optional } from '@nestjs/common';
import { requestJson } from '../common/net';
import { ConfigService } from '../system/config.service';
import { toGatewayPlatform } from './gateway-platform';

/**
 * genesis-gateway 客户端。
 *
 * 与 UpstreamProxyService（ai.shunchi.vip）并列：两者都提供视频情报，
 * 但 gateway 是自建服务，鉴权/计费/审计都在自己手里。
 *
 * 环境变量：
 *   GATEWAY_URL   gateway API 根地址，默认 http://127.0.0.1:3101/api
 *   GATEWAY_KEY   gateway 的 API Key（在 gateway 的 /keys 页面创建）
 *
 * 为什么走 HTTP 而不是进程内嵌 gateway 的适配器代码：
 * gateway 的价值一半在采集能力，一半在计费/配额/审计。进程内嵌会绕开
 * 那套体系，等于只用了一半，而且两套鉴权模型（metadream 的 workspace
 * 与 gateway 的 account/workspace）会搅在一起。
 */
@Injectable()
export class GatewayProxyService {
  private readonly logger = new Logger(GatewayProxyService.name);
  constructor(@Optional() private readonly config?: ConfigService) {}

  /**
   * 配置读取：ConfigService 优先，但它返回空字符串时不能短路回退。
   *
   * ConfigService.get() 在 db 未就绪或没配 fallback 时返回 ''，而 `??` 只挡
   * null/undefined——空串会一路穿过去，把 .env 里的值盖掉。表现就是通道
   * 日志显示「自建网关 on」、进程里 keylen=0、所有调用 401。
   */
  private cfg(key: string, fallback: string): string {
    const fromDb = this.config?.get(key);
    if (fromDb) return fromDb;
    const fromEnv = process.env[key];
    if (fromEnv) return fromEnv;
    return fallback;
  }

  private get base() {
    return this.cfg('GATEWAY_URL', 'http://127.0.0.1:3101/api').replace(/\/$/, '');
  }

  private get key() {
    return this.cfg('GATEWAY_KEY', '');
  }

  get configured() {
    return !!this.key;
  }

  /** 一次探活。gateway 不可达时返回 false，让通道排序把它排到最后而不是整条链路报错。 */
  async healthy(): Promise<boolean> {
    if (!this.configured) return false;
    try {
      const { status } = await requestJson(`${this.base}/health`, { timeoutMs: 4000 });
      return status === 200;
    } catch {
      return false;
    }
  }

  private async post(path: string, payload: any) {
    const { data } = await requestJson(`${this.base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-API-KEY': this.key },
      body: JSON.stringify(payload),
      timeoutMs: 60_000,
    });
    // gateway 的错误是 { error: { code, message } }，透出 message 便于排查
    if (data?.error) throw new Error(`gateway: ${data.error.message ?? data.error.code}`);
    return data;
  }

  /** 关键词搜索作品。返回归一化后的 ContentItem 数组（见 gateway 的 contracts）。 */
  async search(platform: string, keyword: string, max: number) {
    const p = toGatewayPlatform(platform as any);
    const r = await this.post('/v1/collect/search', { platform: p, keyword, max });
    return { items: r?.items ?? [], failed: r?.failed ?? [], meta: r?.meta };
  }

  /**
   * 热榜 → 作品 的组合场景。
   *
   * metadream 的选题流要的是作品列表，而 gateway 的热榜只给词。
   * 这条组合接口在 gateway 侧完成「出词 → 逐词搜 → 去重」，
   * 对 metadream 来说语义与原来的 fetchHotBoard 一致。
   */
  async hotContent(platform: string, max: number, words = 3) {
    const p = toGatewayPlatform(platform as any);
    const r = await this.post('/v1/collect/hot-content', { platform: p, max, words });
    return {
      items: r?.items ?? [],
      failed: r?.failed ?? [],
      sourceWords: r?.source_words ?? [],
      meta: r?.meta,
    };
  }

  /** 单条链接解析。 */
  async url(link: string) {
    const r = await this.post('/v1/collect/url', { url: link });
    return { items: r?.items ?? [], meta: r?.meta };
  }

  /** 账号主页。gateway 返回的是判别联合里的 profile 分支。 */
  async profile(platform: string, id: string) {
    const p = toGatewayPlatform(platform as any);
    const r = await this.post('/v1/collect/profile', { platform: p, id });
    return r?.profile ?? null;
  }
}
