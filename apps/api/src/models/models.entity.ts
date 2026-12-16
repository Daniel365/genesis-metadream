import type { ModelKind } from '../common/catalog/route-keys';

/** 三种模型来源：平台内置（扣积分）/ 用户自备 Key（花自己的 token）/ 本地桥接（花本机 agent 额度） */
export type ModelMode = 'builtin' | 'byok' | 'bridge';

export type { ModelKind };

/** llm_models 行（sqlite 原样，数值字段是 0/1） */
export interface LlmModelRow {
  id: string;
  key: string;
  label: string;
  mode: ModelMode;
  kind: ModelKind;
  provider: string;
  /** byok: base_url；bridge: CLI 名或本地 HTTP 端点；builtin: 留空（读 env） */
  endpoint: string;
  /** 厂商侧模型 id（区别于我们的 key） */
  model_id: string;
  /** byok: 指向 llm_secrets.id */
  secret_ref: string;
  /** JSON：ratios / resolutions / contextWindow / maxTokens / supportsImages */
  capabilities: string;
  credit_multiplier: number;
  enabled: number;
  /**
   * 桥接失败后的降级策略。
   * 'none'（默认）= 不降级，宁可失败也不把数据悄悄发到云端；
   * 'builtin' = 回落到内置通道。仅 bridge 模式有意义。
   */
  fallback: 'none' | 'builtin';
  /** '' = 全局共享；非空 = 仅该工作台可见 */
  workspace_id: string;
  sort_order: number;
  source: string;
  created_at: string;
  updated_at: string;
}

/** llm_scene_routes 行 */
export interface SceneRouteRow {
  workspace_id: string;
  surface: string;
  kind: ModelKind;
  model_key: string;
  updated_at: string;
}

/** 对外暴露的模型视图：绝不带明文 key，只给末四位提示 */
export interface LlmModelView {
  /** 内部 id：PUT/DELETE/probe 都按它定位（key 可被用户改，id 不变） */
  id: string;
  key: string;
  label: string;
  mode: ModelMode;
  kind: ModelKind;
  provider: string;
  endpoint: string;
  model_id: string;
  capabilities: Record<string, unknown>;
  credit_multiplier: number;
  enabled: boolean;
  fallback: 'none' | 'builtin';
  workspace_id: string;
  sort_order: number;
  source: string;
  builtin: boolean;
  /** byok 才有：密钥末四位 */
  secret_hint?: string;
  created_at: string;
  updated_at: string;
}

/** 桥接/BYOK 探测出来的候选模型 */
export interface DiscoveredModel {
  modelId: string;
  label: string;
  contextWindow?: number;
  maxTokens?: number;
  supportsImages?: boolean;
}

export interface ProbeResult {
  ok: boolean;
  latencyMs: number;
  detail: string;
  /** bridge/byok 探测时顺带返回的目录 */
  models?: DiscoveredModel[];
}
