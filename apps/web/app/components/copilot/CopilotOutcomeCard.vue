<template>
  <!-- L2 结论卡：一句话结论 + 改变了什么 + 跳转/撤销 -->
  <div
    class="mt-2 rounded-xl border px-3 py-2.5"
    :class="isFailed ? 'border-destructive/40 bg-destructive/5' : 'border-border bg-secondary/25'"
    data-layer="L2"
  >
    <div class="flex items-start gap-2">
      <span class="mt-0.5 grid h-4 w-4 shrink-0 place-items-center" :class="isFailed ? 'text-destructive' : 'text-primary'">
        <AlertCircle v-if="isFailed" class="h-3.5 w-3.5" aria-hidden="true" />
        <Sparkles v-else class="h-3.5 w-3.5" aria-hidden="true" />
      </span>
      <div class="grid min-w-0 flex-1 gap-1">
        <p class="text-[12.5px] font-medium leading-snug" :class="isFailed ? 'text-destructive' : 'text-foreground'">{{ outcome.summary }}</p>
        <p v-if="isFailed && outcome.errorText" class="text-[11.5px] leading-snug text-muted-foreground">{{ outcome.errorText }}</p>

        <ul v-if="outcome.changed.length" class="grid gap-0.5">
          <li v-for="(item, i) in outcome.changed" :key="i" class="flex items-baseline gap-1.5 text-[11.5px] text-muted-foreground">
            <Check class="h-3 w-3 shrink-0 translate-y-[2px] text-success" aria-hidden="true" />
            <span class="min-w-0">
              {{ item.label }}
              <span v-if="item.detail" class="font-mono text-[10.5px] text-muted-foreground/80">· {{ item.detail }}</span>
            </span>
          </li>
        </ul>

        <div v-if="outcome.links.length || showRetry" class="mt-1 flex flex-wrap items-center gap-1.5">
          <NuxtLink
            v-for="link in outcome.links"
            :key="`${link.to}-${link.label}`"
            :to="link.query ? { path: link.to, query: link.query } : link.to"
            class="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5 text-[11px] text-foreground/85 transition-colors hover:border-primary/50 hover:text-foreground"
            @click="emit('navigate')"
          >
            {{ link.label }}
            <ExternalLink class="h-2.5 w-2.5" aria-hidden="true" />
          </NuxtLink>
          <button
            v-if="showRetry"
            type="button"
            class="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5 text-[11px] transition-colors hover:border-primary/50"
            @click="emit('retry')"
          >
            <RotateCcw class="h-2.5 w-2.5" aria-hidden="true" />重试
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { AlertCircle, Check, ExternalLink, RotateCcw, Sparkles } from 'lucide-vue-next';
import type { PlanOutcome } from '~/composables/useAgenticCopilot';

const props = withDefaults(defineProps<{
  outcome: PlanOutcome;
  showRetry?: boolean;
}>(), { showRetry: false });

const emit = defineEmits<{
  (e: 'retry'): void;
  (e: 'navigate'): void;
}>();

const isFailed = computed(() => !!props.outcome.failed);
</script>
