import { SKILL_SURFACES, type SkillSurface } from '../../skills/skill.entity';

/**
 * 文本模型路由键。
 *
 * = 技能挂载词表（SKILL_SURFACES）∪ {polish}。
 * polish 是唯一不注入技能的键：输入框润色高频、要亚秒响应，注入技能只会拖慢并浪费 token。
 */
export type TextRouteKey = SkillSurface | 'polish';

/** 模型产出类别。同一个环节可能同时需要多类（如 repurpose 要文本长文 + 小红书图卡生图）。 */
export type ModelKind = 'text' | 'image' | 'video';

/**
 * 每个路由键的**能力声明**。
 *
 * 设计要点：行为写在数据里，不写成 if 分支——
 *   - `skillInjected` 决定 chat() 是否拼技能上下文；
 *   - `allowsBridge` 决定配了本地 CLI 是否真的走（polish 不允许，冷启动 ~8s）；
 *   - `parent` 决定没配时回落到谁，`global` 是链的根（parent=null）。
 *
 * 解析代码里因此不出现任何 `'global'` 字面量：根是由 `ROUTE_KEY_SPEC.global.parent === null`
 * 这个数据决定的。想加「团队默认」中间层，改数据即可，不动代码。
 */
export interface RouteKeySpec {
  /** 设置页矩阵里的展示名 */
  label: string;
  /** 是否向模型注入该环节已挂载的技能 */
  skillInjected: boolean;
  /** 是否允许 bridge（本地 CLI）模式 */
  allowsBridge: boolean;
  /** 继承链的上一级；global 为根，无父 */
  parent: TextRouteKey | null;
  /** 该键需要的模型类别（矩阵里一行可能对应多个格子） */
  kinds: readonly ModelKind[];
}

const stage = (label: string, kinds: readonly ModelKind[]): RouteKeySpec => ({
  label,
  skillInjected: true,
  allowsBridge: true,
  parent: 'global',
  kinds,
});

export const ROUTE_KEY_SPEC: Record<TextRouteKey, RouteKeySpec> = {
  sources: stage('选题', ['text']),
  writing: stage('成稿', ['text']),
  production: stage('成片', ['text', 'video']),
  cover: stage('封面', ['text', 'image']),
  repurpose: stage('一稿多吃', ['text', 'image']),
  publish: stage('发布复盘', ['text']),
  copilot: stage('副驾', ['text']),
  agentic: stage('智能体规划', ['text']),
  // 润色：不进技能体系，且禁止本地 CLI——它是高频低延迟调用，CLI 冷启动 ~8s 会让输入框卡死
  polish: { label: '输入润色', skillInjected: false, allowsBridge: false, parent: 'global', kinds: ['text'] },
  // 继承链的根
  global: { label: '全局兜底', skillInjected: true, allowsBridge: true, parent: null, kinds: ['text', 'image', 'video'] },
};

/** 全部路由键（顺序即设置页矩阵的行顺序） */
export const TEXT_ROUTE_KEYS = Object.keys(ROUTE_KEY_SPEC) as TextRouteKey[];

/** 仅环节（不含 polish / global），用于技能挂载 UI */
export const STAGE_ROUTE_KEYS = TEXT_ROUTE_KEYS.filter((k) => k !== 'polish' && k !== 'global');

export const isTextRouteKey = (v: unknown): v is TextRouteKey =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(ROUTE_KEY_SPEC, v);

/**
 * 沿 parent 链展开：`writing` → `['writing', 'global']`。
 * 带环检测——parent 数据配错时不会死循环。
 */
export function routeChain(key: TextRouteKey): TextRouteKey[] {
  const out: TextRouteKey[] = [];
  const seen = new Set<string>();
  let cur: TextRouteKey | null = key;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    out.push(cur);
    cur = ROUTE_KEY_SPEC[cur].parent;
  }
  return out;
}

/** 词表自检：路由键必须覆盖全部技能环节。放这里给单测和启动期校验共用。 */
export function routeKeyCoverageError(): string | null {
  const missing = SKILL_SURFACES.filter((s) => !(s in ROUTE_KEY_SPEC));
  if (missing.length) return `ROUTE_KEY_SPEC 缺少技能环节：${missing.join(', ')}`;
  const extra = Object.keys(ROUTE_KEY_SPEC).filter(
    (k) => k !== 'polish' && !(SKILL_SURFACES as readonly string[]).includes(k),
  );
  if (extra.length) return `ROUTE_KEY_SPEC 多出未声明的键：${extra.join(', ')}`;
  return null;
}
