<template>
  <Teleport to="body">
    <div v-if="open && current" class="fixed inset-0 z-[100] flex flex-col bg-[#0b0b0d] text-white" role="dialog" aria-modal="true" data-video-preview @click.self="close">
      <header class="flex h-12 shrink-0 items-center justify-between border-b border-white/10 px-4">
        <div class="flex items-center gap-3 text-[13px]">
          <strong class="font-semibold">视频预览</strong>
          <span class="font-mono text-white/60">{{ index + 1 }} / {{ items.length }}</span>
        </div>
        <div class="flex items-center gap-1.5">
          <button type="button" class="rounded-md p-1.5 text-white/70 hover:bg-white/10 hover:text-white disabled:opacity-30" :disabled="index <= 0" aria-label="上一条" @click="move(-1)"><ChevronUp class="h-5 w-5" /></button>
          <button type="button" class="rounded-md p-1.5 text-white/70 hover:bg-white/10 hover:text-white disabled:opacity-30" :disabled="index >= items.length - 1" aria-label="下一条" @click="move(1)"><ChevronDown class="h-5 w-5" /></button>
          <button type="button" class="ml-2 rounded-md p-1.5 text-white/70 hover:bg-white/10 hover:text-white" aria-label="关闭预览" @click="close"><X class="h-5 w-5" /></button>
        </div>
      </header>

      <div class="grid min-h-0 flex-1 gap-0 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div class="relative flex min-h-0 items-center justify-center overflow-hidden bg-black p-2 sm:p-4">
          <div class="relative h-full max-h-full overflow-hidden rounded-lg bg-neutral-900 shadow-2xl" style="aspect-ratio:9/16;max-width:min(100%,calc((100vh-64px)*9/16))">
            <video
              v-if="videoSrc"
              :key="`${current.id}-${videoKey}`"
              ref="videoEl"
              class="h-full w-full bg-black object-contain"
              controls
              autoplay
              playsinline
              loop
              :src="videoSrc"
              :poster="detail?.cover_url || current.cover_url || ''"
              @error="onVideoError"
              @loadeddata="videoFailed = false"
            />
            <div v-if="videoFailed || !videoSrc" class="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/85 p-5 text-center">
              <img v-if="detail?.cover_url || current.cover_url" :src="detail?.cover_url || current.cover_url" alt="封面" class="absolute inset-0 h-full w-full object-cover opacity-60" />
              <div class="relative z-10 grid gap-2">
                <p class="text-[13px] font-medium">视频暂时无法播放</p>
                <p class="text-[11px] text-white/60">在线播放源连接失败，可重试或打开原视频查看。</p>
                <div class="flex items-center justify-center gap-2">
                  <button v-if="isStreamSource" type="button" class="inline-flex items-center justify-center gap-1 rounded-lg bg-white/15 px-3 py-1.5 text-[12px] hover:bg-white/25" @click="retryStream"><RotateCw class="h-3.5 w-3.5" />重试播放</button>
                  <a :href="detail?.url || current.url || `https://www.douyin.com/video/${current.aweme_id || ''}`" target="_blank" rel="noopener" class="inline-flex items-center justify-center gap-1 rounded-lg bg-white/15 px-3 py-1.5 text-[12px] hover:bg-white/25"><ExternalLink class="h-3.5 w-3.5" />打开原视频</a>
                </div>
              </div>
            </div>
          </div>
        </div>

        <aside class="min-h-0 overflow-y-auto border-t border-white/10 bg-[#111114] p-4 lg:border-l lg:border-t-0" data-preview-info>
          <div v-if="loading" class="grid gap-3"><Skeleton variant="text" class="!bg-white/10 w-1/2" /><Skeleton variant="text" class="!bg-white/10 w-2/3" /><Skeleton class="!bg-white/10 h-24" /></div>
          <template v-else-if="detail">
            <div class="flex items-start gap-3">
              <img v-if="detail.author?.avatar_url" :src="detail.author.avatar_url" alt="头像" class="h-10 w-10 shrink-0 rounded-full border border-white/10 object-cover" referrerpolicy="no-referrer" />
              <div v-else class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-[13px]">@</div>
              <div class="min-w-0 grid gap-0.5">
                <strong class="truncate text-[13.5px]">{{ detail.author?.nickname || detail.author_nickname || '未知作者' }}</strong>
                <span class="text-[11px] text-white/50">粉丝 {{ fmt(detail.author?.follower_count ?? detail.author_followers) }}</span>
              </div>
            </div>
            <h2 class="mt-3 text-[14px] font-semibold leading-snug">{{ detail.title || detail.desc }}</h2>
            <div class="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-white/60">
              <span>播放 {{ fmt(detail.stats?.plays) }}</span><span>点赞 {{ fmt(detail.stats?.likes) }}</span><span>评论 {{ fmt(detail.stats?.comments) }}</span><span>分享 {{ fmt(detail.stats?.shares) }}</span><span>收藏 {{ fmt(detail.stats?.collects) }}</span>
              <span v-if="detail.duration">时长 {{ Math.round(detail.duration) }}s</span>
            </div>
            <div v-if="detail.hashtags?.length" class="mt-2 flex flex-wrap gap-1.5">
              <span v-for="tag in detail.hashtags" :key="tag" class="rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-white/70">{{ tag }}</span>
            </div>
            <div class="mt-4 flex gap-2">
              <button type="button" class="rounded-lg border border-white/15 px-3 py-1.5 text-[12px] hover:bg-white/10" @click="gen('summary')">{{ detail.summary ? '刷新摘要' : '生成摘要' }}</button>
              <button type="button" class="rounded-lg border border-white/15 px-3 py-1.5 text-[12px] hover:bg-white/10" @click="gen('breakdown')">{{ detail.breakdown ? '刷新拆解' : '结构拆解' }}</button>
            </div>
            <section v-if="detail.summary" class="mt-3 rounded-lg bg-white/5 p-3"><h3 class="mb-1 text-[11px] font-semibold uppercase tracking-wider text-white/50">摘要</h3><p class="whitespace-pre-wrap text-[12px] leading-relaxed text-white/80">{{ detail.summary }}</p></section>
            <section v-if="detail.breakdown" class="mt-2 rounded-lg bg-white/5 p-3"><h3 class="mb-1 text-[11px] font-semibold uppercase tracking-wider text-white/50">拆解</h3><p class="whitespace-pre-wrap text-[12px] leading-relaxed text-white/80">{{ detail.breakdown }}</p></section>
            <section class="mt-4">
              <div class="flex items-center justify-between"><h3 class="text-[12px] font-semibold">热评 <span class="font-normal text-white/40">({{ detail.comments?.length || 0 }})</span></h3><span class="text-[10px] text-white/40">{{ commentSourceLabel }}</span></div>
              <p v-if="commentNote" class="mt-1 text-[11px] text-white/45">{{ commentNote }}</p>
              <ul v-if="detail.comments?.length" class="mt-2 grid gap-2.5" data-preview-comments>
                <li v-for="c in detail.comments" :key="c.id" class="flex gap-2 text-[12px]">
                  <img v-if="c.avatar_url" :src="c.avatar_url" alt="" class="h-6 w-6 shrink-0 rounded-full object-cover" referrerpolicy="no-referrer" />
                  <div class="min-w-0"><b class="font-medium text-white/85">{{ c.author }}</b><p class="whitespace-pre-wrap text-white/70">{{ c.content }}</p><span class="text-[10px] text-white/40">♥ {{ fmt(c.likes) }}</span></div>
                </li>
              </ul>
            </section>
            <a :href="detail.url || `https://www.douyin.com/video/${detail.aweme_id || ''}`" target="_blank" rel="noopener" class="mt-5 inline-flex items-center gap-1 text-[12px] text-white/60 hover:text-white"><ExternalLink class="h-3.5 w-3.5" />在原站打开</a>
          </template>
          <p v-else class="text-[12px] text-white/50">没有可预览的视频。</p>
        </aside>
      </div>
      <div class="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/50 px-3 py-1 text-[10.5px] text-white/60">↑ / ↓ 切换 · Esc 关闭</div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ChevronDown, ChevronUp, ExternalLink, RotateCw, X } from 'lucide-vue-next';

const props = defineProps<{ open: boolean; items: any[]; index: number; workspaceId?: string }>();
const emit = defineEmits<{ 'update:open': [boolean]; 'update:index': [number] }>();
const api = useApi();
const detail = ref<any>(null);
const loading = ref(false);
const detailError = ref('');
const videoFailed = ref(false);
const videoKey = ref(0);
let loadSeq = 0;
const videoEl = ref<HTMLVideoElement | null>(null);
const current = computed(() => props.items[props.index] ?? null);
/**
 * 播放源优先级：
 * 1. stream_url —— 本地代理 → 上游实时重签 CDN 直链，不会过期（根治方案）
 * 2. video_url  —— 采集时固化的签名直链，可能已过期（兜底）
 * 上游 stream 端点按 upstream id 工作；雷达卡片无本地行时 preview 会解析出 stream_url。
 */
const videoSrc = computed(() => detail.value?.stream_url || current.value?.stream_url || detail.value?.video_url || current.value?.video_url || '');
const isStreamSource = computed(() => /\/video-intel\/stream\//.test(videoSrc.value));
const canResolveSource = (item: any) => /\/video-intel\/cover\/\d+/.test(String(item?.cover_url ?? ''));
const normaliseItem = (item: any) => ({
  ...item,
  stats: item?.stats ?? { likes: item?.likes, comments: item?.comments, plays: item?.plays, shares: item?.shares, collects: item?.collects },
  author: typeof item?.author === 'object' && item?.author !== null
    ? item.author
    : { nickname: item?.author ?? item?.author_nickname ?? '未知作者', follower_count: item?.fans ?? item?.author_followers ?? 0, avatar_url: item?.author_avatar_url ?? '' },
  comments: [],
  comments_source: 'unavailable',
});
const fmt = (n: number) => n >= 10000 ? `${(n / 10000).toFixed(1)}万` : String(n ?? 0);
const commentSourceLabel = computed(() => ({ upstream: '来自上游', apify: '来自热评抓取', upstream_empty: '上游暂无评论', unavailable: '评论暂不可用' }[detail.value?.comments_source] ?? '评论'));
const commentNote = computed(() => detail.value?.comments_source === 'unavailable' || detail.value?.comments_source === 'upstream_empty' ? (detail.value?.comments_note ?? '评论区暂不可用') : '');

const close = () => emit('update:open', false);
let autoRetried = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
const onVideoError = () => {
  videoEl.value?.pause();
  // 流代理首次遇到过期签名时，上游会返回「后台刷新中，请数秒后重试」(502)。
  // 自动延迟重试一次，用户无感；再失败才落到降级 UI。
  if (isStreamSource.value && !autoRetried) {
    autoRetried = true;
    retryTimer && clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      videoFailed.value = false;
      videoKey.value++;
    }, 2500);
    return;
  }
  videoFailed.value = true;
};
/** 手动重试播放：重建 <video>，重置自动重试额度 */
const retryStream = () => {
  autoRetried = false;
  videoFailed.value = false;
  videoKey.value++;
};
const move = (delta: number) => {
  const next = props.index + delta;
  if (next >= 0 && next < props.items.length) emit('update:index', next);
};

const loadDetail = async () => {
  const seq = ++loadSeq;
  const item = current.value;
  detail.value = null;
  detailError.value = '';
  videoFailed.value = false;
  autoRetried = false;
  retryTimer && clearTimeout(retryTimer);
  retryTimer = null;
  videoKey.value++;
  videoEl.value?.pause();
  if (!item) return;
  // 先展示 feed 已有信息，避免详情请求期间空白；再拉全量字段与评论
  detail.value = normaliseItem(item);
  if (!item.id || !props.workspaceId) return;
  loading.value = true;
  try {
    const base = `/workspaces/${props.workspaceId}/video-intel/videos/${item.id}/preview`;
    detail.value = canResolveSource(item)
      ? await api.post(base, { source: item })
      : await api.get(base);
    if (seq !== loadSeq) return; // 用户已切到下一条，丢弃过期响应
    detail.value = normaliseItem(detail.value);
    videoFailed.value = false;
  } catch (e: any) {
    if (seq !== loadSeq) return;
    detailError.value = e?.message ?? '详情加载失败';
    if (canResolveSource(item)) {
      detail.value = { ...detail.value, comments_source: 'unavailable', comments_note: '该选题未关联原视频情报，可点「打开原视频」查看' };
    }
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
};

const gen = async (kind: 'summary' | 'breakdown') => {
  if (!detail.value?.id || !props.workspaceId || loading.value) return;
  loading.value = true;
  try {
    const res = await api.post(`/workspaces/${props.workspaceId}/video-intel/videos/${detail.value.id}/${kind}`, {});
    detail.value[kind] = res[kind];
  } catch (e: any) { detailError.value = e?.message ?? '生成失败'; }
  finally { loading.value = false; }
};

const onKey = (e: KeyboardEvent) => {
  if (!props.open) return;
  if (e.key === 'Escape') { e.preventDefault(); close(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
};

let savedOverflow = '';
watch(() => props.open, (v) => {
  if (v) {
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  } else {
    document.body.style.overflow = savedOverflow;
  }
});
watch([() => props.open, () => props.index, () => props.workspaceId], ([v]) => { if (v) void loadDetail(); }, { immediate: true });
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  document.body.style.overflow = savedOverflow;
  retryTimer && clearTimeout(retryTimer);
  videoEl.value?.pause();
});
</script>
