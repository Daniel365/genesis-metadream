/**
 * 插件运行时：侧栏 slot 聚合（唯一职责）。
 *
 * 类型真源在 ~/types/plugin（单一配置来源）。本文件不再 re-export 类型，
 * 避免 Nuxt 自动导入产生同名重复告警；调用点统一
 * `import type { PluginItem } from '~/types/plugin'`。
 */
import type { PluginSlot } from '~/types/plugin';

export const usePluginSlots = () => useState<PluginSlot[]>('plugin-slots', () => []);

export const loadPluginSlots = async (force = false) => {
  const slots = usePluginSlots();
  if (!force && slots.value.length) return slots.value;
  try {
    const data = await useApi().get<{ slots: PluginSlot[] }>('/plugins/ui-slots');
    slots.value = data?.slots ?? [];
  } catch {
    slots.value = [];
  }
  return slots.value;
};
