import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { StorageService } from '../storage/storage.service';
import { MODELS } from '../common/catalog/catalog';
import {
  ROUTE_KEY_SPEC,
  TEXT_ROUTE_KEYS,
  isTextRouteKey,
  routeKeyCoverageError,
  type ModelKind,
  type TextRouteKey,
} from '../common/catalog/route-keys';
import type { LlmModelRow, LlmModelView, ModelMode } from './models.entity';
import { SecretsService } from './secrets.service';
import { ModelRegistry } from './registry.service';

const now = () => new Date().toISOString();
const uid = () => randomUUID().replace(/-/g, '');
const MODES: ModelMode[] = ['builtin', 'byok', 'bridge'];
const KINDS: ModelKind[] = ['text', 'image', 'video'];

@Injectable()
export class ModelsService implements OnModuleInit {
  private readonly logger = new Logger(ModelsService.name);

  constructor(
    private readonly db: StorageService,
    private readonly secrets: SecretsService,
    private readonly registry: ModelRegistry,
  ) {}

  onModuleInit() {
    const err = routeKeyCoverageError();
    if (err) this.logger.error(`路由词表不自洽：${err}`);
    this.seedBuiltin();
    this.migrateLegacyGenerationModels();
  }

  /**
   * 旧数据迁移：workspace_settings.generation_models 的 JSON blob → llm_models。
   *
   * 幂等（按 key upsert，已有则跳过），跑多次不会重复插入。
   * 旧结构的 `usage` 是 video/image，与新表 `kind` 同义，直接搬。
   * 旧数据没有 endpoint/key，一律按 builtin 落库——它们本来就走即梦固定通道。
   */
  private migrateLegacyGenerationModels() {
    const rows = this.db.all<{ workspace_id: string; generation_models: string }>(
      `SELECT workspace_id, generation_models FROM workspace_settings
       WHERE generation_models IS NOT NULL AND generation_models != '' AND generation_models != '{}'`,
    );
    let moved = 0;
    for (const row of rows) {
      let parsed: any;
      try {
        parsed = JSON.parse(row.generation_models);
      } catch {
        continue; // 坏数据跳过，不阻断启动
      }
      const list: any[] = Array.isArray(parsed?.custom_models) ? parsed.custom_models : [];
      for (const m of list) {
        const key = String(m?.key ?? '').trim();
        if (!key) continue;
        const exists = this.db.get<{ id: string }>(
          'SELECT id FROM llm_models WHERE workspace_id=? AND key=?',
          row.workspace_id,
          key,
        );
        if (exists) continue;
        const kind = m?.usage === 'video' ? 'video' : 'image';
        this.db.run(
          `INSERT INTO llm_models
           (id,key,label,mode,kind,provider,endpoint,model_id,secret_ref,capabilities,
            credit_multiplier,enabled,fallback,workspace_id,sort_order,source,created_at,updated_at)
           VALUES (?,?,?,'builtin',?,?,'','','',?,1,1,'none',?,100,'legacy-migrated',?,?)`,
          uid(),
          key,
          String(m?.label ?? key),
          kind,
          String(m?.provider ?? 'jimeng'),
          JSON.stringify(m?.capabilities ?? {}),
          row.workspace_id,
          now(),
          now(),
        );
        moved += 1;
      }
    }
    if (moved) this.logger.log(`migrate: 旧自定义生成模型迁入 llm_models ${moved} 个`);
  }

  /**
   * 内置即梦模型入库（幂等）：catalog.ts 的 MODELS 是能力真源，这里只镜像成可 CRUD 的行。
   * 用户改过（source != 'builtin-seed'）就不覆盖，避免重启冲掉手工调整。
   */
  private seedBuiltin() {
    let added = 0;
    for (const m of MODELS) {
      const exists = this.db.get<{ id: string }>(
        "SELECT id FROM llm_models WHERE workspace_id='' AND key=?",
        m.key,
      );
      if (exists) continue;
      this.db.run(
        `INSERT INTO llm_models
         (id,key,label,mode,kind,provider,endpoint,model_id,secret_ref,capabilities,
          credit_multiplier,enabled,workspace_id,sort_order,source,created_at,updated_at)
         VALUES (?,?,?,'builtin',?,?,?,?,?,'{}',1,1,'',?,'builtin-seed',?,?)`,
        uid(),
        m.key,
        m.label,
        m.usage, // video | image 与 ModelKind 对齐
        m.provider,
        '',
        m.key,
        '',
        m.sortOrder,
        now(),
        now(),
      );
      added += 1;
    }
    if (added) this.logger.log(`seed: 内置模型入库 ${added} 个`);
  }

  private row(id: string): LlmModelRow {
    const row = this.db.get<LlmModelRow>('SELECT * FROM llm_models WHERE id=?', id);
    if (!row) throw new NotFoundException(`模型不存在：${id}`);
    return row;
  }

  private toView(row: LlmModelRow): LlmModelView {
    let caps: Record<string, unknown> = {};
    try {
      caps = JSON.parse(row.capabilities || '{}');
    } catch {
      /* 坏数据当空 */
    }
    return {
      id: row.id,
      key: row.key,
      label: row.label,
      mode: row.mode,
      kind: row.kind,
      provider: row.provider,
      endpoint: row.endpoint,
      model_id: row.model_id,
      capabilities: caps,
      credit_multiplier: row.credit_multiplier,
      enabled: !!row.enabled,
      fallback: (row.fallback as 'none' | 'builtin') ?? 'none',
      workspace_id: row.workspace_id,
      sort_order: row.sort_order,
      source: row.source,
      builtin: row.source === 'builtin-seed',
      // 绝不明文返回：只给末四位
      ...(row.secret_ref ? { secret_hint: this.secrets.hint(row.secret_ref) } : {}),
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  list(workspaceId = '', kind?: ModelKind, mode?: ModelMode) {
    let rows = this.registry.listModels(workspaceId);
    if (kind) rows = rows.filter((r) => r.kind === kind);
    if (mode) rows = rows.filter((r) => r.mode === mode);
    return rows.map((r) => this.toView(r));
  }

  detail(id: string) {
    return this.toView(this.row(id));
  }

  create(workspaceId: string, body: any) {
    const key = String(body?.key ?? '').trim();
    if (!key) throw new BadRequestException('key 不能为空');
    if (this.registry.findModel(key, workspaceId) && !body?.allow_override) {
      throw new ConflictException(`模型 key 已存在：${key}`);
    }
    const mode = String(body?.mode ?? 'builtin') as ModelMode;
    if (!MODES.includes(mode)) throw new BadRequestException(`mode 必须是 ${MODES.join(' / ')}`);
    const kind = String(body?.kind ?? 'text') as ModelKind;
    if (!KINDS.includes(kind)) throw new BadRequestException(`kind 必须是 ${KINDS.join(' / ')}`);
    const label = String(body?.label ?? '').trim();
    if (!label) throw new BadRequestException('label 不能为空');

    // byok 必须给 key；加密不可用就拒绝，不落明文
    let secretRef = '';
    if (mode === 'byok') {
      const apiKey = String(body?.api_key ?? '').trim();
      if (apiKey) {
        if (!this.secrets.available) {
          throw new BadRequestException(
            '未配置 SECRET_ENCRYPTION_KEY，无法安全存储 API Key；请先设置该环境变量',
          );
        }
        secretRef = this.secrets.put(apiKey);
      } else if (!body?.secret_ref) {
        throw new BadRequestException('byok 模式必须提供 api_key');
      } else {
        secretRef = String(body.secret_ref);
      }
    }

    const id = `m_${uid()}`;
    this.db.run(
      `INSERT INTO llm_models
       (id,key,label,mode,kind,provider,endpoint,model_id,secret_ref,capabilities,
        credit_multiplier,enabled,fallback,workspace_id,sort_order,source,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'manual',?,?)`,
      id,
      key,
      label,
      mode,
      kind,
      String(body?.provider ?? mode),
      String(body?.endpoint ?? ''),
      String(body?.model_id ?? ''),
      secretRef,
      JSON.stringify(body?.capabilities ?? {}),
      Number(body?.credit_multiplier ?? 1) || 1,
      body?.enabled === false ? 0 : 1,
      body?.fallback === 'builtin' ? 'builtin' : 'none',
      workspaceId || '',
      Number(body?.sort_order ?? 100) || 100,
      now(),
      now(),
    );
    return this.detail(id);
  }

  update(id: string, body: any) {
    const cur = this.row(id);
    // 换 key 前先确认没有路由在引用旧 key
    const nextKey = body?.key !== undefined ? String(body.key).trim() : cur.key;
    if (nextKey !== cur.key) {
      const used = this.usages(cur.workspace_id, cur.key);
      if (used.length) {
        throw new ConflictException(
          `模型 ${cur.key} 正被引用（${used.map((u) => u.surface).join('/')}），不能改 key`,
        );
      }
    }
    let secretRef = cur.secret_ref;
    if (body?.api_key !== undefined) {
      const apiKey = String(body.api_key ?? '').trim();
      if (apiKey) {
        if (!this.secrets.available) {
          throw new BadRequestException('未配置 SECRET_ENCRYPTION_KEY，无法安全存储 API Key');
        }
        const old = secretRef;
        secretRef = this.secrets.put(apiKey);
        if (old) this.secrets.drop(old);
      }
    }
    this.db.run(
      `UPDATE llm_models SET key=?,label=?,mode=?,kind=?,provider=?,endpoint=?,model_id=?,
       secret_ref=?,capabilities=?,credit_multiplier=?,enabled=?,fallback=?,sort_order=?,updated_at=? WHERE id=?`,
      nextKey,
      body?.label !== undefined ? String(body.label).trim() || cur.label : cur.label,
      body?.mode !== undefined ? String(body.mode) : cur.mode,
      body?.kind !== undefined ? String(body.kind) : cur.kind,
      body?.provider !== undefined ? String(body.provider) : cur.provider,
      body?.endpoint !== undefined ? String(body.endpoint) : cur.endpoint,
      body?.model_id !== undefined ? String(body.model_id) : cur.model_id,
      secretRef,
      body?.capabilities !== undefined ? JSON.stringify(body.capabilities) : cur.capabilities,
      body?.credit_multiplier !== undefined ? Number(body.credit_multiplier) || 1 : cur.credit_multiplier,
      body?.enabled !== undefined ? (body.enabled ? 1 : 0) : cur.enabled,
      body?.fallback !== undefined ? (body.fallback === 'builtin' ? 'builtin' : 'none') : cur.fallback,
      body?.sort_order !== undefined ? Number(body.sort_order) || 0 : cur.sort_order,
      now(),
      id,
    );
    return this.detail(id);
  }

  remove(id: string) {
    const cur = this.row(id);
    const used = this.usages(cur.workspace_id, cur.key);
    if (used.length) {
      throw new ConflictException(
        `模型 ${cur.key} 正在被使用（${used.map((u) => `${u.surface}/${u.kind}`).join('、')}），请先解除引用`,
      );
    }
    this.db.run('DELETE FROM llm_models WHERE id=?', id);
    if (cur.secret_ref) this.secrets.drop(cur.secret_ref);
    return { deleted: cur.key };
  }

  /** 引用审计：哪些 (surface, kind) 指向这个 key */
  usages(workspaceId: string, key: string) {
    return this.db.all<{ surface: string; kind: string; workspace_id: string }>(
      'SELECT surface,kind,workspace_id FROM llm_scene_routes WHERE model_key=? AND (workspace_id=? OR workspace_id=?)',
      key,
      workspaceId || '',
      '',
    );
  }

  /* ------------------------------ 目录发现 ------------------------------ */

  /** 探测期间临时存一把 key（用完立即 drop，不落长期记录） */
  stashSecret(apiKey: string): string {
    if (!this.secrets.available) {
      throw new BadRequestException('未配置 SECRET_ENCRYPTION_KEY，无法临时存放 API Key');
    }
    return this.secrets.put(apiKey);
  }

  dropSecret(id: string) {
    if (id) this.secrets.drop(id);
  }

  /* ------------------------------ 场景路由 ------------------------------ */

  /** 完整矩阵：每个 (路由键, kind) 的实际命中 + 是否继承 */
  sceneRoutes(workspaceId = '') {
    const out: Array<Record<string, unknown>> = [];
    for (const key of TEXT_ROUTE_KEYS) {
      const spec = ROUTE_KEY_SPEC[key];
      for (const kind of spec.kinds) {
        const r = this.registry.resolveRoute(key, workspaceId, kind);
        out.push({
          surface: key,
          kind,
          label: spec.label,
          model_key: r.row?.key ?? '',
          resolvedFrom: r.resolvedFrom,
          resolvedKey: r.resolvedKey,
          degraded: r.degraded,
          ...(r.degradedReason ? { degradedReason: r.degradedReason } : {}),
          // 命中的不是本键 → 说明在用继承来的模型
          inherited: r.row ? r.resolvedKey !== key : false,
          bridgeBlocked: !spec.allowsBridge,
        });
      }
    }
    return out;
  }

  setSceneRoute(workspaceId: string, surface: string, kind: string, modelKey: string) {
    if (!isTextRouteKey(surface)) throw new BadRequestException(`未知环节：${surface}`);
    if (!KINDS.includes(kind as ModelKind)) throw new BadRequestException(`未知类别：${kind}`);
    if (!ROUTE_KEY_SPEC[surface].kinds.includes(kind as ModelKind)) {
      throw new BadRequestException(`${surface} 不需要 ${kind} 模型`);
    }
    if (modelKey) {
      const row = this.registry.findModel(modelKey, workspaceId);
      if (!row) throw new BadRequestException(`模型不存在：${modelKey}`);
      if (row.kind !== kind) throw new BadRequestException(`模型 ${modelKey} 是 ${row.kind}，不能用于 ${kind} 环节`);
      if (row.mode === 'bridge' && !ROUTE_KEY_SPEC[surface].allowsBridge) {
        throw new BadRequestException(`${ROUTE_KEY_SPEC[surface].label}不允许走本地 CLI（冷启动慢）`);
      }
    }
    if (!modelKey) {
      this.db.run(
        'DELETE FROM llm_scene_routes WHERE workspace_id=? AND surface=? AND kind=?',
        workspaceId || '',
        surface,
        kind,
      );
    } else {
      this.db.run(
        `INSERT INTO llm_scene_routes (workspace_id,surface,kind,model_key,updated_at) VALUES (?,?,?,?,?)
         ON CONFLICT(workspace_id,surface,kind) DO UPDATE SET model_key=excluded.model_key, updated_at=excluded.updated_at`,
        workspaceId || '',
        surface,
        kind,
        modelKey,
        now(),
      );
    }
    return { ok: true, surface, kind, model_key: modelKey };
  }

  /** 批量：一键把某类模型套到所有允许它的环节（设置页「全用桥接」） */
  batchSetSceneRoutes(workspaceId: string, modelKey: string, opts: { surfaces?: string[] } = {}) {
    const row = this.registry.findModel(modelKey, workspaceId);
    if (!row) throw new BadRequestException(`模型不存在：${modelKey}`);
    const targets = (opts.surfaces?.length ? opts.surfaces : TEXT_ROUTE_KEYS).filter(
      (k) => isTextRouteKey(k) && ROUTE_KEY_SPEC[k].kinds.includes(row.kind),
    );
    const applied: string[] = [];
    const skipped: Array<{ surface: string; reason: string }> = [];
    for (const s of targets) {
      const spec = ROUTE_KEY_SPEC[s as TextRouteKey];
      if (row.mode === 'bridge' && !spec.allowsBridge) {
        skipped.push({ surface: s, reason: '不允许本地 CLI' });
        continue;
      }
      this.setSceneRoute(workspaceId, s, row.kind, modelKey);
      applied.push(s);
    }
    return { applied, skipped };
  }
}
