<template>
  <article
    class="group relative flex flex-col overflow-hidden rounded-xl border border-border bg-card text-left transition duration-200 hover:-translate-y-0.5 hover:border-ring/60 hover:shadow-md"
    :data-source-id="item.id"
    :data-video-ready="videoReady ? '1' : '0'"
  >
    <!-- 封面：3:4，竖版作品的原比例更接近 9:16，比 4:5 少裁掉两成画面 -->
    <button
      type="button"
      class="relative block aspect-[3/4] w-full overflow-hidden bg-secondary"
      :aria-label="`预览 ${item.title}`"
      @click="emit('open')"
    >
      <img
        v-if="coverSrc && !imgFailed"
        :src="coverSrc"
        :alt="item.title"
        class="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        loading="lazy"
        decoding="async"
        referrerpolicy="no-referrer"
        @error="onCoverError"
      />
      <span v-else class="absolute inset-0 grid place-items-center" :style="placeholderStyle">
        <span class="font-serif text-[34px] font-bold leading-none text-white/85">{{ initial }}</span>
      </span>

      <!-- 角标只留必要两个：平台 + 低粉爆款 -->
      <span class="absolute left-2 top-2 rounded bg-black/55 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">{{ platformLabel }}</span>
      <span v-if="lowFans" class="absolute left-2 top-8 rounded bg-orange-500/95 px-1.5 py-0.5 text-[10px] font-semibold text-white">低粉爆款</span>

      <!-- 播放态：有源显示播放键，无源在底部给一行极轻提示 -->
      <span
        v-if="videoReady"
        class="pointer-events-none absolute inset-0 grid place-items-center bg-black/20 opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-within:opacity-100"
      >
        <span class="grid h-12 w-12 place-items-center rounded-full bg-black/60 text-white shadow-lg backdrop-blur-sm"><Play class="ml-0.5 h-5 w-5 fill-current" /></span>
      </span>
      <span
        v-else
        class="pointer-events-none absolute inset-x-0 bottom-0 bg-black/45 px-2 py-1 text-center text-[10px] text-white/85 backdrop-blur-sm"
      >仅文字线索</span>
    </button>

    <!-- 批选：不嵌在按钮里，避免交互元素嵌套 -->
    <label
      class="absolute right-2 top-2 z-10 grid h-6 w-6 cursor-pointer place-items-center rounded-md bg-black/35 text-white backdrop-blur-sm transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
      :title="checked ? '取消批选' : '批选'"
      :class="checked ? 'opacity-100' : ''"
    >
      <input type="checkbox" :checked="checked" class="h-3.5 w-3.5 accent-[var(--primary)]" @change="emit('batch', item)" />
    </label>

    <!-- 正文：三级信息，字号 14 / 12 / 11.5，层级靠字号和颜色，不靠分隔线堆叠 -->
    <div class="flex min-w-0 flex-1 flex-col gap-2 p-3">
      <h3 class="line-clamp-2 min-h-[2.5em] text-[14px] font-semibold leading-[1.35] text-foreground">{{ item.title }}</h3>

      <p class="truncate text-[12px] leading-none text-muted-foreground">
        <span class="text-foreground/80">{{ item.author || '未知作者' }}</span>
        <span class="mx-1.5 text-muted-foreground/40">·</span>{{ publishedLabel }}
      </p>

      <div class="mt-auto flex items-center gap-3 font-mono text-[11.5px] leading-none text-muted-foreground">
        <span title="点赞">赞 {{ fmt(item.likes) }}</span>
        <span title="收藏">藏 {{ fmt(item.collects) }}</span>
        <span v-if="kindText" class="ml-auto rounded bg-secondary px-1.5 py-0.5 font-sans text-[10px] leading-none text-secondary-foreground">{{ kindText }}</span>
      </div>

      <!-- 动作：主操作 + 收藏常驻，更多收进图标；hover 才浮出底色，静止时是一条干净的行 -->
      <div class="flex items-center gap-1">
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
      </div>

      <!-- 数据说明：默认收起，只有主动展开才占用高度 -->
      <div v-if="showInfo" class="grid gap-0.5 rounded-md bg-secondary/50 px-2 py-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
        <span>平台 {{ platformLabel }} · 类型 {{ kindText }}</span>
        <span>{{ item.created_at ? `采集于 ${fmtDate(item.created_at)}` : '采集时间未记录' }} · {{ item.url ? '原作链接已记录' : '原作链接未记录' }}</span>
        <span>热度仅在同平台内比较；— 表示平台未回传该字段。</span>
      </div>
    </div>

    <!-- 更多菜单 -->
    <div v-if="menu" class="fixed inset-0 z-10" aria-hidden="true" @click="menu = false" />
    <div
      v-if="menu"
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
  </article>
</template>

<script setup lang="ts">
import { FileText, MoreHorizontal, Play, Star } from 'lucide-vue-next';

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
const imgFailed = ref(false);
/** 本地代理封面失败后改走原始直链，两者都失败才落占位 */
const proxyFailed = ref(false);
watch(() => props.item?.id, () => { imgFailed.value = false; proxyFailed.value = false; menu.value = false; showInfo.value = false; });
watch(() => props.item?.cover, () => { proxyFailed.value = false; });

/**
 * 封面三级回退：后端本地代理 → 原始直链 → 平台色占位。
 * 代理端点失效时直连往往还能出图（跨台素材曾被守卫拦成 403）。
 */
const coverSrc = computed(() => {
  const proxy = String(props.item?.cover || '').trim();
  if (proxy && !proxyFailed.value) return proxy;
  return String(props.item?.cover_source_url || props.item?.cover_url || '').trim();
});
const onCoverError = () => {
  // 代理挂了先退回直链，直链再挂才落占位
  if (!proxyFailed.value && props.item?.cover_source_url) {
    proxyFailed.value = true;
    return;
  }
  imgFailed.value = true;
};

const videoReady = computed(() => props.item?.video_ready !== false && Boolean(props.item?.upstream_id || props.item?.aweme_id));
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
const kindText = computed(() => {
  const kind = props.item?.kind;
  if (kind === 'image') return '图文';
  if (kind === 'hot') return '热点线索';
  return '视频';
});
const initial = computed(() => String(props.item?.title ?? '').trim().charAt(0) || '题');

const PLATFORM_GRADIENTS: Record<string, string> = {
  douyin: 'linear-gradient(160deg,#2b3445,#10141c 70%)',
  xiaohongshu: 'linear-gradient(160deg,#ff5a72,#c81e3a 75%)',
  wechat: 'linear-gradient(160deg,#38d07f,#0d8f4e 75%)',
  x: 'linear-gradient(160deg,#2f3336,#0b0b0d 75%)',
  youtube: 'linear-gradient(160deg,#ff4b5c,#b30014 75%)',
  other: 'linear-gradient(160deg,#6b7280,#374151 75%)',
};
const placeholderStyle = computed(() => ({ background: PLATFORM_GRADIENTS[props.item?.platform] ?? PLATFORM_GRADIENTS.other }));

const fmt = (v: any) => {
  const n = Number(v ?? 0);
  if (!n) return '—';
  return n >= 10000 ? `${(n / 10000).toFixed(1)}万` : String(n);
};
const fmtDate = (v: string) => {
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const publishedLabel = computed(() => {
  const item = props.item;
  if (item?.published_at) {
    const d = new Date(item.published_at);
    if (!Number.isNaN(d.getTime())) return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
  }
  return item?.hours != null ? `${item.hours} 小时前` : '时间待补';
});
</script>
