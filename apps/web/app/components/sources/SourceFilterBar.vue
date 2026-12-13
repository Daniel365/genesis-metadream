<template>
  <!-- P0：主区只保留精简结果条 + 一个「筛选」入口（角标 = 激活筛选数）。全部筛选控件已迁入右侧 FilterDrawer。 -->
  <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
    <strong class="text-[12.5px] font-semibold">共 {{ visible }} 条选题</strong>
    <span v-if="total !== visible" class="text-[11px] text-muted-foreground">/ {{ total }} 条素材</span>
    <Button
      size="sm"
      variant="ghost"
      class="ml-1 h-7 border border-border px-2.5 text-[12px]"
      data-testid="open-filter-drawer"
      :aria-label="`筛选，已选 ${activeCount} 项`"
      @click="emit('open')"
    >
      <SlidersHorizontal class="mr-1 h-3.5 w-3.5" />筛选
      <span
        v-if="activeCount"
        class="ml-1 inline-flex min-w-[16px] items-center justify-center rounded-full bg-foreground px-1 font-mono text-[10px] font-semibold leading-4 text-background"
        data-testid="filter-badge"
      >{{ activeCount }}</span>
    </Button>
    <span class="ml-auto text-[10.5px] text-muted-foreground/80">全部分类 · 热度仅在同平台内比较</span>
  </div>
</template>

<script setup lang="ts">
import { SlidersHorizontal } from 'lucide-vue-next';

defineProps<{
  activeCount: number;
  total: number;
  visible: number;
}>();

const emit = defineEmits<{ open: [] }>();
</script>
