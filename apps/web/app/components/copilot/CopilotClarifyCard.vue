<template>
  <div class="rounded-xl border border-primary/35 bg-primary/5 px-3 py-2.5" data-clarify data-layer="L2-clarify" role="group" aria-label="澄清选择：写作风格">
    <div class="flex items-start gap-2">
      <span class="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded border border-primary/40 bg-primary/10 text-primary">
        <HelpCircle class="h-3 w-3" aria-hidden="true" />
      </span>
      <div class="grid min-w-0 flex-1 gap-1">
        <p v-if="clarify.context" class="text-[11px] leading-relaxed text-muted-foreground">{{ clarify.context }}</p>
        <p class="text-[12.5px] font-medium leading-snug">{{ clarify.question }}</p>
        <div class="mt-1 grid gap-1.5" :class="clarify.options.length > 2 ? 'sm:grid-cols-2' : ''">
          <button
            v-for="opt in clarify.options"
            :key="opt.id"
            type="button"
            :disabled="!clarify.pending"
            :aria-label="`澄清选项：${opt.label}`"
            class="grid gap-0.5 rounded-lg border px-2.5 py-1.5 text-left transition-colors enabled:hover:border-primary/60 enabled:hover:bg-primary/10 disabled:opacity-60"
            :class="clarify.choice === opt.id ? 'border-primary/60 bg-primary/10' : 'border-border bg-background'"
            @click="emit('choose', opt.id)"
          >
            <span class="flex items-center gap-1.5 text-[12px] font-medium">
              <Check v-if="clarify.choice === opt.id" class="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              {{ opt.label }}
            </span>
            <span v-if="opt.description" class="text-[11px] leading-snug text-muted-foreground">{{ opt.description }}</span>
          </button>
        </div>
        <span v-if="clarify.pending" class="text-[10.5px] text-muted-foreground">选择一个选项后，计划会从中断处继续。</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Check, HelpCircle } from 'lucide-vue-next';
import type { ClarifyOption } from '~/composables/copilotActions';

defineProps<{
  clarify: { question: string; context?: string; options: ClarifyOption[]; choice?: string; pending?: boolean };
}>();

const emit = defineEmits<{ (e: 'choose', id: string): void }>();
</script>
