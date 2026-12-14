<template>
  <article
    :class="cn(
      'group relative flex cursor-pointer flex-col overflow-hidden rounded-xl border bg-card text-left transition duration-200',
      'hover:-translate-y-0.5 hover:border-ring/60 hover:shadow-md',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
      selected ? 'border-primary ring-1 ring-primary/40' : 'border-border',
    )"
    tabindex="0"
    role="button"
    :aria-label="`预览 ${item.title}`"
    @click="emit('open', item)"
    @keydown.enter.prevent="emit('open', item)"
    @keydown.space.prevent="emit('open', item)"
  >
    <!-- 封面：3:4 竖版，素材多为竖屏作品，比 16:9 少裁两成画面 -->
    <div class="relative aspect-[3/4] w-full overflow-hidden bg-secondary">
      <img
        v-if="coverSrc && !imageFailed"
        :src="coverSrc"
        :alt="item.title"
        class="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        loading="lazy"
        decoding="async"
        referrerpolicy="no-referrer"
        @error="onCoverError"
      />
      <div
        v-else
        class="absolute inset-0 flex items-center justify-center"
        :style="{ background: placeholderBg }"
        aria-hidden="true"
      >
        <span class="select-none font-serif text-[30px] font-bold leading-none text-white/85 drop-shadow-sm">{{ initial }}</span>
      </div>

      <!-- 左上只留平台一个角标 -->
      <span class="absolute left-2 top-2 truncate rounded bg-black/55 px-1.5 py-0.5 text-[10px] font-medium leading-[14px] text-white backdrop-blur-sm">
        {{ sourceLabel(item.source) }}
      </span>

      <!-- 右上：批选 + 收藏，静止时半透明，hover 全显 -->
      <div class="absolute right-1.5 top-1.5 flex items-center gap-1">
        <button
          type="button"
          role="checkbox"
          :aria-checked="selected"
          :aria-label="`选择 ${item.title}`"
          :class="cn(
            'grid h-5 w-5 place-items-center rounded-[5px] border transition',
            selected
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-white/60 bg-black/40 text-transparent hover:bg-black/60 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100',
          )"
          @click.stop="emit('update:selected', !selected)"
        >
          <Check class="h-3 w-3" stroke-width="3" />
        </button>
        <button
          type="button"
          :aria-label="item.favorite ? '取消收藏' : '收藏'"
          :aria-pressed="item.favorite"
          :class="cn(
            'grid h-5 w-5 place-items-center rounded-[5px] border border-white/50 bg-black/40 backdrop-blur-sm transition hover:bg-black/60',
            item.favorite ? 'opacity-100' : 'sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100',
          )"
          @click.stop="emit('toggle-favorite', item)"
        >
          <Star class="h-3 w-3" :class="item.favorite ? 'fill-primary text-primary' : 'text-white'" />
        </button>
      </div>

      <div v-if="selected" class="pointer-events-none absolute inset-0 bg-primary/[0.06]" aria-hidden="true" />
    </div>

    <!-- 正文：标题 13.5 / 一行元信息 / 一行动作，不再有全「—」指标表和折叠说明 -->
    <div class="flex min-w-0 flex-1 flex-col gap-1.5 p-2.5">
      <h3 class="line-clamp-2 min-h-[2.45em] text-[13.5px] font-semibold leading-[1.3]" :title="item.title">{{ item.title }}</h3>

      <p class="flex min-w-0 items-center gap-1 text-[11px] leading-none text-muted-foreground">
        <span class="truncate text-foreground/75">{{ item.author || '未知作者' }}</span>
        <span aria-hidden="true" class="text-muted-foreground/40">·</span>
        <span class="shrink-0 font-mono">{{ formatTime(item.createdAt) }}</span>
      </p>

      <div class="mt-auto flex items-center gap-1 pt-0.5">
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
      </div>
    </div>
  </article>
</template>

<script setup lang="ts">
import { Check, ExternalLink, Star, Trash2 } from 'lucide-vue-next';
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
/** 代理封面失败后退原始直链，两者都失败才落占位 */
const proxyFailed = ref(false);
watch(() => props.item.id, () => { imageFailed.value = false; proxyFailed.value = false; });

const coverSrc = computed(() => {
  const cover = String(props.item.cover ?? '').trim();
  if (cover && !proxyFailed.value) return cover;
  return String((props.item as any).cover_source_url ?? (props.item as any).cover_url ?? '').trim();
});
const onCoverError = () => {
  const fallback = String((props.item as any).cover_source_url ?? (props.item as any).cover_url ?? '').trim();
  if (!proxyFailed.value && fallback && fallback !== props.item.cover) {
    proxyFailed.value = true;
    return;
  }
  imageFailed.value = true;
};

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
</script>
