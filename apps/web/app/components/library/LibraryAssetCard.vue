<template>
  <!--
    素材库卡 = 基础作品卡 + 素材专属动作（打开 / 原作 / 删除）。
    卡片本体统一在 media/BaseMediaItem：以前素材库与选题雷达各有一份封面回退与批选逻辑，
    改一处另一处不跟，这里只保留素材库自己的动作。
  -->
  <BaseMediaItem
    :item="media"
    :platform-label="sourceLabel(item.source)"
    :kind-label="media.kindLabel"
    :still-label="item.type && item.type !== 'video' ? '无原视频' : '仅封面'"
    :layout="layout"
    :selectable="true"
    :selected="selected"
    :favorite="Boolean(item.favorite)"
    clickable
    data-library-card
    @update:selected="emit('update:selected', $event)"
    @favorite="emit('toggle-favorite', item)"
    @open="emit('open', item)"
  >
    <template #actions>
      <button
        type="button"
        class="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11.5px] text-foreground transition-colors hover:bg-secondary"
        @click.stop="emit('open', item)"
      >
        <ExternalLink class="h-3 w-3" />打开
      </button>
      <a
        v-if="isHttp"
        :href="item.url"
        target="_blank"
        rel="noreferrer"
        class="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11.5px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        @click.stop
      >原作 ↗</a>
      <button
        type="button"
        class="ml-auto grid h-6 w-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-destructive"
        aria-label="删除"
        @click.stop="emit('remove', item.id)"
      >
        <Trash2 class="h-3.5 w-3.5" />
      </button>
    </template>
  </BaseMediaItem>
</template>

<script setup lang="ts">
import { ExternalLink, Trash2 } from 'lucide-vue-next';
import BaseMediaItem from '~/components/media/BaseMediaItem.vue';
import { fromLibrary } from '~/components/media/shared';
import type { LibraryItem } from './shared';
import { sourceLabel } from './shared';

const props = withDefaults(defineProps<{
  item: LibraryItem;
  selected: boolean;
  /** 封面卡形态：默认上下（vertical），可切左右（horizontal） */
  layout?: 'vertical' | 'horizontal';
}>(), { layout: 'vertical' });
const emit = defineEmits<{
  'update:selected': [boolean];
  'toggle-favorite': [LibraryItem];
  remove: [number];
  open: [LibraryItem];
}>();

const media = computed(() => fromLibrary(props.item));
const isHttp = computed(() => /^https?:\/\//i.test(props.item.url ?? ''));
</script>
