import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { StorageService } from '../storage/storage.service';
import { JobsService } from '../tasks/jobs.service';
import { AiService } from '../common/ai.service';
import {
  CollectorAdapter,
  SeedFixtureAdapter,
  UpstreamApiAdapter,
  VideoItem,
  VideoSource,
} from './video-intel.adapter';

const uid = () => randomUUID().replace(/-/g, '');
const now = () => new Date().toISOString();

@Injectable()
export class VideoIntelService implements OnModuleInit {
  private readonly logger = new Logger(VideoIntelService.name);
  private adapter: CollectorAdapter;

  constructor(
    private readonly db: StorageService,
    private readonly jobs: JobsService,
    private readonly ai: AiService,
    private readonly seed: SeedFixtureAdapter,
    private readonly upstream: UpstreamApiAdapter,
  ) {
    // P0 默认离线种子；配置上游后走上游 API
    this.adapter = this.upstream.configured ? this.upstream : this.seed;
    this.logger.log(`采集适配器: ${this.adapter.name}`);
  }

  onModuleInit() {
    // StorageService.onModuleInit 先于本模块执行，此时 db 已就绪
    try {
      this.ensureSeedMeta();
    } catch (e) {
      this.logger.warn(`种子初始化失败: ${(e as Error).message}`);
    }
  }

  private ensureSeedMeta() {
    const ws = 'f4a0b135053e435cbc28156140a8c8a2';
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

  private saveItems(ws: string, items: VideoItem[], source: string) {
    let added = 0;
    for (const v of items) {
      const exists = this.db.get('SELECT id FROM video_intel WHERE workspace_id=? AND aweme_id=?', ws, v.aweme_id);
      if (exists) continue;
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
    const rows = this.db.all('SELECT * FROM video_intel WHERE workspace_id=? ORDER BY fetched_at DESC, created_at DESC', ws);
    const items = rows.map((r) => this.rowToItem(r));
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
      adapter: this.adapter.name,
      updated_at: now(),
    };
  }

  private startFetch(ws: string, source: string, label: string, run: () => Promise<any>) {
    const job = this.jobs.enqueue({
      workspaceId: ws,
      type: 'collection' as any,
      label,
      credits: 0,
      payload: { video_intel_source: source },
      run: async () => {
        const items = await run();
        return this.saveItems(ws, Array.isArray(items) ? items : [items], source);
      },
    });
    return { job_id: job.id };
  }

  fetchHotBoard(ws: string, body: any) {
    const max = Math.min(50, Number(body?.max_items ?? 10));
    return this.startFetch(ws, 'hot_board', `视频情报 · 今日热门（${max}）`, () => this.adapter.fetchHotBoard(max));
  }

  fetchKeywords(ws: string, body: any) {
    const kws: string[] = Array.isArray(body?.keywords) ? body.keywords : [];
    const max = Math.min(50, Number(body?.max_items ?? 10));
    return this.startFetch(ws, 'keyword', `视频情报 · 关键词（${kws.join('/')}）`, () => this.adapter.fetchByKeywords(kws, max));
  }

  fetchAccounts(ws: string, body: any) {
    const ids: string[] = Array.isArray(body?.account_ids) ? body.account_ids.map(String) : [];
    const max = Math.min(50, Number(body?.max_items ?? 10));
    return this.startFetch(ws, 'account', `视频情报 · 跟踪账号（${ids.length}）`, () => this.adapter.fetchByAccounts(ids, max));
  }

  fetchUrl(ws: string, body: any) {
    const url = String(body?.url ?? '').trim();
    if (!url) throw new Error('url 不能为空');
    return this.startFetch(ws, 'url', `视频情报 · 粘贴链接`, () => this.adapter.fetchByUrl(url));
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
    let text = await this.ai.chat(prompt, '你是短视频内容分析助手，输出简洁中文摘要。');
    if (!text) text = `【演示摘要】${v.title} —— 围绕 ${JSON.parse(v.hashtags || '[]').join('、') || '相关主题'} 展开，展示了一套可落地的方法与思路。`;
    this.db.run('UPDATE video_intel SET summary=?, status=? WHERE id=?', text, v.status === 'new' ? 'summarized' : v.status, vid);
    return { summary: text };
  }

  async breakdown(ws: string, vid: string) {
    const v = this.video(ws, vid);
    if (v.breakdown) return { breakdown: v.breakdown };
    const prompt = `请拆解以下抖音视频的选题结构：开场钩子、内容结构、爆款要素、可复用选题角度。\n标题：${v.title}\n话题：${v.hashtags}`;
    let text = await this.ai.chat(prompt, '你是短视频编导，输出结构化中文拆解。');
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

  cover(ws: string, vid: string) {
    const v = this.video(ws, vid);
    return { url: v.cover_url, title: v.title };
  }
}
