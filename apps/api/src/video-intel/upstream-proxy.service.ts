import { Injectable, Logger, Optional } from '@nestjs/common';
import { requestJson } from '../common/net';
import { ConfigService } from '../system/config.service';

/** 平台没回传的指标一律 null，绝不折成 0 —— 0 会被下游当成「真实的 0」 */
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/**
 * 直接代理 ai.shunchi.vip 的视频情报接口。
 * 登录方式：站点把 token 存在 localStorage.mw_token，前端 axios 统一发
 * Authorization: Bearer <mw_token>；接口前缀 /api/v1。
 *
 * 环境变量：
 *   VIDEO_INTEL_UPSTREAM_URL  默认 https://ai.shunchi.vip/api/v1
 *   VIDEO_INTEL_UPSTREAM_TOKEN mw_token（从已登录的 ego lite localStorage 复制）
 */
@Injectable()
export class UpstreamProxyService {
  private readonly logger = new Logger(UpstreamProxyService.name);
  constructor(@Optional() private readonly config?: ConfigService) {}

  /**
   * 按需读取，不再在构造时固化。
   * 原来 `private token = process.env...` 意味着改了页面配置必须重启进程才生效，
   * 现在 get() 每次走配置层（DB > env > 默认），保存即时生效。
   */
  private get base() {
    return (this.config?.get('VIDEO_INTEL_UPSTREAM_URL') ?? process.env.VIDEO_INTEL_UPSTREAM_URL ?? 'https://ai.shunchi.vip/api/v1').replace(/\/$/, '');
  }

  private get token() {
    return this.config?.get('VIDEO_INTEL_UPSTREAM_TOKEN') ?? process.env.VIDEO_INTEL_UPSTREAM_TOKEN ?? '';
  }

  get configured() {
    return !!this.token;
  }

  private headers() {
    return {
      'content-type': 'application/json',
      authorization: `Bearer ${this.token}`,
      accept: 'application/json',
      'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
    };
  }

  async get(path: string) {
    const { data } = await requestJson(`${this.base}${path}`, { headers: this.headers() });
    return data;
  }

  async post(path: string, payload: any) {
    const { data } = await requestJson(`${this.base}${path}`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(payload),
    });
    return data;
  }

  /** 发起抓取并轮询 job，结果与上游一致（含 added/total/error） */
  async collect(path: string, payload: any) {
    const started = await this.post(`/video-intel/fetch/${path}`, payload);
    const jobId = started.job_id;
    if (!jobId) throw new Error('上游未返回 job_id');
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const st: any = await this.get(`/video-intel/fetch/status/${jobId}`);
      if (st.status === 'done') return st.result;
      if (st.status === 'error') throw new Error(st.error || '上游抓取失败');
    }
    throw new Error('上游抓取超时');
  }

  /** 上游把封面包成 /video-intel/cover/:id，浏览器拿不到签名过期的直链 */
  coverUrl(id: string) {
    return `${this.base}/video-intel/cover/${encodeURIComponent(id)}`;
  }

  /** 上游视频详情（包含 comments 字段；当前实测始终为空数组） */
  async videoDetail(upstreamId: string): Promise<any> {
    return this.get(`/video-intel/videos/${encodeURIComponent(upstreamId)}`);
  }

  /**
   * 上游视频流代理：每次请求都会按 aweme 实时重签 CDN 直链并透传 Range。
   * 这就是签名 dy_q/x-expires 过期的根治办法——前端永不持有固化签名直链，
   * 只指向这个端点；上游 302/透传时拿到的是当次刷新的签名。
   * 实测 GET /video-intel/stream/1 → 206 video/mp4（无需 token，支持 Range）。
   */
  streamUrl(upstreamId: string) {
    return `${this.base}/video-intel/stream/${encodeURIComponent(upstreamId)}`;
  }

  /** 从上游 feed 提取抖音真实视频，转成选题雷达卡片 */
  async toSourceItems(): Promise<any[]> {
    const feed: any = await this.get('/video-intel/feed');
    const groups = feed.keyword_groups ?? {};
    const items = [
      ...(feed.hot_board ?? []),
      ...Object.values(groups).flat(),
      ...(feed.accounts_videos ?? []),
      ...(feed.url_videos ?? []),
    ];
    const seen = new Set<string>();
    return items.filter((v: any) => {
      const key = v.aweme_id || v.id;
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).map((v: any) => ({
      title: String(v.desc ?? v.title ?? '').trim(),
      author: v.author?.nickname ?? v.account_name ?? '抖音用户',
      url: v.url || (v.aweme_id ? `https://www.douyin.com/video/${v.aweme_id}` : ''),
      cover_url: v.id ? this.coverUrl(v.id) : (v.cover_url ?? ''),
      // 保留真实视频直链与完整统计：封面走本地代理，播放地址用上游返回的 mp4（带 dy_q 时效）
      video_url: String(v.video_url ?? ''),
      author_unique_id: String(v.author?.unique_id ?? ''),
      author_sec_uid: String(v.author?.sec_uid ?? ''),
      author_avatar_url: String(v.author?.avatar_url ?? ''),
      // 指标缺失写 null，不写 0：0 会被当成「平台回传了 0」，
      // 选题卡的「部分指标待补」和低粉爆款判定就都成了假结论
      likes: num(v.stats?.likes),
      comments: num(v.stats?.comments),
      plays: num(v.stats?.plays),
      shares: num(v.stats?.shares),
      collects: num(v.stats?.collects),
      fans: num(v.author?.follower_count),
      duration: v.duration == null ? null : Number(v.duration),
      hashtags: Array.isArray(v.hashtags) ? v.hashtags.map((h: any) => String(h)) : [],
      platform: 'douyin',
      source: v.source ?? 'hot_board',
      aweme_id: v.aweme_id ?? '',
      upstream_id: v.id ?? '',
      fetched_at: v.fetched_at ?? new Date().toISOString(),
    }));
  }
}
