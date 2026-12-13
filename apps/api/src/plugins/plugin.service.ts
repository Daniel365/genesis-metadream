import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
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

export interface PluginSetting {
  key: string;
  label: string;
  type: 'string' | 'boolean' | 'select';
  default?: string | boolean;
  options?: string[];
  help?: string;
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

const now = () => new Date().toISOString();

/**
 * 插件运行时（P1）。
 *
 * 约定：项目根 plugins/<id>/manifest.json 就是一个插件。扫描到本地目录即注册，
 * 默认启用；启停/配置落 sqlite，manifest 是唯一真源（删目录即消失）。
 * ui-slots 供前端侧栏聚合，capabilities 只是能力声明，不做权限沙箱（P3 才做）。
 */
@Injectable()
export class PluginService implements OnModuleInit {
  private readonly logger = new Logger(PluginService.name);
  private readonly manifests = new Map<string, PluginManifest>();
  private readonly dir: string;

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
    return this.decorate(this.manifests.get(id)!);
  }

  capabilities() {
    const caps: Record<string, string[]> = {};
    for (const [id, m] of this.manifests) caps[id] = m.capabilities ?? [];
    return caps;
  }

  /** 服务端探测本机 agent 桥，避免浏览器跨域/CORS。 */
  async probe(id: string) {
    if (!this.manifests.has(id)) return null;
    if (id === 'local-agent-bridge') {
      const targets = [
        'http://127.0.0.1:18472/v1/models',
        'http://localhost:18472/v1/models',
      ];
      for (const url of targets) {
        try {
          const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
          if (res.ok) return { online: true, url, detail: 'opencode-bridge 在线' };
        } catch {
          /* try next */
        }
      }
      return { online: false, url: targets[0], detail: 'opencode-bridge 未响应（不影响 codex 直连通道）' };
    }
    return { online: true, detail: '无需探测' };
  }
}
