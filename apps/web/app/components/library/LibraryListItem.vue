<template>
  <div class="grid grid-cols-[32px_minmax(0,1fr)_110px_150px_120px] items-center gap-2 border-b border-border/60 py-2 last:border-0 hover:bg-secondary/30">
    <label class="flex items-center justify-center">
      <input
        type="checkbox"
        class="h-3.5 w-3.5 accent-primary"
        :checked="selected"
        :aria-label="`选择 ${item.title}`"
        @change="emit('update:selected', ($event.target as HTMLInputElement).checked)"
      />
    </label>
    <div class="min-w-0">
      <div class="flex items-center gap-1.5">
        <Star v-if="item.favorite" class="h-3 w-3 shrink-0 fill-amber-400 text-amber-400" />
        <a
          :href="item.url"
          target="_blank"
          rel="noreferrer"
          class="truncate text-[12.5px] font-medium hover:text-primary hover:underline"
          :title="item.title"
        >{{ item.title }}</a>
      </div>
      <div class="flex items-center gap-1.5">
        <a :href="item.url" target="_blank" rel="noreferrer" class="block truncate font-mono text-[10.5px] text-muted-foreground hover:text-primary">{{ item.url }}</a>
      </div>
    </div>
    <div class="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
      <span class="h-1.5 w-1.5 rounded-full" :class="sourceColor(item.source)" />
      {{ sourceLabel(item.source) }}
    </div>
    <span class="text-[11px] text-muted-foreground">{{ formatTime(item.createdAt) }}</span>
    <div class="flex justify-end gap-1">
      <Button size="sm" variant="ghost" :aria-label="item.favorite ? '取消收藏' : '收藏'" @click="emit('toggle-favorite', item)">
        <Star class="h-3.5 w-3.5" :class="item.favorite ? 'fill-amber-400 text-amber-400' : ''" />
      </Button>
      <Button size="sm" variant="ghost" aria-label="删除" @click="emit('remove', item.id)">
        <Trash2 class="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
      </Button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Star, Trash2 } from 'lucide-vue-next';
import type { LibraryItem } from './shared';
import { formatTime, sourceColor, sourceLabel } from './shared';

defineProps<{ item: LibraryItem; selected: boolean }>();
const emit = defineEmits<{
  'update:selected': [boolean];
  'toggle-favorite': [LibraryItem];
  remove: [number];
}>();
</script>
