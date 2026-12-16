<template>
  <!--
    选题雷达卡 = 基础作品卡 + 雷达专属插槽（低粉爆款角标、点赞/收藏、提取全文、更多菜单）。
    卡片本体（封面回退、占位、批选、收藏）统一在 media/BaseMediaItem 里，不再单独维护一份。
  -->
  <BaseMediaItem
    :item="media"
    :platform-label="platformLabel"
    :kind-label="media.kindLabel"
    :selectable="true"
    :selected="checked"
    :clickable="false"
    :data-source-id="item.id"
    data-source-card
    @update:selected="emit('batch', item)"
    @open="emit('open')"
  >
    <template #badges>
      <span class="rounded bg-black/55 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">{{ platformLabel }}</span>
      <span v-if="lowFans" class="rounded bg-orange-500/95 px-1.5 py-0.5 text-[10px] font-semibold text-white">低粉爆款</span>
    </template>

    <template #actions>
      <button
        type="button"
        class="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11.5px] text-foreground transition-colors hover:bg-secondary disabled:opacity-50"
        :disabled="extracting"
        @click="emit('extract', item)"
      >
        <FileText class="h-3 w-3" />{{ extracting ? '转写中…' : hasFulltext ? '查看全文' : '提取全文' }}
      </button>
      <button
        type="button"
        class="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11.5px] transition-colors hover:bg-secondary"
        :class="item.saved ? 'text-orange-600' : 'text-muted-foreground hover:text-foreground'"
        :aria-label="item.saved ? '取消收藏' : '收藏'"
        @click="emit('save', item)"
      >
        <Star class="h-3 w-3" :class="item.saved && 'fill-current'" />{{ item.saved ? '已收藏' : '收藏' }}
      </button>
      <button
        type="button"
        class="ml-auto grid h-6 w-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        aria-label="更多操作"
        :aria-expanded="menu"
        @click="menu = !menu"
      >
        <MoreHorizontal class="h-4 w-4" />
      </button>
    </template>

    <!-- 热度行：赞 / 藏 + 类型 -->
    <template #footer>
      <div class="flex items-center gap-3 font-mono text-[11.5px] leading-none text-muted-foreground">
        <span title="点赞">赞 {{ fmtNum(media.likes) }}</span>
        <span title="收藏">藏 {{ fmtNum(media.collects) }}</span>
      </div>

      <!-- 数据说明：默认收起，只有主动展开才占用高度 -->
      <div v-if="showInfo" class="grid gap-0.5 rounded-md bg-secondary/50 px-2 py-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
        <span>平台 {{ platformLabel }} · 类型 {{ media.kindLabel }}</span>
        <span>{{ item.created_at ? `采集于 ${fmtDate(item.created_at)}` : '采集时间未记录' }} · {{ item.url ? '原作链接已记录' : '原作链接未记录' }}</span>
        <span>热度仅在同平台内比较；— 表示平台未回传该字段。</span>
      </div>
    </template>

    <!-- 更多菜单 -->
    <template v-if="menu" #footer>
      <div class="fixed inset-0 z-10" aria-hidden="true" @click="menu = false" />
      <div
        class="absolute bottom-11 right-3 z-20 grid w-40 overflow-hidden rounded-lg border border-border bg-popover py-1 text-[12px] shadow-lg"
        role="menu"
      >
        <button type="button" class="px-2.5 py-1.5 text-left hover:bg-secondary" role="menuitem" @click="menu = false; emit('angles', item)">选题拆解</button>
        <button type="button" class="px-2.5 py-1.5 text-left hover:bg-secondary" role="menuitem" @click="menu = false; emit('analysis', item)">文案分析</button>
        <button type="button" class="px-2.5 py-1.5 text-left hover:bg-secondary" role="menuitem" @click="menu = false; showInfo = !showInfo">
          {{ showInfo ? '收起数据说明' : '数据说明' }}
        </button>
        <a
          v-if="item.url"
          :href="item.url"
          target="_blank"
          rel="noopener"
          class="px-2.5 py-1.5 text-left hover:bg-secondary"
          role="menuitem"
          @click="menu = false"
        >查看原作 ↗</a>
        <button type="button" class="px-2.5 py-1.5 text-left hover:bg-secondary" role="menuitem" @click="menu = false; emit('batch', item)">
          {{ checked ? '取消批选' : '加入批选' }}
        </button>
      </div>
    </template>
  </BaseMediaItem>
</template>

<script setup lang="ts">
import { FileText, MoreHorizontal, Star } from 'lucide-vue-next';
import BaseMediaItem from '~/components/media/BaseMediaItem.vue';
import { fmtNum, fromSource } from '~/components/media/shared';

const props = defineProps<{
  item: any;
  checked?: boolean;
  extracting?: boolean;
  platformLabel: string;
}>();

const emit = defineEmits<{
  open: [];
  extract: [item: any];
  angles: [item: any];
  analysis: [item: any];
  save: [item: any];
  batch: [item: any];
}>();

const menu = ref(false);
const showInfo = ref(false);
const media = computed(() => fromSource(props.item));
watch(() => props.item?.id, () => { menu.value = false; showInfo.value = false; });

const lowFans = computed(() => {
  const item = props.item;
  if (item?.low_fans) return true;
  const fans = Number(item?.fans ?? 0);
  const likes = Number(item?.likes ?? 0);
  return fans > 0 && fans <= 10000 && likes >= 1000 && likes >= fans;
});
const hasFulltext = computed(() => {
  const text = String(props.item?.fulltext ?? '').trim();
  // 「原链接：」是后端文案兜底的标记：只有文案、没有口播稿。
  // 这种情况不能显示成「查看全文」，否则用户点开发现不是全文，还以为提取坏了。
  const isPlaceholder = text.includes('原链接：') && text.length < 2000;
  return text.length > 40 && !isPlaceholder;
});
const fmtDate = (v: string) => {
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
</script>
