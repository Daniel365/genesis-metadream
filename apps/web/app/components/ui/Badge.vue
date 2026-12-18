<template>
  <span v-bind="$attrs" :class="cn('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium', toneClass, $attrs.class as string)"><slot /></span>
</template>

<script setup lang="ts">
import { cn } from '~/lib/utils';
defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<{ tone?: 'accent' | 'muted' | 'success' | 'danger' | 'outline' }>(), { tone: 'accent' });
const toneClass = computed(
  () =>
    ({
      accent: 'border-transparent bg-primary text-primary-foreground',
      muted: 'border-transparent bg-secondary text-secondary-foreground',
      outline: 'border-border text-muted-foreground',
      success: 'border-transparent bg-success/12 text-success',
      danger: 'border-transparent bg-destructive/12 text-destructive',
    })[props.tone],
);
</script>
