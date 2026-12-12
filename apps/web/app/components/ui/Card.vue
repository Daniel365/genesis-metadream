<template>
  <div :class="cn('rounded-xl border border-border bg-card text-card-foreground', $attrs.class as string)">
    <slot />
  </div>
</template>

<script setup lang="ts">
import { cn } from '~/lib/utils';
defineOptions({ inheritAttrs: false });
</script>
