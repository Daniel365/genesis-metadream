<script setup lang="ts">
import { Zap } from 'lucide-vue-next';

/** 无真实采集数据时的结构骨架：TOP4 + 升温折线 + 黄金3秒钩子，只用占位结构，不造假数据。 */
const ticks = [22, 45, 68];
</script>

<template>
  <section class="overflow-hidden rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/[0.07] via-card to-card shadow-sm">
    <header class="flex flex-wrap items-start justify-between gap-3 border-b border-primary/10 bg-primary/[0.05] px-4 py-3 sm:px-5">
      <div class="grid min-w-0 gap-1">
        <div class="flex flex-wrap items-center gap-2">
          <span class="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">RISING HOT</span>
          <h2 class="text-[15px] font-semibold tracking-tight sm:text-[16px]">近 7 天飙升选题风向标</h2>
          <Badge tone="danger">实时热度破峰 · 优先抢拍窗口</Badge>
        </div>
        <p class="text-[11.5px] leading-relaxed text-muted-foreground">对比两段等长 7 天窗口 · 暂无采集数据，以下为版面结构示意</p>
      </div>
    </header>

    <div class="flex gap-2 overflow-x-auto border-b border-border/60 px-3 py-2.5 sm:px-4">
      <div v-for="n in 4" :key="n" class="flex min-w-[142px] flex-1 flex-col gap-1.5 rounded-lg border border-border/70 bg-card px-2.5 py-2">
        <div class="flex items-center justify-between gap-2">
          <span class="h-3 w-24 animate-pulse rounded bg-secondary" />
          <span class="font-mono text-[11px] text-muted-foreground/60">TOP {{ n }}</span>
        </div>
        <div class="h-2.5 w-16 animate-pulse rounded bg-secondary" />
      </div>
    </div>

    <div class="grid gap-4 px-4 py-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div class="grid min-w-0 gap-3">
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div v-for="n in 4" :key="n" class="rounded-lg border border-border/70 px-3 py-2">
            <div class="h-2.5 w-12 animate-pulse rounded bg-secondary" />
            <div class="mt-2 h-4 w-10 animate-pulse rounded bg-secondary" />
          </div>
        </div>
        <div class="rounded-lg border border-border/70 bg-card/70 p-3">
          <div class="mb-2 h-2.5 w-40 animate-pulse rounded bg-secondary" />
          <svg viewBox="0 0 320 90" class="h-24 w-full" preserveAspectRatio="none" role="img" aria-label="升温曲线版面示意">
            <line v-for="g in ticks" :key="g" x1="0" :y1="g" x2="320" :y2="g" stroke="currentColor" stroke-width="0.5" class="text-border/60" />
            <path d="M 8,80 L 60,74 L 112,62 L 164,52 L 216,42 L 268,30 L 312,12 L 312,84 L 8,84 Z" fill="var(--primary)" opacity="0.08" />
            <polyline points="8,80 60,74 112,62 164,52 216,42 268,30 312,12" fill="none" stroke="var(--primary)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.55" />
          </svg>
        </div>
        <div class="h-2.5 w-3/4 animate-pulse rounded bg-secondary" />
      </div>
      <div class="grid min-w-0 content-start gap-3">
        <div class="rounded-lg border border-primary/20 bg-primary/[0.04] p-3">
          <div class="mb-2 flex items-center gap-1.5 text-[12px] font-semibold"><Zap class="h-3.5 w-3.5 text-primary" />黄金前 3 秒口播钩子</div>
          <div class="h-3 w-full animate-pulse rounded bg-secondary" />
          <div class="mt-2 h-3 w-4/5 animate-pulse rounded bg-secondary" />
          <div class="mt-3 text-[11px] text-muted-foreground">「开头直接这样说 / 复制开场白」位</div>
        </div>
        <div class="h-2.5 w-1/2 animate-pulse rounded bg-secondary" />
        <div class="flex flex-wrap gap-2">
          <span class="rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground">查看对标赛道地图</span>
        </div>
      </div>
    </div>
  </section>
</template>
