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
          <template v-if="tasks.length">
            <div v-for="task in tasks" :key="task.id" class="grid gap-2 rounded-lg border border-border/70 px-2.5 py-2">
              <div class="flex items-center gap-2">
                <component :is="kindConfig(task.type).icon" class="h-4 w-4 shrink-0" :class="kindConfig(task.type).color" />
                <div class="min-w-0 flex-1">
                  <p class="truncate text-[12.5px] font-medium leading-snug">{{ task.name }}</p>
                  <p class="mt-0.5 text-[10.5px] text-muted-foreground">{{ kindConfig(task.type).label }} · {{ statusLabel(task.status) }} · {{ timeLabel(task.updatedAt || task.createdAt) }}</p>
                </div>
                <button
                  v-if="isRunning(task.status)"
                  type="button"
                  class="rounded-md p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  :aria-label="`取消 ${task.name}`"
                  @click="cancel(task.id)"
                ><X class="h-3.5 w-3.5" /></button>
              </div>
              <div class="flex items-center gap-2">
                <div class="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-secondary">
                  <div class="h-full rounded-full transition-all" :class="barColor(task.status, task.type)" :style="{ width: `${task.progress ?? 0}%` }" />
                </div>
                <span class="w-9 shrink-0 text-right font-mono text-[11px] text-muted-foreground">{{ Math.round(task.progress ?? 0) }}%</span>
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

type TaskType = string;
const api = useApi();

const open = ref(false);
const rootRef = ref<HTMLElement | null>(null);
const tasks = ref<any[]>([]);
const loading = ref(false);

const kindMap: Record<string, { icon: any; color: string; label: string }> = {
  import: { icon: Upload, color: 'text-primary', label: '导入素材' },
  analysis: { icon: FileText, color: 'text-amber-400', label: '成稿分析' },
  render: { icon: Film, color: 'text-violet-400', label: '成片渲染' },
  writing: { icon: FileText, color: 'text-amber-400', label: '成稿分析' },
  writing_variants: { icon: FileText, color: 'text-amber-400', label: '成稿分析' },
  deep_article: { icon: FileText, color: 'text-amber-400', label: '成稿分析' },
  transcription: { icon: Mic, color: 'text-sky-400', label: '口播转写' },
  knowledge_analysis: { icon: FileText, color: 'text-amber-400', label: '成稿分析' },
  collection: { icon: Activity, color: 'text-emerald-400', label: '素材采集' },
  production: { icon: Film, color: 'text-violet-400', label: '成片渲染' },
  cover: { icon: Film, color: 'text-violet-400', label: '封面渲染' },
};
const kindConfig = (type: TaskType) => kindMap[type] ?? { icon: Activity, color: 'text-primary', label: type || '任务' };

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

const barColor = (status: string, type: TaskType) => {
  if (status === 'error' || status === 'failed') return 'bg-destructive';
  if (status === 'done' || status === 'success') return 'bg-success';
  if (status === 'cancelled') return 'bg-muted-foreground/50';
  return cn('bg-primary', kindConfig(type).color.replace('text-', 'bg-'));
};

const refresh = async () => {
  loading.value = true;
  try {
    const data = await api.get<any[]>('/library/tasks');
    tasks.value = Array.isArray(data) ? data : [];
  } catch {
    tasks.value = [];
  } finally {
    loading.value = false;
  }
};

const cancel = async (id: number | string) => {
  try {
    await api.post(`/library/tasks/${id}/cancel`, {});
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
onMounted(() => document.addEventListener('mousedown', onPointer));
onBeforeUnmount(() => document.removeEventListener('mousedown', onPointer));

defineExpose({ refresh });
</script>
