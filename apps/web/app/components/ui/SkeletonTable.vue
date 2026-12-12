<template>
  <div class="overflow-hidden" aria-hidden="true">
    <div
      v-for="r in rows"
      :key="r"
      class="grid items-center gap-3 border-b border-border/60 py-2.5 last:border-0"
      :style="{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }"
    >
      <Skeleton
        v-for="c in cols"
        :key="c"
        class="h-4"
        :class="c === 1 ? 'w-4/5' : c === cols ? 'w-1/2' : 'w-2/3'"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ rows?: number; cols?: number }>(), { rows: 5, cols: 5 });
</script>
