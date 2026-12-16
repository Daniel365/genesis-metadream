import { ChannelHealth, CollectChannel, Platform, Scene } from './channel.contract';

/**
 * 旧式通道 → 新契约的桥。
 *
 * video-intel 里的通道是「属性式 health + 四个固定方法（不带平台参数）」，
 * 那是抖音单平台时代的形状。新契约要带平台、要能声明能力面、要支持 7 个场景。
 *
 * 这里做单向转换，不反过来改旧 adapter —— 旧代码行为完全不变，
 * 只是把它们的健康状态和四个入口包进新形状，好让 CollectHub 统一排序。
 * 等 RedFox 接进来时，它直接用新契约，不需要经过这个桥。
 */
export interface LegacyChannel {
  name: string;
  health: ChannelHealth;
  run: {
    hot: (max: number) => Promise<any[]>;
    keywords: (kws: string[], max: number) => Promise<any[]>;
    accounts: (ids: string[], max: number) => Promise<any[]>;
    url: (url: string) => Promise<any[]>;
  };
}

/** 旧通道默认只覆盖抖音；供应商通道实际支持更多平台，但能力面在 CollectHub 里另配 */
const DEFAULT_SUPPORTS = [{ platform: 'douyin' as Platform, scenes: ['hot', 'search', 'accounts', 'url'] as Scene[] }];

export function fromLegacy(
  ch: LegacyChannel,
  opts: { supports?: CollectChannel['supports']; costPerCall?: number } = {},
): CollectChannel {
  return {
    name: ch.name,
    supports: opts.supports ?? DEFAULT_SUPPORTS,
    costPerCall: opts.costPerCall ?? 0,
    // 旧结构是快照属性，转成方法：读的永远是「当下」的健康状态
    health: () => ch.health,
    run: {
      hot: (_p, max) => ch.run.hot(max),
      search: (_p, kws, max) => ch.run.keywords(kws, max),
      accounts: (_p, ids, max) => ch.run.accounts(ids, max),
      url: (url) => ch.run.url(url),
    },
  };
}
