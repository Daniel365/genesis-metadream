import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { StorageService } from '../storage/storage.service';

export interface PluginSlot {
  section: 'flow' | 'studio' | 'resources';
  label: string;
  path: string;
  icon?: string;
  order?: number;
  badge?: string;
}

/** 表单类型：未知值也允许出现在 manifest 里，前端降级成只读展示。 */
export type PluginSettingKind =
  | 'string'
  | 'text'
  | 'number'
  | 'boolean'
  | 'select'
  | 'password'
  | 'path'
  | 'url';

export interface PluginSettingOption {
  label: string;
  value: string;
}

export interface PluginSetting {
  key: string;
  label: string;
  type: PluginSettingKind | string;
  default?: string | number | boolean;
  /** 兼容 string[] 与 {label,value}[] 两种写法 */
  options?: Array<string | PluginSettingOption>;
  help?: string;
  placeholder?: string;
  required?: boolean;
  group?: string;
  min?: number;
  max?: number;
  rows?: number;
  /** 兼容旧字段：等价于 type='password' */
  sensitive?: boolean;
}

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  author?: string;
  icon?: string;
  capabilities?: string[];
  uiSlots?: PluginSlot[];
  page?: { title?: string; description?: string };
  settings?: PluginSetting[];
}

export interface PluginEvent {
  at: string;
  kind: 'scan' | 'toggle' | 'settings' | 'probe';
  pluginId: string;
  ok?: boolean;
  detail?: string;
}

export interface PluginProbeResult {
  ok: boolean;
  online: boolean;
  latencyMs: number;
  detail: string;
  url?: string;
  agents?: Array<{ name: string; path: string }>;
  observedAt: string;
}

const now = () => new Date().toISOString();

/** 需要桥接的能力判定：前端 types/plugin.ts 的 pluginNeedsBridge 与此完全一致。 */
const needBridge = (m: PluginManifest) =>
  (m.capabilities ?? []).some(
    (c) => c === 'local.agent' || c === 'offline' || /^local\./i.test(c) || /bridge/i.test(c),
  );

const normalizeOptions = (options?: Array<string | PluginSettingOption>): PluginSettingOption[] =>
  (options ?? [])
    .map((o) => (typeof o === 'string' ? { label: o, value: o } : o))
    .filter((o): o is PluginSettingOption => !!o && typeof o.value === 'string');

/**
 * 插件运行时（P1）。
 *
 * 约定：项目根 plugins/<id>/manifest.json 就是一个插件。扫描到本地目录即注册，
 * 默认启用；启停/配置落 sqlite，manifest 是唯一真源（删目录即消失）。
 * ui-slots 供前端侧栏聚合，capabilities 只是能力声明，不做权限沙箱（P3 才做）。
 *
 * P2（插件中心 V2）：settings 走 manifest schema 校验后落 plugins.config；
 * probe 真实检测本机 codex / opencode 可执行（3s 超时）；事件走内存环形缓冲，
 * 不新增表也不造假——没有记录时前端显示空态。
 */
@Injectable()
export class PluginService implements OnModuleInit {
  private readonly logger = new Logger(PluginService.name);
  private readonly manifests = new Map<string, PluginManifest>();
  private readonly dir: string;
  /** 最近事件（内存环形缓冲，最多 60 条；重启即清空，前端需容忍空态） */
  private readonly recent: PluginEvent[] = [];
  private readonly maxEvents = 60;

  constructor(private readonly db: StorageService) {
    const candidates = [
      process.env.PLUGINS_DIR,
      path.resolve(process.cwd(), 'plugins'),
      path.resolve(process.cwd(), '../plugins'),
      path.resolve(process.cwd(), '../../plugins'),
      path.resolve(__dirname, '../../../../plugins'),
      path.resolve(__dirname, '../../../plugins'),
    ].filter(Boolean) as string[];
    this.dir = candidates.find((p) => fs.existsSync(p)) ?? candidates[0];
  }

  onModuleInit() {
    this.db.run(`CREATE TABLE IF NOT EXISTS plugins (
      id TEXT PRIMARY KEY,
      enabled INTEGER DEFAULT 1,
      config TEXT DEFAULT '{}',
      installed_at TEXT,
      updated_at TEXT
    )`);
    this.scan();
    this.logger.log(`plugin runtime ready: ${this.dir} (${this.manifests.size} plugins)`);
  }

  scan() {
    this.manifests.clear();
    if (!fs.existsSync(this.dir)) {
      this.logger.warn(`plugins dir missing: ${this.dir}`);
      this.record({ kind: 'scan', pluginId: '*', ok: false, detail: `插件目录不存在: ${this.dir}` });
      return;
    }
    for (const entry of fs.readdirSync(this.dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const file = path.join(this.dir, entry.name, 'manifest.json');
      if (!fs.existsSync(file)) continue;
      try {
        const m = JSON.parse(fs.readFileSync(file, 'utf8')) as PluginManifest;
        if (!m?.id || !m?.name) {
          this.logger.warn(`plugin ${entry.name}: manifest missing id/name`);
          continue;
        }
        this.manifests.set(m.id, m);
        const ts = now();
        this.db.run(
          `INSERT INTO plugins(id,enabled,config,installed_at,updated_at) VALUES(?,1,'{}',?,?)
           ON CONFLICT(id) DO NOTHING`,
          m.id,
          ts,
          ts,
        );
      } catch (e) {
        this.logger.warn(`plugin ${entry.name}: invalid manifest — ${(e as Error).message}`);
      }
    }
    this.record({
      kind: 'scan',
      pluginId: '*',
      ok: true,
      detail: `扫描 ${this.dir}，共 ${this.manifests.size} 个插件`,
    });
  }

  private record(e: Omit<PluginEvent, 'at'>) {
    this.recent.unshift({ ...e, at: now() });
    if (this.recent.length > this.maxEvents) this.recent.length = this.maxEvents;
  }

  /** 全量事件或某个插件的事件（* 为目录级扫描事件） */
  events(id?: string): PluginEvent[] {
    if (!id) return [...this.recent];
    return this.recent.filter((e) => e.pluginId === id || (e.pluginId === '*' && e.kind === 'scan'));
  }

  private row(id: string) {
    return this.db.get<any>('SELECT * FROM plugins WHERE id = ?', id);
  }

  private parse(v: any) {
    try {
      return v ? JSON.parse(v) : {};
    } catch {
      return {};
    }
  }

  private decorate(m: PluginManifest) {
    const r = this.row(m.id);
    return {
      ...m,
      enabled: r ? !!r.enabled : true,
      config: this.parse(r?.config),
      installed_at: r?.installed_at ?? null,
    };
  }

  list() {
    return Array.from(this.manifests.values()).map((m) => this.decorate(m));
  }

  detail(id: string) {
    const m = this.manifests.get(id);
    if (!m) return null;
    return this.decorate(m);
  }

  /** 侧栏聚合：只返回启用插件的 slot。全局路由，不带 workspace id。 */
  uiSlots(section?: string) {
    const enabled = new Set(
      this.db.all<{ id: string }>('SELECT id FROM plugins WHERE enabled = 1').map((r) => r.id),
    );
    const out: any[] = [];
    for (const m of this.manifests.values()) {
      if (!enabled.has(m.id)) continue;
      for (const slot of m.uiSlots ?? []) {
        if (section && slot.section !== section) continue;
        out.push({ pluginId: m.id, pluginName: m.name, ...slot, order: slot.order ?? 50 });
      }
    }
    return out.sort((a, b) => a.order - b.order);
  }

  toggle(id: string, enabled: boolean) {
    if (!this.manifests.has(id)) return null;
    this.db.run('UPDATE plugins SET enabled = ?, updated_at = ? WHERE id = ?', enabled ? 1 : 0, now(), id);
    this.record({ kind: 'toggle', pluginId: id, ok: true, detail: enabled ? '已启用' : '已停用' });
    return this.decorate(this.manifests.get(id)!);
  }

  saveConfig(id: string, config: Record<string, any>) {
    if (!this.manifests.has(id)) return null;
    this.db.run(
      'UPDATE plugins SET config = ?, updated_at = ? WHERE id = ?',
      JSON.stringify(config ?? {}),
      now(),
      id,
    );
    this.record({ kind: 'settings', pluginId: id, ok: true, detail: '配置已保存' });
    return this.decorate(this.manifests.get(id)!);
  }

  /**
   * 按 manifest.settings 校验并归一化后保存。
   * - 未知键丢弃（不让前端塞任意字段进 sqlite）；
   * - number 转数字、boolean 转布尔、select 只接受合法选项；
   * - required 且缺失 → 记 error 并保留旧值。
   * 未声明 settings 的插件等价于 saveConfig 空对象。
   */
  saveSettings(id: string, values: Record<string, any>) {
    const m = this.manifests.get(id);
    if (!m) return { plugin: null, errors: [{ key: '*', message: '插件不存在' }] };
    const schema = m.settings ?? [];
    const prev = this.parse(this.row(id)?.config);
    const errors: Array<{ key: string; message: string }> = [];
    const next: Record<string, any> = { ...prev };

    for (const s of schema) {
      const raw = values?.[s.key];
      const kind = s.sensitive ? 'password' : String(s.type);
      const empty = raw === undefined || raw === null || String(raw).trim() === '';

      if (empty) {
        if (s.required && kind !== 'boolean') {
          errors.push({ key: s.key, message: `${s.label || s.key} 为必填项` });
        } else if (raw === undefined) {
          // 未提交的字段保持原值，不主动清掉
        } else {
          delete next[s.key];
        }
        continue;
      }

      if (kind === 'boolean') {
        next[s.key] = raw === true || raw === 'true' || raw === 1 || raw === '1';
      } else if (kind === 'number') {
        const n = Number(raw);
        if (!Number.isFinite(n)) {
          errors.push({ key: s.key, message: '请填写数字' });
          continue;
        }
        if (typeof s.min === 'number' && n < s.min) {
          errors.push({ key: s.key, message: `不能小于 ${s.min}` });
          continue;
        }
        if (typeof s.max === 'number' && n > s.max) {
          errors.push({ key: s.key, message: `不能大于 ${s.max}` });
          continue;
        }
        next[s.key] = n;
      } else if (kind === 'select') {
        const allowed = normalizeOptions(s.options).map((o) => o.value);
        const val = String(raw);
        if (allowed.length && !allowed.includes(val)) {
          errors.push({ key: s.key, message: '请选择有效选项' });
          continue;
        }
        next[s.key] = val;
      } else if (kind === 'url') {
        const val = String(raw).trim();
        if (!/^https?:\/\/[^\s]+$/i.test(val)) {
          errors.push({ key: s.key, message: '请输入 http:// 或 https:// 开头的地址' });
          continue;
        }
        next[s.key] = val;
      } else if (kind === 'path') {
        const val = String(raw).trim();
        if (/\s/.test(val)) {
          errors.push({ key: s.key, message: '路径中不能包含空格' });
          continue;
        }
        next[s.key] = val;
      } else {
        next[s.key] = String(raw);
      }
    }

    if (errors.length) {
      this.record({
        kind: 'settings',
        pluginId: id,
        ok: false,
        detail: `校验失败: ${errors.map((e) => e.message).join('；')}`,
      });
      return { plugin: this.decorate(m), errors };
    }

    const plugin = this.saveConfig(id, next);
    return { plugin, errors: [] as Array<{ key: string; message: string }> };
  }

  capabilities() {
    const caps: Record<string, string[]> = {};
    for (const [id, m] of this.manifests) caps[id] = m.capabilities ?? [];
    return caps;
  }

  /** 3s 超时的 which/where；返回绝对路径或 null（失败不抛）。 */
  private whichBin(name: string): Promise<string | null> {
    return new Promise((resolve) => {
      const cmd = process.platform === 'win32' ? 'where' : 'which';
      try {
        execFile(cmd, [name], { timeout: 3000, windowsHide: true }, (err, stdout) => {
          if (err) return resolve(null);
          const hit = String(stdout ?? '')
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean)[0];
          resolve(hit ?? null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  /** 探测某插件的桥接可用性：HTTP 端点 + 本机可执行文件，二者其一即 ok。 */
  async probe(id: string): Promise<PluginProbeResult | null> {
    const m = this.manifests.get(id);
    if (!m) return null;
    const started = Date.now();
    const observedAt = now();

    const finish = (r: Omit<PluginProbeResult, 'latencyMs' | 'observedAt'>): PluginProbeResult => {
      const out: PluginProbeResult = { ...r, latencyMs: Date.now() - started, observedAt };
      this.record({ kind: 'probe', pluginId: id, ok: out.ok, detail: out.detail });
      return out;
    };

    if (!needBridge(m)) {
      return finish({ ok: true, online: true, detail: '该插件不需要桥接（无 local.agent / offline 能力）' });
    }

    const cfg = this.parse(this.row(id)?.config);
    const host = String(cfg?.host ?? cfg?.bridgeHost ?? '127.0.0.1');
    const port = Number(cfg?.port ?? cfg?.bridgePort ?? 18472) || 18472;
    const urls = [`http://${host}:${port}/v1/models`, `http://127.0.0.1:${port}/v1/models`];

    let httpUrl: string | undefined;
    let httpDetail = '';
    for (const url of new Set(urls)) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
        if (res.ok) {
          httpUrl = url;
          httpDetail = 'opencode-bridge 在线';
          break;
        }
        httpDetail = `HTTP ${res.status}`;
      } catch (e) {
        httpDetail = (e as Error)?.name === 'TimeoutError' ? '连接超时' : '连接失败';
      }
    }

    const wanted = ['codex', 'opencode'];
    const found = (await Promise.all(wanted.map(async (n) => ({ name: n, path: await this.whichBin(n) })))).filter(
      (a): a is { name: string; path: string } => !!a.path,
    );

    if (httpUrl) {
      return finish({ ok: true, online: true, url: httpUrl, detail: httpDetail, agents: found });
    }
    if (found.length) {
      return finish({
        ok: true,
        online: true,
        detail: `桥接端口 ${port} 未响应，但本机已安装 ${found.map((a) => a.name).join(' / ')}（直连通道可用）`,
        agents: found,
      });
    }
    return finish({
      ok: false,
      online: false,
      url: urls[0],
      detail: `未发现 codex / opencode 可执行，且 ${host}:${port} 不可达（${httpDetail || '无响应'}）`,
      agents: [],
    });
  }
}
