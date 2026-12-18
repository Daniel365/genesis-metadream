/**
 * 提取记录的前端形状，与后端 IntakeService.decorate() 的输出一一对应。
 *
 * 单独放一个 .ts 而不是从 SFC 里 `export interface`：
 * `<script setup>` 里不能写普通 export，类型只能走 `export type` 的窄口子，
 * 两个组件都要用它，放独立文件最省事，也方便两边对照字段。
 */
export interface IntakeRecord {
  id: string;
  kind: 'url' | 'text' | 'file' | 'media';
  kind_label: string;
  source_id: string | null;
  platform: string;
  platform_label: string;
  title: string;
  origin_url: string;
  status: 'pending' | 'running' | 'success' | 'partial' | 'failed';
  chars: number;
  job_id: string | null;
  error: string;
  engine: string;
  partial: boolean;
  /** 转写中的行显示「已用 Ns」，由后端按 created_at 算好 */
  elapsed_sec: number;
  created_at: string;
  updated_at: string;
}

/** 详情多带正文与素材行；正文不进列表响应（几万字 × 20 行太大） */
export interface IntakeRecordDetail extends IntakeRecord {
  fulltext: string;
  source: {
    id: string;
    platform: string;
    title: string;
    author: string;
    url: string;
    fulltext: string;
    cover_url: string;
    published_at: string;
  } | null;
}
