<template>
  <span class="inline-flex shrink-0 items-center" :class="showLabel ? 'gap-1.5' : ''">
    <svg
      :width="size"
      :height="size"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      stroke-width="1"
      aria-hidden="true"
      focusable="false"
      class="shrink-0"
    >
      <rect
        :x="rect.x"
        :y="rect.y"
        :width="rect.w"
        :height="rect.h"
        rx="0.75"
        vector-effect="non-scaling-stroke"
      />
    </svg>
    <span v-if="showLabel">{{ ratio }}</span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { RATIOS } from '~/constants/catalog';

const props = withDefaults(
  defineProps<{
    /** 比例 key，如 "9:16"；未知值按 w:h 自行计算 */
    ratio: string;
    /** 图标边长（px），默认 12 */
    size?: number;
    /** 是否在图图标后附带比例文本，默认 false */
    showLabel?: boolean;
  }>(),
  { size: 12, showLabel: false },
);

const rect = computed(() => {
  const hit = RATIOS.find((r) => r.key === props.ratio);
  let value = hit?.ratio;
  if (!value) {
    const parts = String(props.ratio ?? '').split(':').map(Number);
    if (parts.length === 2 && parts[0] > 0 && parts[1] > 0) value = parts[0] / parts[1];
  }
  const maxSide = 11;
  const box = 12;
  let w: number;
  let h: number;
  if (!value || !isFinite(value)) {
    w = box; h = box;
  } else if (value >= 1) {
    w = maxSide; h = maxSide / value;
  } else {
    h = maxSide; w = maxSide * value;
  }
  return { w: +w.toFixed(2), h: +h.toFixed(2), x: +((box - w) / 2).toFixed(2), y: +((box - h) / 2).toFixed(2) };
});
</script>
