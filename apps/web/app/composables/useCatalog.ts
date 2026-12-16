/**
 * 目录（平台 / 比例 / 清晰度 / 模型 / 路由键）的接口版本。
 *
 * 背景：同一份目录现在被抄了三份——
 *   apps/api/src/common/catalog/catalog.ts       后端真源
 *   apps/web/app/constants/catalog.ts            前端手抄（1558 行，几十个文件 import）
 *   pages/system/settings.vue 里的 PLATFORM_LABEL 小表
 * 改一个平台名要三处同改。本 composable 把接口数据备好，后续逐步替换现有常量的消费方；
 * **本次不接管 `~/constants/catalog`**——那份常量有 1558 行、被几十个文件 import，
 * 一次性切换风险太大。
 *
 * 缓存策略：useState 单例 + revision 比对。后端 revision 变了才覆盖本地缓存，
 * 否则启动时直接用上次的结果，不阻塞首屏。
 */

export interface CatalogPlatform {
  key: string;
  label: string;
  shortLabel: string;
  aliases: string[];
  kind: 'feed' | 'video' | 'article' | 'virtual';
  order: number;
  color: string | null;
  surfaces: string[];
  supportPublish: boolean;
  supportCompliance: boolean;
}

export interface CatalogRatio {
  key: string;
  label: string;
  alias: string;
  ratio: number;
  pixel: { width: number; height: number };
  displayPixel: { width: number; height: number };
  category: 'vertical' | 'square' | 'horizontal';
  generators: string[];
  platforms: string[];
  usage: string[];
  sortOrder: number;
  legacy: boolean;
}

export interface CatalogResolution {
  key: string;
  label: string;
  media: 'video' | 'image';
  usage: string[];
  pixelHint: number | null;
  numeric: number | null;
  note: string | null;
  default: boolean;
  sortOrder: number;
}

export interface CatalogModel {
  key: string;
  label: string;
  alias: string[];
  usage: 'video' | 'image';
  tier: string;
  provider: string;
  sortOrder: number;
  default: boolean;
  ratios: string[] | null;
  resolutions: string[] | null;
  description: string;
  note: string | null;
}

export interface CatalogRouteKey {
  key: string;
  label: string;
  skillInjected: boolean;
  allowsBridge: boolean;
  parent: string | null;
  kinds: Array<'text' | 'image' | 'video'>;
}

export interface Catalog {
  revision: number;
  platforms: CatalogPlatform[];
  ratios: CatalogRatio[];
  resolutions: CatalogResolution[];
  models: CatalogModel[];
  route_keys: CatalogRouteKey[];
}

/** 单例缓存：整个 SPA 只持有一份 */
const useCatalogCache = () => useState<Catalog | null>('global-catalog', () => null);

/**
 * 进行中的请求：并发调用只发一次（启动时多个组件同时 useCatalog() 很常见）。
 * 用模块级变量而不是 useState——Promise 进 useState 会被 SSR 载荷序列化，
 * 而 devalue 序列化不了 Promise。目录是全局静态数据，跨请求共享这个 promise 没有副作用。
 */
let inflight: Promise<Catalog | null> | null = null;

export function useCatalog() {
  const api = useApi();
  const cache = useCatalogCache();

  /** 拉一次目录；已有缓存且 revision 相同则直接复用 */
  const load = async (opts: { force?: boolean } = {}): Promise<Catalog | null> => {
    if (!opts.force && cache.value) return cache.value;
    if (inflight) return inflight;

    const p = (async () => {
      try {
        const res = await api.get<Catalog>('/system/config/catalog');
        if (!res) return cache.value;
        // revision 相同 → 内容没变，保留旧对象，避免下游 watch 白触发
        if (cache.value && cache.value.revision === res.revision && !opts.force) return cache.value;
        cache.value = res;
        return res;
      } catch {
        // 目录拉不到不能拖垮页面：调用方拿 null 就回落到现有常量
        return cache.value;
      } finally {
        inflight = null;
      }
    })();

    inflight = p;
    return p;
  };

  /** 启动即预热（幂等，有缓存就不发请求） */
  const ensure = () => load();

  /** 平台 label 查表：后端接口优先，接口没回来时回落传入的兜底 */
  const platformLabel = (key: string, fallback?: string): string =>
    cache.value?.platforms.find((p) => p.key === key)?.label ?? fallback ?? key;

  const platforms = computed(() => cache.value?.platforms ?? []);
  const ratios = computed(() => cache.value?.ratios ?? []);
  const resolutions = computed(() => cache.value?.resolutions ?? []);
  const models = computed(() => cache.value?.models ?? []);
  const routeKeys = computed(() => cache.value?.route_keys ?? []);
  const revision = computed(() => cache.value?.revision ?? 0);
  const loaded = computed(() => !!cache.value);

  return { load, ensure, platformLabel, platforms, ratios, resolutions, models, routeKeys, revision, loaded };
}
