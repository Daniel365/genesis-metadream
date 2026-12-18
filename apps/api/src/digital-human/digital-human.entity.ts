/**
 * 数字人档案实体。
 *
 * 和音色中心（tts_voices）是同一套形状：全局（workspace_id=''）+ 工作台私有，
 * 有默认值解析链，被任务引用时不允许删。这样「资源」这一栏里的三种可复用素材
 * （音色 / 模型 / 数字人）心智一致。
 *
 * 两个关键语义：
 * - **consent**：授权确认。没勾（0）的形象不允许出片，接口层直接 400。
 *   这是 research 文档 §7「真人形象授权」落成代码的那一条，不是提示文案。
 * - **image_name**：只存文件名，真实路径 data/digital-human/<workspace_id>/<image_name>。
 *   库里不存绝对路径，换机器/换 data 目录不用改数据。
 */

/** digital_humans 行（sqlite 原样，布尔是 0/1） */
export interface DigitalHumanRow {
  id: string;
  /** '' = 全局形象库；非空 = 该工作台私有 */
  workspace_id: string;
  name: string;
  gender: string;
  description: string;
  /** 落盘文件名，图片在 data/digital-human/<workspace_id>/<image_name> */
  image_name: string;
  image_w: number;
  image_h: number;
  /** 绑定的音色 key；空 = 跟随成片页/工作台默认 */
  voice_key: string;
  driver: string;
  /** 授权确认：1 才允许出片 */
  consent: number;
  consent_note: string;
  consent_at: string;
  enabled: number;
  is_default: number;
  sort_order: number;
  source: string;
  created_at: string;
  updated_at: string;
}

/** 默认形象解析结果的来源 */
export type AvatarDefaultSource = 'workspace' | 'global' | 'none';

export interface AvatarDefaultView {
  id: string;
  name: string;
  source: AvatarDefaultSource;
}

/** 允许的驱动 key，与 scripts/digital_human_drivers.py 的 DRIVERS 对齐 */
export const AVATAR_DRIVERS = ['local', 'jimeng', 'musetalk'] as const;
export type AvatarDriverKey = (typeof AVATAR_DRIVERS)[number];

/** 形象图约束：单张 ≤5MB，且必须能被 Pillow 解出宽高 */
export const AVATAR_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const AVATAR_IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp'];
