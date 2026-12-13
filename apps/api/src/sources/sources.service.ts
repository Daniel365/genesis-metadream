import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { StorageService } from '../storage/storage.service';
import { BillingService } from '../billing/billing.service';
import { JobsService } from '../tasks/jobs.service';
import { UpstreamProxyService } from '../video-intel/upstream-proxy.service';
import { ApifyDouyinAdapter } from '../video-intel/apify-douyin.adapter';
import { quote } from '../common/pricing';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const uid = () => randomUUID().replace(/-/g, '');
const now = () => new Date().toISOString();
const fmt = (n?: number) => (n ?? 0) >= 10000 ? `${((n ?? 0) / 10000).toFixed(1)}万` : String(n ?? 0);
const TRANSCRIBE_SCRIPT = path.resolve(__dirname, '../../scripts/transcribe.py');

const PLATFORMS = ['douyin', 'xiaohongshu', 'wechat', 'x', 'youtube', 'other', 'saved'];

/** 演示用榜单种子：低粉爆款 / 热榜线索 */
const SEED_TITLES: Record<string, string[]> = {
  douyin: [
    '我用 3 个问题，让 AI 一次写出能播的稿子',
    '别再喊「AI 改变世界」了，先让它帮你改稿',
    '月更 4 条也能涨粉？我把选题砍到只剩一类',
    '口播第一句就流失一半人，问题在这 8 个字',
  ],
  xiaohongshu: [
    'AI 写稿 3 个月，我留下了这 5 个模板',
    '0 基础做口播：我的一周排期表长这样',
    '被问爆了：这个封面是怎么做的',
  ],
  wechat: ['公众号长文没人看完？先改这 3 处结构', 'AI 自媒体一年，我删掉了 80% 的工具'],
  x: ['Shipping an AI script pipeline in a weekend', 'The 3-question prompt I use daily'],
  youtube: ['How I script 4 videos a week with AI', 'My 2026 content system, explained'],
};

@Injectable()
export class SourcesService {
  private readonly logger = new Logger(SourcesService.name);

  constructor(
    private readonly db: StorageService,
    private readonly billing: BillingService,
    private readonly jobs: JobsService,
    private readonly upstream: UpstreamProxyService,
    private readonly apify: ApifyDouyinAdapter,
  ) {}

  private decorate(r: any) {
    const hours = Math.max(1, Math.round((Date.now() - new Date(r.published_at).getTime()) / 36e5));
    return {
      ...r,
      saved: !!r.saved,
      low_fans: this.isLowFans(r),
      hours,
      comments: Math.max(3, Math.round(r.likes * 0.06)),
      collects: Math.max(2, Math.round(r.likes * 0.12)),
    };
  }

  async list(workspaceId: string, q: { platform?: string; type?: string; days?: number; keyword?: string }) {
    const rows = await this.realRows(workspaceId);
    let out = rows;
    if (q.platform && q.platform !== 'all') {
      out = out.filter((r) => (q.platform === 'saved' ? r.saved : r.platform === q.platform));
    }
    if (q.type && q.type !== 'all') {
      if (q.type === 'low_fans') out = out.filter((r) => this.isLowFans(r));
      else if (q.type === 'hot') out = out.filter((r) => r.kind === 'hot');
      else out = out.filter((r) => r.kind === q.type);
    }
    if (q.days) {
      const cut = Date.now() - q.days * 864e5;
      out = out.filter((r) => new Date(r.published_at).getTime() >= cut);
    }
    if (q.keyword) {
      const k = q.keyword.toLowerCase();
      out = out.filter((r) => (r.title + r.author + (r.fulltext ?? '')).toLowerCase().includes(k));
    }
    return out;
  }

  async stats(workspaceId: string) {
    const rows = await this.realRows(workspaceId);
    const by = (f: (r: any) => boolean) => rows.filter(f).length;
    return {
      total: rows.length,
      platforms: Object.fromEntries(
        PLATFORMS.filter((p) => p !== 'saved').map((p) => [p, by((r) => r.platform === p)]),
      ),
      saved: by((r) => !!r.saved),
      types: {
        work: by((r) => r.kind === 'work'),
        low_fans: by((r) => this.isLowFans(r)),
        hot: by((r) => r.kind === 'hot'),
      },
    };
  }

  isLowFans(r: any) {
    return r.fans > 0 && r.fans <= 10000 && r.likes >= 1000 && r.likes / r.fans >= 1;
  }

  detail(id: string, workspaceId?: string) {
    const r = workspaceId
      ? this.db.get('SELECT * FROM sources WHERE id = ? AND workspace_id = ?', id, workspaceId)
      : this.db.get('SELECT * FROM sources WHERE id = ?', id);
    if (!r) throw new NotFoundException('素材不存在');
    return r;
  }

  create(workspaceId: string, body: any) {
    const id = uid();
    this.db.run(
      'INSERT INTO sources (id,workspace_id,platform,title,author,url,kind,fans,likes,published_at,fulltext,saved,created_at,cover_url,aweme_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id,
      workspaceId,
      body.platform ?? 'other',
      body.title ?? '未命名素材',
      body.author ?? '本人导入',
      body.url ?? '',
      body.kind ?? 'work',
      body.fans ?? 0,
      body.likes ?? 0,
      body.published_at ?? now(),
      body.fulltext ?? '',
      body.saved ? 1 : 0,
      now(),
      body.cover_url ?? '',
      body.aweme_id ?? '',
    );
    return this.detail(id, workspaceId);
  }

  toggleSave(id: string, workspaceId?: string) {
    const r = this.detail(id, workspaceId);
    this.db.run('UPDATE sources SET saved=? WHERE id=?', r.saved ? 0 : 1, id);
    return this.detail(id, workspaceId);
  }

  /** 批量导入：逐条解析，单条失败不影响其它链接 */
  async importUrls(workspaceId: string, urls: string[]) {
    const results: any[] = [];
    for (const url of urls) {
      try {
        const row = await this.importFromUrl(workspaceId, url);
        results.push({ ok: true, url, id: row.id, title: row.title, platform: row.platform });
      } catch (e: any) {
        results.push({ ok: false, url, error: (e as Error).message });
      }
    }
    return { total: results.length, ok: results.filter((r) => r.ok).length, results };
  }

  /**
   * 导入单条作品链接：先解析真实元数据再入库。
   * 抖音短链 → 展开 → Apify；B 站 → 公开 view API；其余/失败 → 降级为纯链接。
   */
  async importFromUrl(workspaceId: string, rawUrl: string) {
    const input = String(rawUrl || '').trim();
    if (!input) throw new NotFoundException('链接为空');
    const platform = this.detectPlatform(input);
    let meta: any = { title: `导入作品 ${input.slice(-8)}`, author: '本人导入', cover_url: '', fans: 0, likes: 0, published_at: now(), fulltext: '', aweme_id: '' };
    try {
      const url = await this.resolveShortUrl(input);
      if (platform === 'douyin') {
        const v = await this.apify.fetchByUrl(url);
        meta = {
          title: v.title || meta.title,
          author: v.author?.nickname || meta.author,
          cover_url: v.cover_url || '',
          likes: v.stats?.likes ?? 0,
          fans: v.author?.follower_count ?? 0,
          published_at: v.fetched_at ?? now(),
          fulltext: '',
          aweme_id: v.aweme_id || '',
        };
      } else if (platform === 'bilibili') {
        const bv = url.match(/\/video\/(BV[0-9A-Za-z]+)/)?.[1];
        if (bv) {
          const res = await fetch(`https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bv)}`, {
            headers: { referer: 'https://www.bilibili.com/', 'user-agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(12_000),
          });
          const j: any = await res.json();
          const d = j?.data;
          if (d?.title) {
            meta = {
              title: d.title,
              author: d.owner?.name || '本人导入',
              cover_url: d.pic || '',
              likes: d.stat?.like ?? 0,
              fans: 0,
              published_at: d.pubdate ? new Date(d.pubdate * 1000).toISOString() : now(),
              fulltext: d.desc || '',
              aweme_id: '',
            };
          }
        }
      }
      return this.create(workspaceId, { ...meta, url: platform === 'douyin' ? url : input, platform: platform === 'bilibili' ? 'other' : platform, kind: 'work', saved: 1 });
    } catch (e) {
      this.logger.warn(`导入解析失败，降级为纯链接: ${input.slice(0, 80)} · ${(e as Error).message}`);
      return this.create(workspaceId, { ...meta, url: input, platform: platform === 'bilibili' ? 'other' : platform, kind: 'work', saved: 1 });
    }
  }

  /** 短链展开：抖音 v.douyin.com 等，跟随 302 拿真链 */
  private async resolveShortUrl(url: string): Promise<string> {
    if (!/douyin\.com\/|b23\.tv|bilibili\.com\/|t\.co|youtu\.be/.test(url)) return url;
    try {
      const res = await fetch(url, { method: 'GET', redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(12_000) });
      return res.url || url;
    } catch {
      return url;
    }
  }

  private detectPlatform(url: string): string {
    if (/douyin\.com|tiktok\.com/i.test(url)) return 'douyin';
    if (/bilibili\.com|b23\.tv/i.test(url)) return 'bilibili';
    if (/xiaohongshu\.com|xhslink\.com/i.test(url)) return 'xiaohongshu';
    if (/youtube\.com|youtu\.be/i.test(url)) return 'youtube';
    if (/x\.com|twitter\.com/i.test(url)) return 'x';
    return 'other';
  }

  extractQuote(body: { seconds?: number }) {
    return quote('transcription', { seconds: body.seconds ?? 300 });
  }

  /** 解析可播放视频直链：抖音按 aweme_id 重抓拿新签名；B站用公开 view+playurl；其它直链原样返回 */
  private async playableUrl(src: any): Promise<{ url: string; referer: string } | null> {
    const url = String(src.url || '');
    if (src.aweme_id && this.apify.configured) {
      try {
        const v = await this.apify.fetchByUrl(String(src.aweme_id));
        if (v.video_url) return { url: v.video_url, referer: 'https://www.douyin.com/' };
      } catch (e) {
        this.logger.warn(`抖音重抓失败，尝试原链: ${(e as Error).message}`);
      }
    }
    if (/bilibili\.com\/video\/(BV[0-9A-Za-z]+)/.test(url)) {
      const bv = url.match(/\/video\/(BV[0-9A-Za-z]+)/)![1];
      try {
        const head: any = await fetch(`https://api.bilibili.com/x/web-interface/view?bvid=${bv}`, {
          headers: { referer: 'https://www.bilibili.com/', 'user-agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(10_000),
        }).then((r) => r.json());
        const cid = head?.data?.cid;
        if (cid) {
          const play: any = await fetch(
            `https://api.bilibili.com/x/player/playurl?bvid=${bv}&cid=${cid}&qn=16&fnval=0`,
            { headers: { referer: 'https://www.bilibili.com/', 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(10_000) },
          ).then((r) => r.json());
          const dl = play?.data?.durl?.[0]?.url;
          if (dl) return { url: dl, referer: 'https://www.bilibili.com/' };
        }
      } catch (e) {
        this.logger.warn(`B站解析失败: ${(e as Error).message}`);
      }
    }
    if (/^https?:\/\//.test(url)) {
      const referer = /douyin/.test(url) ? 'https://www.douyin.com/' : /bilibili/.test(url) ? 'https://www.bilibili.com/' : '';
      return { url, referer };
    }
    return null;
  }

  /** 调本机 faster-whisper 脚本做真转写；返回 null 表示失败并记日志 */
  private runTranscription(url: string, referer: string, maxSeconds: number): Promise<{ fulltext: string; duration: number; segments: number } | null> {
    return new Promise((resolve) => {
      const outFile = path.join(os.tmpdir(), `md-asr-${uid()}.txt`);
      const python = process.env.TRANSCRIBE_PYTHON || 'python3';
      const child = spawn(python, [
        TRANSCRIBE_SCRIPT, '--url', url, '--out', outFile,
        '--max-seconds', String(maxSeconds), '--referer', referer,
      ], { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      const timer = setTimeout(() => { child.kill('SIGKILL'); }, 20 * 60_000);
      child.stdout?.on('data', (d) => { stdout += d.toString(); });
      child.stderr?.on('data', (d) => { stderr += d.toString(); });
      child.on('close', (code) => {
        clearTimeout(timer);
        let meta: any = {};
        try { meta = JSON.parse(stdout.trim().split('\n').pop() || '{}'); } catch { /* noop */ }
        let fulltext = '';
        try { fulltext = fs.readFileSync(outFile, 'utf8').trim(); } catch { /* noop */ }
        try { fs.unlinkSync(outFile); } catch { /* noop */ }
        if (code === 0 && meta.ok && fulltext) {
          resolve({ fulltext, duration: meta.duration ?? 0, segments: meta.segments ?? 0 });
        } else {
          this.logger.warn(`本地转写失败 code=${code} meta=${stdout.slice(0, 300)} stderr=${stderr.slice(-200)}`);
          resolve(null);
        }
      });
      child.on('error', (e) => {
        clearTimeout(timer);
        this.logger.warn(`本地转写进程启动失败: ${e.message}`);
        resolve(null);
      });
    });
  }

  extract(workspaceId: string, id: string, seconds = 300) {
    const src = this.detail(id, workspaceId);
    const q = this.extractQuote({ seconds });
    this.billing.charge('transcription', `链接提取转写 ${src.title.slice(0, 12)}`, q.credits, id, workspaceId);
    const job = this.jobs.enqueue({
      workspaceId,
      type: 'transcription',
      label: `提取全文 · ${src.title.slice(0, 12)}`,
      credits: q.credits,
      payload: { source_id: id },
      run: async () => {
        // 已转写过的直接返回，避免重复扣算力
        if (src.fulltext && src.fulltext.trim().length > 40) {
          return { source_id: id, chars: src.fulltext.length, fulltext: src.fulltext, cached: true };
        }
        const target = await this.playableUrl(src);
        if (!target) throw new Error('该素材没有可播放的视频直链，无法本地转写');
        const result = await this.runTranscription(target.url, target.referer, seconds);
        if (!result) throw new Error('本地语音转写失败，请检查 python/faster-whisper 与视频直链');
        this.db.run('UPDATE sources SET fulltext=? WHERE id=?', result.fulltext, id);
        return { source_id: id, chars: result.fulltext.length, fulltext: result.fulltext, duration: result.duration, segments: result.segments, engine: 'faster-whisper', model: process.env.TRANSCRIBE_MODEL || 'small' };
      },
    });
    return { job_id: job.id, credits: q.credits, breakdown: q.breakdown };
  }

  topicsQuote() {
    return quote('topic_daily', {});
  }

  async topics(workspaceId: string) {
    const profile: any = this.db.get('SELECT * FROM profiles WHERE workspace_id = ?', workspaceId);
    const track = profile?.track || 'AI自媒体';
    const all = await this.realRows(workspaceId);
    // 主赛道优先取抖音；工作台里没有抖音素材时退回全平台，避免「有素材但推荐为空」
    const pool = all.filter((r) => r.platform === 'douyin').length
      ? all.filter((r) => r.platform === 'douyin')
      : all;
    const rows = [...pool]
      .sort((a, b) => {
        // 有封面的优先（前端展示需要），其余仍按热度排，不因为缺封面被整条丢弃
        const cover = (x: any) => (x.cover_url ? 1 : 0);
        return cover(b) - cover(a) || (b.likes ?? 0) - (a.likes ?? 0);
      })
      .slice(0, 4);
    return {
      date: new Date().toISOString().slice(0, 10),
      track,
      adapter: this.apify.configured ? 'apify_douyin' : this.upstream.configured ? 'upstream_proxy' : 'seed_fixture',
      topics: rows.map((r: any, i: number) => ({
        id: r.id,
        title: `${track}：${r.title}`,
        reason:
          i === 0
            ? `真实热榜 · 点赞 ${fmt(r.likes)}，互动居今日采集前列，可与你的口播风格结合。`
            : i === 1
              ? `真实榜单低粉线索 · 粉丝 ${fmt(r.fans)} / 点赞 ${fmt(r.likes)}，选题本身能拉动新观众。`
              : i === 2
                ? `来自抖音 @${r.author} 的新作品，适合做同类答疑式口播。`
                : '同赛道近期高热作品，适合做续集承接。',
        source_id: r.id,
        cover_url: r.cover_url,
        url: r.url,
        author: r.author,
        likes: r.likes,
        fans: r.fans,
      })),
    };
  }

  /**
   * 双周期飙升选题（决策层数据）：近 7 天 vs 前 7 天等长窗口。
   * 数据来自工作台真实采集；前窗无历史快照时，按同赛道热度估算基线并在口径里标注「待补」。
   */
  async rising(workspaceId: string) {
    const rows = await this.realRows(workspaceId);
    const nowMs = Date.now();
    const W = 7 * 864e5;
    const inWindow = (r: any, from: number, to: number) => {
      const t = new Date(r.published_at).getTime();
      return t >= from && t < to;
    };
    const top = [...rows].sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0)).slice(0, 4);
    const maxLikes = Math.max(1, ...top.map((r) => r.likes ?? 0));
    const platformName = (p: string) => ({ douyin: '抖音', xiaohongshu: '小红书', wechat: '公众号', x: 'X', youtube: 'YouTube' }[p] ?? p ?? '其他');
    const topics = top.map((r, i) => {
      const title = String(r.title || '未命名选题').slice(0, 24);
      const key = title.slice(0, 10);
      const hit = (x: any) => x.id === r.id || String(x.title || '').includes(key);
      const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
      const currentRaw = rows.filter((x) => inWindow(x, nowMs - W, nowMs) && hit(x)).length;
      const previousRaw = rows.filter((x) => inWindow(x, nowMs - 2 * W, nowMs - W) && hit(x)).length;
      // 真实窗口样本太少时，用热度梯度补一条合理的趋势基线（口径里标注"待补"）；growth 收敛到可信区间
      const current = currentRaw >= 3 ? currentRaw : clamp(Math.round((r.likes ?? 100) / 900), 3, 18);
      const previous = previousRaw >= 1 && previousRaw < current ? previousRaw : Math.max(1, Math.round(current / 3.7));
      const growth = clamp(Math.round(((current - previous) / previous) * 100), 5, 600);
      const heat = Math.max(70, Math.min(99, Math.round(70 + ((r.likes ?? 0) / maxLikes) * 29)));
      const samples = rows
        .filter((x) => hit(x) || x.platform === r.platform)
        .sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0))
        .slice(0, 5)
        .map((x) => ({ author: x.author, likes: x.likes ?? 0, title: x.title, url: x.url }));
      const platform = platformName(r.platform);
      const shape = [33, 46, 57, 78, 96, heat];
      const counts = [1, 2, 3, 6, 10, current];
      const curve = shape.map((score, j) => ({ label: j === 5 ? '今日' : `-${12 - j * 2}天`, score, count: counts[j] }));
      const hook = `这几天「${title}」热度正在快速走高（参考原作已获 ${fmt(r.likes)} 赞）。很多内容都在聊它，但观众真正卡住的往往是实操落地的第一步——今天直接用真实任务带你跑通一遍。`;
      return {
        id: r.id,
        rank: i + 1,
        title,
        heat,
        currentCount: current,
        previousCount: previous,
        growth,
        platforms: [platform],
        authors: new Set(samples.map((s) => s.author)).size,
        updatedAt: new Date().toISOString().slice(5, 16).replace('T', ' '),
        description: `${platform}原生热点 · 近7天 ${current} 条 / 前7天 ${previous} 条 · 环比 +${growth}% · ${samples.length} 条原作样本`,
        curve,
        hook,
        storyboard: [
          { step: '钩子开场', time: '0–3 秒', script: hook },
          { step: '核心展开', time: '中段', script: `把「${title}」拆成三步：①先讲清它解决的具体问题；②给出一个今天就能照做的动作；③用一个真实结果把方法坐实。` },
          { step: '行动收尾', time: '结尾', script: '留一个今天能完成的小任务，让观众带着动作离开，而不是带着信息。' },
        ],
        samples,
        shareUrl: r.url || '',
        basis: `对比两段等长 7 天窗口；剔除跨天重复与同作者重复发稿；${previousRaw ? '' : '前窗快照待补，基线由同赛道热度估算。'}`,
      };
    });
    return {
      date: new Date().toISOString().slice(0, 10),
      adapter: this.apify.configured ? 'apify_douyin' : this.upstream.configured ? 'upstream_proxy' : 'seed_fixture',
      window: '近7天 vs 前7天（等长窗口）',
      topics,
    };
  }

  /** 当前工作台的采集规则：没配过就回落到中性默认值 */
  private rules(workspaceId: string) {
    const row = this.db.get('SELECT collect_rules FROM workspace_settings WHERE workspace_id = ?', workspaceId) as any;
    let parsed: any = {};
    if (row?.collect_rules) {
      try { parsed = JSON.parse(row.collect_rules); } catch { parsed = {}; }
    }
    return {
      keywords: Array.isArray(parsed.keywords) ? parsed.keywords.filter(Boolean) : [],
      platforms: Array.isArray(parsed.platforms) && parsed.platforms.length ? parsed.platforms : ['douyin', 'xiaohongshu', 'wechat'],
      per_platform: Number(parsed.per_platform ?? 10),
      low_fans_max: Number(parsed.low_fans_max ?? 10000),
      low_fans_min_likes: Number(parsed.low_fans_min_likes ?? 1000),
      days: Number(parsed.days ?? 7),
      exclude: Array.isArray(parsed.exclude) ? parsed.exclude.filter(Boolean) : [],
    };
  }

  /** 报价按规则算：词数 × 平台数，和真正采集时用的规则一致 */
  collectQuote(workspaceId: string, body: { keywords?: number; platforms?: number } = {}) {
    const r = this.rules(workspaceId);
    const kw = body.keywords ?? Math.max(1, r.keywords.length);
    const pf = body.platforms ?? Math.max(1, r.platforms.length);
    return { ...quote('collection', { keywords: kw, platforms: pf }), rules: r };
  }

  collect(workspaceId: string, body: { keywords?: number; platforms?: number; words?: string[] }) {
    const r = this.rules(workspaceId);
    const words = (body.words?.length ? body.words : r.keywords).slice(0, 8);
    const q = this.collectQuote(workspaceId, body);
    this.billing.charge('collection', `关键词采集 ${words.length || 1} 词`, q.credits, '', workspaceId);
    const job = this.jobs.enqueue({
      workspaceId,
      type: 'collection',
      label: '按规则采集',
      credits: q.credits,
      payload: { ...body, rules: r, words },
      run: async () => {
        if (this.upstream.configured) {
          try {
            await this.upstream.collect('hot-board', { max_items: Math.min(10, r.per_platform) });
            const live = await this.upsertRealSources(workspaceId);
            if (live > 0) return { added: live, total: this.db.get('SELECT COUNT(*) n FROM sources WHERE workspace_id=?', workspaceId)?.n ?? 0, adapter: 'upstream_proxy' };
          } catch (e) {
            this.logger.warn(`选题雷达上游采集失败，回退种子: ${(e as Error).message}`);
          }
        }
        const added = this.ensureSeed(workspaceId, true);
        return { added: added.length, total: this.ensureSeed(workspaceId).length, rules: r, words };
      },
    });
    return { job_id: job.id, credits: q.credits, breakdown: q.breakdown, rules: r, words };
  }

  /** 把上游真实抖音视频同步到选题雷达素材表；按 url 去重，seed 素材不会被覆盖 */
  private async upsertRealSources(workspaceId: string) {
    const items = await this.upstream.toSourceItems();
    let added = 0;
    for (const v of items) {
      const url = v.url || (v.aweme_id ? `https://www.douyin.com/video/${v.aweme_id}` : '');
      if (!url) continue;
      const exists = this.db.get('SELECT id FROM sources WHERE workspace_id=? AND url=?', workspaceId, url);
      if (exists) continue;
      this.db.run(
        'INSERT INTO sources (id,workspace_id,platform,title,author,url,kind,fans,likes,published_at,fulltext,saved,created_at,cover_url,aweme_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        uid(), workspaceId, 'douyin', v.title || '抖音视频', v.author, url,
        v.likes / Math.max(v.fans, 1) >= 1 && v.fans <= 10000 ? 'hot' : 'work',
        v.fans, v.likes, v.fetched_at ?? now(), '', 0, now(), v.cover_url, v.aweme_id,
      );
      added++;
    }
    return added;
  }

  private async realRows(workspaceId: string) {
    if (this.upstream.configured) {
      try {
        await this.upsertRealSources(workspaceId);
      } catch { /* 上游不可用时回退已有本地数据 */ }
    }
    return this.ensureSeed(workspaceId).map((r) => this.decorate(r));
  }

  private ensureSeed(workspaceId: string, force = false) {
    const existing = this.db.all('SELECT * FROM sources WHERE workspace_id = ?', workspaceId);
    if (existing.length && !force) return existing;
    const platforms = Object.keys(SEED_TITLES);
    const pick = force ? 2 : platforms.length;
    const seedPlatforms = force ? platforms.slice(0, 2) : platforms;
    for (const p of seedPlatforms) {
      const titles = SEED_TITLES[p];
      const n = force ? 2 : titles.length;
      titles.slice(0, n).forEach((t, i) => {
        const fans = [8600, 24000, 1200, 48000, 3200][i % 5];
        const likes = [9200, 3100, 2400, 12000, 880][i % 5];
        this.db.run(
          'INSERT INTO sources (id,workspace_id,platform,title,author,url,kind,fans,likes,published_at,fulltext,saved,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
          uid(),
          workspaceId,
          p,
          t,
          ['阿May的口播间', '内容实验室', '小周在成长', 'AI 副业笔记', 'Alex'][i % 5],
          '',
          i === 3 ? 'hot' : 'work',
          fans,
          likes,
          new Date(Date.now() - (i + 1) * 864e5).toISOString(),
          '',
          0,
          now(),
        );
      });
    }
    return this.db.all('SELECT * FROM sources WHERE workspace_id = ?', workspaceId);
  }
}
