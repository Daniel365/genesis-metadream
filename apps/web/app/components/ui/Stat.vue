<template>
  <div :class="cn('rounded-lg border border-border bg-card p-3.5', compact && 'border-border/70 bg-muted/30 p-2.5', $attrs.class as string)">
    <div class="flex items-start justify-between gap-2">
      <span :class="cn('text-[12px] text-muted-foreground', compact && 'text-[11px]')">{{ label }}</span>
      <span v-if="hint" class="shrink-0 rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground">{{ hint }}</span>
    </div>
    <strong :class="cn('mt-1 block font-serif text-[22px] leading-tight tracking-tight sm:text-[25px]', compact && 'text-[19px] sm:text-[19px]')">{{ value }}</strong>
    <p v-if="description" :class="cn('mt-1 text-[11.5px] leading-relaxed text-muted-foreground', compact && 'text-[10.5px]')">{{ description }}</p>
  </div>
</template>

<script setup lang="ts">
import { cn } from '~/lib/utils';
defineOptions({ inheritAttrs: false });
defineProps<{ label: string; value: string | number; hint?: string; description?: string; compact?: boolean }>();
</script>
