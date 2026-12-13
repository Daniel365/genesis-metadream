<template>
  <div v-if="steps.length" class="grid gap-1" :data-turn-id="turnId">
    <button
      type="button"
      class="flex items-center gap-1.5 self-start rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
      :aria-expanded="expanded"
      :aria-label="`执行步骤，共 ${steps.length} 步，${expanded ? '收起' : '展开'}`"
      @click="expanded = !expanded"
    >
      <ChevronDown class="h-3 w-3 transition-transform" :class="expanded ? '' : '-rotate-90'" aria-hidden="true" />
      <span class="tabular-nums">{{ steps.length }} 个执行步骤</span>
      <span v-if="doneCount" class="font-mono text-[10px] text-muted-foreground/70">· {{ doneCount }} 已完成</span>
      <span v-if="runningStep" class="font-mono text-[10px] text-primary">· 正在 {{ stepLabel(runningStep.action) }}</span>
    </button>

    <div v-show="expanded" class="grid gap-0.5 border-l border-border pl-1.5" role="list" :aria-label="`执行步骤，共 ${steps.length} 步`">
      <CopilotStepRow v-for="step in steps" :key="step.id" :step="step" />
    </div>

    <!-- 折叠态也要能读出失败与补偿（文档 §5.7） -->
    <div v-if="!expanded && failedStep" class="rounded-md border border-destructive/30 bg-destructive/5 px-2 py-1 text-[11px] text-destructive">
      ✗ 第 {{ failedIndex + 1 }} 步 {{ stepLabel(failedStep.action) }} 失败：{{ failedStep.message }}
    </div>
    <div v-if="!expanded && compensatedSteps.length" class="rounded-md border border-amber-500/30 bg-amber-500/5 px-2 py-1 text-[11px] text-amber-600 dark:text-amber-500">
      ↳ 已按 Saga 逆序补偿 {{ compensatedSteps.length }} 个步骤
    </div>
  </div>
</template>

<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next';
import { stepLabel, type CopilotStepEvent } from '~/composables/useAgenticCopilot';

const props = withDefaults(defineProps<{
  steps: CopilotStepEvent[];
  turnId?: string;
  /** 默认是否展开：运行中展开，结束后折叠但保留失败摘要 */
  defaultOpen?: boolean;
}>(), { turnId: '', defaultOpen: true });

const expanded = ref(props.defaultOpen);

const doneCount = computed(() => props.steps.filter((s) => s.status === 'succeeded').length);
const runningStep = computed(() => props.steps.find((s) => s.status === 'running') ?? null);
const failedStep = computed(() => props.steps.find((s) => s.status === 'failed') ?? null);
const failedIndex = computed(() => (failedStep.value ? props.steps.findIndex((s) => s.id === failedStep.value!.id) : -1));
const compensatedSteps = computed(() => props.steps.filter((s) => s.status === 'compensated'));

// 一开始没有步骤 → 有步骤时自动展开；全部终态后若用户没手动动过就折叠
const touched = ref(false);
watch(expanded, () => { /* 用户手动切换后不再自动改 */ });
function onToggle() { touched.value = true; }

watch(() => [props.steps.length, props.defaultOpen] as const, ([n]) => {
  if (n > 0 && !touched.value && props.defaultOpen) expanded.value = true;
}, { immediate: true });
</script>
