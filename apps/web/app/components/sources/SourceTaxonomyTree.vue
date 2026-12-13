<template>
  <aside class="grid content-start gap-3 rounded-xl border border-border bg-card px-3 py-3">
    <div v-for="group in groups" :key="group.key" class="grid gap-0.5">
      <button
        type="button"
        class="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-[12px] font-semibold text-foreground transition-colors hover:bg-secondary"
        :aria-expanded="!closed[group.key]"
        @click="closed[group.key] = !closed[group.key]"
      >
        <span class="flex items-center gap-1">
          <ChevronDown class="h-3 w-3 text-muted-foreground transition-transform" :class="closed[group.key] && '-rotate-90'" />
          {{ group.label }}
        </span>
        <span class="font-mono text-[10.5px] font-normal text-muted-foreground">{{ group.total }}</span>
      </button>

      <div v-show="!closed[group.key]" class="grid gap-0.5">
        <button
          type="button"
          :class="cn(
            'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[11.5px] transition-colors',
            selected[group.key] === ''
              ? 'bg-foreground font-semibold text-background'
              : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
          )"
          @click="pick(group.key, '')"
        >
          <span class="truncate">{{ group.allLabel }}</span>
          <span class="shrink-0 font-mono text-[10px] opacity-80">{{ group.total }}</span>
        </button>
        <button
          v-for="row in group.rows"
          :key="row.key"
          type="button"
          :title="row.hint"
          :class="cn(
            'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[11.5px] transition-colors',
            selected[group.key] === row.key
              ? 'bg-foreground font-semibold text-background'
              : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
          )"
          @click="pick(group.key, row.key)"
        >
          <span class="truncate">{{ row.label }}</span>
          <span class="shrink-0 font-mono text-[10px] opacity-80">{{ row.count }}</span>
        </button>
      </div>
    </div>

    <p class="border-t border-border pt-2 text-[10px] leading-relaxed text-muted-foreground/70">
      分类计数由当前素材的标签与标题关键词实时派生；素材表暂无 tags 字段时该分类显示 0。
    </p>
  </aside>
</template>

<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next';
import { cn } from '~/lib/utils';
import type { SourceTaxonomyGroup } from './sourceTaxonomy';

defineProps<{
  groups: (SourceTaxonomyGroup & { total: number; rows: { key: string; label: string; count: number; hint?: string }[] })[];
  selected: Record<string, string>;
}>();

const emit = defineEmits<{ pick: [groupKey: string, itemKey: string] }>();

const closed = ref<Record<string, boolean>>({ topic: false, source: false, kind: false });

const pick = (groupKey: string, itemKey: string) => emit('pick', groupKey, itemKey);
</script>
