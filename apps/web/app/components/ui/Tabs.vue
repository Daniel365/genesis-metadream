<template>
  <div class="scrollbar-none flex gap-1 overflow-x-auto border-b border-border" role="tablist">
    <button
      v-for="t in tabs"
      :key="t.key"
      type="button"
      role="tab"
      :aria-selected="modelValue === t.key"
      :class="
        cn(
          '-mb-px shrink-0 border-b-2 px-3 py-2.5 text-[13px] transition-colors',
          modelValue === t.key
            ? 'border-primary font-semibold text-foreground'
            : 'border-transparent text-muted-foreground hover:text-foreground',
        )
      "
      @click="emit('update:modelValue', t.key)"
    >
      {{ t.label }}<span v-if="t.hint" class="ml-1 font-mono text-[11px] opacity-70">{{ t.hint }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { cn } from '~/lib/utils';
defineProps<{ modelValue: string; tabs: { key: string; label: string; hint?: string }[] }>();
const emit = defineEmits<{ 'update:modelValue': [string] }>();
</script>
