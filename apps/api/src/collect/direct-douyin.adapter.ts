import { Injectable } from '@nestjs/common';
import { ChannelHealth, CollectChannel, Platform } from './channel.contract';
import { resolveMedia, resolveProfile } from '../resources/resolvers';
import { request } from '../common/net';

const UA_MOBILE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 '
  + '(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

/** 热榜词：抖音官方榜单的原始结构，字段名照抄，不做臆造 */
export interface HotWord {
  word: string;
  hot_value: number;
  position: number;
  /** 该话题下的视频数，选题时用来判断赛道热度 */
  video_count: number;
  discuss_video_count: number;
  sentence_id: string;
  word_cover: string;
  label: number;
}

/**
 * 直连通道：不走任何第三方供应商，直接打平台官方接口。
 *
 * 为什么要它排第一（抖音 + url/profile/download 场景）：
 * 免费、实时、无水印。实测（2026-12）分享页 _ROUTER_DATA 能拿到 play_addr.uri，
 * 拼 aweme/v1/play 就是原片；user/info 免签名。供应商通道只做兜底。
 *
 * 局限：只有抖音。其他平台 supports 为空，CollectHub 会自动跳过，
 * 不会走到这里来抛「不支持」。
 */
@Injectable()
export class DirectDouyinAdapter implements CollectChannel {
  readonly name = 'direct_douyin';
  readonly costPerCall = 0;
  // 注意：这里**不声明** hot。
  // 直连的榜单接口给的是词（word / hot_value / video_count），不是作品：
  // 没有 aweme_id、没有作者、没有播放地址。把它包成 VideoItem 塞进选题流，
  // 库存里就会出现一批「作者为空、视频地址为空、id 是 hot_123」的行，
  // 而且它们永远命中不了去重之外的任何后续环节（总结、拆解、封面都得要真作品）。
  // 热榜场景交给 genesis_gateway 的组合热榜：它内部出词→逐词搜→去重，返回真作品。
  // hotWords() 仍保留为公开方法，谁要「词」可以直接调，不必经过场景路由。
  readonly supports = [
    { platform: 'douyin' as Platform, scenes: ['url', 'profile', 'download'] as any[] },
  ];

  private fault: { reason: string; fatal: boolean } | null = null;
  private lastOkAt = '';

  health(): ChannelHealth {
    if (this.fault?.fatal) return { available: false, ...this.fault, last_ok_at: this.lastOkAt };
    return { available: true, last_ok_at: this.lastOkAt };
  }

  /** 连续失败后标记不可用：抖音改版时不要让每次都白打一遍 */
  private fail(e: unknown) {
    const msg = (e as Error).message;
    // 只把「结构变了」当通道级故障；单条链接失效是业务问题，不该拖垮整条通道
    // 只把「结构变了」当通道级故障。热榜缺 word_list 也算结构变了——
    // 它和分享页是同一批反爬逻辑，一起挂的概率很高。
    const fatal = /_ROUTER_DATA|play_addr|没有识别出|接口没有返回/.test(msg);
    if (fatal) this.fault = { reason: `直连解析失败：${msg}`, fatal: true };
    return e as Error;
  }

  private ok() {
    this.fault = null;
    this.lastOkAt = new Date().toISOString();
  }

  /**
   * 抖音热榜 TOP N。
   *
   * 实测（2026-12）：`aweme/v1/web/hot/search/list/` 免签名，返回 50 条，
   * 含 hot_value / position / video_count / word_cover。这是目前唯一
   * **完全免费且稳定**的榜单接口——同目录下搜「热榜」的三个端点全通。
   *
   * 返回的是「词」不是「作品」，因为热榜本来就是话题榜。要作品就用
   * `hotVideos()` 拿词再去解析，或者上层自己决定怎么用。
   */
  async hotWords(limit = 50): Promise<HotWord[]> {
    const res = await request('https://www.douyin.com/aweme/v1/web/hot/search/list/', {
      headers: {
        'user-agent': UA_MOBILE,
        referer: 'https://www.douyin.com/',
        'accept-language': 'zh-CN,zh;q=0.9',
      },
      timeoutMs: 20_000,
    });
    const data = await res.json().catch(() => null);
    const list = data?.data?.word_list;
    if (!Array.isArray(list)) {
      throw new Error(`热榜接口没有返回 word_list（HTTP ${res.status}）`);
    }
    this.ok();
    return list.slice(0, limit).map((w: any) => ({
      word: String(w.word ?? ''),
      hot_value: Number(w.hot_value ?? 0) || 0,
      position: Number(w.position ?? 0) || 0,
      video_count: Number(w.video_count ?? 0) || 0,
      discuss_video_count: Number(w.discuss_video_count ?? 0) || 0,
      sentence_id: String(w.sentence_id ?? ''),
      word_cover: String(w.word_cover?.url_list?.[0] ?? ''),
      label: Number(w.label ?? 0) || 0,
    }));
  }

  readonly run = {
    /**
     * 热榜场景：上层要的是作品，热榜给的是词。
     * 这里把词包成「作品形状」，keywords 挂上话题名，
     * 让选题雷达能直接复用现有的卡片渲染，不用为榜单单独做一套 UI。
     */
    hot: async (_p: Platform, max: number) => {
      try {
        const words = await this.hotWords(max);
        return words.map((w) => ({
          aweme_id: `hot_${w.sentence_id || w.position}`,
          source: 'hot_board' as const,
          keyword: w.word,
          title: w.word,
          url: `https://www.douyin.com/search/${encodeURIComponent(w.word)}`,
          cover_url: w.word_cover,
          video_url: '',
          author: { nickname: '', unique_id: '', sec_uid: '', follower_count: 0, avatar_url: '' },
          stats: {
            plays: 0,
            // 热榜没有点赞概念，热度值放 likes 位：选题页按「热度」排序走的就是这一列
            likes: w.hot_value,
            comments: 0,
            // 话题下视频数放 shares 位，对应选题页的「讨论」列
            shares: w.video_count || w.discuss_video_count,
            collects: 0,
          },
          duration: null,
          hashtags: [w.word],
          // 热度与视频数保留原值，选题要按这个排序
          hot_value: w.hot_value,
          video_count: w.video_count,
          position: w.position,
          fetched_at: new Date().toISOString(),
        }));
      } catch (e) {
        throw this.fail(e);
      }
    },

    url: async (url: string) => {
      try {
        const media = await resolveMedia(url);
        this.ok();
        return [this.toItem(media)];
      } catch (e) {
        throw this.fail(e);
      }
    },
    download: async (url: string) => {
      try {
        const media = await resolveMedia(url);
        this.ok();
        return media;
      } catch (e) {
        throw this.fail(e);
      }
    },
    profile: async (_p: Platform, id: string) => {
      try {
        const info = await resolveProfile(id);
        this.ok();
        return info;
      } catch (e) {
        throw this.fail(e);
      }
    },
  };

  /** ResolvedMedia → VideoItem 形状，让上层只处理一种结构 */
  private toItem(m: any) {
    return {
      aweme_id: m.aweme_id,
      source: 'url' as const,
      url: m.url,
      cover_url: m.cover_url,
      video_url: m.video_url,
      title: m.title,
      author: {
        nickname: m.author,
        unique_id: m.author_id,
        sec_uid: m.author_id,
        follower_count: 0,
        avatar_url: '',
      },
      stats: {
        plays: 0,
        likes: m.likes,
        comments: m.comments,
        shares: m.shares,
        collects: m.collects,
      },
      duration: m.duration,
      hashtags: m.hashtags ?? [],
      fetched_at: new Date().toISOString(),
    };
  }
}
