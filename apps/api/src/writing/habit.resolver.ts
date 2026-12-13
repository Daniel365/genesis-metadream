import { Injectable } from '@nestjs/common';
import { StorageService } from '../storage/storage.service';

/**
 * P0 习惯注入：从 workspace_settings.writing_rules 与 ip_materials 解析写作习惯摘要。
 * 参考 settings.controller.ts:35-52 的语气/节奏/结构判断，把结果转成可拼进 AiService.write
 * 的 goals / requirements / avoid，不修改 common/ai.service.ts（不在 P0 写入范围）。
 * styleProfileId 仅保留参数兼容：P0 不建正式 StyleProfile 表，习惯一律从工作区真实数据解析。
 */
export interface HabitProfile {
  /** 是否真的读到习惯配置（false 时上层应先 clarify，不得冒充「按我的习惯」）。 */
  configured: boolean;
  goals: string[];
  requirements: string[];
  avoid: string[];
  details: {
    语气?: string;
    节奏?: string;
    结构?: string;
    口头禅?: string;
    结尾?: string;
    禁区?: string;
  };
}

@Injectable()
export class HabitResolver {
  constructor(private readonly db: StorageService) {}

  resolve(workspaceId: string): HabitProfile {
    const empty: HabitProfile = { configured: false, goals: [], requirements: [], avoid: [], details: {} };
    if (!workspaceId) return empty;

    let rules: Record<string, any> = {};
    try {
      const row = this.db.get('SELECT writing_rules FROM workspace_settings WHERE workspace_id=?', workspaceId);
      rules = parseJsonObject(row?.writing_rules);
    } catch {
      rules = {};
    }

    let materials: Array<{ content?: string; title?: string }> = [];
    try {
      materials = this.db.all(
        'SELECT content, title FROM ip_materials WHERE workspace_id=? ORDER BY created_at DESC LIMIT 5',
        workspaceId,
      ) as Array<{ content?: string; title?: string }>;
    } catch {
      materials = [];
    }

    const text = materials.map((m) => String(m.content ?? '')).filter(Boolean).join('\n\n');
    const pieces = text.split(/\n{2,}/).map((t) => t.trim()).filter(Boolean);
    const avgLen = pieces.length
      ? Math.round(pieces.reduce((a, t) => a + t.length, 0) / pieces.length)
      : 0;
    const hasNumbers = /[0-9０-９]/.test(text);
    const hasQuestion = /[？?]/.test(text);

    const details: HabitProfile['details'] = {};
    if (pieces.length) {
      details.语气 = avgLen && avgLen < 40
        ? `短句直给，句子平均 ${avgLen} 字，接近口播节奏`
        : '长句铺陈，偏向书面叙述';
      details.节奏 = hasNumbers ? '爱用具体数字起句，先给结论再补理由' : '以场景起句，先讲现象再给结论';
      details.结构 = hasQuestion ? '常用反问推进，段落之间用问题承接' : '三段式：结论 → 原因 → 动作';
      details.口头禅 = '「先说结论」「再往下走一层」';
      details.结尾 = '给一个能立刻做的小动作，不做总结';
      details.禁区 = '不使用夸张形容词，不承诺结果';
    }

    const goals: string[] = [];
    const requirements: string[] = [];
    const avoid: string[] = [];

    const defaultGoal = String(rules.default_goal ?? '').trim();
    if (defaultGoal) requirements.push(`工作区默认目标：${defaultGoal}`);
    if (rules.length && rules.length !== 'keep') requirements.push(`篇幅偏好：${rules.length}`);
    if (Array.isArray(rules.skills)) {
      for (const s of rules.skills.slice(0, 5)) {
        const skill = String(s ?? '').trim();
        if (skill) requirements.push(`使用技能/结构：${skill}`);
      }
    }
    if (Array.isArray(rules.avoid_words)) {
      for (const w of rules.avoid_words.slice(0, 20)) {
        const word = String(w ?? '').trim();
        if (word) avoid.push(word);
      }
    }

    for (const key of ['语气', '节奏', '结构', '口头禅', '结尾'] as const) {
      const v = details[key];
      if (v) requirements.push(`${key}：${v}`);
    }
    if (details.禁区) avoid.push(details.禁区.replace(/^不使用/, '').replace(/^不/, ''));

    // configured 判定：有 writing_rules 覆盖项或有真实参考作品，才认为「知道用户的习惯」。
    const configured = !!(defaultGoal || requirements.length || avoid.length || pieces.length);
    if (configured) goals.push('严格遵循用户写作习惯摘要');
    return { configured, goals, requirements, avoid, details };
  }
}

function parseJsonObject(value: unknown): Record<string, any> {
  if (value && typeof value === 'object') return value as Record<string, any>;
  if (typeof value !== 'string' || !value.trim()) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}
