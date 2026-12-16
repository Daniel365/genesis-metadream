import { Injectable, Logger, Optional } from '@nestjs/common';
import { request } from '../common/net';
import { ConfigService } from '../system/config.service';
import { ChannelHealth, CollectorAdapter, VideoItem, VideoSource } from './video-intel.adapter';

/**
 * TikHub 采集适配器（docs/VIDEO_INTEL_INTEGRATION.md §5 路径 A'）。
 *
 * 定位：情报发现层。它把抖音 Web/App 的私有接口与签名（msToken / ttwid / X-Bogus /
 * XGnarly / 设备指纹 / Cookie）封装成统一 REST，我方不再自己维持登录态与签名。
 * 一个 key 覆盖 16 个平台、1089 个端点（其中抖音 333 个），接口前缀 /api/v1。
 *
 * 环境变量：
 *   TIKHUB_API_KEY    必填，tikhub.io 控制台生成
 *   TIKHUB_BASE_URL   默认 https://api.tikhub.io/api/v1
 *
 * 端点选择原则：官方文档对 WEB 接口的说明是「可能会被不稳定」，建议用 APP 接口，
 * 所以除热榜（只有 web 有 fetch_hot_search_result 这种聚合榜）外一律走 app/v3。
 */
@Injectable()
export class TikHubAdapter implements CollectorAdapter {
  readonly name = 'tikhub';
  private readonly logger = new Logger(TikHubAdapter.name);

  constructor(@Optional() private readonly config?: ConfigService) {}

  /**
   * 配置读取：按需从 ConfigService 取，页面改完 key 立即生效，不用重启。
   * ConfigService.get() 返回空串时不能短路回退（`??` 挡不住空串）。
   */
  private cfg(key: string, fallback: string): string {
    const fromDb = this.config?.get(key);
    if (fromDb) return fromDb;
    const fromEnv = process.env[key];
    if (fromEnv) return fromEnv;
    return fallback;
  }

  private get key() {
    return this.cfg('TIKHUB_API_KEY', '').trim();
  }

  private get base() {
    return this.cfg('TIKHUB_BASE_URL', 'https://api.tikhub.io/api/v1').trim().replace(/\/$/, '');
  }

  /**
   * 通道故障状态。与 Apify 同一套判定：只有「再试也没用」的才记下来。
   * TikHub 的 401 是 key 无效、402/429 是额度与限流——前两个属于硬故障。
   */
  private fault: { reason: string; fatal: boolean } | null = null;
  private lastOkAt = '';

  get configured() {
    return !!this.key;
  }

  health(): ChannelHealth {
    if (!this.key) return { available: false, reason: '未配置 TIKHUB_API_KEY', fatal: true };
    if (this.fault) {
      return { available: false, reason: this.fault.reason, fatal: this.fault.fatal, last_ok_at: this.lastOkAt };
    }
    return { available: true, last_ok_at: this.lastOkAt };
  }

  private classifyFailure(status: number, data: any): { reason: string; fatal: boolean } | null {
    const detail = data?.detail ?? data?.message ?? '';
    const msg = typeof detail === 'string' ? detail : String(detail?.message ?? JSON.stringify(detail).slice(0, 160));
    if (status === 401) return { reason: `TikHub 鉴权失败（HTTP 401）：${msg || 'API key 无效或已撤销'}`, fatal: true };
    if (status === 402) return { reason: `TikHub 额度不足（HTTP 402）：${msg || '需充值'}`, fatal: true };
    if (status === 403) return { reason: `TikHub 拒绝访问（HTTP 403）：${msg}`, fatal: true };
    if (status === 429) return { reason: `TikHub 限流（HTTP 429），稍后重试`, fatal: false };
    return null;
  }

  /**
   * 统一调用：鉴权走 Bearer。
   * 多数端点是 GET + query，但搜索类（fetch_video_search_v5 等）是 POST + JSON body，
   * 由 body 参数是否为 undefined 决定。
   */
  private async call<T = any>(path: string, query: Record<string, any> = {}, body?: any): Promise<T> {
    if (!this.key) throw new Error('TIKHUB_API_KEY 未配置');
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null || v === '') continue;
      qs.set(k, String(v));
    }
    const url = `${this.base}${path}${qs.toString() ? `?${qs}` : ''}`;
    const headers: Record<string, string> = {
      authorization: `Bearer ${this.key}`,
      accept: 'application/json',
      'user-agent': 'metadream-media/1.0',
    };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await request(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      timeoutMs: 45_000,
    });
    const text = await res.text();
    let data: any;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      throw new Error(`TikHub 非 JSON 响应 (${res.status}): ${text.slice(0, 160)}`);
    }
    const fault = this.classifyFailure(res.status, data);
    if (fault) {
      if (fault.fatal) this.fault = fault;
      else this.logger.warn(fault.reason);
    }
    if (!res.ok) throw new Error(`TikHub ${path} 返回 ${res.status}: ${JSON.stringify(data).slice(0, 200)}`);
    // 成功一次就清掉旧故障，避免 key 恢复后一直以为不可用
    if (this.fault) {
      this.logger.log(`TikHub 通道恢复：${this.fault.reason} 已解除`);
      this.fault = null;
    }
    this.lastOkAt = new Date().toISOString();
    return data as T;
  }

  /**
   * 从 TikHub 响应里掏出 aweme 数组。
   * 各端点外层包法不统一：有的 data 直接是数组，有的是 {aweme_list:[]}，
   * 用户作品接口还有 {data:{aweme_list}}。这里按已知形状逐个试，拿不到就返回空。
   */
  private pickAwemes(data: any): any[] {
    const cands = [
      data?.data?.aweme_list,
      data?.data,
      data?.aweme_list,
      data?.data?.data?.aweme_list,
      data?.data?.data,
      data?.word_list,
      data?.data?.word_list,
    ];
    for (const c of cands) if (Array.isArray(c)) return c;
    return [];
  }

  private toItem(raw: any, source: VideoSource, extra: Partial<VideoItem> = {}): VideoItem | null {
    const id = String(raw?.aweme_id ?? raw?.awemeId ?? '').trim();
    if (!id) return null;
    const num = (v: any) => Number(String(v ?? '0').replace(/,/g, '')) || 0;
    const author = raw.author ?? {};
    const stats = raw.statistics ?? raw.stats ?? {};
    const video = raw.video ?? {};

    // 封面：cover 优先，回落 dynamic_cover / origin_cover；都是 {url_list:[]}
    const urlOf = (o: any) => String(o?.url_list?.[0] ?? o?.url ?? '');
    const cover = urlOf(video.cover) || urlOf(video.dynamic_cover) || urlOf(video.origin_cover);
    // 无水印播放地址：play_addr 在 APP 接口里通常已是无水印
    const play = urlOf(video.play_addr) || urlOf(video.download_addr);

    const hashtags = (Array.isArray(raw.text_extra) ? raw.text_extra : [])
      .map((t: any) => String(t?.hashtag_name ?? '').trim())
      .filter(Boolean);
    if (!hashtags.length && Array.isArray(raw.cha_list)) {
      hashtags.push(...raw.cha_list.map((c: any) => String(c?.cha_name ?? '')).filter(Boolean));
    }

    return {
      aweme_id: id,
      source,
      account_id: extra.account_id ?? (author.uid ? String(author.uid) : null),
      account_name: extra.account_name ?? (author.nickname ? String(author.nickname) : null),
      keyword: extra.keyword ?? (raw.keyword ? String(raw.keyword) : null),
      category: extra.category ?? null,
      url: String(raw.share_url ?? raw.url ?? `https://www.douyin.com/video/${id}`),
      cover_url: cover,
      video_url: play,
      title: String(raw.desc ?? raw.title ?? ''),
      author: {
        nickname: String(author.nickname ?? ''),
        unique_id: String(author.unique_id ?? ''),
        sec_uid: String(author.sec_uid ?? ''),
        follower_count: num(author.follower_count),
        avatar_url: urlOf(author.avatar_medium ?? author.avatar_thumb),
      },
      stats: {
        plays: num(stats.play_count),
        likes: num(stats.digg_count),
        comments: num(stats.comment_count),
        shares: num(stats.share_count),
        collects: num(stats.collect_count),
      },
      duration: video.duration ? num(video.duration) / 1000 : null,
      hashtags,
      status: 'new',
      fetched_at: new Date().toISOString(),
    };
  }

  private dedupe(items: (VideoItem | null)[], max?: number): VideoItem[] {
    const seen = new Set<string>();
    const out = items.filter((v): v is VideoItem => {
      if (!v || seen.has(v.aweme_id)) return false;
      seen.add(v.aweme_id);
      return true;
    });
    return max ? out.slice(0, max) : out;
  }

  /**
   * 今日热榜。
   * 抖音没有「全站热门视频」这种现成列表，热榜端点是热搜词榜（word_list），
   * 拿到词之后按词搜视频，才是「今日热门作品」。
   */
  async fetchHotBoard(max: number): Promise<VideoItem[]> {
    const words = await this.hotWords(10);
    if (!words.length) throw new Error('TikHub 热榜接口没有返回热搜词');
    return this.fetchByKeywords(words.slice(0, 4), max);
  }

  /** 热搜词：给热榜和关键词发现共用 */
  async hotWords(limit = 20): Promise<string[]> {
    const data = await this.call('/douyin/app/v3/fetch_hot_search_list', { board_type: 0 });
    const list = this.pickAwemes(data);
    return list
      .map((w: any) => String(w?.word ?? w?.sentence ?? w?.word_cover?.text ?? '').trim())
      .filter(Boolean)
      .slice(0, limit);
  }

  async fetchByKeywords(kws: string[], max: number): Promise<VideoItem[]> {
    const batches = await Promise.all(
      kws.map(async (kw) => {
        // 视频搜索是 POST + JSON body（app/v3 下没有这个端点）
        const data = await this.call('/douyin/search/fetch_video_search_v5', {}, {
          keyword: kw,
          offset: 0,
          page: 1,
          search_id: '',
          backtrace: '',
        });
        return this.pickAwemes(data).map((r) => this.toItem(r, 'keyword', { keyword: kw }));
      }),
    );
    return this.dedupe(batches.flat(), max);
  }

  /** 账号主页作品：sec_user_id 是必填，调用方传的必须是 sec_uid 而不是本地账号 id */
  async fetchByAccounts(ids: string[], max: number): Promise<VideoItem[]> {
    if (!ids.length) return [];
    const per = Math.max(2, Math.ceil(max / ids.length));
    const batches = await Promise.all(
      ids.map(async (secUid) => {
        const data = await this.call('/douyin/app/v3/fetch_user_post_videos', {
          sec_user_id: secUid,
          max_cursor: 0,
          count: Math.min(20, per),
          sort_type: 0,
        });
        return this.pickAwemes(data).map((r) => this.toItem(r, 'account', { account_id: secUid }));
      }),
    );
    return this.dedupe(batches.flat(), max);
  }

  /** 粘贴链接解析：优先用分享链接端点，它自己会处理 v.douyin.com 短链 */
  async fetchByUrl(url: string): Promise<VideoItem> {
    const input = String(url).trim();
    const awemeId = input.match(/(?:video\/|modal_id=)(\d{10,})/)?.[1] ?? input.match(/^(\d{10,})$/)?.[1] ?? '';
    let data: any;
    if (awemeId) {
      data = await this.call('/douyin/app/v3/fetch_one_video', { aweme_id: awemeId });
    } else {
      data = await this.call('/douyin/web/fetch_one_video_by_share_url', { share_url: input });
    }
    const raw = this.pickAwemes(data)[0] ?? data?.data?.aweme_detail ?? data?.data;
    const item = this.toItem(raw, 'url', { url: input });
    if (!item) throw new Error('该链接未抓到视频数据');
    return item;
  }

  /** 评论：对标账号的报告里要用 */
  async fetchComments(awemeId: string, limit = 30): Promise<any[]> {
    const data = await this.call('/douyin/app/v3/fetch_video_comments', {
      aweme_id: awemeId,
      cursor: 0,
      count: Math.min(50, limit),
    });
    return this.pickAwemes(data);
  }

  /** 用户资料：主页采集用，TikHub 比裸接口更稳（它自己带签名） */
  async fetchUserProfile(secUid: string): Promise<any> {
    // 正确端点是 handler_user_profile（fetch_user_profile 不存在）
    const data = await this.call('/douyin/web/handler_user_profile', { sec_user_id: secUid });
    return data?.data?.user ?? data?.data ?? null;
  }
}
