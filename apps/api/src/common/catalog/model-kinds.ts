import type { ModelKind } from './route-keys';

/**
 * 模型类别（llm_models.kind）可以多选：一个模型同时能出文本和生图是存在的
 * （例：带图像生成的对话模型）。存储用逗号分隔的字符串，老数据的单值
 * `'text'` / `'image'` / `'video'` 天然兼容，不用迁移。
 */
export const MODEL_KINDS: readonly ModelKind[] = ['text', 'image', 'video'];

/** 把任意输入（数组 / 逗号串）拆成合法的类别列表 + 不认识的取值 */
export function readKindsInput(input: unknown): { kinds: ModelKind[]; invalid: string[] } {
  const raw = Array.isArray(input) ? input : String(input ?? '').split(',');
  const values = raw.map((v) => String(v).trim()).filter(Boolean);
  const invalid = values.filter((v) => !MODEL_KINDS.includes(v as ModelKind));
  const kinds = MODEL_KINDS.filter((k) => values.includes(k));
  return { kinds, invalid };
}

/** 读库里的 kind 字段 → 类别数组（按固定顺序去重；空/坏值回落 ['text']，与列默认值一致） */
export function parseKinds(raw: unknown): ModelKind[] {
  const { kinds } = readKindsInput(raw);
  return kinds.length ? kinds : ['text'];
}

/** 写库：固定顺序、去重、逗号分隔 */
export function serializeKinds(kinds: readonly ModelKind[]): string {
  return MODEL_KINDS.filter((k) => kinds.includes(k)).join(',');
}

export function kindAllowed(raw: unknown, kind: ModelKind): boolean {
  return parseKinds(raw).includes(kind);
}
