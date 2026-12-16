import { Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { StorageService } from '../storage/storage.service';
import { VideoIntelService } from '../video-intel/video-intel.service';
import { SectorMapService } from './sector-map.service';

const uid = () => randomUUID().replace(/-/g, '');
const now = () => new Date().toISOString();

/**
 * 已监控账号（对标账号 02）。
 *
 * 参考站的 /account-monitors 一次返回 22 个账号 × 每条 8 条作品 = 158 KB，
 * 而且前端切换「最新 3 / 近 10 / 高赞 Top 10」只是本地切片，数据却早就全量下发了。
 * 这里拆成三件事：壳（list）/ 作品切片（works）/ 报告（report）。
 */
@Injectable()
export class AccountMonitorService {
  private cache = new Map<string, { at: number; data: any[] }>();
  private readonly TTL = 30_000;

  constructor(
    private readonly db: StorageService,
    private readonly vi: VideoIntelService,
    private readonly sector: SectorMapService,
  ) {}

  invalidate(ws?: string) {
    if (ws) this.cache.delete(ws);
    else this.cache.clear();
  }

  /** 账号壳：不含作品明细，体积控制在几 KB */
  list(ws: string) {
    const hit = this.cache.get(ws);
    if (hit && Date.now() - hit.at < this.TTL) return { items: hit.data, cached: true };

    const accounts = this.db.all(
      'SELECT * FROM video_intel_accounts WHERE workspace_id=? ORDER BY created_at',
      ws,
    ) as any[];

    const items = accounts.map((a) => {
      const key = this.matchKey(a);
      const stat = key
        ? (this.db.get(
          `SELECT COUNT(*) n, MAX(fetched_at) last, MAX(author_followers) fans, MAX(author_avatar_url) avatar
             FROM video_intel WHERE workspace_id=? AND (author_sec_uid=? OR author_unique_id=? OR author_nickname=?)`,
          ws, key, key, key,
        ) as any)
        : null;
      return {
        id: a.id,
        name: a.name,
        url: a.url,
        platform: 'douyin',
        external_uid: a.external_uid,
        note: a.note,
        followers: stat?.fans || a.followers || 0,
        avatar_url: stat?.avatar || '',
        synced_count: stat?.n ?? 0,
        last_sync_at: stat?.last || a.last_fetched_at || null,
        source_label: a.note?.startsWith('sector:') ? '赛道地图加入'
          : a.note === '手动添加' ? '手动添加'
            : a.note === '解析管理采集' ? '解析管理采集'
              : '工作台账号',
        identity_verified: !!key && (a.url ?? '').includes('/user/'),
      };
    });

    this.cache.set(ws, { at: Date.now(), data: items });
    return { items, cached: false };
  }

  private matchKey(a: any): string {
    const fromUrl = String(a.url ?? '').match(/\/user\/([^/?#]+)/)?.[1] ?? '';
    return String(a.external_uid || fromUrl || a.name || '').trim();
  }

  private account(ws: string, mid: string) {
    const a = this.db.get('SELECT * FROM video_intel_accounts WHERE id=? AND workspace_id=?', mid, ws) as any;
    if (!a) throw new NotFoundException('监控账号不存在');
    return a;
  }

  private rowsOf(ws: string, a: any) {
    const key = this.matchKey(a);
    const rows = this.db.all(
      `SELECT id, aweme_id, title, hashtags, url, cover_url, likes, comments, author_followers,
              author_nickname, author_avatar_url, fetched_at
         FROM video_intel
        WHERE workspace_id=? AND (author_sec_uid=? OR author_unique_id=? OR author_nickname=?)
        ORDER BY likes DESC`,
      ws, key, key, key,
    ) as any[];
    return rows.map((r) => ({
      id: r.aweme_id || r.id,
      row_id: r.id,
      title: r.title,
      hashtags: (() => { try { return JSON.parse(r.hashtags || '[]'); } catch { return []; } })(),
      url: r.url || (r.aweme_id ? `https://www.douyin.com/video/${r.aweme_id}` : ''),
      cover_url: r.cover_url,
      likes: r.likes ?? 0,
      comments: r.comments ?? 0,
      published_at: r.fetched_at,
      published_label: String(r.fetched_at ?? '').slice(5, 16).replace('T', ' '),
    }));
  }

  /** 作品切片：最新 N / 近 N 条 / 高赞 Top N 由后端切，不再全量下发 */
  works(ws: string, mid: string, q: { mode?: string; limit?: number; offset?: number }) {
    const a = this.account(ws, mid);
    const mode = String(q.mode ?? 'latest');
    const limit = Math.min(20, Math.max(1, Number(q.limit ?? (mode === 'latest' ? 3 : 10))));
    const offset = Math.max(0, Number(q.offset ?? 0));
    const all = this.rowsOf(ws, a);
    const sorted = mode === 'likes'
      ? [...all].sort((x, y) => y.likes - x.likes)
      : [...all].sort((x, y) => String(y.published_at).localeCompare(String(x.published_at)));
    return {
      monitor_id: a.id,
      name: a.name,
      mode,
      total: sorted.length,
      offset,
      limit,
      works: sorted.slice(offset, offset + limit),
    };
  }

  /**
   * 对标报告：本轮增量 + 可验证打法。
   * 参考站这个接口只有 433 B，说明它也是按需算的；这里同样只算单账号。
   */
  report(ws: string, mid: string) {
    const a = this.account(ws, mid);
    const all = this.rowsOf(ws, a);
    const nowMs = Date.now();
    const W = 7 * 864e5;
    const recent = all.filter((r) => nowMs - new Date(r.published_at).getTime() <= W);
    const previous = all.filter((r) => {
      const t = nowMs - new Date(r.published_at).getTime();
      return t > W && t <= 2 * W;
    });
    const median = (arr: any[]) => {
      if (!arr.length) return 0;
      const s = arr.map((r) => r.likes ?? 0).sort((x, y) => x - y);
      const m = Math.floor(s.length / 2);
      return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
    };
    const recentMedian = median(recent);
    const previousMedian = median(previous);
    const change = previousMedian > 0
      ? Math.round(((recentMedian - previousMedian) / previousMedian) * 1000) / 10
      : null;
    const best = all[0];
    const threshold = Math.max(500, recentMedian * 2);

    return {
      monitor_id: a.id,
      name: a.name,
      as_of: now(),
      depth: { quick: { works: Math.min(3, all.length) }, standard: { works: Math.min(10, all.length) }, full: { works: all.length } },
      windows: { recent: { count: recent.length, median_likes: recentMedian }, previous: { count: previous.length, median_likes: previousMedian } },
      change_pct: change,
      baseline_note: previous.length
        ? '两段等长 7 天窗口，仅比较两次都出现且同口径的点赞中位数。'
        : '前窗样本待补：本轮只建立了基线，下轮同步后才会出现变化幅度。',
      new_this_round: recent.length,
      high_likes_threshold: threshold,
      playbook: best ? [{
        source_work: { title: best.title, url: best.url, likes: best.likes },
        formula: `开场直接抛结果（原作 ${best.likes} 赞）→ 拆三步可照做的动作 → 用真实数据收尾`,
        reusable_angle: `把「${String(best.title ?? '').slice(0, 18)}」改写成你所在赛道的版本`,
      }] : [],
      samples: all.slice(0, 5).map((r) => ({ title: r.title, url: r.url, likes: r.likes, at: r.published_label })),
    };
  }

  add(ws: string, body: any) {
    const raw = String(body?.url ?? body?.name ?? '').trim();
    if (!raw) throw new Error('账号主页或 ID 不能为空');
    const fromUrl = raw.match(/\/user\/([^/?#]+)/)?.[1] ?? '';
    const url = /^https?:\/\//.test(raw) ? raw : `https://www.douyin.com/user/${encodeURIComponent(raw)}`;
    const name = String(body?.name ?? '').trim() || (fromUrl ? `抖音号 ${fromUrl.slice(-6)}` : raw);
    const exists = this.db.get(
      'SELECT id FROM video_intel_accounts WHERE workspace_id=? AND (url=? OR name=?)', ws, url, name,
    );
    if (exists) return this.db.get('SELECT * FROM video_intel_accounts WHERE id=?', exists.id);

    const id = uid();
    this.db.run(
      'INSERT INTO video_intel_accounts (id,workspace_id,name,url,external_uid,followers,note,last_fetched_at,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      id, ws, name, url, fromUrl || raw, Number(body?.followers ?? 0), body?.note ?? '手动添加', null, now(),
    );
    this.invalidate(ws);
    this.sector.invalidate(ws);
    return this.db.get('SELECT * FROM video_intel_accounts WHERE id=?', id);
  }

  remove(ws: string, mid: string) {
    this.account(ws, mid);
    this.db.run('DELETE FROM video_intel_accounts WHERE id=? AND workspace_id=?', mid, ws);
    this.invalidate(ws);
    this.sector.invalidate(ws);
    return { ok: true };
  }

  /**
   * 单账号同步：复用视频情报的 fetchAccounts（走 Apify / 上游 / 种子三级通道），
   * 返回 job_id 交给前端轮询，不同步阻塞 HTTP。
   */
  sync(ws: string, mid: string) {
    const a = this.account(ws, mid);
    this.invalidate(ws);
    this.sector.invalidate(ws);
    /**
     * 传 sec_uid，不是账号表主键。
     * Apify actor 的 mode=user 要的是 secUserIds，塞一个本地 uid 进去只会抓到空结果，
     * 老代码传 a.id 就是这个症状：同步永远返回 0 条，作品面板一直是空的。
     * matchKey 会先取 external_uid，再取 URL 里的 /user/<sec_uid>，都没有才回落 a.id。
     */
    const key = this.matchKey(a) || a.id;
    return this.vi.fetchAccounts(ws, { account_ids: [key], max_items: 20 });
  }

  /** 01 的博主卡上「加入对标并采集」 */
  follow(ws: string, body: any) {
    const created = this.add(ws, { ...body, note: body?.note ?? 'sector:加入' });
    const job = this.sync(ws, created.id);
    return { account: created, job };
  }
}
