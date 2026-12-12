<template>
  <label :class="cn('grid gap-1.5 text-[12px] font-medium text-muted-foreground', $attrs.class as string)">
    <span><slot name="label" />{{ label }}</span>
    <slot />
  </label>
</template>

<script setup lang="ts">
import { cn } from '~/lib/utils';
defineOptions({ inheritAttrs: false });
defineProps<{ label?: string }>();
</script>
