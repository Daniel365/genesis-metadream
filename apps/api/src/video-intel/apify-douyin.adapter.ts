import { Injectable, Logger, Optional } from '@nestjs/common';
import { ChannelHealth, CollectorAdapter, VideoItem, VideoSource } from './video-intel.adapter';
import { ConfigService } from '../system/config.service';

/**
 * 真实采集适配器：直接调用 ai.shunchi.vip 同款 Apify actor。
 * 调研实证见 docs/VIDEO_INTEL_INTEGRATION.md §9。
 *
 * actor 返回字段（实测 2026-12-12）：
 *   awemeId,caption,author,authorSecUid,authorUid,authorAvatar,cover,videoUrl,playUrl,
 *   duration(ms),plays,likes,comments,shares,collects,forwards,publishedAt,music,
 *   hashtags(字符串或 JSON 数组),pageUrl,keyword,scrapedAt
 *
 * 环境变量：
 *   APIFY_API_TOKEN          必填，从 apify.com 控制台或目标服务器 .env 获取
 *   APIFY_ACTOR_ID           默认 selleraim.com~douyin-pro-scraper
 *   APIFY_COMMENTS_ACTOR_ID  默认 atomus~douyin-scraper（付费 plan 才能跑）
 */
@Injectable()
export class ApifyDouyinAdapter implements CollectorAdapter {
  readonly name = 'apify_douyin';
  private readonly logger = new Logger(ApifyDouyinAdapter.name);

  constructor(@Optional() private readonly config?: ConfigService) {}

  /** 按需读取：页面改完 token 立即生效，不用重启 */
  private get token() {
    return (this.config?.get('APIFY_API_TOKEN') ?? process.env.APIFY_API_TOKEN ?? '').trim();
  }

  private get actorId() {
    return (this.config?.get('APIFY_ACTOR_ID') ?? process.env.APIFY_ACTOR_ID ?? 'selleraim.com~douyin-pro-scraper').trim();
  }

  private get commentsActor() {
    return (this.config?.get('APIFY_COMMENTS_ACTOR_ID') || process.env.APIFY_COMMENTS_ACTOR_ID || 'atomus~douyin-scraper').trim();
  }

  /**
   * 通道故障状态。只有「再试也没用」的错误才记下来：
   * 额度耗尽、鉴权失败。网络抖动、单次超时不记，否则一次抖就把通道关掉。
   */
  private fault: { reason: string; fatal: boolean } | null = null;
  private lastOkAt = '';

  get configured() {
    return !!this.token;
  }

  health(): ChannelHealth {
    if (!this.token) return { available: false, reason: '未配置 APIFY_API_TOKEN', fatal: true };
    if (this.fault) {
      return { available: false, reason: this.fault.reason, fatal: this.fault.fatal, last_ok_at: this.lastOkAt };
    }
    return { available: true, last_ok_at: this.lastOkAt };
  }

  /**
   * 从 Apify 的错误响应里认出「通道级故障」。
   *
   * 实测的两种形态：
   *   403 {"error":{"type":"platform-feature-disabled","message":"Monthly usage hard limit exceeded"}}
   *   非数组 {"error_kind":"free_tier_limit", ...}
   * 两者都是额度问题，充值/换周期才会好，属于 fatal。
   */
  private classifyFailure(status: number, data: any, text: string): { reason: string; fatal: boolean } | null {
    const type = String(data?.error?.type ?? data?.error_kind ?? '');
    const msg = String(data?.error?.message ?? data?.reason ?? data?.message ?? text.slice(0, 160));
    if (type === 'platform-feature-disabled' || type === 'free_tier_limit' || /usage hard limit/i.test(msg)) {
      return { reason: `Apify 额度已用尽（${msg}），需充值或等下个计费周期`, fatal: true };
    }
    if (status === 401 || status === 403) {
      return { reason: `Apify 鉴权失败（HTTP ${status}）：${msg}`, fatal: true };
    }
    if (status === 429) {
      return { reason: `Apify 限流（HTTP 429），稍后重试`, fatal: false };
    }
    return null;
  }

  private async run(actor: string, payload: any): Promise<any[]> {
    if (!this.token) throw new Error('APIFY_API_TOKEN 未配置');
    const url = `https://api.apify.com/v2/acts/${encodeURIComponent(actor)}/run-sync-get-dataset-items?token=${encodeURIComponent(this.token)}&timeout=120`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(150_000),
    });
    const text = await res.text();
    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`Apify ${actor} 非 JSON 响应 (${res.status}): ${text.slice(0, 160)}`);
    }
    // 故障分类先于抛错：把「再试也没用」和「这次运气不好」分开记录
    const fault = this.classifyFailure(res.status, data, text);
    if (fault) {
      // fatal 才落到通道状态上；429 之类只影响本次请求，不关通道
      if (fault.fatal) this.fault = fault;
      else this.logger.warn(fault.reason);
    }

    if (!res.ok && res.status !== 201) {
      throw new Error(`Apify ${actor} 返回 ${res.status}: ${JSON.stringify(data).slice(0, 200)}`);
    }
    if (!Array.isArray(data)) {
      throw new Error(`Apify ${actor} 返回非数组: ${JSON.stringify(data).slice(0, 200)}`);
    }
    // 成功一次就说明通道是通的：清掉旧故障，免得额度恢复后还一直以为不可用
    if (this.fault) {
      this.logger.log(`Apify 通道恢复：${this.fault.reason} 已解除`);
      this.fault = null;
    }
    this.lastOkAt = new Date().toISOString();
    return data;
  }

  private async runMain(payload: any) {
    return this.run(this.actorId, payload);
  }

  private toItem(raw: any, source: VideoSource, extra: Partial<VideoItem> = {}): VideoItem | null {
    const id = String(raw.awemeId ?? raw.aweme_id ?? '').trim();
    if (!id) return null;
    const num = (v: any) => Number(String(v ?? '0').replace(/,/g, '')) || 0;
    let hashtags: string[];
    if (Array.isArray(raw.hashtags)) hashtags = raw.hashtags.map((h: any) => String(h));
    else {
      try {
        const p = JSON.parse(String(raw.hashtags ?? '[]'));
        hashtags = Array.isArray(p) ? p.map((h: any) => String(h)) : String(raw.hashtags ?? '').split(/[,，]/).filter(Boolean);
      } catch {
        hashtags = String(raw.hashtags ?? '').split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      }
    }
    const url = String(raw.pageUrl ?? raw.videoUrl ?? `https://www.douyin.com/video/${id}`);
    return {
      aweme_id: id,
      source,
      account_id: extra.account_id ?? (raw.authorUid ? String(raw.authorUid) : null),
      account_name: extra.account_name ?? (raw.author ? String(raw.author) : null),
      keyword: extra.keyword ?? (raw.keyword ? String(raw.keyword) : null),
      category: extra.category ?? null,
      url,
      cover_url: String(raw.cover ?? ''),
      video_url: String(raw.playUrl ?? raw.videoUrl ?? ''),
      title: String(raw.caption ?? raw.title ?? ''),
      author: {
        nickname: String(raw.author ?? ''),
        unique_id: String(raw.authorUid ?? ''),
        sec_uid: String(raw.authorSecUid ?? ''),
        follower_count: num(raw.followerCount ?? raw.fans ?? 0),
        avatar_url: String(raw.authorAvatar ?? ''),
      },
      stats: {
        plays: num(raw.plays),
        likes: num(raw.likes),
        comments: num(raw.comments),
        shares: num(raw.shares),
        collects: num(raw.collects),
      },
      duration: raw.duration ? num(raw.duration) / 1000 : null,
      hashtags,
      status: 'new',
      fetched_at: String(raw.scrapedAt ?? new Date().toISOString()),
    };
  }

  private dedupe(items: (VideoItem | null)[]): VideoItem[] {
    const seen = new Set<string>();
    return items.filter((v): v is VideoItem => {
      if (!v || seen.has(v.aweme_id)) return false;
      seen.add(v.aweme_id);
      return true;
    });
  }

  async fetchHotBoard(max: number): Promise<VideoItem[]> {
    // 目标站同款：多关键词 search + sortType=_1 热度排序，按 aweme_id 合并
    const keywords = ['AI 自动化', '创业', '职场干货', '短视频运营'];
    // 并发前先看一眼通道：额度耗尽时不必再发这 4 个请求
    if (!this.health().available) throw new Error(this.health().reason ?? 'Apify 通道不可用');
    // 串行而不是 Promise.all：通道级故障时并发会把 4 个关键词全部打出去，
    // 白烧 4 次调用。串行下第一个失败就能确认通道状态，最多损失 1 次。
    const batches: any[][] = [];
    for (const kw of keywords) {
      try {
        batches.push(await this.runMain({ mode: 'search', keywords: [kw], sortType: '_1', maxItemsPerInput: Math.max(2, Math.ceil(max / keywords.length)) }));
      } catch (e) {
        this.logger.warn(`热榜关键词「${kw}」抓取失败: ${(e as Error).message}`);
        batches.push([]);
        // 致命故障：不再试剩下的关键词
        if (!this.health().available) break;
      }
    }
    if (!batches.some((b) => b.length) && !this.health().available) {
      throw new Error(this.health().reason ?? 'Apify 通道不可用');
    }
    const items: (VideoItem | null)[] = [];
    batches.forEach((rows, i) => {
      for (const r of rows) items.push(this.toItem(r, 'hot_board', { keyword: keywords[i] }));
    });
    return this.dedupe(items).slice(0, max);
  }

  async fetchByKeywords(kws: string[], max: number): Promise<VideoItem[]> {
    if (!this.health().available) throw new Error(this.health().reason ?? 'Apify 通道不可用');
    const per = Math.max(2, Math.ceil(max / Math.max(1, kws.length)));
    const batches = await Promise.all(kws.map((kw) =>
      this.runMain({ mode: 'search', keywords: [kw], sortType: '_1', maxItemsPerInput: per })
        .catch((e) => { this.logger.warn(`关键词「${kw}」抓取失败: ${(e as Error).message}`); return []; }),
    ));
    const items: (VideoItem | null)[] = [];
    batches.forEach((rows, i) => {
      for (const r of rows) items.push(this.toItem(r, 'keyword', { keyword: kws[i] }));
    });
    return this.dedupe(items).slice(0, max);
  }

  async fetchByAccounts(ids: string[], max: number): Promise<VideoItem[]> {
    if (!ids.length) return [];
    const rows = await this.runMain({
      mode: 'user',
      secUserIds: ids,
      maxItemsPerInput: Math.max(2, Math.ceil(max / ids.length)),
    });
    return this.dedupe(rows.map((r) => this.toItem(r, 'account'))).slice(0, max);
  }

  async fetchByUrl(url: string): Promise<VideoItem> {
    const input = String(url).trim();
    const m = input.match(/(?:video\/|modal_id=)(\d{10,})/) ?? input.match(/^(\d{10,})$/);
    const videoIds = m ? [m[1]] : [input];
    const videos = await this.runMain({ mode: 'videos', videoIds });
    if (!videos.length) throw new Error('该链接未抓到视频数据');
    const item = this.toItem(videos[0], 'url', { url: input });
    if (!item) throw new Error('该链接视频字段不完整');
    return item;
  }

  /** 付费 plan 可用；免费 plan actor 会返回 free_tier_limit */
  async fetchComments(videoUrls: string[]): Promise<any[]> {
    try {
      return await this.run(this.commentsActor, { video_urls: videoUrls });
    } catch (e) {
      this.logger.warn(`热评抓取跳过: ${(e as Error).message}`);
      return [];
    }
  }
}
