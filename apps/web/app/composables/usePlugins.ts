/** 插件运行时：侧栏 slot 聚合 + 插件列表/开关/配置。全局单例，工作台无关。 */
export interface PluginSlot {
  pluginId: string;
  pluginName: string;
  section: 'flow' | 'studio' | 'resources';
  label: string;
  path: string;
  icon?: string;
  order?: number;
  badge?: string;
}

export interface PluginSetting {
  key: string;
  label: string;
  type: 'string' | 'boolean' | 'select';
  default?: string | boolean;
  options?: string[];
  help?: string;
}

export interface PluginItem {
  id: string;
  name: string;
  version: string;
  description: string;
  author?: string;
  icon?: string;
  capabilities?: string[];
  uiSlots?: PluginSlot[];
  page?: { title?: string; description?: string };
  settings?: PluginSetting[];
  enabled: boolean;
  config: Record<string, any>;
  installed_at: string | null;
}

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
