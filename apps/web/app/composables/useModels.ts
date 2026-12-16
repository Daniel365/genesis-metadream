/**
 * 模型中心：三种来源（内置 / 自备 Key / 本地桥接）× 十个环节的路由。
 *
 * 与后端 apps/api/src/models 一一对应：
 *   GET  /models                    模型清单（含 mode/kind/endpoint/secret_hint）
 *   GET  /models/scene-routes       矩阵：每个 (环节, 类别) 实际命中什么、是否继承
 *   PUT  /models/scene-routes       设置单个格子
 *   POST /models/scene-routes/batch 一键铺满（如「全用本机桥接」）
 *   POST /models/discover           拉桥接/BYOK 的模型目录（不落库）
 *
 * 设计要点：矩阵的行是**路由键**，列是该键需要的**模型类别**。
 * `inherited=true` 表示这个环节没单独配、在用全局继承来的模型——UI 必须显示成浅色，
 * 不能画得跟用户配过一样，否则用户以为配了其实没配。
 */

export type ModelMode = 'builtin' | 'byok' | 'bridge';
export type ModelKind = 'text' | 'image' | 'video';

export interface ModelView {
  id: string;
  key: string;
  label: string;
  mode: ModelMode;
  kind: ModelKind;
  provider: string;
  endpoint: string;
  model_id: string;
  capabilities: Record<string, any>;
  credit_multiplier: number;
  enabled: boolean;
  workspace_id: string;
  sort_order: number;
  source: string;
  builtin: boolean;
  /** 仅 bridge 模式有意义：本机失败后是否回落云端内置通道 */
  fallback: 'none' | 'builtin';
  secret_hint?: string;
  created_at: string;
  updated_at: string;
}

export interface SceneRoute {
  surface: string;
  kind: ModelKind;
  label: string;
  model_key: string;
  resolvedFrom: 'workspace' | 'user' | 'env' | 'template';
  resolvedKey: string;
  degraded: boolean;
  degradedReason?: string;
  /** 命中的不是本环节自己的配置 → 在用继承来的模型 */
  inherited: boolean;
  bridgeBlocked: boolean;
}

export const MODE_LABEL: Record<ModelMode, string> = {
  builtin: '内置',
  byok: '自带 Key',
  bridge: '本机桥接',
};

export const KIND_LABEL: Record<ModelKind, string> = {
  text: '文本',
  image: '生图',
  video: '生视频',
};

/** 路由键展示名：与后端 ROUTE_KEY_SPEC.label 一致；后端也会回 label，这里只做兜底 */
const SURFACE_FALLBACK: Record<string, string> = {
  sources: '选题',
  writing: '成稿',
  production: '成片',
  cover: '封面',
  repurpose: '一稿多吃',
  publish: '发布复盘',
  copilot: '副驾',
  agentic: '智能体规划',
  polish: '输入润色',
  global: '全局兜底',
};

export const surfaceLabelOf = (s: string) => SURFACE_FALLBACK[s] ?? s;

export const useModels = () => {
  const api = useApi();

  const models = ref<ModelView[]>([]);
  const routes = ref<SceneRoute[]>([]);
  const loading = ref(false);
  const saving = ref<string>('');
  const error = ref('');

  /** 记住当前工作台，写操作后回刷才不会掉回全局视角 */
  const currentWs = ref('');
  const load = async (workspaceId = currentWs.value) => {
    currentWs.value = workspaceId;
    loading.value = true;
    error.value = '';
    try {
      const qs = workspaceId ? `?workspace_id=${encodeURIComponent(workspaceId)}` : '';
      const [m, r] = await Promise.all([
        api.get<{ models: ModelView[] }>(`/models${qs}`),
        api.get<{ routes: SceneRoute[] }>(`/models/scene-routes${qs}`),
      ]);
      models.value = m.models ?? [];
      routes.value = r.routes ?? [];
    } catch (e: any) {
      error.value = e?.message ?? '加载失败';
    } finally {
      loading.value = false;
    }
  };

  /**
   * 某类别的可选模型。
   *
   * `keepKey` 传入当前格子已配的模型 key：即使它被停用也要列出来，
   * 否则 `<select>` 找不到匹配项会渲染成空白，用户以为「没配」——
   * 但库里其实配着，只是停用了，这正是最该被看见的状态。
   */
  const modelsOfKind = (kind: ModelKind, keepKey = '') =>
    models.value.filter((m) => m.kind === kind && (m.enabled || m.key === keepKey));

  /** 矩阵按环节分组：一行一个环节，一行内可能有多个 kind 的格子 */
  const grouped = computed(() => {
    const out: Array<{ surface: string; label: string; cells: SceneRoute[] }> = [];
    const bySurface = new Map<string, SceneRoute[]>();
    for (const r of routes.value) {
      const list = bySurface.get(r.surface) ?? [];
      list.push(r);
      bySurface.set(r.surface, list);
    }
    for (const [surface, cells] of bySurface) {
      out.push({ surface, label: cells[0]?.label || surfaceLabelOf(surface), cells });
    }
    return out;
  });

  const setRoute = async (workspaceId: string, surface: string, kind: ModelKind, modelKey: string) => {
    saving.value = `${surface}:${kind}`;
    error.value = '';
    try {
      await api.put('/models/scene-routes', {
        ...(workspaceId ? { workspace_id: workspaceId } : {}),
        surface,
        kind,
        model_key: modelKey,
      });
      await load(workspaceId);
    } catch (e: any) {
      error.value = e?.message ?? '保存失败';
      throw e;
    } finally {
      saving.value = '';
    }
  };

  /** 一键铺满：把某个模型套到所有允许它的环节（polish 会跳过 bridge） */
  const batchApply = async (workspaceId: string, modelKey: string) => {
    saving.value = 'batch';
    error.value = '';
    try {
      const res = await api.post<{ applied: string[]; skipped: Array<{ surface: string; reason: string }> }>(
        '/models/scene-routes/batch',
        { ...(workspaceId ? { workspace_id: workspaceId } : {}), model_key: modelKey },
      );
      await load(workspaceId);
      return res;
    } catch (e: any) {
      error.value = e?.message ?? '批量应用失败';
      throw e;
    } finally {
      saving.value = '';
    }
  };

  const create = async (body: Record<string, any>) => {
    const row = await api.post<ModelView>('/models', body);
    await load(currentWs.value);
    return row;
  };

  const update = async (id: string, body: Record<string, any>) => {
    const row = await api.put<ModelView>(`/models/${id}`, body);
    await load(currentWs.value);
    return row;
  };

  const remove = async (id: string) => {
    const res = await api.del(`/models/${id}`);
    await load();
    return res;
  };

  /** 拉目录：不落库，只回候选列表；codex 拿不到时会返回空（后端不假装能发现） */
  const discover = (mode: 'bridge' | 'byok', opts: { provider?: string; endpoint?: string; api_key?: string } = {}) =>
    api.post<{ models: Array<{ modelId: string; label: string; contextWindow?: number }>; error?: string }>(
      '/models/discover',
      { mode, ...opts },
    );

  const probe = (id: string) =>
    api.post<{ probe: { ok: boolean; latencyMs: number; detail: string; models?: any[] } }>(`/models/${id}/probe`);

  return {
    models,
    routes,
    grouped,
    loading,
    saving,
    error,
    load,
    modelsOfKind,
    setRoute,
    batchApply,
    create,
    update,
    remove,
    discover,
    probe,
  };
};
