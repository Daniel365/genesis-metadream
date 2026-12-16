import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Request, Response } from 'express';
import { request } from '../common/net';
import { StorageService } from '../storage/storage.service';
import { ResolvedFormat, ResolvedMedia, extractUrl, platformOf, resolveMedia } from './resolvers';

const now = () => new Date().toISOString();
const uid = () => createHash('md5').update(`${Date.now()}-${Math.random()}`).digest('hex');

const FORMAT_LABEL: Record<string, string> = {
  douyin: '抖音', tiktok: 'TikTok', xiaohongshu: '小红书', bilibili: 'B站', kuaishou: '快手',
  weibo: '微博', youtube: 'YouTube', x: 'X', instagram: 'Instagram', other: '其他站点',
};

/** 下载任务：解析后立刻建，后台拉原片，前端轮询 status */
export interface ResourceTask {
  id: string;
  workspace_id: string | null;
  url: string;
  platform: string;
  title: string;
  author: string;
  cover_url: string;
  duration: number | null;
  aweme_id: string;
  /** 用户点的那一档（1080p / 720p …） */
  quality: string;
  video_url: string;
  file_path: string;
  bytes: number;
  status: 'queued' | 'running' | 'done' | 'error';
  progress: number;
  error: string;
  created_at: string;
  updated_at: string;
}

/**
 * 资源模块：把作品链接解析成无水印原片，下载到本机并管理下载记录。
 *
 * 为什么落到本机文件而不是只给直链：
 * 抖音 CDN 的 play 端点要带 Referer 与手机 UA，浏览器直连会 403，
 * 且签名地址几小时后就失效。落成本地文件后，预览、下载、再导入素材库都走自己的端点。
 */
@Injectable()
export class ResourcesService {
  private readonly logger = new Logger(ResourcesService.name);
  private dir: string;
  /** 解析结果短期缓存：同一个链接反复点「解析」不必重复打上游 */
  private cache = new Map<string, { at: number; data: ResolvedMedia }>();
  private inflight = new Set<string>();

  constructor(private readonly db: StorageService) {
    const base = process.env.DATABASE_PATH
      ? path.dirname(path.resolve(process.env.DATABASE_PATH))
      : path.resolve(__dirname, '../../data');
    this.dir = path.join(base, 'resources');
    fs.mkdirSync(this.dir, { recursive: true });
  }

  /** 前端展示用的平台清单 */
  platforms() {
    return Object.entries(FORMAT_LABEL).map(([key, label]) => ({ key, label }));
  }

  async resolve(input: string, ws?: string) {
    const url = extractUrl(String(input ?? ''));
    if (!url) throw new BadRequestException('请粘贴作品链接');
    const hit = this.cache.get(url);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) return { ...hit.data, cached: true };
    const data = await resolveMedia(url);
    this.cache.set(url, { at: Date.now(), data });
    // 解析记录落库：用户解析过的东西不该在刷新后消失
    try {
      this.db.run(
        `INSERT INTO resource_resolves (id,workspace_id,url,platform,title,author,cover_url,duration,video_url,payload,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        uid(), ws ?? null, data.url, data.platform, data.title, data.author, data.cover_url,
        data.duration, data.video_url, JSON.stringify(data), now(),
      );
    } catch (e) {
      this.logger.warn(`解析记录落库失败: ${(e as Error).message}`);
    }
    return { ...data, cached: false };
  }

  listResolves(ws: string | undefined, limit = 30) {
    const rows = (ws
      ? this.db.all('SELECT * FROM resource_resolves WHERE workspace_id=? ORDER BY created_at DESC LIMIT ?', ws, limit)
      : this.db.all('SELECT * FROM resource_resolves ORDER BY created_at DESC LIMIT ?', limit)) as any[];
    return rows.map((r) => ({
      id: r.id,
      url: r.url,
      platform: r.platform,
      title: r.title,
      author: r.author,
      cover_url: r.cover_url,
      duration: r.duration,
      created_at: r.created_at,
      data: r.payload ? JSON.parse(r.payload) : null,
    }));
  }

  /** 解析后挑一档下载：quality 对应 formats 里的 label */
  async startDownload(body: any, ws?: string) {
    const url = extractUrl(String(body?.url ?? ''));
    if (!url) throw new BadRequestException('url 不能为空');
    const id = uid();
    const quality = String(body?.quality ?? '').trim();
    const row: ResourceTask = {
      id,
      workspace_id: ws ?? null,
      url,
      platform: platformOf(url),
      title: String(body?.title ?? '').trim(),
      author: String(body?.author ?? '').trim(),
      cover_url: String(body?.cover_url ?? '').trim(),
      duration: Number(body?.duration) || null,
      aweme_id: String(body?.aweme_id ?? '').trim(),
      quality: quality || '原画',
      video_url: String(body?.video_url ?? '').trim(),
      file_path: '',
      bytes: 0,
      status: 'queued',
      progress: 0,
      error: '',
      created_at: now(),
      updated_at: now(),
    };
    this.saveTask(row);
    void this.runDownload(id, String(body?.video_url ?? ''), quality);
    return row;
  }

  private saveTask(t: ResourceTask) {
    t.updated_at = now();
    this.db.run(
      `INSERT INTO resource_downloads
        (id,workspace_id,url,platform,title,author,cover_url,duration,aweme_id,quality,video_url,file_path,bytes,status,progress,error,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
        title=excluded.title,author=excluded.author,cover_url=excluded.cover_url,duration=excluded.duration,
        aweme_id=excluded.aweme_id,quality=excluded.quality,video_url=excluded.video_url,file_path=excluded.file_path,
        bytes=excluded.bytes,status=excluded.status,progress=excluded.progress,error=excluded.error,updated_at=excluded.updated_at`,
      t.id, t.workspace_id, t.url, t.platform, t.title, t.author, t.cover_url, t.duration, t.aweme_id,
      t.quality, t.video_url, t.file_path, t.bytes, t.status, t.progress, t.error, t.created_at, t.updated_at,
    );
  }

  private rowToTask(r: any): ResourceTask {
    return {
      id: r.id,
      workspace_id: r.workspace_id,
      url: r.url,
      platform: r.platform,
      title: r.title,
      author: r.author,
      cover_url: r.cover_url,
      duration: r.duration,
      aweme_id: r.aweme_id,
      quality: r.quality,
      video_url: r.video_url,
      file_path: r.file_path,
      bytes: Number(r.bytes ?? 0),
      status: r.status,
      progress: Number(r.progress ?? 0),
      error: r.error,
      created_at: r.created_at,
      updated_at: r.updated_at,
    };
  }

  /**
   * 拉原片到本地。抖音 CDN 校验 Referer / UA，必须带手机 UA + douyin Referer；
   * 进度按 content-length 回写，前端能看到真实的百分比而不是假动画。
   */
  private async runDownload(id: string, url: string, quality: string) {
    const key = `${id}`;
    if (this.inflight.has(key)) return;
    this.inflight.add(key);
    const row = this.getTask(id);
    const upd = (patch: Partial<ResourceTask>) => {
      Object.assign(row, patch);
      this.saveTask(row);
    };
    try {
      if (!/^https?:\/\//.test(url)) throw new Error('没有可下载的地址，请先解析链接');
      upd({ status: 'running', progress: 1, error: '' });
      const platform = row.platform;
      const headers: Record<string, string> = {
        'user-agent': platform === 'douyin'
          ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
          : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        accept: '*/*',
      };
      if (platform === 'douyin') headers.referer = 'https://www.douyin.com/';
      else if (platform === 'bilibili') headers.referer = 'https://www.bilibili.com/';
      else if (platform === 'xiaohongshu') headers.referer = 'https://www.xiaohongshu.com/';

      const res = await request(url, { headers, timeoutMs: 120_000 });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`上游返回 HTTP ${res.status}${body ? `：${body.slice(0, 120)}` : ''}`);
      }
      const ext = /mpegurl|m3u8/i.test(String(res.headers['content-type'] ?? '')) ? 'm3u8'
        : /audio\//i.test(String(res.headers['content-type'] ?? '')) ? 'm4a' : 'mp4';
      const total = Number(res.headers['content-length'] ?? 0) || 0;
      const safe = (String(row.title || row.aweme_id || 'video').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40) || 'video');
      const file = path.join(this.dir, `${row.id}-${safe}-${quality.replace(/\s+/g, '')}.${ext}`);
      const out = fs.createWriteStream(file);
      let received = 0;
      let lastTick = 0;
      await new Promise<void>((resolve, reject) => {
        res.body.on('data', (chunk: Buffer) => {
          received += chunk.length;
          const t = Date.now();
          if (t - lastTick > 500) {
            lastTick = t;
            upd({ progress: total ? Math.min(99, Math.round((received / total) * 100)) : Math.min(95, Math.round(received / (2 * 1024 * 1024))) });
          }
        });
        res.body.on('error', reject);
        out.on('error', reject);
        out.on('finish', resolve);
        res.body.pipe(out);
      });
      const bytes = fs.statSync(file).size;
      if (!bytes) throw new Error('下载内容为空');
      upd({ status: 'done', progress: 100, bytes, file_path: file });
      this.logger.log(`资源下载完成 ${row.title || row.id} · ${(bytes / 1024 / 1024).toFixed(1)}MB → ${path.basename(file)}`);
    } catch (e) {
      upd({ status: 'error', error: (e as Error).message });
      this.logger.warn(`资源下载失败(${url.slice(0, 60)}): ${(e as Error).message}`);
    } finally {
      this.inflight.delete(key);
    }
  }

  private getTask(id: string): ResourceTask {
    const r = this.db.get('SELECT * FROM resource_downloads WHERE id=?', id);
    if (!r) throw new NotFoundException('下载任务不存在');
    return this.rowToTask(r);
  }

  list(ws: string | undefined, limit = 50) {
    const rows = (ws
      ? this.db.all('SELECT * FROM resource_downloads WHERE workspace_id=? ORDER BY created_at DESC LIMIT ?', ws, limit)
      : this.db.all('SELECT * FROM resource_downloads ORDER BY created_at DESC LIMIT ?', limit)) as any[];
    return rows.map((r) => this.rowToTask(r));
  }

  status(id: string) {
    return this.getTask(id);
  }

  remove(id: string) {
    const row = this.getTask(id);
    if (row.file_path) { try { fs.unlinkSync(row.file_path); } catch { /* 文件已不在 */ } }
    this.db.run('DELETE FROM resource_downloads WHERE id=?', id);
    return { ok: true, id };
  }

  private fileOf(id: string): { row: ResourceTask; file: string } {
    const row = this.getTask(id);
    if (row.status !== 'done' || !row.file_path) throw new NotFoundException('该任务还没有可用的文件');
    if (!fs.existsSync(row.file_path)) throw new NotFoundException('本地文件已被清理，请重新下载');
    return { row, file: row.file_path };
  }

  /**
   * 内置播放：本地文件按 Range 分片回传。
   * 开放式 `bytes=0-` 收敛成定长分片（与视频情报的媒体透传同一策略），
   * 否则浏览器一上来要整段 8MB，首帧要等好几秒。
   */
  stream(id: string, req: Request, res: Response) {
    const { file } = this.fileOf(id);
    const ext = path.extname(file);
    if (ext === '.m3u8') throw new BadRequestException('该档是 HLS 分段流，请用「下载到本机」取回后再播放');
    const stat = fs.statSync(file);
    const raw = String(req.headers.range ?? '');
    const m = /^bytes=(\d+)-(\d*)$/.exec(raw.trim());
    const start = m ? Number(m[1]) : 0;
    const end = m && m[2] !== ''
      ? Math.min(Number(m[2]), stat.size - 1)
      : Math.min(start + 512 * 1024 - 1, stat.size - 1);
    if (start >= stat.size) {
      res.status(416).setHeader('content-range', `bytes */${stat.size}`);
      return res.end();
    }
    res.status(m ? 206 : 200);
    res.setHeader('content-type', ext === '.mp4' ? 'video/mp4' : ext === '.m4a' ? 'audio/mp4' : 'application/octet-stream');
    res.setHeader('accept-ranges', 'bytes');
    res.setHeader('content-length', String(end - start + 1));
    if (m) res.setHeader('content-range', `bytes ${start}-${end}/${stat.size}`);
    fs.createReadStream(file, { start, end }).pipe(res);
  }

  /** 下载到本机：浏览器另存为 */
  serve(id: string, res: Response) {
    const { row, file } = this.fileOf(id);
    const name = `${(row.title || row.aweme_id || 'video').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60)}.${path.extname(file).replace('.', '') || 'mp4'}`;
    res.setHeader('content-type', path.extname(file) === '.mp4' ? 'video/mp4' : 'application/octet-stream');
    res.setHeader('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.setHeader('content-length', String(fs.statSync(file).size));
    fs.createReadStream(file).pipe(res);
  }
}
