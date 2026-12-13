import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

const now = () => new Date().toISOString();

export type LibraryTaskType = 'import' | 'analysis' | 'render';
export type LibraryTaskStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled';

export type LibraryItemType = 'video' | 'image' | 'article' | 'post' | 'other';

export interface LibraryItem {
  id: number;
  title: string;
  url: string;
  source: string;
  type: LibraryItemType;
  author: string;
  cover: string;
  favorite: boolean;
  createdAt: string;
}

export interface LibraryTask {
  id: number;
  type: LibraryTaskType;
  name: string;
  status: LibraryTaskStatus;
  progress: number;
  createdAt: string;
  updatedAt: string;
  itemId?: number;
  error?: string;
}

@Injectable()
export class LibraryService {
  private items = new Map<number, LibraryItem>();
  private taskMap = new Map<number, LibraryTask>();
  private itemSeq = 0;
  private taskSeq = 0;
  private timers = new Map<number, ReturnType<typeof setTimeout>>();

  constructor() {
    this.seed();
  }

  private seed() {
    const DAY = 24 * 60 * 60 * 1000;
    const daysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString();
    const samples = [
      { title: 'AI 自媒体工作台如何搭建内容流水线', url: 'https://www.douyin.com/video/7300000000000000001', source: 'douyin', author: '生产力观察', favorite: true, at: daysAgo(0) },
      { title: '小红书爆款封面的 6 个公式', url: 'https://www.xiaohongshu.com/explore/abc001', source: 'xiaohongshu', author: '设计生长', favorite: false, at: daysAgo(0) },
      { title: '从 0 到 1 搭建个人 IP 的内容矩阵', url: 'https://www.douyin.com/video/7300000000000000002', source: 'douyin', author: '内容实验室', favorite: true, at: daysAgo(1) },
      { title: '公众号长文选题的底层方法', url: 'https://mp.weixin.qq.com/s/demo001', source: 'wechat', author: '.write 研习社', favorite: false, at: daysAgo(3) },
      { title: '短视频脚本结构拆解：前 3 秒决定完播', url: 'https://www.bilibili.com/video/BV1xx411c7mD', source: 'bilibili', author: '镜头语言', favorite: false, at: daysAgo(9) },
      { title: 'YouTube Shorts 的封面与标题实验', url: 'https://www.youtube.com/watch?v=demo0001', source: 'youtube', author: 'Growth Lab', favorite: true, at: daysAgo(18) },
      { title: '一条 X Thread 如何拆成 10 条内容', url: 'https://x.com/demo/status/10001', source: 'x', author: 'Content Ops', favorite: false, at: daysAgo(42) },
    ];
    samples.forEach((s) => {
      const item: LibraryItem = {
        id: ++this.itemSeq,
        title: s.title,
        url: s.url,
        source: s.source,
        author: s.author,
        cover: '',
        type: this.typeFromUrl(s.url, s.source),
        favorite: s.favorite,
        createdAt: s.at,
      };
      this.items.set(item.id, item);
    });
  }

  list(query: {
    q?: string;
    source?: string;
    type?: string;
    favorite?: string | boolean;
    range?: string;
    page?: string | number;
    pageSize?: string | number;
  }) {
    const q = String(query?.q ?? '').trim().toLowerCase();
    const sources = String(query?.source ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && s !== 'all');
    const sourceSet = new Set(sources);
    const types = String(query?.type ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && s !== 'all');
    const typeSet = new Set<LibraryItemType>(types as LibraryItemType[]);
    const fav = query?.favorite;
    const favoriteMode: 'all' | 'true' | 'false' =
      fav === true || fav === 'true' || fav === '1'
        ? 'true'
        : fav === false || fav === 'false' || fav === '0'
          ? 'false'
          : 'all';
    const rangeDays = query?.range === '7d' ? 7 : query?.range === '30d' ? 30 : 0;
    const rangeFrom = rangeDays ? Date.now() - rangeDays * 24 * 60 * 60 * 1000 : 0;
    const page = Math.max(1, Number(query?.page) || 1);
    const pageSize = Math.min(200, Math.max(1, Number(query?.pageSize) || 12));

    let list = [...this.items.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
    if (q) list = list.filter((item) =>
      item.title.toLowerCase().includes(q) ||
      item.author.toLowerCase().includes(q) ||
      item.url.toLowerCase().includes(q),
    );
    if (sourceSet.size) list = list.filter((item) => sourceSet.has(item.source));
    if (typeSet.size) list = list.filter((item) => typeSet.has(item.type));
    if (favoriteMode !== 'all') list = list.filter((item) => item.favorite === (favoriteMode === 'true'));
    if (rangeFrom) list = list.filter((item) => new Date(item.createdAt).getTime() >= rangeFrom);

    const total = list.length;
    return {
      items: list.slice((page - 1) * pageSize, page * pageSize),
      total,
      page,
      pageSize,
    };
  }

  importUrls(urls: string[]) {
    const clean = [...new Set((urls ?? []).map((u) => String(u ?? '').trim()).filter(Boolean))];
    if (!clean.length) throw new BadRequestException('urls 不能为空');
    const results = clean.map((url) => {
      const item: LibraryItem = {
        id: ++this.itemSeq,
        title: this.titleFromUrl(url),
        url,
        source: this.sourceFromUrl(url),
        author: '',
        cover: '',
        type: this.typeFromUrl(url),
        favorite: false,
        createdAt: now(),
      };
      this.items.set(item.id, item);
      const task = this.createTask('import', `导入素材 · ${item.title}`, item.id);
      this.runMockTask(task.id, item.id);
      return { taskId: task.id, itemId: item.id };
    });
    return { taskIds: results.map((r) => r.taskId), results };
  }

  private createTask(type: LibraryTaskType, name: string, itemId?: number): LibraryTask {
    const ts = now();
    const task: LibraryTask = {
      id: ++this.taskSeq,
      type,
      name,
      status: 'queued',
      progress: 0,
      createdAt: ts,
      updatedAt: ts,
      itemId,
    };
    this.taskMap.set(task.id, task);
    return task;
  }

  private runMockTask(taskId: number, itemId: number) {
    const tick = () => {
      const task = this.taskMap.get(taskId);
      if (!task || task.status === 'cancelled') return;
      if (task.status === 'queued') {
        task.status = 'running';
        task.progress = 25;
      } else {
        task.progress = Math.min(100, task.progress + 25);
      }
      task.updatedAt = now();
      const item = this.items.get(itemId);
      if (item && task.progress >= 50 && item.title.startsWith('导入作品')) {
        item.title = this.titleFromUrl(item.url);
      }
      if (task.progress >= 100) {
        task.status = 'done';
        this.timers.delete(taskId);
        return;
      }
      this.timers.set(taskId, setTimeout(tick, 700));
    };
    this.timers.set(taskId, setTimeout(tick, 400));
  }

  private titleFromUrl(url: string) {
    try {
      const u = new URL(url);
      const last = u.pathname.split('/').filter(Boolean).pop() ?? '';
      return decodeURIComponent(last).slice(0, 60) || `导入作品 ${u.hostname}`;
    } catch {
      return `导入作品 ${url.slice(0, 40)}`;
    }
  }

  private sourceFromUrl(url: string) {
    const host = (() => { try { return new URL(url).hostname; } catch { return ''; } })();
    if (host.includes('douyin')) return 'douyin';
    if (host.includes('xiaohongshu') || host.includes('xhslink')) return 'xiaohongshu';
    if (host.includes('weixin') || host.includes('wechat')) return 'wechat';
    if (host.includes('bilibili')) return 'bilibili';
    if (host.includes('youtube') || host.includes('youtu.be')) return 'youtube';
    if (host.includes('x.com') || host.includes('twitter')) return 'x';
    return 'other';
  }

  private typeFromUrl(url: string, fallbackSource?: string): LibraryItemType {
    const value = `${url} ${fallbackSource ?? ''}`.toLowerCase();
    if (/\.(png|jpe?g|gif|webp|avif|svg)(\?|$)/.test(value)) return 'image';
    if (value.includes('weixin') || value.includes('mp.weixin') || /\/article\//.test(value)) return 'article';
    if (value.includes('douyin') || value.includes('bilibili') || value.includes('youtube') || value.includes('youtu.be')) return 'video';
    if (value.includes('xiaohongshu') || value.includes('xhslink') || value.includes('x.com') || value.includes('twitter')) return 'post';
    return 'other';
  }

  tasks() {
    return [...this.taskMap.values()].sort((a, b) => b.id - a.id);
  }

  toggleFavorite(id: number) {
    const item = this.items.get(id);
    if (!item) throw new NotFoundException('素材不存在');
    item.favorite = !item.favorite;
    return item;
  }

  cancelTask(id: number) {
    const task = this.taskMap.get(id);
    if (!task) throw new NotFoundException('任务不存在');
    if (task.status === 'done' || task.status === 'error' || task.status === 'cancelled') return task;
    const timer = this.timers.get(id);
    if (timer) clearTimeout(timer);
    this.timers.delete(id);
    task.status = 'cancelled';
    task.updatedAt = now();
    return task;
  }

  remove(id: number) {
    if (!this.items.delete(id)) throw new NotFoundException('素材不存在');
    for (const [taskId, task] of this.taskMap) {
      if (task.itemId === id && (task.status === 'queued' || task.status === 'running')) this.cancelTask(taskId);
    }
    return { ok: true, id };
  }
}
