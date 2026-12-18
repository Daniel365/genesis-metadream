import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Resvg, type ResvgRenderOptions } from '@resvg/resvg-js';

/**
 * 小红书图卡渲染器：把 repurpose（format=xiaohongshu）的文字卡 / 稿件正文
 * 渲染成 PNG 位图，供一键发布上传（MultiPost DynamicData.images）。
 *
 * 纯本地渲染：SVG 由本文件拼装，@resvg/resvg-js（预编译 napi 二进制）转 PNG；
 * 字体优先系统字体（PingFang SC / Hiragino Sans GB / 微软雅黑 / Noto Sans CJK …），
 * 无桌面字体的服务器可用环境变量指定：
 *   PUBLISH_CARD_FONT_FILES=/path/to/font.ttf:/path/to/font2.otf   （path.delimiter 分隔）
 *   PUBLISH_CARD_FONT_FAMILY=Noto Sans CJK SC
 */

export interface XhsCardInput {
  index?: number;
  heading?: string;
  text?: string;
  ratio?: string;
  resolution?: string;
  model?: string;
}

export interface XhsCard {
  heading: string;
  text: string;
}

/** 渲染版式版本号：改版式时 +1，避免命中旧的缓存 PNG */
export const CARD_RENDER_VERSION = 1;

interface Palette {
  accent: string;
  bg: string;
  surface: string;
  ink: string;
  muted: string;
  onAccent: string;
}

const PALETTES: Record<string, Palette> = {
  classic_blue: { accent: '#1f5f9e', bg: '#eef4fb', surface: '#ffffff', ink: '#1c2733', muted: '#5d6e80', onAccent: '#ffffff' },
  book_purple: { accent: '#843d60', bg: '#f9f1f5', surface: '#ffffff', ink: '#2e2129', muted: '#7c6270', onAccent: '#ffffff' },
  fresh_green: { accent: '#287457', bg: '#eef7f2', surface: '#ffffff', ink: '#1d2c26', muted: '#5d7268', onAccent: '#ffffff' },
  warm_magazine: { accent: '#b3653a', bg: '#fbf3e9', surface: '#ffffff', ink: '#30241b', muted: '#806a58', onAccent: '#ffffff' },
  minimal_black_gold: { accent: '#1b1824', bg: '#f4f1ea', surface: '#ffffff', ink: '#1f1c26', muted: '#6d6877', onAccent: '#e8c98a' },
};

const DEFAULT_THEME = 'classic_blue';
const DEFAULT_RATIO = '3:4';

const paletteOf = (theme?: string): Palette => PALETTES[String(theme ?? '')] ?? PALETTES[DEFAULT_THEME];

export const FONT_FAMILY = [
  "'PingFang SC'", "'Hiragino Sans GB'", "'Microsoft YaHei'", "'Noto Sans CJK SC'", "'Noto Sans SC'",
  "'Source Han Sans SC'", "'WenQuanYi Micro Hei'", "'Heiti SC'", "'Arial Unicode MS'", 'sans-serif',
].join(',');

/** 卡片尺寸：短边固定 1080，按比例推另一边（3:4 → 1080×1440，9:21 → 1080×2520，16:9 → 1920×1080） */
export function cardSize(ratio?: string): { width: number; height: number } {
  const m = String(ratio ?? '').trim().match(/^(\d+(?:\.\d+)?)\s*[:：/]\s*(\d+(?:\.\d+)?)$/);
  let rw = 3;
  let rh = 4;
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a > 0 && b > 0 && a <= 30 && b <= 30) { rw = a; rh = b; }
  }
  const BASE = 1080;
  const short = Math.min(rw, rh);
  return { width: Math.round(BASE * (rw / short)), height: Math.round(BASE * (rh / short)) };
}

/* ------------------------------------------------------------- text layout */

const isWide = (ch: string): boolean => {
  const c = ch.codePointAt(0) ?? 0;
  return (
    (c >= 0x2e80 && c <= 0xa4cf) // CJK 部首 / 标点 / 假名 / 汉字
    || (c >= 0xa960 && c <= 0xa97f)
    || (c >= 0xac00 && c <= 0xd7a3) // 韩文
    || (c >= 0xf900 && c <= 0xfaff)
    || (c >= 0xfe30 && c <= 0xfe6f) // 竖排/兼容标点
    || (c >= 0xff00 && c <= 0xff60) // 全角
    || (c >= 0xffe0 && c <= 0xffe6)
    || (c >= 0x20000 && c <= 0x3fffd)
  );
};

const charRatio = (ch: string, bold: boolean): number => {
  let w: number;
  if (ch === ' ') w = 0.32;
  else if (ch === '\t') w = 1.2;
  else if (isWide(ch)) w = 1.0;
  else if (/[0-9]/.test(ch)) w = 0.58;
  else if (/[A-Z]/.test(ch)) w = 0.68;
  else if (/[a-z]/.test(ch)) w = 0.55;
  else if (/[.,:;'!|()\[\]{}\-]/.test(ch)) w = 0.36;
  else w = 0.62;
  return w * (bold ? 1.04 : 1);
};

/** 估算文本宽度（无字形度量 API，按字符类目估宽，够排版用） */
export function textWidth(text: string, fontSize: number, bold = false): number {
  let w = 0;
  for (const ch of Array.from(String(text ?? ''))) w += charRatio(ch, bold) * fontSize;
  return w;
}

/** 断行 token：连续 ASCII 词算一个 token，CJK 单字一个 token，空格单独 */
function tokenize(line: string): string[] {
  const out: string[] = [];
  let buf = '';
  for (const ch of Array.from(line)) {
    if (isWide(ch) || ch === ' ' || ch === '\t') {
      if (buf) { out.push(buf); buf = ''; }
      out.push(ch);
    } else {
      buf += ch;
    }
  }
  if (buf) out.push(buf);
  return out;
}

const NO_START = new Set(Array.from('，。、！？；：）】》」』”’…—·,.!?;:)]}%'));
const NO_END = new Set(Array.from('（【《「『“‘([{'));

export function wrapText(
  text: string,
  fontSize: number,
  maxWidth: number,
  opts: { bold?: boolean; maxLines?: number } = {},
): { lines: string[]; overflow: boolean } {
  const bold = !!opts.bold;
  const maxLines = opts.maxLines ?? 999;
  const rawLines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const lines: string[] = [];
  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) {
      if (lines.length && lines[lines.length - 1] !== '') lines.push('');
      continue;
    }
    let cur = '';
    let curW = 0;
    const pushCur = () => {
      lines.push(cur.replace(/\s+$/, ''));
      cur = '';
      curW = 0;
    };
    const pushToken = (tok: string, isSpace: boolean) => {
      if (isSpace && !cur) return; // 行首不留空格
      const w = textWidth(tok, fontSize, bold);
      if (curW + w <= maxWidth) { cur += tok; curW += w; return; }
      // 避头：行首禁则标点（，。、）等）允许略微溢出挂在上一行行尾
      if (cur && !isSpace && NO_START.has(Array.from(tok)[0]) && curW + w <= maxWidth + fontSize * 1.05) {
        cur += tok;
        curW += w;
        return;
      }
      // 避尾：行尾禁则开括号（（【《 等）挪到下一行
      let carry = '';
      if (cur) {
        const chars = Array.from(cur);
        while (chars.length > 1 && NO_END.has(chars[chars.length - 1])) {
          carry = chars.pop()! + carry;
        }
        if (carry) {
          cur = chars.join('');
          curW = textWidth(cur, fontSize, bold);
        }
        pushCur();
      }
      const next = carry + (isSpace ? '' : tok);
      if (!next) return;
      const nw = textWidth(next, fontSize, bold);
      if (nw <= maxWidth) { cur = next; curW = nw; return; }
      // 一个 token 比整行还宽：按字符硬拆
      for (const ch of Array.from(next)) {
        const cw = textWidth(ch, fontSize, bold);
        if (curW + cw > maxWidth && cur) pushCur();
        cur += ch;
        curW += cw;
      }
    };
    for (const tok of tokenize(trimmed)) pushToken(tok, tok === ' ' || tok === '\t');
    if (cur) pushCur();
  }
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  let overflow = false;
  if (lines.length > maxLines) {
    overflow = true;
    lines.length = maxLines;
  }
  return { lines, overflow };
}

const ellipsize = (line: string, fontSize: number, maxWidth: number, bold: boolean): string => {
  let chars = Array.from(line);
  if (textWidth(chars.join('') + '…', fontSize, bold) <= maxWidth) return chars.join('') + '…';
  while (chars.length > 1) {
    chars = chars.slice(0, -1);
    if (textWidth(chars.join('') + '…', fontSize, bold) <= maxWidth) break;
  }
  return chars.join('') + '…';
};

export interface Fitted {
  size: number;
  lineH: number;
  lines: string[];
}

export function fitBlock(text: string, o: {
  maxWidth: number;
  maxHeight: number;
  maxSize: number;
  minSize: number;
  lineHeight: number;
  bold?: boolean;
  maxLines: number;
}): Fitted {
  let size = Math.round(o.maxSize);
  const minSize = Math.round(o.minSize);
  for (;;) {
    const lineH = Math.round(size * o.lineHeight);
    const { lines, overflow } = wrapText(text, size, o.maxWidth, { bold: o.bold, maxLines: o.maxLines });
    const maxFit = Math.max(1, Math.floor(o.maxHeight / lineH));
    const fits = !overflow && lines.length <= maxFit;
    if (fits || size <= minSize) {
      let outLines = lines;
      let truncated = overflow;
      if (outLines.length > maxFit) {
        outLines = outLines.slice(0, maxFit);
        truncated = true;
      }
      while (outLines.length > 1 && outLines[outLines.length - 1] === '') {
        outLines = outLines.slice(0, -1);
      }
      if (truncated && outLines.length) {
        const last = outLines[outLines.length - 1] || '';
        outLines = [...outLines.slice(0, -1), ellipsize(last, size, o.maxWidth, !!o.bold)];
      }
      return { size, lineH, lines: outLines.filter((l, i, arr) => !(l === '' && i === arr.length - 1)) };
    }
    size = Math.max(minSize, size - Math.max(2, Math.round(o.maxSize * 0.05)));
  }
}

export const esc = (s: string) => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');

const pad2 = (n: number) => String(n).padStart(2, '0');

/* -------------------------------------------------------------- svg cards */

interface CardLayoutInput {
  card: XhsCard;
  index: number;
  total: number;
  palette: Palette;
  width: number;
  height: number;
}

function coverSvg({ card, index, total, palette: p, width: W, height: H }: CardLayoutInput): string {
  const S = Math.min(W, H);
  const u = S / 1080;
  const mx = Math.round(96 * u);
  const maxW = W - mx * 2;
  const heading = fitBlock(card.heading || '未命名', {
    maxWidth: maxW, maxHeight: H * 0.42, maxSize: 112 * u, minSize: 60 * u, lineHeight: 1.26, bold: true, maxLines: 4,
  });
  const body = card.text ? fitBlock(card.text, {
    maxWidth: maxW, maxHeight: H * 0.26, maxSize: 48 * u, minSize: 34 * u, lineHeight: 1.76, bold: false, maxLines: 6,
  }) : null;
  const gap1 = Math.round(56 * u);
  const barH = Math.round(8 * u);
  const gap2 = body ? Math.round(52 * u) : 0;
  const headH = heading.lines.length * heading.lineH;
  const bodyH = body ? body.lines.length * body.lineH : 0;
  const totalH = headH + gap1 + barH + gap2 + bodyH;
  const topY = Math.round((H - totalH) / 2);

  const texts: string[] = [];
  const baseOf = (size: number) => Math.round(size * 0.9);
  heading.lines.forEach((line, i) => {
    texts.push(
      `<text x="${mx}" y="${topY + i * heading.lineH + baseOf(heading.size)}" font-family="${FONT_FAMILY}" font-size="${heading.size}" font-weight="700" fill="${p.onAccent}">${esc(line)}</text>`,
    );
  });
  const barY = topY + headH + gap1;
  let y = barY + barH + gap2;
  if (body) {
    body.lines.forEach((line, i) => {
      texts.push(
        `<text x="${mx}" y="${y + i * body.lineH + baseOf(body.size)}" font-family="${FONT_FAMILY}" font-size="${body.size}" fill="${p.onAccent}" fill-opacity="0.9">${esc(line)}</text>`,
      );
    });
    y += bodyH;
  }

  const topRowY = Math.round(110 * u);
  const pillW = Math.round(190 * u);
  const pillH = Math.round(56 * u);
  const pillFont = Math.round(28 * u);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${p.accent}"/>
  <circle cx="${W - Math.round(40 * u)}" cy="${Math.round(H * 0.16)}" r="${Math.round(280 * u)}" fill="none" stroke="${p.onAccent}" stroke-opacity="0.14" stroke-width="${Math.max(2, Math.round(3 * u))}"/>
  <circle cx="${Math.round(W * 0.9)}" cy="${Math.round(H * 0.86)}" r="${Math.round(330 * u)}" fill="${p.onAccent}" fill-opacity="0.07"/>
  <circle cx="${Math.round(W * 0.16)}" cy="${Math.round(H * 0.93)}" r="${Math.round(120 * u)}" fill="${p.onAccent}" fill-opacity="0.06"/>
  <rect x="${mx}" y="${topRowY - pillH / 2}" width="${pillW}" height="${pillH}" rx="${pillH / 2}" fill="none" stroke="${p.onAccent}" stroke-opacity="0.5" stroke-width="${Math.max(1.5, Math.round(2 * u))}"/>
  <text x="${mx + pillW / 2}" y="${topRowY + Math.round(pillFont * 0.36)}" text-anchor="middle" font-family="${FONT_FAMILY}" font-size="${pillFont}" fill="${p.onAccent}" fill-opacity="0.92">图文卡片</text>
  <text x="${W - mx}" y="${topRowY + Math.round(pillFont * 0.36)}" text-anchor="end" font-family="${FONT_FAMILY}" font-size="${Math.round(30 * u)}" font-weight="700" fill="${p.onAccent}" fill-opacity="0.85" letter-spacing="${Math.round(2 * u)}">${pad2(index + 1)} / ${pad2(total)}</text>
  ${texts.join('\n  ')}
  <rect x="${mx}" y="${barY}" width="${Math.round(128 * u)}" height="${barH}" rx="${barH / 2}" fill="${p.onAccent}" fill-opacity="0.58"/>
</svg>`;
}

function bodySvg({ card, index, total, palette: p, width: W, height: H }: CardLayoutInput): string {
  const S = Math.min(W, H);
  const u = S / 1080;
  const margin = Math.round(64 * u);
  const cardX = margin;
  const cardY = margin;
  const cardW = W - margin * 2;
  const cardH = H - margin * 2;
  const rx = Math.round(48 * u);
  const padX = Math.round(84 * u);
  const innerX = cardX + padX;
  const innerW = cardW - padX * 2;
  const footerH = Math.round(110 * u);
  const padTop = Math.round(96 * u);
  const availH = cardH - padTop * 2 - footerH;

  const heading = fitBlock(card.heading || '未命名', {
    maxWidth: innerW - Math.round(34 * u), maxHeight: availH * 0.46, maxSize: 84 * u, minSize: 52 * u,
    lineHeight: 1.32, bold: true, maxLines: 3,
  });
  const headH = heading.lines.length * heading.lineH;
  const gap1 = Math.round(44 * u);
  const barH = Math.round(10 * u);
  const barW = Math.round(104 * u);
  const gap2 = Math.round(56 * u);
  const bodyMaxH = Math.max(Math.round(120 * u), availH - headH - gap1 - barH - gap2);
  const body = card.text ? fitBlock(card.text, {
    maxWidth: innerW, maxHeight: bodyMaxH, maxSize: 46 * u, minSize: 32 * u, lineHeight: 1.8, bold: false, maxLines: 14,
  }) : { size: Math.round(46 * u), lineH: 0, lines: [] as string[] };
  const bodyH = body.lines.length * body.lineH;
  const totalH = headH + gap1 + barH + gap2 + bodyH;
  const startY = cardY + padTop + Math.max(0, Math.round((availH - totalH) / 2));

  const baseOf = (size: number) => Math.round(size * 0.88);
  const texts: string[] = [];
  // 标题左侧竖条
  texts.push(
    `<rect x="${innerX}" y="${startY + Math.round(heading.size * 0.14)}" width="${Math.round(10 * u)}" height="${Math.max(Math.round(24 * u), headH - Math.round(heading.size * 0.3))}" rx="${Math.round(5 * u)}" fill="${p.accent}"/>`,
  );
  heading.lines.forEach((line, i) => {
    texts.push(
      `<text x="${innerX + Math.round(34 * u)}" y="${startY + i * heading.lineH + baseOf(heading.size)}" font-family="${FONT_FAMILY}" font-size="${heading.size}" font-weight="700" fill="${p.ink}">${esc(line)}</text>`,
    );
  });
  const barY = startY + headH + gap1;
  texts.push(`<rect x="${innerX}" y="${barY}" width="${barW}" height="${barH}" rx="${barH / 2}" fill="${p.accent}"/>`);
  const bodyY = barY + barH + gap2;
  body.lines.forEach((line, i) => {
    texts.push(
      `<text x="${innerX}" y="${bodyY + i * body.lineH + baseOf(body.size)}" font-family="${FONT_FAMILY}" font-size="${body.size}" fill="${p.ink}" fill-opacity="0.88">${esc(line)}</text>`,
    );
  });

  // 页脚：左「01 / 06」右进度点
  const footY = cardY + cardH - Math.round(56 * u);
  const footFont = Math.round(28 * u);
  const progress: string[] = [];
  const maxDots = 12;
  if (total > 1 && total <= maxDots) {
    const dotR = Math.round(7 * u);
    const step = Math.round(30 * u);
    const startX = cardX + cardW - padX - dotR - (total - 1) * step;
    for (let i = 0; i < total; i += 1) {
      const active = i === index;
      progress.push(
        `<circle cx="${startX + i * step}" cy="${footY - Math.round(footFont * 0.32)}" r="${active ? dotR + Math.round(2 * u) : dotR}" fill="${p.accent}" fill-opacity="${active ? 1 : 0.22}"/>`,
      );
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs><clipPath id="cardClip"><rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="${rx}"/></clipPath></defs>
  <rect width="${W}" height="${H}" fill="${p.bg}"/>
  <rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="${rx}" fill="${p.surface}"/>
  <g clip-path="url(#cardClip)">
    <circle cx="${cardX + cardW - Math.round(20 * u)}" cy="${cardY + Math.round(20 * u)}" r="${Math.round(230 * u)}" fill="${p.accent}" fill-opacity="0.05"/>
    <circle cx="${cardX + Math.round(10 * u)}" cy="${cardY + cardH - Math.round(10 * u)}" r="${Math.round(170 * u)}" fill="${p.accent}" fill-opacity="0.045"/>
    <rect x="${cardX}" y="${cardY}" width="${cardW}" height="${Math.round(14 * u)}" fill="${p.accent}"/>
  </g>
  <text x="${innerX}" y="${footY}" font-family="${FONT_FAMILY}" font-size="${footFont}" font-weight="700" fill="${p.muted}" letter-spacing="${Math.round(2 * u)}">${pad2(index + 1)} / ${pad2(total)}</text>
  ${progress.join('\n  ')}
  ${texts.join('\n  ')}
</svg>`;
}

interface FontCandidate { file: string; family: string }

/** 各平台常见中文字体：显式加载比每次扫描全部系统字体快一个数量级（~100ms/张 vs ~900ms/张） */
const FONT_CANDIDATES: FontCandidate[] = [
  { file: '/System/Library/Fonts/PingFang.ttc', family: 'PingFang SC' },
  { file: '/System/Library/Fonts/Hiragino Sans GB.ttc', family: 'Hiragino Sans GB' },
  { file: '/System/Library/Fonts/STHeiti Medium.ttc', family: 'Heiti SC' },
  { file: 'C:\\Windows\\Fonts\\msyh.ttc', family: 'Microsoft YaHei' },
  { file: 'C:\\Windows\\Fonts\\msyhbd.ttc', family: 'Microsoft YaHei' },
  { file: 'C:\\Windows\\Fonts\\simhei.ttf', family: 'SimHei' },
  { file: '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', family: 'Noto Sans CJK SC' },
  { file: '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', family: 'Noto Sans CJK SC' },
  { file: '/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc', family: 'Noto Sans CJK SC' },
  { file: '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc', family: 'Noto Sans CJK SC' },
  { file: '/usr/share/fonts/truetype/wqy/wqy-microhei.ttc', family: 'WenQuanYi Micro Hei' },
  { file: '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc', family: 'WenQuanYi Zen Hei' },
];

let cachedResvgOpts: ResvgRenderOptions | null = null;

function resvgOptions(): ResvgRenderOptions {
  if (cachedResvgOpts) return cachedResvgOpts;
  const envFiles = String(process.env.PUBLISH_CARD_FONT_FILES ?? '')
    .split(path.delimiter).map((s) => s.trim()).filter((f) => f && fs.existsSync(f));
  const envFamily = String(process.env.PUBLISH_CARD_FONT_FAMILY ?? '').trim();
  if (envFiles.length) {
    cachedResvgOpts = {
      font: { loadSystemFonts: false, fontFiles: envFiles, defaultFontFamily: envFamily || 'sans-serif' },
      textRendering: 2,
      shapeRendering: 2,
    };
    return cachedResvgOpts;
  }
  const found = FONT_CANDIDATES.filter((c) => { try { return fs.existsSync(c.file); } catch { return false; } });
  if (found.length) {
    cachedResvgOpts = {
      font: {
        loadSystemFonts: false,
        fontFiles: found.map((f) => f.file),
        defaultFontFamily: envFamily || found[0].family,
        sansSerifFamily: found[0].family,
      },
      textRendering: 2,
      shapeRendering: 2,
    };
    return cachedResvgOpts;
  }
  // 找不到已知字体文件：回退系统字体扫描（慢，但任何装了中文字体的机器都能出图）
  cachedResvgOpts = {
    font: { loadSystemFonts: true, defaultFontFamily: envFamily || 'PingFang SC' },
    textRendering: 2,
    shapeRendering: 2,
  };
  return cachedResvgOpts;
}

export interface RenderedCard {
  index: number;
  width: number;
  height: number;
  png: Buffer;
}

export interface RenderCardsOptions {
  ratio?: string;
  theme?: string;
}

export function renderSvgPng(svg: string): Buffer {
  return new Resvg(svg, resvgOptions()).render().asPng();
}

/** 把一组文字卡渲染成 PNG（第一张为封面样式，其余为正文卡样式） */
export function renderXhsCards(cards: XhsCard[], opts: RenderCardsOptions = {}): RenderedCard[] {
  const list = (cards ?? []).map((c) => ({
    heading: String(c?.heading ?? '').trim(),
    text: String(c?.text ?? '').trim(),
  }));
  if (!list.length) return [];
  const { width, height } = cardSize(opts.ratio);
  const palette = paletteOf(opts.theme);
  const options = resvgOptions();
  return list.map((card, index) => {
    const svg = index === 0
      ? coverSvg({ card, index, total: list.length, palette, width, height })
      : bodySvg({ card, index, total: list.length, palette, width, height });
    const rendered = new Resvg(svg, options).render();
    return { index, width: rendered.width, height: rendered.height, png: rendered.asPng() };
  });
}

/** 卡片集合指纹：同文案 + 同比例 + 同主题 + 同版式 → 复用已落盘的 PNG */
export function cardSetHash(cards: XhsCard[], ratio?: string, theme?: string): string {
  const payload = {
    v: CARD_RENDER_VERSION,
    ratio: String(ratio || DEFAULT_RATIO),
    theme: String(theme || DEFAULT_THEME),
    cards: (cards ?? []).map((c) => ({ h: String(c?.heading ?? ''), t: String(c?.text ?? '') })),
  };
  return createHash('sha1').update(JSON.stringify(payload)).digest('hex').slice(0, 16);
}

/** 把 repurpose 产物里的 images（xhsCards 生成的卡片对象）规整成文字卡 */
export function normalizeCards(raw: any[]): XhsCard[] {
  return (Array.isArray(raw) ? raw : [])
    .map((c: any) => ({
      heading: String(c?.heading ?? c?.title ?? '').trim(),
      text: String(c?.text ?? c?.body ?? '').trim(),
    }))
    .filter((c) => c.heading || c.text);
}

/* ---------------------------------------------------- 稿件正文 → 自动分卡 */

const stripMarkdown = (s: string) => String(s ?? '')
  .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^#{1,6}\s+/gm, '')
  .replace(/^>\s?/gm, '')
  .replace(/^[-*+]\s+/gm, '')
  .replace(/(\*\*|__|`)/g, '')
  .replace(/\s+/g, ' ')
  .trim();

const chunkText = (text: string, max: number): string[] => {
  const clean = stripMarkdown(text);
  if (clean.length <= max) return clean ? [clean] : [];
  const sentences = clean.match(/[^。！？!?；;]+[。！？!?；;]?/g) ?? [clean];
  const out: string[] = [];
  let cur = '';
  for (const s of sentences) {
    if ((cur + s).length > max && cur) { out.push(cur.trim()); cur = ''; }
    if (s.length > max) {
      if (cur) { out.push(cur.trim()); cur = ''; }
      for (let i = 0; i < s.length; i += max) out.push(s.slice(i, i + max).trim());
    } else {
      cur += s;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
};

/**
 * 没有现成图卡时（如从「稿件」直接发小红书），按标题 + 正文自动分卡：
 * 第 1 张封面卡（标题 + 首段摘要），后续每个段落一张卡，长段按句切到 ≤ 90 字，最多 max 张。
 */
export function synthesizeCards(title: string, content: string, max = 8): XhsCard[] {
  const t = stripMarkdown(title) || '未命名';
  const rawParagraphs = String(content ?? '').replace(/\r\n?/g, '\n').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const cards: XhsCard[] = [];
  const paragraphs: Array<{ heading: string; chunks: string[] }> = [];
  for (const para of rawParagraphs) {
    const m = para.match(/^#{1,6}\s+(.+)$/);
    if (m) {
      const heading = stripMarkdown(m[1]).slice(0, 18);
      const rest = para.slice(m[0].length).trim();
      paragraphs.push({ heading, chunks: rest ? chunkText(rest, 90) : [] });
      continue;
    }
    const chunks = chunkText(para, 90);
    if (!chunks.length) continue;
    // 上一段只有小标题没有正文（如单独的 `## 三步法`）：把这一段的首块并进去当正文
    const last = paragraphs[paragraphs.length - 1];
    if (last && last.heading && !last.chunks.length) last.chunks = chunks;
    else paragraphs.push({ heading: '', chunks });
  }
  const first = paragraphs.shift();
  const coverText = first?.chunks[0] ?? '';
  cards.push({ heading: t, text: coverText });
  if (first) {
    for (const extra of first.chunks.slice(1)) cards.push({ heading: '接着上页', text: extra });
  }
  for (const p of paragraphs) {
    const chunks = p.chunks.length ? p.chunks : [''];
    for (const chunk of chunks) {
      if (cards.length >= max) return cards;
      cards.push({ heading: p.heading || `要点 ${cards.length}`, text: chunk });
    }
  }
  return cards.slice(0, max);
}
