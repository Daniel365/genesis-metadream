<template>
  <div class="grid gap-1.5">
    <div
      v-for="i in count"
      :key="i"
      class="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border px-3 py-2.5"
    >
      <div class="grid min-w-[45%] flex-1 gap-1.5">
        <Skeleton class="h-3.5 w-3/4" />
        <Skeleton class="h-3 w-1/2" />
      </div>
      <div class="flex gap-1.5">
        <Skeleton class="h-7 w-16 rounded-[8px]" />
        <Skeleton class="h-7 w-14 rounded-[8px]" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ count?: number }>(), { count: 5 });
</script>
