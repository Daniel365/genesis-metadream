<template>
  <div :class="cn('inline-flex flex-wrap gap-0.5 rounded-lg bg-secondary p-0.5', $attrs.class as string)" role="group">
    <button
      v-for="o in options"
      :key="o.key"
      type="button"
      :aria-pressed="modelValue === o.key"
      :class="
        cn(
          'rounded-[7px] px-2.5 py-1 text-[12.5px] transition-colors',
          modelValue === o.key ? 'bg-card font-semibold text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
        )
      "
      @click="emit('update:modelValue', o.key)"
    >
      <RatioGlyph v-if="o.ratio" :ratio="o.ratio" :size="12" class="mr-1" />
      {{ o.label }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { cn } from '~/lib/utils';
import RatioGlyph from '~/components/ratio/RatioGlyph.vue';
defineOptions({ inheritAttrs: false });
defineProps<{ modelValue: string; options: { key: string; label: string; ratio?: string }[] }>();
const emit = defineEmits<{ 'update:modelValue': [string] }>();
</script>
