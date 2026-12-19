<template>
  <!--
    基础作品卡：选题雷达 / 素材库 / 视频情报 三处共用同一张卡片。

    之前三处各写了一套卡片（SourceBoardCard、LibraryAssetCard、MediaCard），
    封面回退、点赞格式化、收藏状态、批选交互各写一遍，改一处另两处不动。
    这里把「数据形状」归一成 MediaItem（media/shared.ts），卡片只认这一份字段，
    差异部分用三组插槽表达：
      #badges        封面左上角标（平台名 / 类型 / 低粉爆款 / 新）
      #metrics       封面底部条（作者、来源），可选
      actions        props 驱动的动作按钮（开预览 / 全文 / 收藏 / 更多菜单 / 删除 …）
      #footer        正文底部额外内容
  -->
  <article
    :class="cn(
      'group relative flex overflow-hidden rounded-xl border bg-card text-left transition duration-200',
      'hover:-translate-y-0.5 hover:border-ring/60 hover:shadow-md',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
      selected ? 'border-primary ring-1 ring-primary/40' : 'border-border',
      // 上下：封面在上、正文在下；左右：封面定宽在左、正文在右
      horizontal ? 'flex-row' : 'flex-col',
    )"
    :data-media-id="item.id"
    :data-video-ready="videoReady ? '1' : '0'"
    :data-layout="horizontal ? 'horizontal' : 'vertical'"
  >
    <!--
      封面：竖屏作品用 3:4，比 16:9 少裁两成画面。
      点封面一律打开预览（卡片本身的职责就是被点开看），批选/收藏按钮各自 @click.stop 吃掉自己的点击。
      正文区域是否也能点由 clickable 控制，避免含菜单的卡片出现误触。
    -->
    <div
      :class="cn(
        'relative cursor-pointer overflow-hidden bg-secondary outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        horizontal ? 'w-[92px] shrink-0 sm:w-[112px]' : 'w-full',
        ratioClass,
      )"
      role="button"
      tabindex="0"
      :aria-label="`预览 ${item.title}`"
      @click.stop="emit('open')"
      @keydown.enter.prevent.stop="emit('open')"
      @keydown.space.prevent.stop="emit('open')"
    >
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
      <div v-else class="absolute inset-0 grid place-items-center" :style="{ background: placeholderBg }" aria-hidden="true">
        <span class="select-none font-serif text-[32px] font-bold leading-none text-white/85 drop-shadow-sm">{{ initial }}</span>
        <!--
          封面彻底失败（代理与直链都没出图）时说明原因。
          最常见的不是我们的问题，而是原作被设为「仅自己可见」或已删除——
          抖音连封面都停止下发（gateway 回 status_self_see）。没有这句提示，
          用户看到的就是一个没字的灰块，会以为系统坏了。
        -->
        <span
          v-if="imageFailed"
          class="absolute inset-x-2 bottom-2 rounded bg-black/45 px-1.5 py-0.5 text-center text-[10px] leading-tight text-white/85 backdrop-blur-sm"
          data-cover-unavailable
        >原作已失效</span>
      </div>

      <!-- 左上：平台等角标 -->
      <div class="absolute left-2 top-2 flex max-w-[78%] flex-wrap items-center gap-1">
        <slot name="badges">
          <span v-if="platformLabel" class="truncate rounded bg-black/55 px-1.5 py-0.5 text-[10px] font-medium leading-[14px] text-white backdrop-blur-sm">
            {{ platformLabel }}
          </span>
        </slot>
      </div>

      <!-- 右上：批选 + 收藏 -->
      <div v-if="selectable || favorite !== undefined" class="absolute right-1.5 top-1.5 flex items-center gap-1">
        <button
          v-if="selectable"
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
          v-if="favorite !== undefined"
          type="button"
          :aria-label="favorite ? '取消收藏' : '收藏'"
          :aria-pressed="favorite"
          :class="cn(
            'grid h-5 w-5 place-items-center rounded-[5px] border border-white/50 bg-black/40 backdrop-blur-sm transition hover:bg-black/60',
            favorite ? 'opacity-100' : 'sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100',
          )"
          @click.stop="emit('favorite')"
        >
          <Star class="h-3 w-3" :class="favorite ? 'fill-primary text-primary' : 'text-white'" />
        </button>
      </div>

      <!-- 有可播源：hover 浮出播放键；纯图文素材给一行轻提示 -->
      <span
        v-if="videoReady"
        class="pointer-events-none absolute inset-0 grid place-items-center bg-black/15 opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-within:opacity-100"
      >
        <span class="grid h-11 w-11 place-items-center rounded-full bg-black/60 text-white shadow-lg backdrop-blur-sm"><Play class="ml-0.5 h-5 w-5 fill-current" /></span>
      </span>
      <span
        v-else-if="stillLabel"
        class="pointer-events-none absolute inset-x-0 bottom-0 bg-black/45 px-2 py-1 text-center text-[10px] text-white/85 backdrop-blur-sm"
      >{{ stillLabel }}</span>

      <!-- 封面右下角：时长等轻量标签（不影响左上角标、右上勾选） -->
      <div v-if="$slots.coverMeta" class="pointer-events-none absolute bottom-1.5 right-1.5 flex items-center gap-1">
        <slot name="coverMeta" />
      </div>

      <!-- 封面底部：作者 / 来源等轻量信息 -->
      <div v-if="$slots.metrics" class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent p-2 pt-6 text-[11px] text-white">
        <slot name="metrics" />
      </div>

      <div v-if="selected" class="pointer-events-none absolute inset-0 bg-primary/[0.06]" aria-hidden="true" />
    </div>

    <!-- 正文：标题 / 一行元信息 / 一行动作 -->
    <div
      class="flex min-w-0 flex-1 flex-col gap-1.5 p-2.5"
      :class="clickable && 'cursor-pointer'"
      @click="onBodyClick"
      @keydown.enter.prevent="onBodyClick"
      @keydown.space.prevent="onBodyClick"
    >
      <h3 class="line-clamp-2 min-h-[2.45em] text-[13.5px] font-semibold leading-[1.3]" :title="item.title">{{ item.title }}</h3>

      <p class="flex min-w-0 items-center gap-1 text-[11px] leading-none text-muted-foreground">
        <span class="truncate text-foreground/75">{{ item.author || '未知作者' }}</span>
        <span aria-hidden="true" class="text-muted-foreground/40">·</span>
        <span class="shrink-0 font-mono">{{ timeLabel }}</span>
        <span v-if="kindLabel" class="ml-auto shrink-0 rounded bg-secondary px-1.5 py-0.5 font-sans text-[10px] leading-none text-secondary-foreground">{{ kindLabel }}</span>
      </p>

      <div class="mt-auto flex flex-wrap items-center gap-1 pt-0.5" @click.stop>
        <slot name="actions" />
      </div>
      <!-- footer 常承载浮层菜单，点它不应冒泡成「打开详情」 -->
      <div v-if="$slots.footer" @click.stop>
        <slot name="footer" />
      </div>
    </div>
  </article>
</template>

<script setup lang="ts">
import { Check, Play, Star } from 'lucide-vue-next';
import { cn } from '~/lib/utils';
import { formatTime, type MediaItem } from './shared';

const props = withDefaults(
  defineProps<{
    item: MediaItem;
    /** 封面比例：竖屏作品 3:4（默认）/ 4:5 / 16:9 */
    ratio?: '3:4' | '4:5' | '16:9';
    platformLabel?: string;
    /** 类型标签：视频 / 图文 / 导入 … */
    kindLabel?: string;
    /** 没有可播源时封面底部的一行提示；传空则不显示 */
    stillLabel?: string;
    selectable?: boolean;
    selected?: boolean;
    /** undefined = 不显示收藏按钮；true/false = 显示并反映状态 */
    favorite?: boolean;
    /** 点正文也能打开预览；封面始终可点，这里只关正文误触 */
    clickable?: boolean;
    /** 卡片形态：vertical = 封面在上（默认）；horizontal = 封面在左、正文在右 */
    layout?: 'vertical' | 'horizontal';
  }>(),
  { ratio: '3:4', stillLabel: '仅文字线索', selectable: false, selected: false, clickable: true, layout: 'vertical' },
);

const emit = defineEmits<{
  open: [];
  'update:selected': [boolean];
  favorite: [];
}>();

const imageFailed = ref(false);
/** 代理封面失败后退原始直链，两者都失败才落占位 */
const proxyFailed = ref(false);
watch(() => props.item?.id, () => { imageFailed.value = false; proxyFailed.value = false; });
watch(() => props.item?.cover, () => { proxyFailed.value = false; });

/**
 * 封面三级回退：本地代理 → 原始直链 → 平台色占位。
 * 代理端点失效时直连往往还能出图（跨台素材曾被守卫拦成 403）。
 */
const coverSrc = computed(() => {
  const cover = String(props.item?.cover ?? '').trim();
  if (cover && !proxyFailed.value) return cover;
  return String(props.item?.coverSourceUrl ?? '').trim();
});
const onCoverError = () => {
  const fallback = String(props.item?.coverSourceUrl ?? '').trim();
  if (!proxyFailed.value && fallback && fallback !== props.item.cover) {
    proxyFailed.value = true;
    return;
  }
  imageFailed.value = true;
};

const videoReady = computed(() => props.item?.videoReady !== false && Boolean(props.item?.videoUrl || props.item?.awemeId || props.item?.upstreamId));
const kindLabel = computed(() => props.kindLabel ?? props.item?.kindLabel ?? '');

const ratioClass = computed(() => ({ '3:4': 'aspect-[3/4]', '4:5': 'aspect-[4/5]', '16:9': 'aspect-video' })[props.ratio]);
/** 横排时封面是左侧定宽块，比例沿用同一套，只是宽度由容器定 */
const horizontal = computed(() => props.layout === 'horizontal');

/** 无封面时的确定性占位：同一条素材每次渲染色相一致 */
const hashOf = (value: string) => {
  let h = 0;
  for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(h);
};
const PLATFORM_GRADIENTS: Record<string, string> = {
  douyin: 'linear-gradient(160deg,#2b3445,#10141c 70%)',
  xiaohongshu: 'linear-gradient(160deg,#ff5a72,#c81e3a 75%)',
  wechat: 'linear-gradient(160deg,#38d07f,#0d8f4e 75%)',
  x: 'linear-gradient(160deg,#2f3336,#0b0b0d 75%)',
  youtube: 'linear-gradient(160deg,#ff4b5c,#b30014 75%)',
};
const placeholderBg = computed(() => {
  const fixed = PLATFORM_GRADIENTS[props.item?.platform ?? ''];
  if (fixed) return fixed;
  const h = hashOf(`${props.item?.id}:${props.item?.title}`) % 360;
  return `linear-gradient(135deg, hsl(${h} 42% 58%), hsl(${(h + 42) % 360} 46% 36%))`;
});
const initial = computed(() => String(props.item?.title ?? '').trim().charAt(0) || '素');

/** 时间口径：有发布时间用发布，否则用采集时间 */
const timeLabel = computed(() => {
  const item = props.item;
  if (item?.publishedAt) return formatTime(item.publishedAt).replace(/\s.*/, '');
  if (item?.hours != null && item.hours !== '') return `${item.hours} 小时前`;
  return formatTime(item?.createdAt);
});

const onBodyClick = () => { if (props.clickable) emit('open'); };
</script>
