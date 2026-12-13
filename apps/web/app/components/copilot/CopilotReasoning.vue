<template>
  <!--
    L4 思考链层。
    本仓库当前**没有 reasoning 数据源**（后端 ai.chat 一次性非流式，无 token/思维流），
    因此不伪造思考内容：lines 为空时整层不渲染、不占位（文档 §0 结论 3、§5.5）。
    数据接上后（P2 SSE 的 reason 事件）只需往 store.state.reasoning 里 push 即可生效。
  -->
  <div v-if="lines.length" class="mt-1.5" data-layer="L4">
    <button
      type="button"
      class="flex h-7 w-full items-center gap-2 overflow-hidden rounded-md border border-border/70 bg-secondary/20 px-2 text-left"
      :aria-expanded="expanded"
      aria-label="思考过程"
      @click="expanded = !expanded"
    >
      <span class="relative h-2 w-2 shrink-0">
        <span class="absolute inset-0 rounded-full bg-primary/50" :class="streaming ? 'animate-ping' : ''" />
        <span class="absolute inset-0 rounded-full bg-primary/80" />
      </span>
      <span
        class="min-w-0 flex-1 truncate text-[11.5px] text-muted-foreground"
        :class="streaming ? 'copilot-reasoning-fade' : ''"
      >{{ summary }}</span>
      <span v-if="durationText" class="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground/80">{{ durationText }}</span>
      <ChevronDown class="h-3 w-3 shrink-0 text-muted-foreground/70 transition-transform" :class="expanded ? '' : '-rotate-90'" aria-hidden="true" />
    </button>

    <div v-if="expanded" class="mt-1 max-h-56 overflow-y-auto rounded-md border border-border/70 bg-secondary/15 px-2.5 py-2 text-[11.5px] leading-relaxed whitespace-pre-wrap text-muted-foreground">
      {{ lines.join('\n') }}
    </div>
  </div>
</template>

<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next';
import { formatDuration } from '~/composables/useAgenticCopilot';

const props = withDefaults(defineProps<{
  lines: string[];
  /** 折叠头摘要（当前步骤 + 已完成步数），文档 §4 Q3 */
  summary?: string;
  streaming?: boolean;
  /** 结束后不自动收起；耗时仅在正常结束时展示 */
  durationMs?: number;
  aborted?: boolean;
}>(), {
  summary: '思考过程',
  streaming: false,
  durationMs: 0,
  aborted: false,
});

// 默认折叠、折叠态高度锁死 28px（h-7），结束不自动收起
const expanded = ref(false);
const durationText = computed(() => (props.aborted || !props.durationMs ? '' : `已完成，用时 ${formatDuration(props.durationMs)}`));
</script>

<style scoped>
/* 流式文本右缘渐隐（文档 §5.5：mask-image 48px） */
.copilot-reasoning-fade {
  mask-image: linear-gradient(to right, black calc(100% - 48px), transparent);
  -webkit-mask-image: linear-gradient(to right, black calc(100% - 48px), transparent);
}
</style>
