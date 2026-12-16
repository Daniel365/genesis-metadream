<template>
  <div :class="cn('flex flex-wrap gap-1.5', $attrs.class as string)" role="group">
    <button
      v-for="o in options"
      :key="o.key"
      type="button"
      :aria-pressed="modelValue === o.key"
      :class="
        cn(
          'flex items-center rounded-full border px-3 py-1 text-[12.5px] transition-colors',
          modelValue === o.key
            ? 'border-accent bg-selected font-semibold text-accent'
            : 'border-border text-muted hover:text-ink',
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
/**
 * 分段选择器：与 ChipGroup 共用胶囊外观（`rounded-full border px-3 py-1 text-[12.5px]` +
 * `border-accent bg-selected font-semibold text-accent`），但保留 `ratio` 图标位。
 * 早先是「轨道里浮一个白色药丸」的样式，和全站胶囊不一致，已统一。
 */
import { cn } from '~/lib/utils';
import RatioGlyph from '~/components/ratio/RatioGlyph.vue';
defineOptions({ inheritAttrs: false });
defineProps<{ modelValue: string; options: { key: string; label: string; ratio?: string }[] }>();
const emit = defineEmits<{ 'update:modelValue': [string] }>();
</script>
