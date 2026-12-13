<template>
  <!-- 未展开态：细胶囊（同一入口，点击展开） -->
  <button
    type="button"
    class="flex h-9 max-w-[min(92vw,520px)] items-center gap-2 rounded-full border bg-popover/95 px-3.5 shadow-lg backdrop-blur transition-colors"
    :class="awaiting ? 'border-destructive/60' : 'border-border'"
    :aria-label="pillLabel"
    :data-awaiting="awaiting ? 'true' : undefined"
    @click="emit('expand')"
  >
    <span class="relative grid h-2 w-2 shrink-0 place-items-center" aria-hidden="true">
      <span v-if="running" class="absolute inset-0 animate-ping rounded-full bg-primary/60" />
      <span class="relative h-2 w-2 rounded-full" :class="dotClass" />
    </span>
    <span class="min-w-0 flex-1 truncate text-left text-[12.5px] text-foreground/85">{{ text }}</span>
    <kbd class="shrink-0 rounded border border-border bg-background px-1 py-px font-mono text-[9.5px] text-muted-foreground">⌘J</kbd>
    <ChevronUp class="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
    <!-- 只念状态，不念秒数 -->
    <span class="sr-only" role="status" aria-live="polite" aria-atomic="true">{{ a11yText }}</span>
  </button>
</template>

<script setup lang="ts">
import { ChevronUp } from 'lucide-vue-next';
import { stepLabel, type CopilotTurn } from '~/composables/useAgenticCopilot';

const props = defineProps<{
  turn: CopilotTurn | null;
  queuedCount: number;
  phase: string;
}>();

const emit = defineEmits<{ (e: 'expand'): void }>();

const running = computed(() => ['submitted', 'streaming'].includes(props.phase));
const awaiting = computed(() => props.phase !== 'idle' && props.turn?.status === 'awaiting_confirm');

const dotClass = computed(() => {
  if (props.turn?.status === 'awaiting_confirm' || props.turn?.status === 'awaiting_clarify') return 'bg-destructive';
  if (props.turn?.status === 'failed') return 'bg-destructive';
  if (running.value) return 'bg-primary';
  if (props.turn?.status === 'completed') return 'bg-success';
  return 'bg-muted-foreground/50';
});

/** 折叠态一行文案（文档 §5.6 四种） */
const text = computed(() => {
  const t = props.turn;
  if (!t) return props.queuedCount ? `${props.queuedCount} 条消息排队中` : '副驾待命 · 说一句话开始';
  if (t.status === 'awaiting_confirm') return '等待你确认';
  if (t.status === 'awaiting_clarify') return '等待你选择';
  if (t.status === 'planning') return '正在规划…';
  if (t.status === 'executing') {
    const step = t.steps.find((s) => s.status === 'running');
    const done = t.steps.filter((s) => s.status === 'succeeded').length;
    return step ? `正在执行 ${stepLabel(step.action)} · 第 ${done + 1}/${t.steps.length} 步` : `正在执行 · ${done} 步完成`;
  }
  if (t.status === 'failed') return '执行失败 · 点击查看原因';
  if (t.status === 'stopped') return `已停止 · ${t.steps.filter((s) => s.status === 'succeeded').length} 步完成`;
  if (props.queuedCount) return `已完成 · 还有 ${props.queuedCount} 条排队`;
  return '已完成 · 点击查看结论';
});

const a11yText = computed(() => {
  const t = props.turn;
  if (!t) return '';
  if (t.status === 'awaiting_confirm') return '副驾等待你确认';
  if (t.status === 'awaiting_clarify') return '副驾等待你选择';
  if (t.status === 'planning') return '副驾正在规划';
  if (t.status === 'executing') {
    const step = t.steps.find((s) => s.status === 'running');
    return step ? `副驾正在执行 ${stepLabel(step.action)}` : '副驾正在执行';
  }
  if (t.status === 'failed') return '副驾执行失败';
  if (t.status === 'stopped') return '副驾已停止';
  return '副驾已完成';
});

const pillLabel = computed(() => `展开创作副驾，${a11yText.value || '待命'}`);
</script>
