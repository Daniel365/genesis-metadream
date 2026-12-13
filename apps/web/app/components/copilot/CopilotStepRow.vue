<template>
  <div
    class="text-[12px]"
    role="listitem"
    :data-status="step.status"
    :aria-label="`${label(step.action)}，${statusText}${durationText ? `，耗时 ${durationText}` : ''}`"
  >
    <button
      type="button"
      class="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-secondary/50"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    >
      <!-- 状态图标 -->
      <span class="grid h-4 w-4 shrink-0 place-items-center" :class="tone">
        <Loader2 v-if="step.status === 'running'" class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        <CircleCheck v-else-if="step.status === 'succeeded'" class="h-3.5 w-3.5" aria-hidden="true" />
        <XCircle v-else-if="step.status === 'failed'" class="h-3.5 w-3.5" aria-hidden="true" />
        <Undo2 v-else-if="step.status === 'compensated'" class="h-3.5 w-3.5" aria-hidden="true" />
        <SkipForward v-else-if="step.status === 'skipped'" class="h-3.5 w-3.5" aria-hidden="true" />
        <Circle v-else class="h-3 w-3" aria-hidden="true" />
      </span>

      <span class="min-w-0 flex-1 truncate font-medium text-foreground/85">{{ label(step.action) }}</span>

      <span v-if="step.paramsSummary" class="hidden min-w-0 max-w-[38%] truncate font-mono text-[10.5px] text-muted-foreground/80 sm:block">
        {{ step.paramsSummary }}
      </span>

      <span class="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground/80">{{ durationText }}</span>

      <ChevronDown class="h-3 w-3 shrink-0 text-muted-foreground/70 transition-transform" :class="expanded ? '' : '-rotate-90'" aria-hidden="true" />
    </button>

    <!-- failed：行内错误条 -->
    <div v-if="step.status === 'failed' && step.message" class="ml-6 mt-0.5 rounded-md border border-destructive/30 bg-destructive/5 px-2 py-1 text-[11px] leading-snug text-destructive">
      {{ step.message }}
    </div>
    <div v-else-if="step.status === 'compensated'" class="ml-6 mt-0.5 text-[11px] leading-snug text-amber-600 dark:text-amber-500">
      已按 Saga 逆序补偿{{ step.message ? ` · ${step.message}` : '' }}
    </div>
    <div v-else-if="step.status === 'skipped' && step.message" class="ml-6 mt-0.5 text-[11px] leading-snug text-muted-foreground">
      {{ step.message }}
    </div>

    <!-- 展开：格式化 JSON + 不可逆提示 -->
    <div v-if="expanded" class="ml-6 mt-1 grid gap-1">
      <pre v-if="prettyParams" class="max-h-48 overflow-auto rounded-md border border-border bg-secondary/30 p-2 font-mono text-[10.5px] leading-relaxed text-muted-foreground">{{ prettyParams }}</pre>
      <p v-else class="text-[11px] text-muted-foreground">这个动作没有参数。</p>
      <p v-if="step.irreversible" class="text-[10.5px] text-amber-600 dark:text-amber-500">无补偿动作（该操作不可逆）</p>
      <p class="text-[10.5px] text-muted-foreground/80">{{ step.message }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ChevronDown, Circle, CircleCheck, Loader2, SkipForward, Undo2, XCircle } from 'lucide-vue-next';
import { formatDuration, stepLabel, stepStatusTone, type CopilotStepEvent } from '~/composables/useAgenticCopilot';

const props = defineProps<{ step: CopilotStepEvent }>();

const expanded = ref(false);
const tick = ref(Date.now());
let timer: ReturnType<typeof setInterval> | null = null;

const tone = computed(() => stepStatusTone(props.step.status));
const label = (action: string) => stepLabel(action);

const prettyParams = computed(() => {
  const p = props.step.params;
  if (!p || !Object.keys(p).length) return '';
  try { return JSON.stringify(p, null, 2); } catch { return ''; }
});

const durationText = computed(() => {
  const s = props.step;
  if (!s.startedAt) return '';
  const end = s.endedAt ?? (s.status === 'running' ? tick.value : undefined);
  if (!end) return '';
  return formatDuration(end - s.startedAt);
});

const STATUS_TEXT: Record<string, string> = {
  pending: '待执行',
  running: '执行中',
  succeeded: '已完成',
  failed: '失败',
  compensated: '已补偿',
  skipped: '已跳过',
};
const statusText = computed(() => STATUS_TEXT[props.step.status] ?? '待执行');

onMounted(() => {
  if (props.step.status === 'running') {
    timer = setInterval(() => { tick.value = Date.now(); }, 1000);
  }
});
onUnmounted(() => { if (timer) clearInterval(timer); });
watch(() => props.step.status, (s) => {
  if (s === 'running' && !timer) timer = setInterval(() => { tick.value = Date.now(); }, 1000);
  if (s !== 'running' && timer) { clearInterval(timer); timer = null; }
});
</script>
