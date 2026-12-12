import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { StorageService } from '../storage/storage.service';
import { BillingService } from '../billing/billing.service';
import { JobsService } from '../tasks/jobs.service';
import { UpstreamProxyService } from '../video-intel/upstream-proxy.service';
import { quote } from '../common/pricing';
import { randomUUID } from 'node:crypto';

const uid = () => randomUUID().replace(/-/g, '');
const now = () => new Date().toISOString();
const fmt = (n?: number) => (n ?? 0) >= 10000 ? `${((n ?? 0) / 10000).toFixed(1)}万` : String(n ?? 0);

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
      'INSERT INTO sources (id,workspace_id,platform,title,author,url,kind,fans,likes,published_at,fulltext,saved,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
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
    );
    return this.detail(id, workspaceId);
  }

  toggleSave(id: string, workspaceId?: string) {
    const r = this.detail(id, workspaceId);
    this.db.run('UPDATE sources SET saved=? WHERE id=?', r.saved ? 0 : 1, id);
    return this.detail(id, workspaceId);
  }

  extractQuote(body: { seconds?: number }) {
    return quote('transcription', { seconds: body.seconds ?? 300 });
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
      run: () => {
        const text =
          src.fulltext ||
          [
            `这是一份演示全文（${src.title}）。`,
            '开头：先把观众按在屏幕上的那一句话，通常不是最完整的那句，而是最具体的那句。',
            '中段：把方法拆成三步，每一步都给一个可以立刻执行的动作。',
            '结尾：留一个今天能完成的小任务，让观众带着动作离开。',
          ].join('\n\n');
        this.db.run('UPDATE sources SET fulltext=? WHERE id=?', text, id);
        return { source_id: id, chars: text.length, fulltext: text };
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
    const rows = (await this.realRows(workspaceId))
      .filter((r) => r.platform === 'douyin' && r.cover_url)
      .sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0))
      .slice(0, 4);
    return {
      date: new Date().toISOString().slice(0, 10),
      track,
      adapter: this.upstream.configured ? 'upstream_proxy' : 'seed_fixture',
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
