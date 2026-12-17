import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { StorageService, DEMO_WORKSPACE_ID } from '../storage/storage.service';
import { JobsService } from '../tasks/jobs.service';
import { AiService } from '../common/ai.service';
import { UpstreamProxyService } from './upstream-proxy.service';
import { ApifyDouyinAdapter } from './apify-douyin.adapter';
import { TikHubAdapter } from './tikhub.adapter';
import { CollectHub } from '../collect/collect-hub.service';
import { Scene, Platform, ChannelCapability } from '../collect/channel.contract';
import { fromLegacy } from '../collect/bridge';
import { DirectDouyinAdapter } from '../collect/direct-douyin.adapter';
import { GatewayProxyService } from '../collect/gateway-proxy.service';
import { toVideoItems } from '../collect/gateway-item';
import {
  ChannelHealth,
  ChannelSpec,
  SeedFixtureAdapter,
  UpstreamApiAdapter,
  VideoItem,
  VideoSource,
} from './video-intel.adapter';

const uid = () => randomUUID().replace(/-/g, '');
const now = () => new Date().toISOString();

/**
 * 自建网关的能力面。
 *
 * 每个场景单独列平台，不用 '*' 一把铺开——能力面是给 CollectHub 做通道
 * 筛选用的，声明了却跑不通，代价是「本来该降级到 tikhub 的请求先打一次
 * gateway 再失败」，白等一轮超时，错误信息还挂在错的通道上。
 *
 * 数据来源：gateway 侧 apps/api/src/collect/channels.ts 的 REDFOX_ENDPOINTS
 * 与 DirectDouyinChannel.supports。两边任何一边加场景都要回来同步这里。
 *
 *   hot      抖音/小红书/微博/知乎 有热榜。
 *   search   抖音/小红书/B站/快手/公众号/视频号/YouTube 有搜索；
 *            微博和知乎在 gateway 侧只接了热榜，没有搜索。
 *   url      抖音（免签名直连）+ 小红书 + YouTube 有详情接口。
 *   profile  抖音 + 小红书。
 *   accounts 只有小红书有 works 接口。
 *   comments 只有 YouTube 有评论接口。
 */
const GATEWAY_SUPPORTS: ChannelCapability[] = [
  {
    platform: 'douyin',
    scenes: ['hot', 'search', 'url', 'profile'] as Scene[],
  },
  {
    platform: 'xiaohongshu',
    scenes: ['hot', 'search', 'url', 'profile', 'accounts'] as Scene[],
  },
  { platform: 'youtube', scenes: ['search', 'url', 'comments'] as Scene[] },
  { platform: 'bilibili', scenes: ['search'] as Scene[] },
  { platform: 'kuaishou', scenes: ['search'] as Scene[] },
  // 用 metadream 自己的平台名，不是 gateway 的（映射在 toGatewayPlatform 里做）
  { platform: 'wechat_mp', scenes: ['search'] as Scene[] },
  { platform: 'wechat_channels', scenes: ['search'] as Scene[] },
  { platform: 'weibo', scenes: ['hot'] as Scene[] },
  { platform: 'zhihu', scenes: ['hot'] as Scene[] },
  // X 在 gateway 侧没有实现任何场景，注释里之前把它算进来了，这里不列。
];

@Injectable()
export class VideoIntelService implements OnModuleInit {
  private readonly logger = new Logger(VideoIntelService.name);
  private apifyReady = false;
  private upstreamReady = false;
  private gatewayReady = false;

  constructor(
    private readonly db: StorageService,
    private readonly jobs: JobsService,
    private readonly ai: AiService,
    private readonly seed: SeedFixtureAdapter,
    private readonly upstream: UpstreamApiAdapter,
    private readonly proxy: UpstreamProxyService,
    private readonly apify: ApifyDouyinAdapter,
    private readonly tikhub: TikHubAdapter,
    private readonly hub: CollectHub,
    private readonly direct: DirectDouyinAdapter,
    private readonly gateway: GatewayProxyService,
  ) {
    this.apifyReady = this.apify.configured;
    this.upstreamReady = this.proxy.configured;
    this.gatewayReady = this.gateway.configured;
    // 通道优先级只在 channels() 里排一次；这里只把启动时的配置情况打进日志
    this.logger.log(
      `采集通道: TikHub ${this.tikhub.configured ? 'on' : 'off'} · `
      + `Apify ${this.apifyReady ? 'on' : 'off'} · 上游代理 ${this.upstreamReady ? 'on' : 'off'} · `
      + `自建网关 ${this.gatewayReady ? 'on' : 'off'} · 种子常备`,
    );
  }

  async onModuleInit() {
    // StorageService.onModuleInit 先于本模块执行，此时 db 已就绪
    // 每个工作台各自一份情报库：新建的台子下次启动也会补上种子
    const all = (this.db.all('SELECT id FROM workspaces') as any[]).map((w) => w.id);
    for (const ws of all) {
      try {
        this.ensureSeedMeta(ws);
      } catch (e) {
        this.logger.warn(`种子初始化失败(${ws}): ${(e as Error).message}`);
      }
    }
    // 启动采集默认关闭：dev 模式下 tsc --watch 每次编译成功就重启，
    // 而这条路径每跑一次约 16 条 × $0.00499 ≈ $0.08，重启 60 次就能烧光 $5 月额度。
    // 需要预热库存时显式设 VIDEO_INTEL_AUTO_FETCH=on。
    const autoFetch = /^(on|1|true|yes)$/i.test(process.env.VIDEO_INTEL_AUTO_FETCH ?? '');
    // 启动预热同样走统一通道：配了哪条真实通道就用哪条，没配就只同步上游库存
    const startup = this.pickChannel();
    const paid = startup.name !== 'seed_fixture';
    if (paid && !autoFetch) {
      this.logger.log(`启动采集已跳过（VIDEO_INTEL_AUTO_FETCH 未开启，避免每次重启消耗 ${startup.name} 额度）`);
    } else if (paid && startup.health.available) {
      try {
        const items = await startup.run.hot(16);
        if (items.length) {
          const r = this.saveItems(DEMO_WORKSPACE_ID, items, startup.name);
          this.logger.log(`${startup.name} 真实采集初始化完成: ${r.added} 条新增 / ${r.total} 条总计`);
        }
      } catch (e) {
        this.logger.warn(`${startup.name} 初始化采集失败: ${(e as Error).message}`);
      }
    } else if (paid) {
      this.logger.warn(`${startup.name} 通道不可用，跳过启动采集：${startup.health.reason}`);
    }
    // 首选通道不可用时，上游反而应该接管——原来这里的 !apifyReady 会把这种情况挡掉
    if (this.upstreamReady && startup.name !== 'upstream_proxy') {
      try {
        const items = await this.proxy.toSourceItems();
        if (items.length) {
          this.saveUpstreamItems(items);
          this.logger.log(`已从 ai.shunchi.vip 同步真实视频情报 ${items.length} 条`);
        }
      } catch (e) {
        this.logger.warn(`同步上游视频情报失败: ${(e as Error).message}`);
      }
    }
  }

  /** 给某个工作台铺种子：关键词、对标账号、首批热门视频 */
  ensureSeedMeta(ws: string) {
    if (!this.db.get('SELECT id FROM video_intel_keywords WHERE workspace_id=? LIMIT 1', ws)) {
      for (const k of this.seed.keywords()) {
        this.db.run(
          'INSERT INTO video_intel_keywords (id,workspace_id,keyword,category,enabled,created_at) VALUES (?,?,?,?,?,?)',
          uid(), ws, k.keyword, k.category ?? null, k.enabled ? 1 : 0, now(),
        );
      }
    }
    if (!this.db.get('SELECT id FROM video_intel_accounts WHERE workspace_id=? LIMIT 1', ws)) {
      for (const a of this.seed.accounts()) {
        this.db.run(
          'INSERT INTO video_intel_accounts (id,workspace_id,name,url,external_uid,followers,note,last_fetched_at,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
          uid(), ws, a.name, a.url ?? null, a.external_uid ?? null, a.followers ?? 0,
          a.note ?? null, a.last_fetched_at ?? null, now(),
        );
      }
    }
    // 首次启动时把种子视频落库，保证 feed 立即可见
    if (!this.db.get('SELECT id FROM video_intel WHERE workspace_id=? LIMIT 1', ws)) {
      this.ingestSync(ws, async () => [
        ...(await this.seed.fetchHotBoard(10)),
        ...(await this.seed.fetchByKeywords(this.seed.keywords().map((k: any) => k.keyword), 10)),
        ...(await this.seed.fetchByAccounts([], 10)),
      ], 'seed');
    }
  }

  private ingestSync(ws: string, fetcher: () => Promise<VideoItem[]> | Promise<VideoItem>, source: string) {
    // 同步入口：在构造函数中 fire-and-forget，异步落库
    Promise.resolve(fetcher()).then((res) => {
      const items = Array.isArray(res) ? res : [res];
      try {
        this.saveItems(ws, items, source);
      } catch (e) {
        this.logger.warn(`种子落库失败: ${(e as Error).message}`);
      }
    });
  }

  private saveUpstreamItems(items: any[], ws: string = DEMO_WORKSPACE_ID) {
    let added = 0;
    for (const v of items) {
      const aweme = String(v.aweme_id ?? '');
      if (!aweme) continue;
      const cover = String(v.cover_url ?? '');
      const url = String(v.url ?? (aweme ? `https://www.douyin.com/video/${aweme}` : ''));
      const videoUrl = String(v.video_url ?? '');
      const duration = v.duration ?? null;
      const hashtags = JSON.stringify(Array.isArray(v.hashtags) ? v.hashtags : []);
      // 上游数据覆盖同 aweme_id 的 seed 快照；真实封面代理走 /video-intel/cover/:id
      const exists = this.db.get('SELECT id,cover_url,source FROM video_intel WHERE workspace_id=? AND aweme_id=?', ws, aweme);
      if (exists) {
        if (exists.cover_url !== cover || exists.source !== v.source) {
          this.db.run(`UPDATE video_intel SET cover_url=?,source=?,title=?,author_nickname=?,author_unique_id=?,author_sec_uid=?,
            author_avatar_url=?,video_url=CASE WHEN ?<>'' THEN ? ELSE video_url END,likes=?,comments=?,plays=?,shares=?,collects=?,
            duration=?,hashtags=?,author_followers=?,url=?,fetched_at=?,status=? WHERE id=?`,
            cover, v.source ?? exists.source, v.title ?? '', v.author ?? '', v.author_unique_id ?? '', v.author_sec_uid ?? '',
            v.author_avatar_url ?? '', videoUrl, videoUrl, Number(v.likes ?? 0), Number(v.comments ?? 0), Number(v.plays ?? 0),
            Number(v.shares ?? 0), Number(v.collects ?? 0), duration, hashtags,
            Number(v.fans ?? 0), url, v.fetched_at ?? now(), 'new', exists.id);
          added++;
        }
        continue;
      }
      this.db.run(
        `INSERT INTO video_intel (
          id,workspace_id,aweme_id,source,account_id,account_name,keyword,category,url,
          cover_url,video_url,title,author_nickname,author_unique_id,author_sec_uid,author_avatar_url,author_followers,
          plays,likes,comments,shares,collects,duration,hashtags,status,summary,breakdown,fetched_at,created_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        uid(), ws, aweme, v.source ?? 'hot_board', null, v.author ?? null, null, null, url,
        cover, videoUrl, v.title ?? '', v.author ?? '', v.author_unique_id ?? '', v.author_sec_uid ?? '',
        v.author_avatar_url ?? '', Number(v.fans ?? 0),
        Number(v.plays ?? 0), Number(v.likes ?? 0), Number(v.comments ?? 0), Number(v.shares ?? 0), Number(v.collects ?? 0),
        duration, hashtags, 'new', null, null,
        v.fetched_at ?? now(), now(),
      );
      added++;
    }
    return { added, total: this.db.get('SELECT COUNT(*) n FROM video_intel WHERE workspace_id=?', ws)?.n ?? 0 };
  }

  private saveItems(ws: string, items: VideoItem[], source: string) {
    let added = 0;
    for (const v of items) {
      const exists = this.db.get('SELECT * FROM video_intel WHERE workspace_id=? AND aweme_id=?', ws, v.aweme_id) as any;
      if (exists) {
        // 已入库不等于「无事可做」：热榜和搜索给的行 video_url 通常是空的
        // （RedFox 的搜索接口不返回直链），只有用户主动粘贴链接时才会拿到播放地址。
        // 原来这里直接 continue，于是「解析成功」了库里却还是打不开，
        // 用户看到 added:0 会以为失败。这里只补空字段，绝不覆盖已有值——
        // 已有直链是之前解析出来的，不该被这次的空值冲掉。
        if (v.video_url && !String(exists.video_url ?? '')) {
          this.db.run('UPDATE video_intel SET video_url=? WHERE id=?', v.video_url, exists.id);
        }
        if (v.cover_url && !String(exists.cover_url ?? '')) {
          this.db.run('UPDATE video_intel SET cover_url=? WHERE id=?', v.cover_url, exists.id);
        }
        if (v.title && !String(exists.title ?? '')) {
          this.db.run('UPDATE video_intel SET title=? WHERE id=?', v.title, exists.id);
        }
        continue;
      }
      this.db.run(
        `INSERT INTO video_intel (
          id,workspace_id,aweme_id,source,account_id,account_name,keyword,category,url,
          cover_url,video_url,title,author_nickname,author_unique_id,author_sec_uid,author_avatar_url,author_followers,
          plays,likes,comments,shares,collects,duration,hashtags,status,summary,breakdown,fetched_at,created_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        uid(), ws, v.aweme_id, v.source ?? source, v.account_id ?? null, v.account_name ?? null,
        v.keyword ?? null, v.category ?? null, v.url ?? null, v.cover_url ?? '', v.video_url ?? '',
        v.title ?? '', v.author?.nickname ?? '', v.author?.unique_id ?? '', v.author?.sec_uid ?? '',
        v.author?.avatar_url ?? '', v.author?.follower_count ?? 0,
        v.stats?.plays ?? 0, v.stats?.likes ?? 0, v.stats?.comments ?? 0, v.stats?.shares ?? 0, v.stats?.collects ?? 0,
        v.duration ?? null, JSON.stringify(v.hashtags ?? []), v.status ?? 'new', null, null,
        v.fetched_at ?? now(), now(),
      );
      added++;
    }
    return { added, total: this.db.get('SELECT COUNT(*) n FROM video_intel WHERE workspace_id=?', ws)?.n ?? 0 };
  }

  /** 老工作台里由视频情报转来的雷达选题：按封面地址 /video-intel/cover/<id> 找回对应情报行 */
  private sourceVideoRow(ws: string, source: any) {
    const m = String(source?.cover_url ?? '').match(/\/video-intel\/cover\/(\d+)/);
    if (!m) return null;
    return (this.db.get(
      `SELECT v.* FROM video_intel v WHERE v.workspace_id=? AND (
         v.id=? OR v.aweme_id=? OR v.url LIKE ? OR v.cover_url LIKE ?
       ) LIMIT 1`,
      ws, m[1], String(source?.aweme_id ?? ''), `%/${m[1]}`,
      `%/video-intel/cover/${m[1]}`,
    ) as any) ?? null;
  }

  private rowToItem(r: any) {
    return {
      id: r.id,
      aweme_id: r.aweme_id,
      source: r.source,
      account_id: r.account_id,
      account_name: r.account_name,
      keyword: r.keyword,
      category: r.category,
      url: r.url,
      cover_url: r.cover_url,
      video_url: r.video_url,
      title: r.title,
      desc: r.title,
      author: {
        nickname: r.author_nickname,
        unique_id: r.author_unique_id,
        sec_uid: r.author_sec_uid,
        avatar_url: r.author_avatar_url,
        follower_count: r.author_followers,
      },
      stats: {
        plays: r.plays, likes: r.likes, comments: r.comments, shares: r.shares, collects: r.collects,
      },
      duration: r.duration,
      hashtags: JSON.parse(r.hashtags || '[]'),
      status: r.status,
      summary: r.summary,
      breakdown: r.breakdown,
      fetched_at: r.fetched_at,
    };
  }

  feed(ws: string) {
    // 新工作台第一次打开情报页时按需铺种子，避免「新建后一片空白」
    try {
      if (!this.db.get('SELECT id FROM video_intel_keywords WHERE workspace_id=? LIMIT 1', ws)) {
        this.ensureSeedMeta(ws);
      }
    } catch (e) {
      this.logger.warn(`按需铺种子失败(${ws}): ${(e as Error).message}`);
    }
    const rows = this.db.all('SELECT * FROM video_intel WHERE workspace_id=? ORDER BY fetched_at DESC, created_at DESC', ws);
    const items = rows.map((r) => this.rowToItem(r));
    // 最新一条数据的抓取时间；空库时给 null，前端据此显示「暂无数据」而不是伪造时间
    const latestFetchedAt = (rows[0] as any)?.fetched_at ?? null;
    const status = this.channelStatus();
    const bySource = (s: string) => items.filter((v) => v.source === s);
    const keyword_groups: Record<string, any[]> = {};
    for (const v of items.filter((x) => x.source === 'keyword')) {
      (keyword_groups[v.keyword ?? '未分类'] ??= []).push(v);
    }
    return {
      hot_board: bySource('hot_board'),
      keyword_groups,
      accounts_videos: bySource('account'),
      url_videos: bySource('url'),
      keywords: this.db.all('SELECT * FROM video_intel_keywords WHERE workspace_id=? ORDER BY created_at', ws)
        .map((k: any) => ({ ...k, enabled: !!k.enabled })),
      accounts: this.db.all('SELECT * FROM video_intel_accounts WHERE workspace_id=? ORDER BY created_at', ws),
      // adapter 要说的是「现在实际走哪条通道」，不是「配了哪条」。
      // 原来只看 token 非空，额度耗尽时仍报 apify_douyin，前端把它当正常状态展示。
      adapter: status.name,
      // 抓取时间：取库里最新一条数据的 fetched_at。
      // 原来是 now()（请求时刻），每刷新一次就变成「刚刚」，把库存说成新数据。
      fetched_at: latestFetchedAt,
      // 请求时刻，保留原字段名向后兼容，但语义改清楚了
      updated_at: now(),
      channel: status,
    };
  }

  /**
   * 采集通道表：从高到低排一次，四个采集入口共用同一份判断。
   *
   * 原来「Apify 能用吗 → 上游能用吗 → 种子」这个三级判断在四个 fetch 方法里各写一遍，
   * 新增一个通道要改四处，漏一处就会悄悄走错通道。现在只在这里排一次序。
   *
   * 通道优先级（docs/VIDEO_INTEL_INTEGRATION.md §5）：
   *   tikhub      —— 情报发现层：热榜 / 关键词搜索 / 账号作品 / 链接解析，自己带签名
   *   apify       —— 自建采集层：actor 按 mode 抓，按条计费
   *   upstream    —— 过渡期：目标站上游 API（token 归对方，随时可能过期）
   *   seed        —— 兜底：离线快照，保证页面不为空
   *
   * 注意 upstream 只实现 fetch* 中的 collect 协议，返回统计对象而不是数组，
   * 由 pickChannel 把它包成统一的 VideoItem[]，startFetch 里不再有形状分支。
   */
  private channels(platform: Platform = 'douyin'): ChannelSpec[] {
    const list: ChannelSpec[] = [];
    if (this.tikhub.configured) {
      const h = this.tikhub.health();
      list.push({
        name: 'tikhub',
        health: h,
        run: {
          hot: (max) => this.tikhub.fetchHotBoard(max),
          keywords: (kws, max) => this.tikhub.fetchByKeywords(kws, max),
          accounts: (ids, max) => this.tikhub.fetchByAccounts(ids, max),
          url: async (url) => [await this.tikhub.fetchByUrl(url)],
        },
      });
    }
    if (this.apifyReady) {
      list.push({
        name: 'apify_douyin',
        health: this.apify.health(),
        run: {
          hot: (max) => this.apify.fetchHotBoard(max),
          keywords: (kws, max) => this.apify.fetchByKeywords(kws, max),
          accounts: (ids, max) => this.apify.fetchByAccounts(ids, max),
          // Apify 的 fetchByUrl 返回单条，统一成数组
          url: async (url) => [await this.apify.fetchByUrl(url)],
        },
      });
    }
    // 自建网关排在第三方上游之前：同一个平台有两条路时优先走自己的，
    // 因为 gateway 的计费、配额、审计都在自己手里，而上游 token 随时可能过期。
    // 用实时判断而不是构造期快照：ConfigService 依赖 db，而 db 的初始化时机
    // 晚于本服务构造，构造期读到的 key 可能是空的，通道就再也注册不上了。
    if (this.gateway.configured) {
      // health 必须是一个「会被调用当场改」的对象，不能写死 available: true。
      // CollectHub 的降级规则是：通道自报可用却抛错 = 调用方 bug，直接向上抛不降级。
      // 写死可用的话，gateway 一挂就会把整次采集打死，而不是回落到下一条通道。
      // bridge 的 health: () => ch.health 返回的是同一个引用，所以原地改字段即可生效。
      const health: ChannelHealth = { available: true };
      const markOk = () => {
        health.available = true;
        health.fatal = false;
        health.reason = undefined;
        health.last_ok_at = new Date().toISOString();
      };
      const markDown = (e: unknown) => {
        // 鉴权/连不上属于通道级故障：标记不可用，让 hub 降级到 tikhub/apify，
        // 而不是把这次任务判死。其它错误（解析 bug）原样抛出。
        health.available = false;
        health.fatal = true;
        health.reason = `自建网关调用失败：${(e as Error).message}`;
      };
      // 参数原样透传：这些 run 方法的签名各不相同（hot 只吃 max，url 只吃 link），
      // 包一层只为维护健康状态，不能顺手改它们的调用约定。
      const guard = <A extends any[], T>(fn: (...args: A) => Promise<T>) =>
        async (...args: A): Promise<T> => {
          try {
            const out = await fn(...args);
            markOk();
            return out;
          } catch (e) {
            markDown(e);
            throw e;
          }
        };
      list.push({
        name: 'genesis_gateway',
        health,
        run: {
          // 热榜走 gateway 的组合场景：它内部出词 → 逐词搜 → 去重，
          // 对外返回的仍是作品列表，与本通道其它方法的形状一致。
          hot: guard((max: number) =>
            this.gateway.hotContent(platform, max, 3).then((r) => toVideoItems(r.items, 'hot_board')),
          ),
          keywords: guard(async (kws: string[], max: number) => {
            const out: VideoItem[] = [];
            for (const kw of kws) {
              const r = await this.gateway.search(platform, kw, max);
              out.push(...toVideoItems(r.items, 'keyword', { keyword: kw }));
            }
            return out;
          }),
          // accounts 必须是「这个人发过什么」，不是「搜这个 id 能搜到什么」。
          // 之前这里拿账号 id 当关键词去 search，搜回来的是一批标题里碰巧
          // 含这个字符串的作品，相关性完全是错的；而且账号 id 是数字串，
          // 搜索命中率极低，表现为「跟踪账号一直是空的」。
          //
          // gateway 的 works 接口目前**只有小红书**有，所以先按 id 形态判平台：
          // 小红书的 userId 是 64 位十六进制（accountUserid），抖音的 sec_uid
          // 是 MS4wLjABAAAA 开头的 base64 串。判不出来就跳过并留下原因，
          // 而不是硬塞给小红书接口——那样只会拿回一个 3203「优质库暂未收录」，
          // 看起来像「这个账号没作品」，实际是平台压根不对。
          accounts: guard(async (ids: string[], max: number) => {
            const out: VideoItem[] = [];
            for (const id of ids) {
              if (!/^[0-9a-f]{24,64}$/i.test(id)) continue;
              const r = await this.gateway.works('xiaohongshu', id, max, 0);
              out.push(...toVideoItems(r.items, 'account', { account_id: id }));
            }
            return out;
          }),
          url: guard((link: string) =>
            this.gateway.url(link).then((r) => toVideoItems(r.items, 'url')),
          ),
        },
      });
    }
    if (this.upstreamReady) {
      list.push({
        name: 'upstream_proxy',
        health: { available: true },
        // 上游 collect 返回 {total,added,words} 统计，抓完要再从 feed 同步一次才有条目
        run: {
          hot: async (max) => {
            await this.proxy.collect('hot-board', { max_items: max });
            return this.fromUpstream();
          },
          keywords: async (kws, max) => {
            await this.proxy.collect('keywords', { keywords: kws, max_items: max });
            return this.fromUpstream();
          },
          accounts: async (ids, max) => {
            await this.proxy.collect('accounts', { account_ids: ids, max_items: max });
            return this.fromUpstream();
          },
          url: async (url) => {
            await this.proxy.collect('url', { url });
            return this.fromUpstream();
          },
        },
      });
    }
    list.push({
      name: 'seed_fixture',
      health: { available: true },
      run: {
        hot: (max) => this.seed.fetchHotBoard(max),
        keywords: (kws, max) => this.seed.fetchByKeywords(kws, max),
        accounts: (ids, max) => this.seed.fetchByAccounts(ids, max),
        url: (url) => this.seed.fetchByUrl(url).then((v) => [v]),
      },
    });
    return list;
  }

  /**
   * 取第一个「现在真的能用」的通道。
   * 不能只看 token 非空：额度耗尽后 token 还在，但每次请求都必然 403，
   * 所以判可用性一律走 health()。
   */
  private pickChannel(): ChannelSpec {
    const all = this.channels();
    return all.find((c) => c.health.available) ?? all[all.length - 1];
  }

  /**
   * 上游 collect 只回 {total,added,words} 统计：抓完从 feed 再同步一次才有条目。
   * 返回空数组表示「上游说抓完了但 feed 还没有」——如实空着，不伪造条目。
   */
  private async fromUpstream(): Promise<VideoItem[]> {
    return this.proxy.toSourceItems();
  }

  /** 对外暴露的通道状态，供 feed 与状态展示消费 */
  private channelStatus() {
    const all = this.channels();
    const active = this.pickChannel();
    const reasons = all
      .filter((c) => !c.health.available && c.health.reason)
      .map((c) => `${c.name}：${c.health.reason}`);
    return {
      name: active.name,
      available: active.health.available,
      reason: reasons.join('；') || undefined,
      fatal: active.health.fatal,
      fallback: active.name !== all[0]?.name,
      // 通道全貌：设置页要把每条通道的配置与状态都列出来
      channels: all.map((c) => ({
        name: c.name,
        available: c.health.available,
        reason: c.health.reason,
        fatal: c.health.fatal,
        last_ok_at: c.health.last_ok_at,
        active: c.name === active.name,
      })),
    };
  }

  /**
   * 统一采集入口：所有 fetch* 都从这里走。
   * run 只负责「怎么调某个通道」，通道选择、形状归一、故障降级都在这里做一次。
   */
  private startFetch(ws: string, source: string, label: string, scene: Scene, max: number, run: (ch: ChannelSpec) => Promise<VideoItem[]>, rawUrl = '', platform: Platform = 'douyin') {
    const job = this.jobs.enqueue({
      workspaceId: ws,
      type: 'collection' as any,
      label,
      credits: 0,
      payload: { video_intel_source: source },
      run: async () => {
        // 旧通道包成新契约，交给 CollectHub 统一排序/降级/预算。
        // 旧代码行为不变：能力面默认抖音四场景，成本按 0（apify 另标）。
        //
        // 唯一的例外是自建网关：它背后是 genesis-gateway，平台覆盖
        // 比其它第三方通道宽得多（抖音/小红书/B站/快手/微博/知乎/公众号/
        // 视频号/YouTube/X）。沿用默认的「只有抖音」会让这些平台
        // 永远走不进 gateway，只能落到 tikhub/apify 上。
        //
        // 但**不能无条件放开**：能力面声明了不代表上游真支持那个场景。
        // 比如 works 目前只有小红书有、comments 只有 YouTube 有。
        // 所以每个场景单独给它能覆盖的平台，而不是一把 '*' 铺开。
        const legacy = this.channels(platform);
        const bridged = legacy.map((ch) =>
          fromLegacy(ch, {
            costPerCall: ch.name.startsWith('apify') ? 0.04 : 0,
            ...(ch.name === 'genesis_gateway' ? { supports: GATEWAY_SUPPORTS } : {}),
          }),
        );
        // 直连是新契约，直接并入：它支持热榜（免签名）和解析/主页/下载，
        // 不并进来的话热榜永远轮不到它，只能走 apify 烧额度。
        bridged.push(this.direct as any);
        try {
          // 直连走自己的 run；旧通道按 name 回查，避免把 max 当平台参数传进去。
          //
          // 参数必须按场景给：url 场景的签名是 url(link)，热榜是 hot(_p, max)。
          // 早先统一传 ('douyin', max)，于是粘贴链接时真正被解析的是字符串
          // "douyin"，必然失败并被静默降级到下一条通道——错误信息还挂在别的
          // 通道上，排查时完全看不出是这个原因。
          const r = await this.hub.exec(bridged, platform, scene, async (c) => {
            if (c.name === this.direct.name) {
              const fn = (this.direct.run as any)[scene];
              if (typeof fn !== 'function') throw new Error(`直连不支持 ${scene}`);
              if (scene === 'url') return fn.call(this.direct.run, rawUrl);
              return fn.call(this.direct.run, platform, max);
            }
            const found = legacy.find((l) => l.name === c.name);
            // 找不到就如实报错。原来的 `?? legacy[0]` 会把「通道没注册」伪装成
            // 「用第一个通道」，错误信息指向 apify，把真正的原因盖住。
            if (!found) throw new Error(`通道 ${c.name} 未注册`);
            return run(found);
          });
          const arr = Array.isArray(r.items) ? r.items : [];
          const saved = this.saveItems(ws, arr, source);
          const extra: Record<string, any> = { channel: r.channel };
          if (r.fallback_from?.length) extra.fallback_from = r.fallback_from;
          if (r.skipped_paid?.length) extra.skipped_paid = r.skipped_paid;
          return { ...saved, ...extra };
        } catch (e) {
          // 全部通道都不可用：如实返回降级，不伪造条目——库存数据仍然可用。
          const reason = (e as Error).message;
          this.logger.warn(`采集降级：${reason}`);
          return { added: 0, total: 0, degraded: true, channel: this.pickChannel().name, reason };
        }
      },
    });
    return { job_id: job.id };
  }

  /**
   * 从 body 取平台。缺省仍是抖音——这是历史行为，不能改：
   * 现有调用方都不传 platform，改了默认值会让它们集体换平台。
   */
  private platformOf(body: any): Platform {
    const p = String(body?.platform ?? '').trim();
    return (p || 'douyin') as Platform;
  }

  fetchHotBoard(ws: string, body: any) {
    const max = Math.min(50, Number(body?.max_items ?? 10));
    const platform = this.platformOf(body);
    return this.startFetch(ws, 'hot_board', `视频情报 · 今日热门（${max}）`, 'hot', max, (ch) => ch.run.hot(max), '', platform);
  }

  fetchKeywords(ws: string, body: any) {
    const kws: string[] = Array.isArray(body?.keywords) ? body.keywords : [];
    const max = Math.min(50, Number(body?.max_items ?? 10));
    const platform = this.platformOf(body);
    return this.startFetch(ws, 'keyword', `视频情报 · 关键词（${kws.join('/')}）`, 'search', max, (ch) => ch.run.keywords(kws, max), '', platform);
  }

  fetchAccounts(ws: string, body: any) {
    const ids: string[] = Array.isArray(body?.account_ids) ? body.account_ids.map(String) : [];
    const max = Math.min(50, Number(body?.max_items ?? 10));
    // accounts 场景缺省平台只能是小红书：gateway 的 works 接口只支持它，
    // 而缺省抖音会让 CollectHub 在能力面过滤时把 gateway 整条通道排除掉，
    // 于是「跟踪账号」永远只能落到 tikhub/redfox 上。
    const platform = body?.platform ? this.platformOf(body) : 'xiaohongshu';
    return this.startFetch(ws, 'account', `视频情报 · 跟踪账号（${ids.length}）`, 'accounts', max, (ch) => ch.run.accounts(ids, max), '', platform);
  }

  fetchUrl(ws: string, body: any) {
    const url = String(body?.url ?? '').trim();
    if (!url) throw new Error('url 不能为空');
    return this.startFetch(ws, 'url', `视频情报 · 粘贴链接`, 'url', 1, (ch) => ch.run.url(url), url, this.platformOf(body));
  }

  jobDetail(ws: string, jid: string) {
    const j = this.db.get('SELECT * FROM jobs WHERE id=? AND workspace_id=?', jid, ws);
    if (!j) throw new NotFoundException('任务不存在');
    const status = j.status === 'success' ? 'done' : j.status === 'failed' ? 'error' : j.status;
    return {
      job_id: j.id,
      status,
      result: j.result ? JSON.parse(j.result) : null,
      error: j.error ?? null,
    };
  }

  addKeyword(ws: string, body: any) {
    const id = uid();
    this.db.run(
      'INSERT INTO video_intel_keywords (id,workspace_id,keyword,category,enabled,created_at) VALUES (?,?,?,?,?,?)',
      id, ws, String(body?.keyword ?? ''), body?.category ?? null, body?.enabled === false ? 0 : 1, now(),
    );
    return this.db.get('SELECT * FROM video_intel_keywords WHERE id=?', id);
  }

  updateKeyword(ws: string, kid: string, body: any) {
    const k = this.db.get('SELECT * FROM video_intel_keywords WHERE id=? AND workspace_id=?', kid, ws);
    if (!k) throw new NotFoundException('关键词不存在');
    if (body?.keyword !== undefined) this.db.run('UPDATE video_intel_keywords SET keyword=? WHERE id=?', body.keyword, kid);
    if (body?.category !== undefined) this.db.run('UPDATE video_intel_keywords SET category=? WHERE id=?', body.category, kid);
    if (body?.enabled !== undefined) this.db.run('UPDATE video_intel_keywords SET enabled=? WHERE id=?', body.enabled ? 1 : 0, kid);
    return this.db.get('SELECT * FROM video_intel_keywords WHERE id=?', kid);
  }

  deleteKeyword(ws: string, kid: string) {
    this.db.run('DELETE FROM video_intel_keywords WHERE id=? AND workspace_id=?', kid, ws);
    return { ok: true };
  }

  addAccount(ws: string, body: any) {
    const id = uid();
    this.db.run(
      'INSERT INTO video_intel_accounts (id,workspace_id,name,url,external_uid,followers,note,last_fetched_at,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      id, ws, String(body?.name ?? '未命名账号'), body?.url ?? null, body?.external_uid ?? null,
      Number(body?.followers ?? 0), body?.note ?? null, null, now(),
    );
    return this.db.get('SELECT * FROM video_intel_accounts WHERE id=?', id);
  }

  deleteAccount(ws: string, aid: string) {
    this.db.run('DELETE FROM video_intel_accounts WHERE id=? AND workspace_id=?', aid, ws);
    return { ok: true };
  }

  private video(ws: string, vid: string) {
    const r = this.db.get('SELECT * FROM video_intel WHERE id=? AND workspace_id=?', vid, ws);
    if (!r) throw new NotFoundException('视频不存在');
    return r;
  }

  async summary(ws: string, vid: string) {
    const v = this.video(ws, vid);
    if (v.summary) return { summary: v.summary };
    const prompt = `请为以下抖音视频生成一段中文摘要，突出内容主题、核心观点、受众价值。\n标题：${v.title}\n话题：${v.hashtags}\n作者：${v.author_nickname}`;
    let text = await this.ai.chat(prompt, '你是短视频内容分析助手，输出简洁中文摘要。', 'sources');
    if (!text) text = `【演示摘要】${v.title} —— 围绕 ${JSON.parse(v.hashtags || '[]').join('、') || '相关主题'} 展开，展示了一套可落地的方法与思路。`;
    this.db.run('UPDATE video_intel SET summary=?, status=? WHERE id=?', text, v.status === 'new' ? 'summarized' : v.status, vid);
    return { summary: text };
  }

  async breakdown(ws: string, vid: string) {
    const v = this.video(ws, vid);
    if (v.breakdown) return { breakdown: v.breakdown };
    const prompt = `请拆解以下抖音视频的选题结构：开场钩子、内容结构、爆款要素、可复用选题角度。\n标题：${v.title}\n话题：${v.hashtags}`;
    let text = await this.ai.chat(prompt, '你是短视频编导，输出结构化中文拆解。', 'sources');
    if (!text) text = `【演示拆解】\n开场钩子：${v.title.slice(0, 20)}…\n结构：痛点引入 → 方法拆解 → 行动号召\n爆款要素：强话题标签 + 具体收益点\n可复用角度：把「${v.title.slice(0, 12)}」改写为你的领域版本。`;
    this.db.run('UPDATE video_intel SET breakdown=?, status=? WHERE id=?', text, 'broken_down', vid);
    return { breakdown: text };
  }

  async toInspiration(ws: string, vid: string) {
    const v = this.video(ws, vid);
    const text = v.breakdown ?? v.summary ?? v.title;
    const id = uid();
    this.db.run(
      'INSERT INTO contents (id,workspace_id,title,body,mode,status,revision,parent_id,source_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      id, ws, `选题灵感 · ${String(v.title).slice(0, 20)}`, String(text), 'inspiration', 'draft', '1', null, v.id, now(), now(),
    );
    return { content_id: id };
  }

  async coverRedirectUrl(ws: string, vid: string) {
    const v = this.video(ws, vid);
    const url = String(v.cover_url ?? '');
    // 已存储上游代理 URL 的直接用；老快照把 id 转成上游封面代理地址
    if (url.includes('/video-intel/cover/')) return url;
    const m = url.match(/\/video-intel\/cover\/(\d+)/);
    if (m) return this.proxy.coverUrl(m[1]);
    // 抖音封面地址同样带签名和过期时间，存下来的隔天就 403。
    // 与播放地址一样按 aweme_id 现场重解析，成功则回写。
    const fresh = await this.refreshCoverUrl(v);
    if (fresh) return fresh;
    if (/^https?:\/\//.test(url)) return url;
    throw new NotFoundException('该视频暂无可用封面');
  }

  /**
   * 现场重解析封面地址并回写。
   *
   * 和 refreshDirectUrl 是同一个道理：抖音的封面 URL 带 x-signature / x-expires，
   * 存下来隔天就是 403。封面比播放更显眼——列表页一眼全是破图。
   * 失败返回 null，交给调用方退回旧地址。
   */
  private async refreshCoverUrl(v: any): Promise<string | null> {
    const aweme = String(v?.aweme_id ?? '');
    if (!/^\d{8,}$/.test(aweme)) return null;
    try {
      const items = await this.direct.run.url(`https://www.iesdouyin.com/share/video/${aweme}/`);
      const cover = String(items?.[0]?.cover_url ?? '');
      if (!/^https?:\/\//.test(cover)) return null;
      this.db.run('UPDATE video_intel SET cover_url=? WHERE aweme_id=?', cover, aweme);
      return cover;
    } catch {
      return null;
    }
  }

  cover(ws: string, vid: string) {
    const v = this.video(ws, vid);
    return { url: v.cover_url, title: v.title };
  }

  /** 从覆盖封面地址里解析上游视频 id（老种子/采集行都带 /video-intel/cover/:id） */
  private upstreamIdOf(row: any): string {
    const m = String(row?.cover_url ?? '').match(/\/video-intel\/cover\/(\d+)/);
    return m?.[1] ?? '';
  }

  /**
   * 视频流的服务端拉取目标：
   * - 有上游 id → 上游 stream 代理（每次按 aweme 实时重签，支持 Range）
   * - 无上游 id（Apify 行）→ 采集的 CDN 直链
   *
   * 关键点：浏览器绝不直连这些地址，而是由 controller 服务端 fetch 后流式透传。
   * 因为抖音 CDN 校验 Referer——浏览器带 localhost Referer 会 403，服务端 fetch
   * 不带该 Referer 就能 206。这是签名视频播放 403 的真正根因。
   */
  async streamTargetUrl(ws: string, vid: string): Promise<string> {
    const v = (this.db.get('SELECT * FROM video_intel WHERE id=? AND workspace_id=?', vid, ws)
      ?? this.db.get('SELECT * FROM video_intel WHERE id=?', vid)) as any;
    if (!v) {
      // 雷达/素材库传的是 sources 行 id：没有同台情报行时，按 aweme/封面反查上游视频 id
      const src = (this.db.get('SELECT * FROM sources WHERE id=? AND workspace_id=?', vid, ws)
        ?? this.db.get('SELECT * FROM sources WHERE id=?', vid)) as any;
      const upstreamId = src ? this.upstreamIdForSource(src) : '';
      if (upstreamId) return this.proxy.streamUrl(upstreamId);
      // 上游登录态失效时（/video-intel/feed 401），退回已采集的 CDN 直链：
      // 同一 aweme 的 video_intel 行可能落在别的工作台，按 aweme 全局找一次。
      // 同上：库里那条可能已经过期，先现场重解析
      const freshSrc = await this.refreshDirectUrl(src);
      if (freshSrc) return freshSrc;
      const byAweme = src?.aweme_id
        ? (this.db.get('SELECT video_url FROM video_intel WHERE aweme_id=? AND length(video_url) > 0 LIMIT 1', String(src.aweme_id)) as any)
        : null;
      const direct = String(byAweme?.video_url ?? '');
      if (/^https?:\/\//.test(direct)) return direct;
      throw new NotFoundException('该视频暂无可用播放地址');
    }
    const upstreamId = this.upstreamIdOf(v);
    if (upstreamId) return this.proxy.streamUrl(upstreamId);

    // 抖音直链只有约 90 分钟有效期，而库里存的是采集那一刻的地址。
    // 直接返回它，用户隔天点播放必然 403。所以先按 aweme_id 现场重解析一次，
    // 拿到新地址再回写；解析失败才退回库里那条旧的（可能刚好还没过期）。
    const fresh = await this.refreshDirectUrl(v);
    if (fresh) return fresh;

    const direct = String(v.video_url ?? '');
    if (/^https?:\/\//.test(direct)) return direct;
    // 行内没有直链时，按 aweme 跨台找一条已采集直链兜底
    const sibling = v.aweme_id
      ? (this.db.get('SELECT video_url FROM video_intel WHERE aweme_id=? AND length(video_url) > 0 LIMIT 1', String(v.aweme_id)) as any)
      : null;
    if (/^https?:\/\//.test(String(sibling?.video_url ?? ''))) return String(sibling.video_url);
    throw new NotFoundException('该视频暂无可用播放地址');
  }

  /**
   * 现场重解析一条作品的播放地址，并回写库里。
   *
   * 为什么必须有这一步：抖音直链带签名，约 90 分钟就失效。库里存的是
   * 采集那一刻的地址，隔天点播放必然 403。抖音的作品 id 是稳定的，
   * 所以「存 id、用时再换地址」才是对的模型，而不是「存地址」。
   *
   * 只走免费直连：付费通道留给用户主动采集，播放不该悄悄产生费用。
   * 解析失败返回 null，交给调用方退回旧地址。
   */
  private async refreshDirectUrl(v: any): Promise<string | null> {
    const aweme = String(v?.aweme_id ?? '');
    // 只有纯数字 id 才能拼成分享页；热榜那种 hot_123 是假的
    if (!/^\d{8,}$/.test(aweme)) return null;
    try {
      const items = await this.direct.run.url(`https://www.iesdouyin.com/share/video/${aweme}/`);
      const url = String(items?.[0]?.video_url ?? '');
      if (!/^https?:\/\//.test(url)) return null;
      // 回写到该行（以及同 aweme 的其它行），下次直接用新的
      this.db.run('UPDATE video_intel SET video_url=? WHERE aweme_id=?', url, aweme);
      return url;
    } catch (e) {
      // 解析失败不是致命错误：退回库里旧地址，让它有机会自己过期后报 404
      this.logger.warn(`重解析播放地址失败(${aweme}): ${(e as Error).message}`);
      return null;
    }
  }

  /** 从素材行反查上游视频 id：先看自身封面，再全局按 aweme_id 找稳定封面 */
  private upstreamIdForSource(src: any): string {
    const own = this.upstreamIdOf(src);
    if (own) return own;
    const aweme = String(src?.aweme_id ?? '');
    if (!aweme) return '';
    const rows = this.db.all(
      `SELECT cover_url FROM video_intel WHERE aweme_id=? AND cover_url LIKE '%/video-intel/cover/%'
       UNION ALL
       SELECT cover_url FROM sources WHERE aweme_id=? AND cover_url LIKE '%/video-intel/cover/%'
       LIMIT 1`,
      aweme, aweme,
    ) as any[];
    for (const r of rows) {
      const id = this.upstreamIdOf(r);
      if (id) return id;
    }
    return '';
  }

  /** 找到素材对应的同工作台情报行；找不到时降级为「素材行」本身，不阻断预览 */
  private findVideoRowForSource(ws: string, src: any): any | null {
    if (src?.aweme_id) {
      const byAweme = this.db.get('SELECT * FROM video_intel WHERE workspace_id=? AND aweme_id=? LIMIT 1', ws, src.aweme_id);
      if (byAweme) return byAweme;
    }
    const upstreamId = this.upstreamIdOf(src);
    if (upstreamId) {
      const byCover = this.db.get(
        'SELECT * FROM video_intel WHERE workspace_id=? AND (cover_url LIKE ? OR id=?) LIMIT 1',
        ws, `%/video-intel/cover/${upstreamId}`, upstreamId,
      );
      if (byCover) return byCover;
    }
    return null;
  }

  private sourceToItem(src: any) {
    const likes = Number(src?.likes ?? 0);
    return {
      id: src.id,
      aweme_id: src.aweme_id ?? '',
      source: 'radar',
      account_id: null,
      account_name: src.author,
      keyword: null,
      category: null,
      url: src.url,
      cover_url: src.cover_url,
      video_url: '',
      title: src.title,
      desc: src.title,
      author: {
        nickname: src.author,
        unique_id: '',
        sec_uid: '',
        avatar_url: '',
        follower_count: Number(src.fans ?? 0),
      },
      stats: {
        plays: 0,
        likes,
        comments: Math.max(3, Math.round(likes * 0.06)),
        shares: 0,
        collects: Math.max(2, Math.round(likes * 0.12)),
      },
      duration: null,
      hashtags: [],
      status: null,
      summary: null,
      breakdown: null,
      fetched_at: src.created_at,
    };
  }

  /**
   * 预览详情：只返回当前工作台的行。视频播放走本地 stream 代理（实时重签），
   * 不再把会过期的签名直链交给浏览器。
   */
  async preview(ws: string, vid: string, source?: any) {
    // 雷达卡片传的是 sources 行：按 id 读库，再用 aweme/封面反查同台情报行。
    // 找不到情报行时用素材行本身降级预览（播放仍可走上游 stream），不再直接 404。
    // 素材库会引用其它工作台的公开作品（跨台复用同一批语料），
    // 严格按 workspace_id 查会 404，这里先按归属查，未命中再按 id 放宽。
    const src = source
      ? ((this.db.get('SELECT * FROM sources WHERE id=? AND workspace_id=?', vid, ws)
          ?? this.db.get('SELECT * FROM sources WHERE id=?', vid)) as any)
      : null;
    if (source && !src) throw new NotFoundException('素材不存在');
    const row = source ? this.findVideoRowForSource(ws, src) : this.video(ws, vid);
    const item = row ? this.rowToItem(row) : this.sourceToItem(src);
    const remoteId = row ? this.upstreamIdOf(row) : this.upstreamIdForSource(src);
    const streamId = source ? src.id : row.id;

    let comments: any[] = [];
    let commentsSource = 'unavailable';
    let commentsNote = '评论暂不可用';
    let upstreamDetail: any = null;

    if (this.proxy.configured) {
      try {
        let detail: any = remoteId ? await this.proxy.videoDetail(remoteId) : null;
        if (!detail && item.aweme_id) {
          // 老种子没有 upstream id：从 feed 里按 aweme_id 找对应上游行
          const feed: any = await this.proxy.get('/video-intel/feed');
          const groups = feed?.keyword_groups ?? {};
          const match = [
            ...(feed?.hot_board ?? []),
            ...Object.values(groups).flat(),
            ...(feed?.accounts_videos ?? []),
            ...(feed?.url_videos ?? []),
          ].find((v: any) => String(v.aweme_id) === String(item.aweme_id));
          if (match?.id) detail = await this.proxy.videoDetail(String(match.id));
        }
        upstreamDetail = detail;
        if (Array.isArray(detail?.comments) && detail.comments.length) {
          comments = detail.comments.slice(0, 30).map((c: any, i: number) => ({
            id: String(c.id ?? c.comment_id ?? c.aweme_id ?? '' + i),
            author: String(c.author?.nickname ?? c.nickname ?? c.user_name ?? c.author ?? '网友'),
            avatar_url: String(c.author?.avatar_url ?? c.avatar ?? ''),
            content: String(c.text ?? c.content ?? c.desc ?? ''),
            likes: Number(c.likes ?? c.digg_count ?? 0),
            created_at: c.created_at ?? c.create_time ?? null,
          })).filter((c: any) => c.content);
          if (comments.length) commentsSource = 'upstream';
        } else if (detail) {
          commentsSource = 'upstream_empty';
          commentsNote = '上游视频接口未返回评论，已展示空列表';
          const videoUrls = [item.video_url, item.url].filter(Boolean).slice(0, 1);
          if (this.apify.configured && videoUrls.length) {
            try {
              const rows = await this.apify.fetchComments(videoUrls);
              const mapped = (Array.isArray(rows) ? rows : []).map((c: any, i: number) => ({
                id: String(c.id ?? c.commentId ?? c.aweme_id ?? '' + i),
                author: String(c.author?.nickname ?? c.nickname ?? c.userName ?? c.author ?? '网友'),
                avatar_url: String(c.author?.avatar_url ?? c.avatar ?? ''),
                content: String(c.text ?? c.content ?? c.comment ?? ''),
                likes: Number(c.likes ?? c.diggCount ?? 0),
                created_at: c.createdAt ?? c.created_at ?? null,
              })).filter((c: any) => c.content);
              if (mapped.length) {
                comments = mapped.slice(0, 30);
                commentsSource = 'apify';
                commentsNote = '热评由 Apify 评论 actor 抓取';
              }
            } catch (e) {
              this.logger.warn(`评论抓取降级: ${(e as Error).message}`);
            }
          }
        }
      } catch (e) {
        this.logger.warn(`预览评论获取失败(${vid}): ${(e as Error).message}`);
      }
    }

    return {
      ...item,
      desc: item.title,
      cover_url: item.cover_url,
      // 老库行可能缺直链/时长/作者头像：上游详情接口补齐，不落库也能预览
      video_url: item.video_url || String(upstreamDetail?.video_url ?? ''),
      duration: item.duration || Number(upstreamDetail?.duration ?? 0) || null,
      author: {
        ...item.author,
        nickname: item.author?.nickname || upstreamDetail?.author?.nickname || item.author?.nickname,
        unique_id: item.author?.unique_id || upstreamDetail?.author?.unique_id || '',
        avatar_url: item.author?.avatar_url || upstreamDetail?.author?.avatar_url || '',
        follower_count: item.author?.follower_count || Number(upstreamDetail?.author?.follower_count ?? 0),
      },
      stats: {
        ...item.stats,
        plays: item.stats.plays || Number(upstreamDetail?.stats?.plays ?? 0),
        shares: item.stats.shares || Number(upstreamDetail?.stats?.shares ?? 0),
        collects: item.stats.collects || Number(upstreamDetail?.stats?.collects ?? 0),
      },
      hashtags: item.hashtags?.length ? item.hashtags : (Array.isArray(upstreamDetail?.hashtags) ? upstreamDetail.hashtags : []),
      preview_url: source
        ? `/api/workspaces/${ws}/sources/${encodeURIComponent(src.id)}/cover`
        : `/api/workspaces/${ws}/video-intel/cover/${encodeURIComponent(row.id)}`,
      // 稳定播放地址：走本地 stream 代理 → 上游实时重签，根治签名过期。
      // 雷达卡片用 sources 行 id，播放时再反查上游 id，避免拿 sources id 查 video_intel 404。
      stream_url: `/api/workspaces/${ws}/video-intel/stream/${encodeURIComponent(streamId)}`,
      upstream_id: remoteId || String(upstreamDetail?.id ?? ''),
      synthetic: !row,
      comments,
      comments_source: commentsSource,
      comments_note: commentsNote,
    };
  }
}
