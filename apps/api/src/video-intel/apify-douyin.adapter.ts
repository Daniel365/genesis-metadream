import { Injectable, Logger } from '@nestjs/common';
import { CollectorAdapter, VideoItem, VideoSource } from './video-intel.adapter';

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
  private token = (process.env.APIFY_API_TOKEN ?? '').trim();
  private actorId = (process.env.APIFY_ACTOR_ID ?? 'selleraim.com~douyin-pro-scraper').trim();
  private commentsActor = (process.env.APIFY_COMMENTS_ACTOR_ID ?? 'atomus~douyin-scraper').trim();

  get configured() {
    return !!this.token;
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
    if (!res.ok && res.status !== 201) {
      throw new Error(`Apify ${actor} 返回 ${res.status}: ${JSON.stringify(data).slice(0, 200)}`);
    }
    if (!Array.isArray(data)) {
      if (data?.error_kind === 'free_tier_limit') throw new Error(`Apify ${actor} 需要付费套餐: ${data.reason ?? ''}`);
      throw new Error(`Apify ${actor} 返回非数组: ${JSON.stringify(data).slice(0, 200)}`);
    }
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
    const batches = await Promise.all(keywords.map((kw) =>
      this.runMain({ mode: 'search', keywords: [kw], sortType: '_1', maxItemsPerInput: Math.max(2, Math.ceil(max / keywords.length)) })
        .catch((e) => { this.logger.warn(`热榜关键词「${kw}」抓取失败: ${(e as Error).message}`); return []; }),
    ));
    const items: (VideoItem | null)[] = [];
    batches.forEach((rows, i) => {
      for (const r of rows) items.push(this.toItem(r, 'hot_board', { keyword: keywords[i] }));
    });
    return this.dedupe(items).slice(0, max);
  }

  async fetchByKeywords(kws: string[], max: number): Promise<VideoItem[]> {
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
