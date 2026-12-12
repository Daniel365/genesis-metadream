<template>
  <div class="grid place-items-center gap-2 rounded-lg border border-dashed border-border px-5 py-9 text-center">
    <span class="grid h-9 w-9 place-items-center rounded-lg bg-secondary font-serif text-[15px] text-muted-foreground">{{ mark }}</span>
    <h3 class="text-[13.5px] font-semibold">{{ title }}</h3>
    <p v-if="description" class="max-w-md text-[12px] leading-relaxed text-muted-foreground">{{ description }}</p>
    <div v-if="$slots.default" class="mt-1"><slot /></div>
  </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ mark?: string; title: string; description?: string }>(), { mark: '稿' });
</script>
