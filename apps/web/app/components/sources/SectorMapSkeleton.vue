<script setup lang="ts">
/**
 * 01 · 赛道地图骨架屏。
 *
 * 参考站 gxai 的赛道地图接口实测 10.3 s / 808 KB，那 10 秒里页面几乎全白。
 * 这里用同一套版面结构做占位：总览四宫格 → 饼图/折线 → 二级柱状 → 赛道卡 2×2，
 * 让用户第一眼就知道「在等什么、等回来长什么样」，而不是盯着一片空白。
 *
 * 视觉语言与 SkeletonCards / RisingHotSkeleton 一致：animate-pulse + bg-secondary。
 */
const barRows = [88, 62, 74, 51, 68, 44, 57, 39];
const donut = [
  'M 80 6 A 74 74 0 0 1 137 34 L 115 58 A 46 46 0 0 0 80 34 Z',
  'M 137 34 A 74 74 0 0 1 148 112 L 116 100 A 46 46 0 0 0 115 58 Z',
  'M 148 112 A 74 74 0 0 1 47 147 L 55 113 A 46 46 0 0 0 116 100 Z',
  'M 47 147 A 74 74 0 0 1 80 6 L 80 34 A 46 46 0 0 0 55 113 Z',
];
</script>

<template>
  <div class="grid gap-3" data-sector-skeleton>
    <!-- 总览四宫格 -->
    <section class="grid gap-2 rounded-xl border border-border bg-card p-3.5">
      <div class="h-2.5 w-64 animate-pulse rounded bg-secondary" />
      <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div v-for="n in 4" :key="n" class="grid gap-1.5 rounded-lg border border-border/70 px-3 py-2.5">
          <div class="h-2.5 w-16 animate-pulse rounded bg-secondary" />
          <div class="h-5 w-20 animate-pulse rounded bg-secondary" />
          <div class="h-2.5 w-full animate-pulse rounded bg-secondary" />
        </div>
      </div>
    </section>

    <!-- 饼图 + 折线 -->
    <div class="grid gap-3 lg:grid-cols-2">
      <section class="grid content-start gap-2 rounded-xl border border-border bg-card p-3.5">
        <div class="h-2.5 w-44 animate-pulse rounded bg-secondary" />
        <div class="flex items-center gap-3">
          <svg viewBox="0 0 160 160" class="h-[148px] w-[148px] shrink-0" aria-hidden="true">
            <circle cx="80" cy="80" r="60" fill="none" stroke="currentColor" stroke-width="28" class="text-secondary" opacity="0.55" />
          </svg>
          <div class="grid flex-1 gap-2">
            <div v-for="n in 4" :key="n" class="flex items-center gap-2">
              <span class="h-2.5 w-2.5 animate-pulse rounded-sm bg-secondary" />
              <span class="h-2.5 flex-1 animate-pulse rounded bg-secondary" />
              <span class="h-2.5 w-8 animate-pulse rounded bg-secondary" />
            </div>
          </div>
        </div>
      </section>

      <section class="grid content-start gap-2 rounded-xl border border-border bg-card p-3.5">
        <div class="h-2.5 w-56 animate-pulse rounded bg-secondary" />
        <svg viewBox="0 0 520 168" class="h-[168px] w-full" preserveAspectRatio="none" aria-hidden="true">
          <line v-for="g in [46, 90, 134, 178]" :key="g" x1="30" :y1="g" x2="490" :y2="g" stroke="currentColor" stroke-width="0.5" class="text-border" />
          <polyline points="30,150 260,120 490,86" fill="none" stroke="currentColor" stroke-width="2.2" class="text-secondary" opacity="0.75" />
          <polyline points="30,160 260,146 490,132" fill="none" stroke="currentColor" stroke-width="2.2" class="text-secondary" opacity="0.45" />
        </svg>
        <div class="h-2.5 w-3/4 animate-pulse rounded bg-secondary" />
      </section>
    </div>

    <!-- 二级柱状 -->
    <section class="grid gap-2 rounded-xl border border-border bg-card p-3.5">
      <div class="h-2.5 w-52 animate-pulse rounded bg-secondary" />
      <div class="grid gap-1.5">
        <div v-for="(w, i) in barRows" :key="i" class="grid grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-2 px-1.5 py-1">
          <span class="h-2 w-3 animate-pulse rounded bg-secondary" />
          <span class="grid gap-1">
            <span class="h-2.5 w-40 animate-pulse rounded bg-secondary" />
            <span class="h-1.5 w-full animate-pulse rounded-full bg-secondary" :style="{ opacity: 1 - i * 0.09 }" />
          </span>
          <span class="h-2.5 w-16 animate-pulse rounded bg-secondary" />
        </div>
      </div>
    </section>

    <!-- 主赛道卡 2×2 -->
    <div class="grid gap-2.5 lg:grid-cols-2">
      <section v-for="n in 4" :key="n" class="grid content-start gap-2 rounded-xl border border-border bg-card p-3.5">
        <div class="flex items-start justify-between gap-2">
          <div class="grid flex-1 gap-1.5">
            <div class="h-3 w-48 animate-pulse rounded bg-secondary" />
            <div class="h-2.5 w-full animate-pulse rounded bg-secondary" />
          </div>
          <span class="h-4 w-20 animate-pulse rounded-full bg-secondary" />
        </div>
        <div class="grid grid-cols-3 gap-2 rounded-lg border border-border/70 px-2.5 py-2">
          <div v-for="k in 3" :key="k" class="grid gap-1">
            <div class="h-2 w-12 animate-pulse rounded bg-secondary" />
            <div class="h-3.5 w-14 animate-pulse rounded bg-secondary" />
          </div>
        </div>
        <div class="h-6 w-full animate-pulse rounded-md bg-secondary/70" />
        <div class="grid gap-1.5">
          <div v-for="k in 3" :key="k" class="flex items-center gap-2">
            <div class="h-2.5 flex-1 animate-pulse rounded bg-secondary" />
            <div class="h-2.5 w-12 animate-pulse rounded bg-secondary" />
          </div>
        </div>
      </section>
    </div>
  </div>
</template>
