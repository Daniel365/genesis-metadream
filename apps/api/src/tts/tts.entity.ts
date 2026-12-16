/**
 * 音色中心实体。
 *
 * 目前只有 macos `say` 一个引擎（见 apps/api/scripts/production_render.py 的 tts()），
 * 所以这里没有「provider / api key」那套字段：一条记录 = 一个 `say -v` 可用的音色名。
 *
 * key 的语义很关键：它是传给 `say -v` 的**完整音色名**。
 * `say -v Eddy` 在多语言间有歧义，实测会落到 de_DE，只合成出 0.016s 的空音频；
 * 必须写成 `Eddy (中文（中国大陆）)` 才是 zh_CN 的 Eddy。所以带语言限定的音色
 * 一律把括号后缀一起存进 key，不做任何截断或「友好化」。
 */

/** tts_voices 行（sqlite 原样，数值字段是 0/1） */
export interface TtsVoiceRow {
  id: string;
  /** 传给 `say -v` 的完整音色名，如 'Tingting' 或 'Eddy (中文（中国大陆）)' */
  key: string;
  label: string;
  engine: string;
  locale: string;
  gender: string;
  description: string;
  enabled: number;
  sort_order: number;
  /** '' = 全局；非空 = 该工作台私有 */
  workspace_id: string;
  source: string;
  created_at: string;
  updated_at: string;
}

/** 解析链的终点：所有地方都拿不到可用音色时用它 */
export const DEFAULT_VOICE_KEY = 'Tingting';

/** 默认音色解析结果的来源 */
export type VoiceDefaultSource = 'workspace' | 'global' | 'builtin';

export interface VoiceDefaultView {
  key: string;
  label: string;
  source: VoiceDefaultSource;
}

/**
 * 内置音色种子（本机 `say -v '?'` 实测可用的 9 个 zh_CN 音色）。
 *
 * gender 是按实测音色主观标注的：Reed / Rocko 是少年 / 青年男声。
 * key 必须与 `say -v '?'` 输出里的名字逐字符一致，括号是全角「（」不是半角「(」。
 */
export interface SeedVoice {
  key: string;
  label: string;
  gender: string;
  description: string;
}

export const BUILTIN_VOICES: SeedVoice[] = [
  { key: 'Tingting', label: '婷婷（女声）', gender: 'female', description: '系统默认中文女声，语调标准' },
  { key: 'Eddy (中文（中国大陆）)', label: 'Eddy（男声）', gender: 'male', description: '中文男声，音色偏沉稳' },
  { key: 'Flo (中文（中国大陆）)', label: 'Flo（女声）', gender: 'female', description: '中文女声，偏清亮' },
  { key: 'Grandma (中文（中国大陆）)', label: '奶奶（女声）', gender: 'female', description: '年长女声，叙事感强' },
  { key: 'Grandpa (中文（中国大陆）)', label: '爷爷（男声）', gender: 'male', description: '年长男声，适合讲述' },
  { key: 'Reed (中文（中国大陆）)', label: 'Reed（少年男声）', gender: 'male', description: '少年男声，语气轻快' },
  { key: 'Rocko (中文（中国大陆）)', label: 'Rocko（青年男声）', gender: 'male', description: '青年男声，偏活泼' },
  { key: 'Sandy (中文（中国大陆）)', label: 'Sandy（女声）', gender: 'female', description: '中文女声，亲切自然' },
  { key: 'Shelley (中文（中国大陆）)', label: 'Shelley（女声）', gender: 'female', description: '中文女声，偏柔' },
];
