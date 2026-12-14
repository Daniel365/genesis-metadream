/** 选题卡片的轻量展示工具：只做格式化，不引入额外依赖。 */

export function fmtCompact(n?: number | null): string {
  const v = Number(n ?? 0);
  if (!Number.isFinite(v)) return '0';
  if (v >= 1e8) return `${(v / 1e8).toFixed(1)}亿`;
  if (v >= 1e4) return `${(v / 1e4).toFixed(1)}万`;
  return String(Math.round(v));
}

export function fmtDateLabel(iso?: string | null): string {
  if (!iso) return '时间未知';
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '时间未知';
  const diff = Date.now() - t;
  const min = Math.round(diff / 6e4);
  if (min < 60) return min <= 1 ? '刚刚' : `${min} 分钟前`;
  const hour = Math.round(min / 60);
  if (hour < 24) return `${hour} 小时前`;
  const day = Math.round(hour / 24);
  if (day < 30) return `${day} 天前`;
  return new Date(t).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
}

/** 素材类型角标：只保留有信息量的类型，具体作品不标 */
export function sourceKindLabel(item: any): string {
  const kind = String(item?.kind ?? '');
  if (kind === 'image') return '图文';
  if (kind === 'hot') return '热点';
  if (item?.low_fans) return '低粉爆款';
  return '';
}

/** 无封面占位：取标题里的第一个拉丁/汉字字符 */
export function sourceInitial(title?: string | null): string {
  const text = String(title ?? '').trim();
  const m = text.match(/[A-Za-z0-9\u4e00-\u9fa5]/);
  return (m?.[0] ?? '题').toUpperCase();
}

const PLATFORM_GRADIENTS: Record<string, string> = {
  douyin: 'linear-gradient(135deg,#111827,#3f3f46)',
  xiaohongshu: 'linear-gradient(135deg,#be123c,#f43f5e)',
  wechat: 'linear-gradient(135deg,#065f46,#10b981)',
  x: 'linear-gradient(135deg,#0f172a,#334155)',
  youtube: 'linear-gradient(135deg,#7f1d1d,#dc2626)',
  other: 'linear-gradient(135deg,#312e81,#6366f1)',
};

/** 占位封面底色：同一平台保持同一视觉，弱化「没图」的存在感 */
export function sourcePlaceholderStyle(platform?: string | null): Record<string, string> {
  return { backgroundImage: PLATFORM_GRADIENTS[String(platform ?? 'other')] ?? PLATFORM_GRADIENTS.other };
}
