import { Injectable, NotFoundException } from '@nestjs/common';
import { StorageService } from '../storage/storage.service';
import { BillingService } from '../billing/billing.service';
import { JobsService } from '../tasks/jobs.service';
import { quote } from '../common/pricing';
import { randomUUID } from 'node:crypto';

const uid = () => randomUUID().replace(/-/g, '');
const now = () => new Date().toISOString();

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
  constructor(
    private readonly db: StorageService,
    private readonly billing: BillingService,
    private readonly jobs: JobsService,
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

  list(workspaceId: string, q: { platform?: string; type?: string; days?: number; keyword?: string }) {
    const rows = this.ensureSeed(workspaceId).map((r) => this.decorate(r));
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

  stats(workspaceId: string) {
    const rows = this.ensureSeed(workspaceId);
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

  detail(id: string) {
    const r = this.db.get('SELECT * FROM sources WHERE id = ?', id);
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
    return this.detail(id);
  }

  toggleSave(id: string) {
    const r = this.detail(id);
    this.db.run('UPDATE sources SET saved=? WHERE id=?', r.saved ? 0 : 1, id);
    return this.detail(id);
  }

  extractQuote(body: { seconds?: number }) {
    return quote('transcription', { seconds: body.seconds ?? 300 });
  }

  extract(workspaceId: string, id: string, seconds = 300) {
    const src = this.detail(id);
    const q = this.extractQuote({ seconds });
    this.billing.charge('transcription', `链接提取转写 ${src.title.slice(0, 12)}`, q.credits, id);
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

  topics(workspaceId: string) {
    const profile: any = this.db.get('SELECT * FROM profiles WHERE workspace_id = ?', workspaceId);
    const track = profile?.track || 'AI自媒体';
    const rows = this.ensureSeed(workspaceId);
    const picks = rows.slice(0, 4);
    return {
      date: new Date().toISOString().slice(0, 10),
      track,
      topics: picks.map((r: any, i: number) => ({
        id: r.id,
        title: `${track}：${r.title}`,
        reason:
          i === 0
            ? '同类选题近 7 天互动中位数最高，且与你的口播风格接近。'
            : i === 1
              ? '低粉爆款，赞粉比高，说明选题本身能拉动新观众。'
              : i === 2
                ? '评论区反复出现同一疑问，可直接做成答疑式口播。'
                : '与本周定稿形成系列，适合做续集承接。',
        source_id: r.id,
      })),
    };
  }

  collectQuote(body: { keywords?: number; platforms?: number }) {
    return quote('collection', { keywords: body.keywords ?? 1, platforms: body.platforms ?? 1 });
  }

  collect(workspaceId: string, body: { keywords?: number; platforms?: number; words?: string[] }) {
    const q = this.collectQuote(body);
    this.billing.charge('collection', `关键词采集 ${body.keywords ?? 1} 词`, q.credits);
    const job = this.jobs.enqueue({
      workspaceId,
      type: 'collection',
      label: '按规则采集',
      credits: q.credits,
      payload: body,
      run: () => {
        const added = this.ensureSeed(workspaceId, true);
        return { added: added.length, total: this.ensureSeed(workspaceId).length };
      },
    });
    return { job_id: job.id, credits: q.credits, breakdown: q.breakdown };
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
