<template>
  <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border pb-2.5 text-[11.5px] text-muted-foreground">
    <span class="flex items-center gap-1.5">
      <span class="h-1.5 w-1.5 rounded-full" :style="{ background: 'var(--accent)' }" />
      <b class="font-medium text-foreground">{{ workspace?.name ?? '未选择工作台' }}</b>
      <span class="text-muted-foreground/70">·</span>
      <span>{{ stageCount }} 步开启</span>
      <ScopeBadge />
    </span>

    <slot />

    <span class="ml-auto flex items-center gap-2.5">
      <slot name="right" />
    </span>
  </div>
</template>

<script setup lang="ts">
const workspace = useWorkspace();
const cache = useWorkspaceSettings();

const stageKeys = ['sources', 'writing', 'production', 'cover', 'repurpose', 'review'];
const stageCount = computed(() => {
  const s = cache.value[workspace.value?.id ?? '']?.stages;
  if (!s) return stageKeys.length;
  return stageKeys.filter((k) => s[k] !== false).length;
});
</script>
