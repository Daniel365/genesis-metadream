import { Injectable } from '@nestjs/common';
import { PLATFORMS, RATIOS, RESOLUTIONS, MODELS } from '../common/catalog/catalog';
import { ROUTE_KEY_SPEC, TEXT_ROUTE_KEYS } from '../common/catalog/route-keys';

/**
 * 目录接口：把三份目录（平台 / 比例 / 清晰度 / 模型 / 路由键）一次交给前端。
 *
 * 存在理由：这些目录在仓库里被手抄了三份——
 *   apps/api/src/common/catalog/catalog.ts（后端真源）
 *   apps/web/app/constants/catalog.ts（前端手抄，1558 行）
 *   apps/web/app/pages/system/settings.vue 里的 PLATFORM_LABEL 小表
 * 任何一次平台改名都要三处同改，漏一处就是「设置页显示 douyin、列表页显示抖音」。
 *
 * 本次只把接口建好，不改现有常量的消费方（前端 catalog.ts 被几十个文件 import，
 * 一次性接管风险太大）。前端通过 useCatalog() 拿数据，后续逐步替换。
 *
 * revision：目录内容变化时手动 +1。前端据此判断缓存的接口数据是否过期，
 * 不必每次启动都重新拉（也不必靠时间戳猜）。
 */
export const CATALOG_REVISION = 1;

@Injectable()
export class CatalogService {
  /** 平台：完整定义（含 aliases / surfaces / 颜色），按 order 排序 */
  private platforms() {
    return [...PLATFORMS]
      .sort((a, b) => a.order - b.order)
      .map((p) => ({
        key: p.key,
        label: p.label,
        shortLabel: p.shortLabel,
        aliases: [...p.aliases],
        kind: p.kind,
        order: p.order,
        color: p.color ?? null,
        surfaces: p.surfaces ? [...p.surfaces] : [],
        supportPublish: !!p.supportPublish,
        supportCompliance: !!p.supportCompliance,
      }));
  }

  private ratios() {
    return [...RATIOS]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((r) => ({
        key: r.key,
        label: r.label,
        alias: r.alias,
        ratio: r.ratio,
        pixel: { ...r.pixel },
        displayPixel: { ...r.displayPixel },
        category: r.category,
        generators: [...r.generators],
        platforms: [...r.platforms],
        usage: [...r.usage],
        sortOrder: r.sortOrder,
        legacy: !!r.legacy,
      }));
  }

  private resolutions() {
    return [...RESOLUTIONS]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((r) => ({
        key: r.key,
        label: r.label,
        media: r.media,
        usage: [...r.usage],
        pixelHint: r.pixelHint,
        numeric: r.numeric,
        note: r.note ?? null,
        default: !!r.default,
        sortOrder: r.sortOrder,
      }));
  }

  private models() {
    return [...MODELS]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((m) => ({
        key: m.key,
        label: m.label,
        alias: [...m.alias],
        usage: m.usage,
        tier: m.tier,
        provider: m.provider,
        sortOrder: m.sortOrder,
        default: !!m.default,
        ratios: m.ratios ? [...m.ratios] : null,
        resolutions: m.resolutions ? [...m.resolutions] : null,
        description: m.description,
        note: m.note ?? null,
      }));
  }

  /**
   * 路由键：顺序即设置页矩阵的行顺序。
   * parent 保留原值（null 表示继承链的根），前端据此画「继承」关系。
   */
  private routeKeys() {
    return TEXT_ROUTE_KEYS.map((key) => {
      const spec = ROUTE_KEY_SPEC[key];
      return {
        key,
        label: spec.label,
        skillInjected: spec.skillInjected,
        allowsBridge: spec.allowsBridge,
        parent: spec.parent,
        kinds: [...spec.kinds],
      };
    });
  }

  catalog() {
    return {
      revision: CATALOG_REVISION,
      platforms: this.platforms(),
      ratios: this.ratios(),
      resolutions: this.resolutions(),
      models: this.models(),
      route_keys: this.routeKeys(),
    };
  }
}
