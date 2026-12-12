<template>
  <div class="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-dashed border-border bg-secondary/40 px-3.5 py-2.5">
    <div class="flex min-w-0 items-center gap-2.5">
      <span class="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-border/70 font-mono text-[11px] font-bold text-muted-foreground">{{ index }}</span>
      <p class="min-w-0 text-[12px] leading-relaxed text-muted-foreground">
        「{{ label }}」在这个工作台里是关闭的。打开后这一页才会启用，页面里的规则也可以一起配。
      </p>
    </div>
    <Button size="sm" @click="navigateTo('/settings?tab=rules')">去打开</Button>
  </div>
</template>

<script setup lang="ts">
defineProps<{ index: string; label: string }>();
</script>
