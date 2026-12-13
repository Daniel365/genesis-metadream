<template>
  <nav class="grid gap-3 text-[12px]" aria-label="素材分类">
    <div class="grid gap-1">
      <button type="button" :class="rowClass(activeAll)" @click="emit('select', { kind: 'all' })">
        <LayoutGrid class="h-3.5 w-3.5 shrink-0" />
        <span class="truncate">全部素材</span>
        <span class="ml-auto shrink-0 font-mono text-[10.5px] text-muted-foreground">{{ total }}</span>
      </button>
    </div>

    <section class="grid gap-1">
      <header class="flex items-center justify-between px-1 text-[10.5px] uppercase tracking-wider text-muted-foreground">
        <span>内容来源</span>
        <span class="font-mono normal-case">{{ platformGroups.length }}</span>
      </header>
      <button
        v-for="g in platformGroups"
        :key="`p-${g.value}`"
        type="button"
        :class="rowClass(activeSources.includes(g.value))"
        @click="emit('select', { kind: 'source', value: g.value })"
      >
        <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground/60" />
        <span class="truncate">{{ g.label }}</span>
        <span class="ml-auto shrink-0 font-mono text-[10.5px] text-muted-foreground">{{ g.count }}</span>
      </button>
      <p v-if="!platformGroups.length" class="px-1 text-[11px] text-muted-foreground">暂无数据</p>
    </section>

    <section class="grid gap-1">
      <header class="flex items-center justify-between px-1 text-[10.5px] uppercase tracking-wider text-muted-foreground">
        <span>按类型</span>
        <span class="font-mono normal-case">{{ typeGroups.length }}</span>
      </header>
      <button
        v-for="g in typeGroups"
        :key="`t-${g.value}`"
        type="button"
        :class="rowClass(activeTypes.includes(g.value))"
        @click="emit('select', { kind: 'type', value: g.value })"
      >
        <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground/60" />
        <span class="truncate">{{ g.label }}</span>
        <span class="ml-auto shrink-0 font-mono text-[10.5px] text-muted-foreground">{{ g.count }}</span>
      </button>
      <p v-if="!typeGroups.length" class="px-1 text-[11px] text-muted-foreground">暂无数据</p>
    </section>

    <div class="grid gap-1 border-t border-border pt-2">
      <button type="button" :class="rowClass(activeFavorite)" @click="emit('select', { kind: 'favorite' })">
        <Star class="h-3.5 w-3.5 shrink-0" :class="activeFavorite ? 'fill-primary text-primary' : ''" />
        <span class="truncate">只看收藏</span>
        <span class="ml-auto shrink-0 font-mono text-[10.5px] text-muted-foreground">{{ favoriteCount }}</span>
      </button>
    </div>
  </nav>
</template>

<script setup lang="ts">
import { LayoutGrid, Star } from 'lucide-vue-next';
import { cn } from '~/lib/utils';
import type { SideTreeGroup } from './shared';

const props = defineProps<{
  total: number;
  favoriteCount: number;
  platformGroups: SideTreeGroup[];
  typeGroups: SideTreeGroup[];
  activeSources: string[];
  activeTypes: string[];
  activeFavorite: boolean;
}>();
const emit = defineEmits<{
  select: [{ kind: 'all' | 'source' | 'type' | 'favorite'; value?: string }];
}>();

const activeAll = computed(
  () => !props.activeSources.length && !props.activeTypes.length && !props.activeFavorite,
);

const rowClass = (active: boolean) =>
  cn(
    'flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left transition-colors',
    active
      ? 'bg-primary/10 font-medium text-primary'
      : 'text-foreground/85 hover:bg-secondary/60 hover:text-foreground',
  );
</script>
