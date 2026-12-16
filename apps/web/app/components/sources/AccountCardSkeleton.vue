<script setup lang="ts">
/**
 * 账号卡骨架：01 下钻博主网格 与 02 已监控账号列表共用。
 * 一个账号卡 = 头像圆 + 昵称/平台两行 + 三个指标 + 三条作品行。
 */
withDefaults(defineProps<{ count?: number; compact?: boolean }>(), { count: 4, compact: false });
</script>

<template>
  <div :class="compact ? 'grid gap-2 sm:grid-cols-2' : 'grid gap-2.5'" data-account-skeleton>
    <section
      v-for="n in count"
      :key="n"
      class="grid content-start gap-2.5 rounded-xl border border-border bg-card p-3.5"
    >
      <div class="flex items-start gap-2.5">
        <div class="h-10 w-10 shrink-0 animate-pulse rounded-full bg-secondary" />
        <div class="grid flex-1 gap-1.5">
          <div class="h-3 w-32 animate-pulse rounded bg-secondary" />
          <div class="h-2.5 w-24 animate-pulse rounded bg-secondary" />
        </div>
        <span class="h-5 w-16 animate-pulse rounded-full bg-secondary" />
      </div>

      <div class="grid grid-cols-3 gap-2 rounded-lg border border-border/70 px-2.5 py-2">
        <div v-for="k in 3" :key="k" class="grid gap-1">
          <div class="h-2 w-10 animate-pulse rounded bg-secondary" />
          <div class="h-3.5 w-12 animate-pulse rounded bg-secondary" />
        </div>
      </div>

      <div class="grid gap-1.5">
        <div v-for="k in 3" :key="k" class="grid gap-1 rounded-lg border border-border/70 p-2.5">
          <div class="h-2 w-20 animate-pulse rounded bg-secondary" />
          <div class="h-3 w-full animate-pulse rounded bg-secondary" />
          <div class="h-3 w-4/5 animate-pulse rounded bg-secondary" />
        </div>
      </div>
    </section>
  </div>
</template>
