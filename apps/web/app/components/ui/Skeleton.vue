<template>
  <div
    aria-hidden="true"
    :class="
      cn(
        'animate-pulse bg-selected',
        variant === 'block' && 'rounded-md',
        variant === 'circle' && 'rounded-full',
        variant === 'text' && 'h-3.5',
        variant === 'line' && 'h-8 rounded-lg',
        $attrs.class as string,
      )
    "
  />
</template>

<script setup lang="ts">
import { cn } from '~/lib/utils';

defineOptions({ inheritAttrs: false });

withDefaults(
  defineProps<{
    variant?: 'block' | 'text' | 'circle' | 'line';
  }>(),
  { variant: 'block' },
);
</script>
