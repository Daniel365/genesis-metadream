import { Injectable, Logger, Optional } from '@nestjs/common';
import { ChannelHealth, CollectChannel, Platform, Scene } from './channel.contract';
import { ConfigService } from '../system/config.service';

/**
 * RedFoxHub 通道。
 *
 * 接入理由：它的独家价值是**平台广度**——公众号、视频号、B站、知乎、小红书主页，
 * 这些 TikHub 覆盖不全、直连更是没有。抖音这一条上它排最后，只做兜底。
 *
 * 关键设计：**不硬编码路径**。
 * RedFox 的接口前缀毫无规律（dyData / dy/data / dy/search / parseWork / xhsUser…），
 * 同一个「搜账号」在优质库和广域库是两个路径。所以用「平台 + 场景 → 接口路径」查表，
 * 表的值来自文档站的公开 JSON（/story/web/api/doc/platform/<平台>/interfaces）。
 *
 * 计费 ¥0.02–0.6/次，costPerCall 按场景取最贵值，预算守卫据此拦截。
 */

interface Endpoint {
  path: string;
  method: 'POST' | 'GET';
  /** 请求体字段映射：语义名 → RedFox 的 paramName */
  params: Record<string, string>;
}

/** 平台 × 场景 → 接口。只登记**已验证存在**的，猜的不写。 */
const ENDPOINTS: Array<{
  platform: Platform;
  scenes: Scene[];
  /** 取第一个有 key 配置的 */
  ep: Endpoint;
  cost: number;
}> = [
  {
    platform: 'douyin',
    scenes: ['hot'],
    cost: 0.06,
    ep: {
      path: '/story/api/dy/search/likesRank',
      method: 'POST',
      params: { max: 'size', page: 'page' },
    },
  },
  {
    platform: 'douyin',
    scenes: ['search'],
    cost: 0.04,
    ep: {
      path: '/story/api/dy/data/searchWork',
      method: 'POST',
      params: { keyword: 'keyword', offset: 'offset', max: 'size' },
    },
  },
  {
    platform: 'douyin',
    scenes: ['accounts'],
    cost: 0.04,
    ep: {
      path: '/story/api/dy/data/listWorkByAccount',
      method: 'POST',
      params: { account: 'accountId', offset: 'offset', max: 'size' },
    },
  },
  {
    platform: 'douyin',
    scenes: ['profile'],
    cost: 0.04,
    ep: {
      path: '/story/api/dyData/queryUser',
      method: 'POST',
      params: { account: 'accountId' },
    },
  },
  {
    platform: 'douyin',
    scenes: ['download'],
    cost: 0.06,
    ep: {
      path: '/story/api/parseWork/videoDownload/douyin',
      method: 'POST',
      params: { url: 'url' },
    },
  },
  {
    platform: 'xiaohongshu',
    scenes: ['search'],
    cost: 0.04,
    ep: {
      path: '/story/api/xhsUser/searchArticle',
      method: 'POST',
      params: { keyword: 'keyword', offset: 'offset', max: 'size' },
    },
  },
  {
    platform: 'xiaohongshu',
    scenes: ['accounts'],
    cost: 0.04,
    ep: {
      path: '/story/api/xhsUser/queryWorkList',
      method: 'POST',
      params: { account: 'accountId', offset: 'offset', max: 'size' },
    },
  },
  {
    platform: 'xiaohongshu',
    scenes: ['profile'],
    cost: 0.04,
    ep: {
      path: '/story/api/xhsUser/queryAccountDetail',
      method: 'POST',
      params: { account: 'accountId' },
    },
  },
  {
    platform: 'xiaohongshu',
    scenes: ['download'],
    cost: 0.06,
    ep: {
      path: '/story/api/parseWork/videoDownload/xhs',
      method: 'POST',
      params: { url: 'url' },
    },
  },
  {
    platform: 'douyin',
    scenes: ['url'],
    cost: 0.04,
    ep: {
      path: '/story/api/dy/data/workDetail',
      method: 'POST',
      params: { url: 'url' },
    },
  },
  {
    platform: 'xiaohongshu',
    scenes: ['url'],
    cost: 0.04,
    ep: {
      path: '/story/api/xhsUser/queryWorkDetail',
      method: 'POST',
      params: { url: 'url' },
    },
  },
];

@Injectable()
export class RedFoxAdapter implements CollectChannel {
  private readonly logger = new Logger(RedFoxAdapter.name);
  constructor(@Optional() private readonly config?: ConfigService) {}
  readonly name = 'redfox';
  /** 场景不同价格不同，取最高的那个；CollectHub 的预算守卫按最贵算，宁可拦错不放过 */
  readonly costPerCall = 0.06;
  readonly supports = ENDPOINTS.map((e) => ({ platform: e.platform, scenes: e.scenes }));

  /**
   * 配置读取：按需从 ConfigService 取，页面改完 key 立即生效，不用重启。
   * ConfigService.get() 在没配 fallback 时返回空串，`??` 挡不住，所以用 || 判空。
   */
  private cfg(key: string, fallback: string): string {
    const fromDb = this.config?.get(key);
    if (fromDb) return fromDb;
    const fromEnv = process.env[key];
    if (fromEnv) return fromEnv;
    return fallback;
  }

  private get key() {
    return this.cfg('REDFOX_API_KEY', '').trim();
  }

  private get base() {
    return this.cfg('REDFOX_BASE_URL', 'https://redfox.hk').trim().replace(/\/+$/, '');
  }
  private fault: { reason: string; fatal: boolean } | null = null;
  private lastOkAt = '';

  get configured() {
    return !!this.key;
  }

  health(): ChannelHealth {
    if (!this.key) return { available: false, reason: '未配置 REDFOX_API_KEY', fatal: true };
    if (this.fault?.fatal) return { available: false, ...this.fault, last_ok_at: this.lastOkAt };
    return { available: true, last_ok_at: this.lastOkAt };
  }

  private classify(status: number, data: any): { reason: string; fatal: boolean } | null {
    const msg = String(data?.msg ?? data?.message ?? '').slice(0, 160);
    if (status === 200) return null;
    if (status === 401 || status === 403) return { reason: `RedFox 鉴权失败（HTTP ${status}）：${msg}`, fatal: true };
    if (status === 402) return { reason: `RedFox 余额不足（HTTP 402）：${msg || '需充值'}`, fatal: true };
    if (status === 429) return { reason: 'RedFox 限流（HTTP 429），稍后重试', fatal: false };
    if (status >= 500) return { reason: `RedFox 服务异常（HTTP ${status}）`, fatal: false };
    return { reason: `RedFox 请求失败（HTTP ${status}）：${msg}`, fatal: false };
  }

  private async call(path: string, method: 'POST' | 'GET', body: Record<string, any>) {
    const url = new URL(this.base + path);
    const headers: Record<string, string> = {
      'X-API-KEY': this.key,
      accept: 'application/json',
    };
    let init: any = { method, headers, timeoutMs: 45_000 };
    if (method === 'GET') {
      for (const [k, v] of Object.entries(body)) if (v != null) url.searchParams.set(k, String(v));
    } else {
      headers['content-type'] = 'application/json';
      init = { ...init, body: JSON.stringify(body) };
    }

    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(45_000) });
    const text = await res.text();
    let data: any = null;
    try { data = JSON.parse(text); } catch { /* 非 JSON 也照常判状态码 */ }

    const fault = this.classify(res.status, data);
    if (fault) {
      if (fault.fatal) this.fault = fault;
      throw new Error(fault.reason);
    }
    // RedFox 的成功码是 2000（不是 HTTP 200）
    const code = Number(data?.code);
    if (code && code !== 2000 && code !== 200) {
      const reason = `RedFox 业务错误（code ${code}）：${String(data?.msg ?? '').slice(0, 160)}`;
      if (code === 401 || code === 403) this.fault = { reason, fatal: true };
      throw new Error(reason);
    }
    this.fault = null;
    this.lastOkAt = new Date().toISOString();
    return data?.data;
  }

  private endpointFor(platform: Platform, scene: Scene) {
    return ENDPOINTS.find((e) => e.platform === platform && e.scenes.includes(scene))?.ep;
  }

  private body(ep: Endpoint, semantic: Record<string, any>) {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(semantic)) {
      const mapped = ep.params[k];
      if (mapped && v != null) out[mapped] = v;
    }
    return out;
  }

  /** 把 RedFox 的返回体归一成和 VideoItem 同形状，上层只处理一种结构 */
  private normalize(platform: Platform, list: any[]): any[] {
    return (Array.isArray(list) ? list : []).map((r) => ({
      aweme_id: String(r.awemeId ?? r.itemId ?? r.workId ?? r.id ?? ''),
      source: 'search' as const,
      platform,
      url: r.url ?? r.shareUrl ?? r.workUrl ?? null,
      cover_url: r.cover ?? r.coverUrl ?? r.imageUrl ?? '',
      video_url: r.videoUrl ?? r.downloadUrl ?? r.playUrl ?? '',
      title: String(r.title ?? r.desc ?? r.content ?? '').slice(0, 200),
      author: {
        nickname: String(r.authorName ?? r.nickname ?? r.accountName ?? ''),
        unique_id: String(r.uniqueId ?? r.accountId ?? ''),
        sec_uid: String(r.accountId ?? r.uniqueId ?? ''),
        follower_count: Number(r.followerCount ?? r.fansCount ?? 0) || 0,
        avatar_url: r.avatar ?? r.avatarUrl ?? '',
      },
      stats: {
        plays: Number(r.playCount ?? r.readCount ?? 0) || 0,
        likes: Number(r.likeCount ?? r.diggCount ?? 0) || 0,
        comments: Number(r.commentCount ?? 0) || 0,
        shares: Number(r.shareCount ?? 0) || 0,
        collects: Number(r.collectCount ?? 0) || 0,
      },
      duration: Number(r.duration ?? 0) || null,
      hashtags: Array.isArray(r.tags) ? r.tags.map(String) : [],
      fetched_at: new Date().toISOString(),
      source_label: 'RedFox',
    }));
  }

  readonly run = {
    hot: async (p: Platform, max: number) => {
      const ep = this.endpointFor(p, 'hot');
      if (!ep) throw new Error(`RedFox 不支持 ${p} 的热榜`);
      const data = await this.call(ep.path, ep.method, this.body(ep, { max, page: 1 }));
      return this.normalize(p, data?.list ?? data?.records ?? data);
    },

    search: async (p: Platform, kws: string[], max: number) => {
      const ep = this.endpointFor(p, 'search');
      if (!ep) throw new Error(`RedFox 不支持 ${p} 的关键词搜索`);
      // 一个关键词一次调用（按次计费），合并结果
      const all: any[] = [];
      for (const kw of kws) {
        const data = await this.call(ep.path, ep.method, this.body(ep, { keyword: kw, offset: 0, max }));
        all.push(...this.normalize(p, data?.list ?? data?.records ?? data));
      }
      return all;
    },

    accounts: async (p: Platform, ids: string[], max: number) => {
      const ep = this.endpointFor(p, 'accounts');
      if (!ep) throw new Error(`RedFox 不支持 ${p} 的账号作品`);
      const all: any[] = [];
      for (const id of ids) {
        const data = await this.call(ep.path, ep.method, this.body(ep, { account: id, offset: 0, max }));
        all.push(...this.normalize(p, data?.list ?? data?.records ?? data));
      }
      return all;
    },

    url: async (url: string) => {
      const p = this.platformOfUrl(url);
      const ep = this.endpointFor(p, 'url');
      if (!ep) throw new Error(`RedFox 不支持解析 ${p} 链接`);
      const data = await this.call(ep.path, ep.method, this.body(ep, { url }));
      return this.normalize(p, data?.list ?? [data]);
    },

    profile: async (p: Platform, id: string) => {
      const ep = this.endpointFor(p, 'profile');
      if (!ep) throw new Error(`RedFox 不支持 ${p} 的主页信息`);
      return this.call(ep.path, ep.method, this.body(ep, { account: id }));
    },

    download: async (url: string) => {
      const p = this.platformOfUrl(url);
      const ep = this.endpointFor(p, 'download');
      if (!ep) throw new Error(`RedFox 不支持 ${p} 的下载解析`);
      return this.call(ep.path, ep.method, this.body(ep, { url }));
    },
  };

  private platformOfUrl(url: string): Platform {
    const h = (() => { try { return new URL(url).hostname.toLowerCase(); } catch { return ''; } })();
    if (h.includes('douyin') || h.includes('iesdouyin')) return 'douyin';
    if (h.includes('xiaohongshu') || h.includes('xhslink')) return 'xiaohongshu';
    if (h.includes('bilibili') || h.includes('b23.tv')) return 'bilibili';
    if (h.includes('kuaishou')) return 'kuaishou';
    if (h.includes('weibo')) return 'weibo';
    if (h.includes('zhihu')) return 'zhihu';
    return 'douyin';
  }
}
