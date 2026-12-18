<template>
  <div ref="rootRef" class="relative inline-flex">
    <button
      type="button"
      class="relative inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-[12px] text-muted-foreground transition-colors hover:border-ring/50 hover:text-foreground"
      :aria-expanded="open"
      aria-label="任务进度中心"
      @click="toggle"
    >
      <Activity class="h-3.5 w-3.5" />
      <span class="hidden sm:inline">进度</span>
      <span
        v-if="runningCount"
        class="inline-flex min-w-[17px] items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] leading-[17px] text-primary-foreground"
      >{{ runningCount }}</span>
    </button>

    <Transition
      enter-active-class="transition duration-150 ease-out"
      enter-from-class="translate-y-1 opacity-0"
      leave-active-class="transition duration-100 ease-in"
      leave-to-class="translate-y-1 opacity-0"
    >
      <div
        v-if="open"
        class="absolute right-0 top-[calc(100%+8px)] z-[80] w-[min(420px,calc(100vw-24px))] overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl"
      >
        <header class="flex items-center justify-between border-b border-border px-3.5 py-2.5">
          <div class="grid gap-0.5">
            <strong class="text-[13px] font-semibold">任务进度</strong>
            <span class="text-[11px] text-muted-foreground">{{ runningCount }} 个进行中 · 共 {{ tasks.length }} 条</span>
          </div>
          <div class="flex items-center gap-1">
            <button type="button" class="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-secondary hover:text-foreground" @click="refresh">刷新</button>
            <button type="button" class="rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground" aria-label="关闭" @click="open = false"><X class="h-3.5 w-3.5" /></button>
          </div>
        </header>

        <div v-if="grouped.length" class="flex flex-wrap items-center gap-1.5 border-b border-border px-3.5 py-2">
          <span
            v-for="g in grouped"
            :key="g.type"
            class="inline-flex items-center gap-1 rounded-full border border-border bg-secondary/40 px-2 py-0.5 text-[10.5px] text-muted-foreground"
          >
            <component :is="kindConfig(g.type).icon" class="h-3 w-3" :class="kindConfig(g.type).color" />
            {{ kindConfig(g.type).label }} · {{ g.count }}
          </span>
        </div>

        <div class="max-h-[380px] overflow-y-auto px-2 py-2">
          <template v-if="displayed.length">
            <div v-for="task in displayed" :key="task.key" class="grid gap-2 rounded-lg border border-border/70 px-2.5 py-2">
              <div class="flex items-center gap-2">
                <component :is="kindConfig(task.type).icon" class="h-4 w-4 shrink-0" :class="kindConfig(task.type).color" />
                <div class="min-w-0 flex-1">
                  <p class="truncate text-[12.5px] font-medium leading-snug">{{ task.name }}</p>
                  <p class="mt-0.5 text-[10.5px] text-muted-foreground">{{ kindConfig(task.type).label }} · {{ statusLabel(task.status) }} · {{ timeLabel(task.updatedAt || task.createdAt) }}</p>
                </div>
                <button
                  v-if="isRunning(task.status) && task.cancellable"
                  type="button"
                  class="rounded-md p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  :aria-label="`取消 ${task.name}`"
                  @click="cancel(task)"
                ><X class="h-3.5 w-3.5" /></button>
              </div>
              <div class="flex items-center gap-2">
                <div class="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-secondary">
                  <div
                    class="h-full rounded-full transition-all"
                    :class="[barColor(task.status, task.type), task.progress == null && 'animate-pulse']"
                    :style="{ width: `${task.progress == null ? 100 : task.progress}%` }"
                  />
                </div>
                <span class="w-9 shrink-0 text-right font-mono text-[11px] text-muted-foreground">{{ task.progress == null ? '…' : `${Math.round(task.progress)}%` }}</span>
              </div>
            </div>
          </template>
          <Empty v-else mark="务" title="暂时没有任务" description="导入素材、成稿分析或成片渲染时，进度会在这里汇总。" />
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
/**
 * 全局任务进度中心（顶栏右上角）。
 *
 * 汇总三处异步任务：
 *   - 素材库导入/解析任务：GET /library/tasks（内存态）
 *   - 文稿任务（成稿 / 三版 / 长文 / 封面…）：GET /workspaces/:id/jobs（jobs 表；没有细粒度进度 → 进度条走「不确定」态）
 *   - 成片渲染：GET /workspaces/:id/production/jobs（production_jobs 表；有 progress 0-100）
 *
 * 每 3s 轮询一次（页面隐藏时不轮询），顶栏角标 = 进行中数量，不用点开也能看到有任务在跑。
 */
import {
  Activity,
  CheckCircle2,
  Clock,
  FileText,
  Film,
  Loader2,
  Mic,
  Upload,
  X,
  XCircle,
} from 'lucide-vue-next';
import { cn } from '~/lib/utils';

type TaskSource = 'library' | 'job' | 'production';
interface UnifiedTask {
  /** 跨来源唯一的 key（library:1 / job:xx / production:xx） */
  key: string;
  source: TaskSource;
  id: string | number;
  type: string;
  name: string;
  status: string;
  /** null = 该来源没有细粒度进度（走不确定态） */
  progress: number | null;
  createdAt?: string;
  updatedAt?: string;
  cancellable: boolean;
}

const api = useApi();
const workspace = useWorkspace();
const wsId = computed(() => String(workspace.value?.id ?? ''));

const open = ref(false);
const rootRef = ref<HTMLElement | null>(null);
const tasks = ref<UnifiedTask[]>([]);

const kindMap: Record<string, { icon: any; color: string; label: string }> = {
  import: { icon: Upload, color: 'text-primary', label: '导入素材' },
  analysis: { icon: FileText, color: 'text-amber-400', label: '成稿分析' },
  render: { icon: Film, color: 'text-violet-400', label: '成片渲染' },
  writing: { icon: FileText, color: 'text-amber-400', label: '成稿' },
  writing_variants: { icon: FileText, color: 'text-amber-400', label: '成稿 · 三版' },
  deep_article: { icon: FileText, color: 'text-amber-400', label: '长文' },
  transcription: { icon: Mic, color: 'text-sky-400', label: '口播转写' },
  knowledge_analysis: { icon: FileText, color: 'text-amber-400', label: '成稿分析' },
  collection: { icon: Activity, color: 'text-emerald-400', label: '素材采集' },
  production: { icon: Film, color: 'text-violet-400', label: '成片渲染' },
  cover: { icon: Film, color: 'text-violet-400', label: '封面渲染' },
};
const kindConfig = (type: string) => kindMap[type] ?? { icon: Activity, color: 'text-primary', label: type || '任务' };

const isRunning = (status: string) => status === 'queued' || status === 'running' || status === 'processing';
const runningCount = computed(() => tasks.value.filter((t) => isRunning(t.status)).length);

/** 按任务种类聚合进行中任务，header 角标与各类型计数都走这里 */
const grouped = computed(() => {
  const counts = new Map<string, number>();
  tasks.value.filter((t) => isRunning(t.status)).forEach((t) => {
    const key = String(t.type ?? '');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  });
  return [...counts.entries()].map(([type, count]) => ({ type, count }));
});

/** 面板里最多展示：全部进行中 + 最近 20 条已结束 */
const displayed = computed(() => {
  const running = tasks.value.filter((t) => isRunning(t.status));
  const rest = tasks.value.filter((t) => !isRunning(t.status)).slice(0, 20);
  return [...running, ...rest];
});

const statusLabel = (status: string) => ({
  queued: '排队中',
  running: '进行中',
  processing: '进行中',
  done: '已完成',
  success: '已完成',
  error: '失败',
  failed: '失败',
  cancelled: '已取消',
}[status] ?? status ?? '—');

const timeLabel = (value?: string) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const diff = Date.now() - d.getTime();
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
};

const barColor = (status: string, type: string) => {
  if (status === 'error' || status === 'failed') return 'bg-destructive';
  if (status === 'done' || status === 'success') return 'bg-success';
  if (status === 'cancelled') return 'bg-muted-foreground/50';
  return cn('bg-primary', kindConfig(type).color.replace('text-', 'bg-'));
};

const timeOf = (t: UnifiedTask) => {
  const d = Date.parse(t.updatedAt || t.createdAt || '');
  return Number.isFinite(d) ? d : 0;
};

/** 把三个来源的任务归一成同一形状 */
const normalizeAll = (lib: any[], jobs: any[], prods: any[]): UnifiedTask[] => {
  const out: UnifiedTask[] = [];
  for (const t of Array.isArray(lib) ? lib : []) {
    out.push({
      key: `lib:${t.id}`,
      source: 'library',
      id: t.id,
      type: t.type ?? 'import',
      name: t.name || '素材任务',
      status: t.status,
      progress: typeof t.progress === 'number' ? t.progress : null,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt ?? t.createdAt,
      cancellable: true,
    });
  }
  for (const j of Array.isArray(jobs) ? jobs : []) {
    out.push({
      key: `job:${j.id}`,
      source: 'job',
      id: j.id,
      type: j.type ?? 'writing',
      name: j.label || kindConfig(j.type).label,
      status: j.status,
      progress: null,
      createdAt: j.created_at,
      updatedAt: j.finished_at || j.created_at,
      cancellable: true,
    });
  }
  for (const p of Array.isArray(prods) ? prods : []) {
    out.push({
      key: `prod:${p.id}`,
      source: 'production',
      id: p.id,
      type: 'production',
      name: p.title || '成片渲染',
      status: p.status,
      progress: typeof p.progress === 'number' ? p.progress : null,
      createdAt: p.created_at,
      updatedAt: p.updated_at || p.created_at,
      // 成片任务没有取消接口（只能等它跑完或删任务），不给取消按钮
      cancellable: false,
    });
  }
  return out.sort((a, b) => {
    const ra = isRunning(a.status) ? 1 : 0;
    const rb = isRunning(b.status) ? 1 : 0;
    if (ra !== rb) return rb - ra;
    return timeOf(b) - timeOf(a);
  });
};

const refresh = async () => {
  const wid = wsId.value;
  const [lib, jobs, prods] = await Promise.all([
    api.get<any[]>('/library/tasks').catch(() => []),
    wid ? api.get<any[]>(`/workspaces/${wid}/jobs`).catch(() => []) : Promise.resolve([]),
    wid ? api.get<any[]>(`/workspaces/${wid}/production/jobs`).catch(() => []) : Promise.resolve([]),
  ]);
  tasks.value = normalizeAll(lib, jobs, prods);
};

const cancel = async (task: UnifiedTask) => {
  try {
    if (task.source === 'library') await api.post(`/library/tasks/${task.id}/cancel`, {});
    else if (task.source === 'job' && wsId.value) await api.post(`/workspaces/${wsId.value}/jobs/${task.id}/cancel`, {});
    await refresh();
  } catch { /* 静默刷新即可 */ }
};

const toggle = () => {
  open.value = !open.value;
  if (open.value) void refresh();
};

const onPointer = (e: MouseEvent) => {
  if (open.value && rootRef.value && !rootRef.value.contains(e.target as Node)) open.value = false;
};

let timer: ReturnType<typeof setInterval> | null = null;
onMounted(() => {
  document.addEventListener('mousedown', onPointer);
  void refresh();
  // 每 3s 轮询：顶栏角标不用点开也能看到有任务在跑（页面隐藏时暂停）
  timer = setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) return;
    void refresh();
  }, 3000);
});
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onPointer);
  if (timer) clearInterval(timer);
});
watch(wsId, () => { void refresh(); });

defineExpose({ refresh });
</script>
