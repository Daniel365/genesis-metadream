import { COMPLIANCE_PLATFORM_KEYS, PLATFORMS, platformLabel, type PlatformKey } from '../common/catalog/catalog';

/**
 * 一键发布：内容类型与平台映射（单一来源）。
 *
 * 平台 key 用 catalog 的 PlatformKey；mpPlatform 是 MultiPost-Extension 的发布适配器名
 * （见 docs/MULTIPOST_PUBLISH_PLAN.md 的「平台映射」表）；mpAccountKey 是扩展
 * refreshAccountInfoMap 的账号缓存 key —— 只有在这份表里有 key 的平台，
 * 扩展才可能读到浏览器里已登录的账号，其余平台只能手动登记绑定。
 */
export type PublishContentKind = 'video' | 'article' | 'dynamic';

export interface PublishPlatformDef {
  key: PlatformKey;
  label: string;
  /** MultiPost refreshAccountInfoMap 的 key；扩展据此返回 AccountInfo */
  mpAccountKey: string;
  /** 扩展是否能自动识别该平台账号（没有 getter 的平台只能手动绑定，页面标「不可校验」） */
  detectable: boolean;
  /** 各内容类型对应的 MultiPost 平台名；缺省 = 该平台不支持这类内容 */
  targets: Partial<Record<PublishContentKind, string>>;
}

export const PUBLISH_PLATFORMS: readonly PublishPlatformDef[] = [
  {
    key: 'douyin',
    label: platformLabel('douyin'),
    mpAccountKey: 'douyin',
    detectable: true,
    targets: { video: 'VIDEO_DOUYIN', dynamic: 'DYNAMIC_DOUYIN' },
  },
  {
    key: 'xiaohongshu',
    label: platformLabel('xiaohongshu'),
    mpAccountKey: 'rednote',
    detectable: true,
    targets: { dynamic: 'DYNAMIC_REDNOTE', video: 'VIDEO_REDNOTE' },
  },
  {
    key: 'wechat_channels',
    label: platformLabel('wechat_channels'),
    mpAccountKey: 'weixinchannel',
    detectable: false,
    targets: { video: 'VIDEO_WEIXINCHANNEL', dynamic: 'DYNAMIC_WEIXINCHANNEL' },
  },
  {
    key: 'wechat',
    label: platformLabel('wechat'),
    mpAccountKey: 'weixin',
    detectable: false,
    targets: { article: 'ARTICLE_WEIXIN', dynamic: 'DYNAMIC_WEIXIN' },
  },
  {
    key: 'bilibili',
    label: platformLabel('bilibili'),
    mpAccountKey: 'bilibili',
    detectable: true,
    targets: { video: 'VIDEO_BILIBILI', article: 'ARTICLE_BILIBILI', dynamic: 'DYNAMIC_BILIBILI' },
  },
  {
    key: 'kuaishou',
    label: platformLabel('kuaishou'),
    mpAccountKey: 'kuaishou',
    detectable: false,
    targets: { video: 'VIDEO_KUAISHOU', dynamic: 'DYNAMIC_KUAISHOU' },
  },
  {
    key: 'weibo',
    label: platformLabel('weibo'),
    mpAccountKey: 'weibo',
    detectable: false,
    targets: { dynamic: 'DYNAMIC_WEIBO', article: 'ARTICLE_WEIBO', video: 'VIDEO_WEIBO' },
  },
  {
    key: 'zhihu',
    label: platformLabel('zhihu'),
    mpAccountKey: 'zhihu',
    detectable: false,
    targets: { article: 'ARTICLE_ZHIHU', dynamic: 'DYNAMIC_ZHIHU', video: 'VIDEO_ZHIHU' },
  },
];

export const PUBLISH_PLATFORM_MAP: Record<string, PublishPlatformDef> = Object.fromEntries(
  PUBLISH_PLATFORMS.map((p) => [p.key, p]),
);

/** 平台 + 内容类型 → MultiPost 平台名；不支持返回 undefined */
export function mpPlatformFor(platform: string, kind: PublishContentKind): string | undefined {
  return PUBLISH_PLATFORM_MAP[platform]?.targets?.[kind];
}

/** 支持指定内容类型的平台 key 列表 */
export function platformsForKind(kind: PublishContentKind): string[] {
  return PUBLISH_PLATFORMS.filter((p) => !!p.targets[kind]).map((p) => p.key);
}

/** 该平台是否接入违禁词检测（公众号不在合规平台清单里） */
export function hasCompliance(platform: string): boolean {
  return (COMPLIANCE_PLATFORM_KEYS as readonly string[]).includes(platform);
}

const REVIEW_PLATFORM_KEYS = new Set(PLATFORMS.filter((p) => p.surfaces?.includes('review')).map((p) => p.key));

/** 该平台是否支持复盘数据导入（发布成功后一键登记复盘账号用） */
export function hasReview(platform: string): boolean {
  return REVIEW_PLATFORM_KEYS.has(platform as PlatformKey);
}

export const CONTENT_KIND_LABELS: Record<PublishContentKind, string> = {
  video: '视频',
  article: '文章',
  dynamic: '动态 / 图文',
};
