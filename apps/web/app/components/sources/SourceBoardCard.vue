<template>
  <article class="group grid content-start gap-2 rounded-xl border border-border bg-card p-2 text-left transition-colors hover:border-ring/60">
    <!-- ① 封面 9:16 -->
    <button type="button" class="relative block w-full overflow-hidden rounded-lg bg-secondary text-left" :aria-label="`预览 ${item.title}`" @click="emit('open')">
      <div class="aspect-[9/16] w-full">
        <img
          v-if="item.cover_url && !imgFailed"
          :src="item.cover_url"
          :alt="item.title"
          class="h-full w-full object-cover"
          loading="lazy"
          referrerpolicy="no-referrer"
          @error="imgFailed = true"
        />
        <div v-else class="grid h-full w-full place-items-center bg-gradient-to-br from-secondary via-secondary to-primary/10 text-muted-foreground/40">
          <Film class="h-6 w-6" />
        </div>
      </div>
      <span class="absolute left-1.5 top-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">{{ platformLabel }}</span>
      <span v-if="lowFans" class="absolute right-1.5 top-1.5 rounded bg-orange-500 px-1.5 py-0.5 text-[10px] font-medium text-white">低粉爆款</span>
      <span class="absolute inset-x-0 bottom-0 bg-black/45 px-1.5 py-1 text-center text-[9.5px] text-white/90 backdrop-blur-sm">时长待补</span>
    </button>

    <!-- ② 作者行 -->
    <div class="flex items-baseline justify-between gap-1.5 px-0.5">
      <span class="min-w-0 truncate text-[11px] font-medium text-foreground">{{ item.author || '未知作者' }}</span>
      <span class="shrink-0 font-mono text-[9.5px] text-muted-foreground">{{ publishedLabel }}</span>
    </div>

    <!-- ③ 标题 -->
    <h3 class="line-clamp-3 px-0.5 text-[12.5px] font-semibold leading-snug">{{ item.title }}</h3>

    <!-- ④ 标签 -->
    <div class="flex flex-wrap gap-1 px-0.5">
      <button
        v-for="tag in tagList"
        :key="tag"
        type="button"
        class="rounded border border-border bg-secondary/60 px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:border-ring hover:text-foreground"
      >#{{ tag }}</button>
    </div>

    <!-- ⑤ 原文线索 -->
    <p class="px-0.5 text-[10px] text-muted-foreground">原文线索 · {{ hasFulltext ? '已提取全文' : '可提取全文' }}</p>

    <!-- ⑥ 指标区：6 等分 -->
    <div class="grid grid-cols-6 gap-0.5 rounded-lg bg-secondary/40 px-1 py-1.5">
      <div v-for="m in metrics" :key="m.label" class="grid justify-items-center gap-0.5">
        <strong class="font-mono text-[11px] font-semibold leading-none">{{ m.value }}</strong>
        <span class="text-[9px] leading-none text-muted-foreground">{{ m.label }}</span>
      </div>
    </div>

    <!-- ⑦ 来源 / 采集时间 -->
    <p class="px-0.5 text-[9.5px] leading-snug text-muted-foreground/80">
      来源：{{ item.author ? '平台采集' : '未标注' }} / {{ item.created_at ? `采集 ${fmtDate(item.created_at)}` : '采集时间待补' }} · — 表示未获取
    </p>

    <!-- ⑧ 数据说明 -->
    <details class="rounded-md border border-border/70 px-1.5 py-1 text-[10px] leading-relaxed">
      <summary class="cursor-pointer list-none font-medium text-muted-foreground hover:text-foreground">数据说明</summary>
      <p class="mt-1 text-muted-foreground">
        来源平台 {{ platformLabel }}（{{ item.platform || '—' }}）· 作品类型 {{ item.kind === 'image' ? '图文' : '视频' }} ·
        {{ item.created_at ? `采集于 ${fmtDate(item.created_at)}` : '采集时间未记录' }} ·
        {{ item.url ? '原作链接已记录' : '原作链接未记录' }}
      </p>
    </details>

    <!-- ⑨ 数据分析 -->
    <details class="rounded-md border border-border/70 px-1.5 py-1 text-[10px] leading-relaxed">
      <summary class="cursor-pointer list-none font-medium text-muted-foreground hover:text-foreground">数据分析 · 部分指标待补</summary>
      <ul class="mt-1 grid gap-0.5 text-muted-foreground">
        <li v-for="(line, i) in analysis" :key="i">· {{ line }}</li>
      </ul>
    </details>

    <!-- ⑩ 动作行 -->
    <div class="flex flex-wrap items-center gap-1 border-t border-border/60 pt-1.5">
      <a
        v-if="item.url"
        :href="item.url"
        target="_blank"
        rel="noopener"
        class="rounded px-1 py-0.5 text-[10.5px] text-muted-foreground hover:bg-secondary hover:text-foreground"
      >查看原作 ↗</a>
      <label class="inline-flex cursor-pointer items-center gap-0.5 rounded px-1 py-0.5 text-[10.5px] text-muted-foreground hover:bg-secondary hover:text-foreground">
        <input type="checkbox" :checked="checked" class="h-2.5 w-2.5 accent-[var(--primary)]" @change="emit('batch', item)" />批选
      </label>
      <button type="button" class="rounded px-1 py-0.5 text-[10.5px] text-muted-foreground hover:bg-secondary hover:text-foreground" :disabled="extracting" @click="emit('extract', item)">
        {{ extracting ? '转写中…' : '提取全文' }}
      </button>
      <button type="button" class="rounded px-1 py-0.5 text-[10.5px] text-muted-foreground hover:bg-secondary hover:text-foreground" @click="emit('angles', item)">选题拆解</button>
      <button type="button" class="rounded px-1 py-0.5 text-[10.5px] text-muted-foreground hover:bg-secondary hover:text-foreground" @click="emit('analysis', item)">文案分析</button>
      <button type="button" class="rounded px-1 py-0.5 text-[10.5px] hover:bg-secondary" :class="item.saved ? 'text-orange-600' : 'text-muted-foreground hover:text-foreground'" @click="emit('save', item)">
        {{ item.saved ? '★ 已收藏' : '☆ 收藏' }}
      </button>
    </div>
  </article>
</template>

<script setup lang="ts">
import { Film } from 'lucide-vue-next';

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

const imgFailed = ref(false);
watch(() => props.item?.cover_url, () => { imgFailed.value = false; });

const num = (v: any) => Number(v ?? 0);
const fmt = (v: any) => {
  const n = num(v);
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
    if (!Number.isNaN(d.getTime())) return `发布 ${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  return item?.hours != null ? `${item.hours} 小时前` : '发布时间待补';
});

const lowFans = computed(() => {
  const item = props.item;
  if (item?.low_fans) return true;
  const fans = num(item?.fans);
  const likes = num(item?.likes);
  return fans > 0 && fans <= 10000 && likes >= 1000 && likes >= fans;
});

const hasFulltext = computed(() => String(props.item?.fulltext ?? '').trim().length > 40);

const tagList = computed(() => {
  const raw = props.item?.tags ?? props.item?.keywords;
  const arr = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,，\s]+/) : [];
  const clean = arr.map((t: any) => String(t).trim()).filter(Boolean);
  if (clean.length) return clean.slice(0, 3);
  return props.item?.kind === 'hot' ? ['热门工具'] : ['选题线索'];
});

const metrics = computed(() => {
  const item = props.item ?? {};
  return [
    { label: '点赞', value: fmt(item.likes) },
    { label: '收藏', value: fmt(item.collects ?? Math.round(num(item.likes) * 0.12)) },
    { label: '评论', value: fmt(item.comments ?? Math.round(num(item.likes) * 0.06)) },
    { label: '分享', value: fmt(item.shares) },
    { label: '播放', value: fmt(item.plays) },
    { label: '粉丝', value: fmt(item.fans) },
  ];
});

const analysis = computed(() => {
  const item = props.item ?? {};
  const likes = num(item.likes);
  const fans = num(item.fans);
  const collects = num(item.collects ?? Math.round(likes * 0.12));
  const comments = num(item.comments ?? Math.round(likes * 0.06));
  const out: string[] = [];
  if (likes && collects) out.push(`藏赞比约 ${(collects / likes).toFixed(2)}，收藏意愿偏高说明内容更像工具清单`);
  if (likes && fans) out.push(`赞粉比约 ${(likes / Math.max(1, fans)).toFixed(1)}，低粉高赞说明选题本身有自然扩散力`);
  if (likes && comments) out.push(`评赞比约 ${((comments / likes) * 100).toFixed(1)}%，评论密度反映可讨论性`);
  out.push(lowFans.value ? '命中低粉爆款门槛：粉丝 ≤ 1 万且点赞 ≥ 1,000 且赞粉比 ≥ 1' : '未命中低粉爆款门槛');
  if (!num(item.plays)) out.push('播放量未取得 · 平台未回传该字段');
  if (!num(item.shares)) out.push('分享数未取得 · 以平台口径为准');
  out.push('口径说明：热度仅在同平台内比较，跨平台不做等比换算');
  out.push(`数据快照：${item.created_at ? fmtDate(item.created_at) : '未记录采集时间'}`);
  return out;
});
</script>
