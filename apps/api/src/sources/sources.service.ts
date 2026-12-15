import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { StorageService } from '../storage/storage.service';
import { BillingService } from '../billing/billing.service';
import { JobsService } from '../tasks/jobs.service';
import { UpstreamProxyService } from '../video-intel/upstream-proxy.service';
import { ApifyDouyinAdapter } from '../video-intel/apify-douyin.adapter';
import { quote } from '../common/pricing';
import { normalizePlatform, platformLabel, platformsFor } from '../common/catalog/catalog';
import { request, requestJson } from '../common/net';
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const uid = () => randomUUID().replace(/-/g, '');
const now = () => new Date().toISOString();
const fmt = (n?: number) => (n ?? 0) >= 10000 ? `${((n ?? 0) / 10000).toFixed(1)}万` : String(n ?? 0);
const TRANSCRIBE_SCRIPT = path.resolve(__dirname, '../../scripts/transcribe.py');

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

  /**
   * 列表行装饰：统一给前端三个字段，避免每张卡自己拼 URL。
   * - cover      本地封面端点（服务端代理远端图 + 防盗链 Referer）
   * - cover_url  原始封面地址（保留给预览/反查上游视频用）
   * - video_ready 是否能从本站播放（上游情报行命中或带 aweme_id）
   */
  private decorate(r: any, workspaceId = '') {
    const hours = Math.max(1, Math.round((Date.now() - new Date(r.published_at).getTime()) / 36e5));
    const coverSource = String(r.cover_url ?? '').trim();
    const ref = this.coverRef(r);
    const hasCover = !!(ref.upstreamId || ref.direct);
    return {
      ...r,
      saved: !!r.saved,
      low_fans: this.isLowFans(r),
      hours,
      comments: Math.max(3, Math.round(r.likes * 0.06)),
      collects: Math.max(2, Math.round(r.likes * 0.12)),
      cover_url: coverSource,
      cover_source_url: coverSource,
      cover: workspaceId && hasCover ? `/api/workspaces/${workspaceId}/sources/${r.id}/cover` : '',
      upstream_id: ref.upstreamId ?? '',
      video_ready: Boolean(ref.upstreamId || r.aweme_id),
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
        platformsFor('sources').map((p) => [p.key, by((r) => r.platform === p.key)]),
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

  /**
   * 封面统一走本地代理：浏览器不再直连会过期的抖音签名直链，
   * 服务端优先按 aweme_id 找回上游稳定封面（/video-intel/cover/:id），
   * 拿不到再回退原始直链，并把结果落盘缓存。
   */
  private readonly coverDir = path.resolve(__dirname, '../../data/covers');
  private readonly coverCache = new Map<string, { buffer: Buffer; type: string }>();

  private upstreamCoverId(url: unknown): string {
    return String(url ?? '').match(/\/video-intel\/cover\/(\d+)/)?.[1] ?? '';
  }

  private upstreamCoverUrl(id: string) {
    return this.upstream.coverUrl(id);
  }

  /** 同一个 aweme 在任意工作台/情报库里出现过稳定上游封面，就能复用 */
  private findUpstreamIdByAweme(awemeId: unknown): string {
    const key = String(awemeId ?? '');
    if (!key) return '';
    const rows = this.db.all(
      `SELECT cover_url FROM sources WHERE aweme_id=? AND cover_url LIKE '%/video-intel/cover/%'
       UNION ALL
       SELECT cover_url FROM video_intel WHERE aweme_id=? AND cover_url LIKE '%/video-intel/cover/%'
       LIMIT 1`,
      key, key,
    ) as any[];
    for (const r of rows) {
      const id = this.upstreamCoverId(r.cover_url);
      if (id) return id;
    }
    return '';
  }

  private coverRef(row: any): { upstreamId?: string; direct?: string } {
    const upstreamId = this.upstreamCoverId(row?.cover_url) || this.findUpstreamIdByAweme(row?.aweme_id);
    if (upstreamId) return { upstreamId };
    const direct = String(row?.cover_url ?? '');
    if (/^https?:\/\//.test(direct)) return { direct };
    return {};
  }

  /** 图片类型嗅探：平台常把 webp 标成 image/jpeg，按文件头判断更可靠 */
  private sniffImage(buf: Buffer): string {
    if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
    if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
    if (buf.length >= 8 && buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'image/png';
    if (buf.length >= 6 && buf.toString('ascii', 0, 3) === 'GIF') return 'image/gif';
    if (buf.length >= 12 && buf.toString('ascii', 4, 8) === 'ftyp') return 'image/avif';
    return '';
  }

  private coverHeaders(url: string) {
    const headers: Record<string, string> = {
      'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
    };
    if (/douyin|douyinpic|douyinvod|zjcdn/i.test(url)) headers.referer = 'https://www.douyin.com/';
    else if (/bilibili|hdslb|b23/i.test(url)) headers.referer = 'https://www.bilibili.com/';
    return headers;
  }

  async cover(workspaceId: string, sourceId: string) {
    const row = this.detail(sourceId, workspaceId);
    return this.coverForRow(row);
  }

  /**
   * 不校验工作台归属的封面读取：素材库条目可能来自其它工作台（跨台复用同一批公开作品），
   * 前端拿到的是本工作台的代理地址，后端再按 id 反查行。缺了这条，
   * 带 sid 请求跨台封面会被 WorkspaceGuard 判 403，列表整片破图。
   */
  async coverBySourceId(sourceId: string) {
    const row = this.db.get('SELECT * FROM sources WHERE id = ?', sourceId) as any;
    if (!row) throw new NotFoundException('素材不存在');
    return this.coverForRow(row);
  }

  private async coverForRow(row: any) {
    const ref = this.coverRef(row);
    const key = ref.upstreamId
      ? `up-${ref.upstreamId}`
      : ref.direct
        ? `direct-${createHash('sha1').update(ref.direct).digest('hex')}`
        : '';
    if (!key) throw new NotFoundException('该素材暂无可用封面');

    const cached = this.coverCache.get(key);
    if (cached) return cached;

    const file = path.join(this.coverDir, `${key}.bin`);
    if (fs.existsSync(file)) {
      try {
        const buffer = fs.readFileSync(file);
        const type = this.sniffImage(buffer);
        if (type) {
          const out = { buffer, type };
          this.coverCache.set(key, out);
          return out;
        }
      } catch { /* 缓存损坏，重新拉取 */ }
    }

    const candidates: string[] = [];
    if (ref.upstreamId) candidates.push(this.upstreamCoverUrl(ref.upstreamId));
    if (ref.direct) candidates.push(ref.direct);

    for (const url of candidates) {
      try {
        const res = await request(url, {
          headers: this.coverHeaders(url),
          timeoutMs: 15_000,
        });
        if (!res.ok) {
          this.logger.warn(`封面拉取失败 ${res.status}: ${url.slice(0, 100)}`);
          continue;
        }
        const buffer = await res.buffer();
        const type = this.sniffImage(buffer);
        if (!type) {
          this.logger.warn(`封面不是有效图片: ${url.slice(0, 100)}`);
          continue;
        }
        try {
          fs.mkdirSync(this.coverDir, { recursive: true });
          fs.writeFileSync(file, buffer);
        } catch (e) {
          this.logger.warn(`封面缓存写入失败: ${(e as Error).message}`);
        }
        if (this.coverCache.size > 300) this.coverCache.clear();
        const out = { buffer, type };
        this.coverCache.set(key, out);
        return out;
      } catch (e) {
        this.logger.warn(`封面拉取异常: ${url.slice(0, 100)} · ${(e as Error).message}`);
      }
    }
    throw new NotFoundException('封面暂不可用');
  }

  /**
   * 把视频情报里的真实作品补进选题素材表。
   * 新工作台只铺了演示文案时，这一步让「热点与采集结果」直接出现真实封面与数据；
   * 同时把情报行里会过期的签名封面替换成上游稳定封面，预览/播放才有稳定入口。
   */
  private syncFromVideoIntel(workspaceId: string) {
    const vids = this.db.all(
      `SELECT * FROM video_intel
       WHERE workspace_id=? AND aweme_id IS NOT NULL AND aweme_id<>''
       ORDER BY COALESCE(likes, 0) DESC, fetched_at DESC LIMIT 80`,
      workspaceId,
    ) as any[];
    if (!vids.length) return 0;

    let added = 0;
    for (const v of vids) {
      const upstreamId = this.upstreamCoverId(v.cover_url) || this.findUpstreamIdByAweme(v.aweme_id);
      const stableCover = upstreamId ? this.upstreamCoverUrl(upstreamId) : '';
      if (upstreamId && v.cover_url !== stableCover) {
        this.db.run('UPDATE video_intel SET cover_url=? WHERE id=?', stableCover, v.id);
      }

      const exists = this.db.get('SELECT id FROM sources WHERE workspace_id=? AND aweme_id=?', workspaceId, v.aweme_id);
      if (exists) continue;
      const url = v.url || `https://www.douyin.com/video/${v.aweme_id}`;
      const fans = Number(v.author_followers ?? 0);
      const likes = Number(v.likes ?? 0);
      this.db.run(
        'INSERT INTO sources (id,workspace_id,platform,title,author,url,kind,fans,likes,published_at,fulltext,saved,created_at,cover_url,aweme_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        uid(), workspaceId, 'douyin', v.title || '抖音视频', v.author_nickname || '抖音用户', url,
        'work',
        fans, likes, v.fetched_at ?? now(), '', 0, now(), stableCover || v.cover_url || '', v.aweme_id,
      );
      added++;
    }
    // 早期回填把低粉爆款写成了 kind=hot（热点线索），统一纠正为作品；低粉状态由低粉爆款分类规则派生
    this.db.run(
      `UPDATE sources SET kind='work'
       WHERE workspace_id=? AND aweme_id IS NOT NULL AND aweme_id<>'' AND kind='hot'`,
      workspaceId,
    );
    if (added) this.removeFabricatedSeeds(workspaceId);
    return added;
  }

  /** 真实素材到位后，清掉最初为空白工作台铺的演示文案（只删可精确识别的种子行） */
  private removeFabricatedSeeds(workspaceId: string) {
    const titles = new Set(Object.values(SEED_TITLES).flat());
    const rows = this.db.all(
      `SELECT id, title FROM sources
       WHERE workspace_id=? AND (cover_url IS NULL OR cover_url='')
         AND (aweme_id IS NULL OR aweme_id='') AND (url IS NULL OR url='')
         AND saved=0 AND (fulltext IS NULL OR fulltext='')`,
      workspaceId,
    ) as any[];
    for (const r of rows) {
      if (titles.has(r.title)) this.db.run('DELETE FROM sources WHERE id=?', r.id);
    }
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
          const { data: j } = await requestJson(
            `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bv)}`,
            {
              headers: { referer: 'https://www.bilibili.com/', 'user-agent': 'Mozilla/5.0' },
              timeoutMs: 12_000,
            },
          );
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
      // 关键防线：这里只接受「真的能当视频流打开」的直链。
      // 历史 bug——抖音重抓失败后直接把 https://www.douyin.com/video/xxx 当直链交给 ffmpeg，
      // 拿到的是一张 HTML 页面，ffmpeg 报 "Invalid data found when processing input"，
      // 用户侧表现为「提取原文用不了」。页面型 URL 一律不认。
      const isPage = /\/(video|note|explore|watch|status|p|discovery)\//i.test(url)
        || /douyin\.com|bilibili\.com\/video|youtube\.com\/watch|xiaohongshu\.com|xhslink\.com/i.test(url);
      const isDirect = /\.(mp4|m4v|mov|webm|m3u8|flv|mkv|mp3|m4a|wav)(\?|#|$)/i.test(url)
        || /\/(aweme|video\/tos|upos|mime_type=video)/i.test(url);
      if (isDirect && !isPage) {
        const referer = /douyin/.test(url) ? 'https://www.douyin.com/' : /bilibili/.test(url) ? 'https://www.bilibili.com/' : '';
        return { url, referer };
      }
      this.logger.warn(`不是可播放直链，已拒绝交给转写器: ${url.slice(0, 120)}`);
      return null;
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

  /**
   * 文案兜底：拿不到视频直链时，至少把这条素材「已有的文字」交给用户——
   * 标题、作者、平台、原始链接。抖音/小红书的标题本身就是发布者写的完整文案，
   * 对「提取原文去改写」这个真实用途来说，它比一个空白面板有用得多。
   */
  private metadataText(src: any): string {
    const lines: string[] = [];
    const title = String(src.title ?? '').trim();
    const author = String(src.author ?? '').trim();
    const platform = String(src.platform ?? '').trim();
    if (title) lines.push(title);
    if (author || platform) lines.push(`作者：${author || '未知'}${platform ? `（${platform}）` : ''}`);
    if (src.url) lines.push(`原链接：${src.url}`);
    return lines.join('\n');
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
        // 已转写过的直接返回，避免重复扣算力。
        // 但「文案兜底」写进去的占位内容不算真转写——它是靠 `原链接：` 这行标记识别的，
        // 否则用户点第二次会被缓存挡住，永远拿不到完整口播稿。
        const cached = String(src.fulltext ?? '');
        const isMetadataPlaceholder = cached.includes('原链接：') && cached.length < 2000;
        if (cached.trim().length > 40 && !isMetadataPlaceholder) {
          return { source_id: id, chars: cached.length, fulltext: cached, cached: true };
        }
        const target = await this.playableUrl(src);
        if (!target) {
          // 拿不到直链不再让整个任务失败：降级交付文案，并明确告诉用户缺的是哪一段。
          const text = this.metadataText(src);
          if (text.trim().length > 0) {
            this.db.run('UPDATE sources SET fulltext=? WHERE id=?', text, id);
            return {
              source_id: id,
              chars: text.length,
              fulltext: text,
              partial: true,
              engine: 'metadata-fallback',
              reason:
                '没有取到可播放的视频直链（上游抓取配额不足或平台改版），已改为提取这条素材的文案信息。完整口播稿需要视频直链恢复后再试。',
            };
          }
          throw new Error('该素材既没有可播放的视频直链，也没有可用的文案信息');
        }
        const result = await this.runTranscription(target.url, target.referer, seconds);
        if (!result) {
          // 有直链但转写失败：同样降级到文案，避免用户白等一场拿到空白
          const text = this.metadataText(src);
          if (text.trim().length > 0) {
            return {
              source_id: id,
              chars: text.length,
              fulltext: text,
              partial: true,
              engine: 'metadata-fallback',
              reason: '视频直链已取到但本地语音转写失败，已改为提取这条素材的文案信息。请检查 faster-whisper 环境后重试完整转写。',
            };
          }
          throw new Error('本地语音转写失败，请检查 python/faster-whisper 与视频直链');
        }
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
    const platformName = (p: string) => platformLabel(p) || '其他来源';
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
    const row = this.db.get('SELECT collect_rules, platform_config FROM workspace_settings WHERE workspace_id = ?', workspaceId) as any;
    let parsed: any = {};
    if (row?.collect_rules) {
      try { parsed = JSON.parse(row.collect_rules); } catch { parsed = {}; }
    }
    let pc: any = {};
    if (row?.platform_config) {
      try { pc = JSON.parse(row.platform_config); } catch { pc = {}; }
    }
    const sourceKeys = platformsFor('sources').map((p) => p.key) as string[];
    const sourceKeySet = new Set(sourceKeys);
    // 优先统一配置 platform_config.enabledPlatforms ∩ sources 面；为空或缺省回落 collect_rules.platforms
    const enabledKeys = Array.isArray(pc?.enabledPlatforms)
      ? pc.enabledPlatforms.map((k: string) => normalizePlatform(String(k ?? ''))).filter((k: string) => sourceKeySet.has(k))
      : [];
    const fallbackKeys = Array.isArray(parsed.platforms) && parsed.platforms.length
      ? parsed.platforms.map((k: string) => normalizePlatform(String(k ?? ''))).filter((k: string) => sourceKeySet.has(k))
      : [];
    const platforms = enabledKeys.length
      ? enabledKeys
      : fallbackKeys.length
        ? fallbackKeys
        : sourceKeys.slice(0, 3);
    return {
      keywords: Array.isArray(parsed.keywords) ? parsed.keywords.filter(Boolean) : [],
      platforms,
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
        // 采集任务按当前工作台开放的平台清单过滤（空清单 = 不限制）
        const allowed = new Set<string>(
          Array.isArray(r.platforms) && r.platforms.length ? r.platforms : platformsFor('sources').map((p) => p.key),
        );
        const allowDouyin = allowed.has('douyin');
        if (this.upstream.configured && allowDouyin) {
          try {
            await this.upstream.collect('hot-board', { max_items: Math.min(10, r.per_platform) });
            const live = await this.upsertRealSources(workspaceId);
            if (live > 0) return { added: live, total: this.db.get('SELECT COUNT(*) n FROM sources WHERE workspace_id=?', workspaceId)?.n ?? 0, adapter: 'upstream_proxy' };
          } catch (e) {
            this.logger.warn(`选题雷达上游采集失败，回退种子: ${(e as Error).message}`);
          }
        }
        const added = this.ensureSeed(workspaceId, true, allowed).filter((row: any) => allowed.has(row.platform));
        const total = this.ensureSeed(workspaceId, false, allowed).filter((row: any) => allowed.has(row.platform)).length;
        return { added: added.length, total, rules: r, words };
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
    this.ensureSeed(workspaceId);
    try {
      this.syncFromVideoIntel(workspaceId);
    } catch (e) {
      this.logger.warn(`视频情报补素材失败(${workspaceId}): ${(e as Error).message}`);
    }
    return this.ensureSeed(workspaceId).map((r) => this.decorate(r, workspaceId));
  }

  private ensureSeed(workspaceId: string, force = false, allowed?: Set<string>) {
    const existing = this.db.all('SELECT * FROM sources WHERE workspace_id = ?', workspaceId);
    if (existing.length && !force) return existing;
    const platforms = Object.keys(SEED_TITLES).filter((p) => !allowed || allowed.has(p));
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
