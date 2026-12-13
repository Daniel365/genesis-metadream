<template>
  <article
    :class="cn(
      'group relative flex flex-col overflow-hidden rounded-xl border bg-card text-left transition-colors',
      selected ? 'border-primary ring-1 ring-primary/40' : 'border-border hover:border-ring/60',
    )"
  >
    <!-- 封面区 -->
    <div class="relative aspect-video w-full overflow-hidden bg-secondary">
      <img
        v-if="item.cover && !imageFailed"
        :src="item.cover"
        :alt="item.title"
        class="absolute inset-0 h-full w-full object-cover"
        loading="lazy"
        referrerpolicy="no-referrer"
        @error="imageFailed = true"
      />
      <div
        v-else
        class="absolute inset-0 flex items-center justify-center"
        :style="{ background: placeholderBg }"
        aria-hidden="true"
      >
        <span class="select-none font-serif text-[26px] font-bold leading-none text-white/85 drop-shadow-sm">{{ initial }}</span>
      </div>

      <!-- 左上：平台徽标（单一中性 chip） -->
      <div class="absolute left-1.5 top-1.5 flex max-w-[70%] items-center gap-1">
        <span class="truncate rounded-md bg-black/55 px-1.5 py-0.5 text-[10px] font-medium leading-[14px] text-white backdrop-blur-sm">
          {{ sourceLabel(item.source) }}
        </span>
      </div>

      <!-- 右上：选中勾 + 收藏星 -->
      <div class="absolute right-1.5 top-1.5 flex items-center gap-1">
        <button
          type="button"
          role="checkbox"
          :aria-checked="selected"
          :aria-label="`选择 ${item.title}`"
          :class="cn(
            'grid h-[18px] w-[18px] place-items-center rounded-[5px] border transition-colors',
            selected
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-white/70 bg-black/40 text-transparent hover:bg-black/60',
          )"
          @click.stop="emit('update:selected', !selected)"
        >
          <Check class="h-3 w-3" stroke-width="3" />
        </button>
        <button
          type="button"
          :aria-label="item.favorite ? '取消收藏' : '收藏'"
          :aria-pressed="item.favorite"
          class="grid h-[18px] w-[18px] place-items-center rounded-[5px] border border-white/50 bg-black/40 backdrop-blur-sm transition-colors hover:bg-black/60"
          @click.stop="emit('toggle-favorite', item)"
        >
          <Star class="h-3 w-3" :class="item.favorite ? 'fill-primary text-primary' : 'text-white'" />
        </button>
      </div>

      <div v-if="selected" class="pointer-events-none absolute inset-0 bg-primary/[0.06]" aria-hidden="true" />
    </div>

    <!-- 文案区 -->
    <div class="flex min-w-0 flex-1 flex-col gap-1.5 px-2.5 pb-2.5 pt-2">
      <h3 class="line-clamp-2 text-[13px] font-semibold leading-snug" :title="item.title">{{ item.title }}</h3>

      <p class="flex min-w-0 items-center gap-1 text-[10.5px] text-muted-foreground">
        <span class="truncate">{{ item.author || '未知作者' }}</span>
        <span aria-hidden="true">·</span>
        <span class="shrink-0">{{ sourceLabel(item.source) }}</span>
        <span aria-hidden="true">·</span>
        <span class="shrink-0 font-mono">{{ formatTime(item.createdAt) }}</span>
      </p>

      <p class="flex min-w-0 items-center gap-1.5 text-[10.5px] text-muted-foreground">
        <span class="truncate">原文线索</span>
        <span
          v-if="isHttp"
          class="shrink-0 rounded border border-border/70 bg-secondary/60 px-1 py-[1px] text-[9.5px] leading-[13px] text-muted-foreground"
          title="链接可解析正文，导入后可提取全文"
        >可提取全文</span>
      </p>

      <!-- 指标行：后端 LibraryItem 无互动字段，一律显示 — -->
      <dl class="grid grid-cols-3 gap-1 rounded-md border border-border/60 bg-secondary/30 py-1">
        <div v-for="m in metrics" :key="m.key" class="grid place-items-center gap-0.5" :title="m.hint">
          <dt class="text-[9.5px] leading-none text-muted-foreground">{{ m.label }}</dt>
          <dd class="font-mono text-[11.5px] leading-none text-foreground/80">{{ m.value }}</dd>
        </div>
      </dl>

      <div class="mt-auto flex items-center gap-1 pt-0.5">
        <Button size="sm" variant="outline" class="h-6 px-2 text-[11px]" @click="emit('open', item)">
          <ExternalLink class="h-3 w-3" />打开
        </Button>
        <Button size="sm" variant="ghost" class="h-6 px-2 text-[11px]" @click="emit('toggle-favorite', item)">
          <Star class="h-3 w-3" :class="item.favorite ? 'fill-primary text-primary' : ''" />{{ item.favorite ? '已收藏' : '收藏' }}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          class="ml-auto h-6 px-1.5 text-[11px]"
          aria-label="删除"
          @click="emit('remove', item.id)"
        >
          <Trash2 class="h-3 w-3 text-muted-foreground hover:text-destructive" />
        </Button>
      </div>

      <details class="group/detail rounded-md border border-border/50 bg-background/40 px-1.5 py-1 text-[10.5px]">
        <summary class="flex cursor-pointer list-none items-center gap-1 text-muted-foreground hover:text-foreground">
          <ChevronRight class="h-3 w-3 transition-transform group-open/detail:rotate-90" />数据说明
        </summary>
        <div class="mt-1 grid gap-0.5">
          <p class="text-muted-foreground">入库：<span class="font-mono text-foreground/80">{{ item.createdAt || '—' }}</span></p>
          <p class="break-all text-muted-foreground">
            链接：<a
              v-if="isHttp"
              :href="item.url"
              target="_blank"
              rel="noreferrer"
              class="font-mono text-foreground/80 underline decoration-border underline-offset-2 hover:text-primary"
            >{{ item.url }}</a>
            <span v-else class="font-mono text-foreground/80">{{ item.url || '—' }}</span>
          </p>
          <p class="text-muted-foreground">类型：{{ item.type || '—' }} · ID {{ item.id }}</p>
          <p class="text-muted-foreground">点赞 / 收藏数 / 评论：接口未提供（LibraryItem 无互动字段）</p>
        </div>
      </details>
    </div>
  </article>
</template>

<script setup lang="ts">
import { Check, ChevronRight, ExternalLink, Star, Trash2 } from 'lucide-vue-next';
import { cn } from '~/lib/utils';
import type { LibraryItem } from './shared';
import { formatTime, sourceLabel } from './shared';

const props = defineProps<{ item: LibraryItem; selected: boolean }>();
const emit = defineEmits<{
  'update:selected': [boolean];
  'toggle-favorite': [LibraryItem];
  remove: [number];
  open: [LibraryItem];
}>();

const imageFailed = ref(false);
watch(() => props.item.cover, () => { imageFailed.value = false; });

const isHttp = computed(() => /^https?:\/\//i.test(props.item.url ?? ''));

/** 无封面时的确定性占位：同一条素材每次渲染色相一致 */
const hashOf = (value: string) => {
  let h = 0;
  for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(h);
};
const placeholderBg = computed(() => {
  const h = hashOf(`${props.item.id}:${props.item.title}`) % 360;
  return `linear-gradient(135deg, hsl(${h} 42% 58%), hsl(${(h + 42) % 360} 46% 36%))`;
});
const initial = computed(() => (props.item.title ?? '素').trim().slice(0, 1) || '素');

const metrics = computed(() => [
  { key: 'like', label: '点赞', value: '—', hint: '接口未提供（LibraryItem 无点赞字段）' },
  { key: 'fav', label: '收藏', value: '—', hint: '接口未提供（LibraryItem 无收藏数字段）' },
  { key: 'comment', label: '评论', value: '—', hint: '接口未提供（LibraryItem 无评论字段）' },
]);
</script>
