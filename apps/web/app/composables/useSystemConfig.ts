/**
 * 系统配置（全局，不随工作台切换）。
 *
 * 三个接口：
 *   GET  /system/config          全量生效配置（分好组，敏感项只回掩码）
 *   POST /system/config          批量保存（空串 = 删除覆盖，回落到 env）
 *   GET  /system/status          模型 / 采集 / 调度三路实时状态
 */

export interface ConfigItem {
  key: string;
  group: string;
  label: string;
  desc: string;
  type: 'text' | 'number' | 'switch';
  options: Array<{ value: string; label: string }> | null;
  secret: boolean;
  restart_required: boolean;
  configured: boolean;
  source: 'db' | 'env' | 'default';
  value: string;
  default: string;
}

export interface ConfigGroup {
  key: string;
  label: string;
  desc: string;
  items: ConfigItem[];
}

export interface ScheduleStatus {
  enabled: boolean;
  interval_days: number;
  max_items: number;
  keywords: string[];
  /** 最近一次执行时间（失败也算，只用于展示） */
  last_run_at: string | null;
  /** 最近一次成功时间，周期计时以它为基准 */
  last_ok_at?: string | null;
  next_run_at: string | null;
  /** 全部失败后的重试闸门，非空表示正在等待重试 */
  retry_at?: string | null;
  last_result: any;
  running: boolean;
  due: boolean;
  /** 本轮实际参与采集的工作台（默认只有主台，可用 SCHEDULE_WORKSPACES 扩展） */
  workspaces?: Array<{ id: string; name: string }>;
}

export interface SystemStatus {
  model: { configured: boolean; model: string; base_url: string; local_agent: string };
  collect: { name: string; available: boolean; reason?: string; fallback?: boolean } | null;
  workspace: string;
  schedule: ScheduleStatus;
}

/** 采集层全貌（GET /system/collect） */
export interface CollectChannelInfo {
  name: string;
  cost_per_call: number;
  supports: Array<{ platform: string; scenes: string[] }>;
  available: boolean;
  reason?: string;
  fatal?: boolean;
  last_ok_at?: string;
}
export interface CollectStatus {
  channels: CollectChannelInfo[];
  matrix: Array<{ scene: string; order: string[] }>;
  spend: { day: string; spent: number; budget: number; remaining: number | null };
  breakdown: Array<{ channel: string; scene: string; cost: number; calls: number }>;
}

export function useSystemConfig() {
  const api = useApi();

  const groups = ref<ConfigGroup[]>([]);
  const loading = ref(false);
  const showSkeleton = useDeferredLoading(loading);
  const saving = ref(false);
  /** 本地草稿：key → 新值（只存改过的） */
  const draft = reactive<Record<string, string>>({});

  const status = ref<SystemStatus | null>(null);
  const statusLoading = ref(false);
  const collect = ref<CollectStatus | null>(null);

  const load = async () => {
    loading.value = true;
    try {
      const res = await api.get<{ groups: ConfigGroup[] }>('/system/config');
      groups.value = res?.groups ?? [];
      // 拉回最新后清空草稿，避免旧草稿覆盖刚保存的值
      for (const k of Object.keys(draft)) delete draft[k];
    } catch (e: any) {
      notify(e?.message ?? '配置加载失败');
    } finally {
      loading.value = false;
    }
  };

  const loadStatus = async (workspace?: string) => {
    statusLoading.value = true;
    try {
      const q = workspace ? `?workspace=${encodeURIComponent(workspace)}` : '';
      status.value = await api.get<SystemStatus>(`/system/status${q}`);
      // 采集层全貌单独一个端点：通道能力面、今日花费、场景优先级
      collect.value = await api.get<CollectStatus>('/system/collect');
    } catch {
      status.value = null;
      collect.value = null;
    } finally {
      statusLoading.value = false;
    }
  };

  const dirty = computed(() => Object.keys(draft).length);

  const save = async () => {
    if (!dirty.value) return;
    saving.value = true;
    try {
      await api.post('/system/config', { ...draft });
      notify(`已保存 ${dirty.value} 项配置`);
      await load();
    } catch (e: any) {
      notify(e?.message ?? '保存失败');
    } finally {
      saving.value = false;
    }
  };

  /** 直接保存一组值（不走草稿），给自动采集 tab 的即时开关用 */
  const saveRaw = async (patch: Record<string, string>) => {
    saving.value = true;
    try {
      await api.post('/system/config', patch);
      await load();
    } catch (e: any) {
      notify(e?.message ?? '保存失败');
    } finally {
      saving.value = false;
    }
  };

  const reset = async (key: string) => {
    await api.post(`/system/config/${key}/reset`, {});
    delete draft[key];
    await load();
    notify('已回落到环境变量');
  };

  /** 敏感项明文：点「显示」才取 */
  const reveal = async (key: string) => {
    const res = await api.get<{ value: string }>(`/system/config/reveal/${key}`);
    return res?.value ?? '';
  };

  /** 立即执行一次采集 */
  const runSchedule = async () => {
    const res = await api.post<any>('/system/schedule/run', {});
    await loadStatus(status.value?.workspace);
    return res;
  };

  return {
    groups, loading, showSkeleton, draft, dirty, saving,
    status, statusLoading, collect,
    load, loadStatus, save, saveRaw, reset, reveal, runSchedule,
  };
}
