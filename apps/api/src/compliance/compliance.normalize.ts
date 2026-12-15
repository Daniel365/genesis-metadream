/**
 * 文本归一化 + 坐标映射。
 *
 * 为什么必须有这一层：词表匹配是按字面做的，用户只要在词里插一个空格、零宽字符、
 * 星号或间隔号，「最好」就变成「最 好」「最*好」「最·好」，字面匹配全部漏掉。
 * 实测八种常见变体里，只有原样写法能命中，其余七种全漏 —— 这不是优化项，是漏检 bug。
 *
 * 归一化会把长度改短，所以必须同时产出 map[]，把归一化文本的下标映射回原文下标，
 * 否则前端高亮会错位（命中位置往左偏）。
 */

import { TRAD_TO_SIMP } from './compliance.trad';

/** 需要从匹配视图里抹掉的干扰字符：零宽、空白、常见分隔符 */
const DROP = /[\u200b-\u200f\u202a-\u202e\u2060\ufeff\s\u3000·•*\-_~^|/\\]/;

export interface NormalizedText {
  /** 归一化后的文本（用于匹配） */
  text: string;
  /** map[i] = 归一化文本第 i 个字符在原文中的下标 */
  map: number[];
}

/**
 * NFKC 归一（全角→半角、兼容字符统一）+ 剔除干扰字符，并记录坐标映射。
 * 注意逐字符归一：一个原字符 NFKC 后可能变多个字符（如「㍿」），每个都指向同一原下标。
 */
export function normalize(text: string): NormalizedText {
  const src = String(text ?? '');
  const map: number[] = [];
  let out = '';
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    // 先按单字符归一；对高代理项整体归一，避免拆坏 emoji/生僻字。
    // 繁→简在 NFKC 之后做：NFKC 会把「㈱」这类兼容字符展开，繁简表只处理单字，顺序不能反。
    const base = ch.charCodeAt(0) >= 0xd800 && ch.charCodeAt(0) <= 0xdbff ? ch + (src[i + 1] ?? '') : ch.normalize('NFKC');
    const normalized = base.length === 1 ? (TRAD_TO_SIMP.get(base) ?? base) : base;
    if (normalized.length === 2 && ch.length === 1 && ch.charCodeAt(0) >= 0xd800 && ch.charCodeAt(0) <= 0xdbff) {
      // 代理对整体保留，跳过第二个 code unit
      out += normalized;
      map.push(i, i + 1);
      i += 1;
      continue;
    }
    for (const c of normalized) {
      if (DROP.test(c)) continue;
      out += c;
      map.push(i);
    }
  }
  return { text: out, map };
}

/** 归一化坐标区间 [start, end) → 原文坐标区间 [start, end) */
export function toOriginalSpan(map: number[], start: number, end: number): [number, number] {
  if (!map.length) return [0, 0];
  const s = map[Math.max(0, Math.min(start, map.length - 1))] ?? 0;
  const lastIdx = Math.max(s === 0 ? 0 : 0, Math.min(end - 1, map.length - 1));
  const e = (map[lastIdx] ?? s) + 1;
  return [s, Math.max(e, s + 1)];
}

/**
 * 抗干扰正则：词内允许插入少量非中文干扰字符，用于兜住「最1好」「最.好」这类
 * 归一化抹不掉的变体（数字/字母插在中文词中间）。
 * 只对 AC 粗筛出的候选词构造，不对全词表跑 —— 上千条正则跑长文会有回溯风险。
 */
export function gapPattern(word: string, maxGap = 3): RegExp | null {
  const chars = [...String(word ?? '')];
  if (chars.length < 2) return null;
  const esc = (c: string) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 间隔只接受「归一化之后仍会残留的干扰符」：空白、零宽、常见分隔符。
  // 原实现是 [^汉字\n]（即「非汉字」，把句号逗号感叹号也算了进去），
  // 于是「这病根，治不好」会被拼成「根,治」命中「根治」—— 用户一断句就误报。
  // 允许：空白、零宽、常见分隔符、ASCII 数字/字母（「最1好」「最ab好」这类插字变体）。
  // 排除：一切中文/英文标点（句号逗号感叹号问号分号冒号顿号引号括号）。
  const GAP = '[\\s\\u200b-\\u200f\\u2060\\ufeff·•*\\-_~^|/\\\\0-9A-Za-z]';
  const body = chars.map(esc).join(`${GAP}{0,${maxGap}}`);
  try {
    return /^[A-Za-z0-9]+$/.test(word)
      ? new RegExp(`(?<![A-Za-z0-9])${body}(?![A-Za-z0-9])`, 'gi')
      : new RegExp(body, 'g');
  } catch {
    return null;
  }
}
