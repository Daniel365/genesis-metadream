<template>
  <div :class="cn('grid grid-cols-2 gap-2.5 md:grid-cols-3', colsClass || 'xl:grid-cols-4')">
    <div
      v-for="i in count"
      :key="i"
      class="grid gap-2 overflow-hidden rounded-[12px] border border-border bg-paper"
    >
      <div :class="cn('w-full bg-selected', ratioClass)" />
      <div class="grid gap-1.5 px-3.5 pb-3.5">
        <Skeleton class="h-3.5 w-full" />
        <Skeleton class="h-3.5 w-2/3" />
        <Skeleton class="mt-1 h-3 w-4/5" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { cn } from '~/lib/utils';

const props = withDefaults(
  defineProps<{
    count?: number;
    ratio?: '9:16' | '4:5' | '16:9';
    colsClass?: string;
  }>(),
  { count: 8, ratio: '9:16', colsClass: '' },
);

const ratioClass = computed(
  () => ({ '9:16': 'aspect-[9/16]', '4:5': 'aspect-[4/5]', '16:9': 'aspect-video' })[props.ratio],
);
</script>
