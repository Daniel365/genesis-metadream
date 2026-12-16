<template>
  <div class="grid gap-3 lg:grid-cols-2">
    <!-- ① 四大主赛道环形饼图 -->
    <section class="grid content-start gap-2 rounded-xl border border-border bg-card p-3.5">
      <header class="flex flex-wrap items-start justify-between gap-2">
        <div class="grid gap-0.5">
          <p class="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">DONUT PIE · 赛道份额分布</p>
          <h3 class="text-[13.5px] font-semibold">🍩 四大一级主赛道 · 内容与博主占比饼图</h3>
        </div>
        <span class="text-[10.5px] text-muted-foreground">点击扇区或图例下钻</span>
      </header>

      <div class="flex flex-wrap items-center gap-3">
        <svg viewBox="0 0 160 160" class="h-[148px] w-[148px] shrink-0" role="img" aria-label="主赛道份额环形图">
          <g v-for="s in slices" :key="s.key">
            <path
              :d="s.d"
              :fill="s.color"
              :opacity="activeKey && activeKey !== s.key ? 0.28 : 1"
              class="cursor-pointer transition-opacity"
              :aria-label="`${s.label} ${s.pct}%`"
              @click="emit('drill', s.key, '')"
            />
            <title>{{ s.label }} · {{ s.pct }}%</title>
          </g>
          <circle cx="80" cy="80" r="42" fill="var(--card)" />
          <text x="80" y="76" text-anchor="middle" class="fill-foreground text-[13px] font-semibold">{{ centerMain }}</text>
          <text x="80" y="91" text-anchor="middle" class="fill-muted-foreground text-[8.5px]">{{ centerSub }}</text>
        </svg>

        <ul class="grid min-w-0 flex-1 gap-1.5">
          <li
            v-for="s in slices"
            :key="s.key"
            class="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 transition-colors hover:bg-selected"
            :class="activeKey === s.key && 'bg-selected'"
            @click="emit('drill', s.key, '')"
          >
            <span class="h-2.5 w-2.5 shrink-0 rounded-sm" :style="{ background: s.color }" />
            <span class="min-w-0 flex-1 truncate text-[12px]">{{ s.label }}</span>
            <span class="shrink-0 font-mono text-[11.5px] tabular-nums text-muted-foreground">{{ s.pct }}%</span>
          </li>
        </ul>
      </div>
    </section>

    <!-- ② 双周期升温折线 -->
    <section class="grid content-start gap-2 rounded-xl border border-border bg-card p-3.5">
      <header class="flex flex-wrap items-start justify-between gap-2">
        <div class="grid gap-0.5">
          <p class="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">MULTI-LINE TREND · 双周期热度蹿升曲线</p>
          <h3 class="text-[13.5px] font-semibold">📈 四大主赛道 · 同龄作品点赞中位数升温折线图</h3>
        </div>
        <span
          v-if="bestGroup"
          class="rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
          :class="bestGroup.change > 0 ? 'bg-primary/10 text-primary' : 'bg-secondary text-muted-foreground'"
        >{{ bestGroup.change > 0 ? `🔥 ${bestGroup.label} +${bestGroup.change}%` : '基线待建 · 样本不足' }}</span>
      </header>

      <svg :viewBox="`0 0 ${W} ${H}`" class="h-[168px] w-full" role="img" aria-label="主赛道双周期升温折线图">
        <line v-for="g in gridLines" :key="g" :x1="PAD" :y1="g" :x2="W - PAD" :y2="g" stroke="currentColor" stroke-width="0.5" class="text-border" />
        <g v-for="s in lines" :key="s.key">
          <polyline
            :points="s.pts"
            fill="none"
            :stroke="s.color"
            stroke-width="2.2"
            stroke-linecap="round"
            stroke-linejoin="round"
            :opacity="activeKey && activeKey !== s.key ? 0.25 : 1"
          />
          <circle v-for="(p, i) in s.dots" :key="i" :cx="p.x" :cy="p.y" r="2.6" :fill="s.color" :opacity="activeKey && activeKey !== s.key ? 0.25 : 1" />
        </g>
        <text v-for="(t, i) in xLabels" :key="t" :x="tickX(i)" :y="H - 4" text-anchor="middle" class="fill-muted-foreground text-[9px]">{{ t }}</text>
      </svg>

      <p v-if="sampleNote" class="text-[10.5px] leading-relaxed text-muted-foreground">{{ sampleNote }}</p>
    </section>

    <!-- ③ 二级细分横向柱状 -->
    <section class="grid content-start gap-2 rounded-xl border border-border bg-card p-3.5 lg:col-span-2">
      <header class="flex flex-wrap items-start justify-between gap-2">
        <div class="grid gap-0.5">
          <p class="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">SUB-TRACK BAR · 二级细分对比</p>
          <h3 class="text-[13.5px] font-semibold">📊 二级细分赛道横向柱状 · 按点赞中位数排序（点击下钻博主）</h3>
        </div>
        <span class="text-[10.5px] text-muted-foreground">共 {{ subRows.length }} 个细分</span>
      </header>

      <ol class="grid gap-1.5">
        <li
          v-for="(r, i) in subRows"
          :key="`${r.macro}-${r.name}`"
          class="grid cursor-pointer grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-2 rounded-md px-1.5 py-1 transition-colors hover:bg-selected"
          @click="emit('drill', r.macro, r.name)"
        >
          <span class="font-mono text-[10px] text-muted-foreground">{{ String(i + 1).padStart(2, '0') }}</span>
          <span class="grid min-w-0 gap-1">
            <span class="flex min-w-0 flex-wrap items-baseline gap-1.5">
              <strong class="truncate text-[12px] font-medium">{{ r.name }}</strong>
              <span class="truncate text-[10.5px] text-muted-foreground">[{{ r.macro }}] 代表博主：{{ r.sample_creators.join('、') || '—' }}</span>
            </span>
            <span class="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
              <span class="block h-full rounded-full transition-all" :style="{ width: `${Math.max(3, (r.median_likes / maxSubMedian) * 100)}%`, background: colorOf(r.macro) }" />
            </span>
          </span>
          <span class="grid shrink-0 justify-items-end gap-0.5">
            <strong class="font-mono text-[11.5px] tabular-nums">{{ fmt(r.median_likes) }} 赞</strong>
            <span class="text-[10px] text-muted-foreground">{{ r.work_count }} 条（{{ r.share_pct }}%）</span>
          </span>
        </li>
        <li v-if="!subRows.length" class="rounded-md border border-dashed border-border px-3 py-6 text-center text-[11.5px] text-muted-foreground">
          还没有可聚类的二级细分样本，先跑一次采集。
        </li>
      </ol>
    </section>
  </div>
</template>

<script setup lang="ts">
import type { SectorGroup } from '~/composables/useBenchmark';

const props = defineProps<{
  groups: SectorGroup[];
  activeKey?: string;
  bestGroup?: { key: string; label: string; change: number } | null;
}>();

const emit = defineEmits<{ drill: [group: string, sub: string] }>();

/** 配色：与 RisingTopicCard 同源（主色 + 三个语义色），不引图表库 */
const PALETTE = ['var(--primary)', '#e8590c', '#7048e8', '#0c8599', '#c2255c', '#2f9e44'];
const colorOf = (macro: string) => {
  const i = props.groups.findIndex((g) => g.key === macro);
  return PALETTE[(i < 0 ? 0 : i) % PALETTE.length];
};

const totalWorks = computed(() => props.groups.reduce((n, g) => n + g.work_count, 0) || 1);

/** 环形饼：用 arc path 直接算，避免引 d3 */
const slices = computed(() => {
  const list = props.groups.filter((g) => g.work_count > 0);
  if (!list.length) return [];
  let start = -Math.PI / 2;
  const cx = 80; const cy = 80; const rOut = 74; const rIn = 46;
  return list.map((g, i) => {
    const pct = (g.work_count / totalWorks.value) * 100;
    const sweep = (g.work_count / totalWorks.value) * Math.PI * 2;
    const end = start + sweep;
    const large = sweep > Math.PI ? 1 : 0;
    const p = (r: number, a: number) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    const [x1, y1] = p(rOut, start); const [x2, y2] = p(rOut, end);
    const [x3, y3] = p(rIn, end); const [x4, y4] = p(rIn, start);
    const d = `M ${x1} ${y1} A ${rOut} ${rOut} 0 ${large} 1 ${x2} ${y2} L ${x3} ${y3} A ${rIn} ${rIn} 0 ${large} 0 ${x4} ${y4} Z`;
    start = end;
    return { key: g.key, label: g.label, pct: Math.round(pct * 10) / 10, color: PALETTE[i % PALETTE.length], d };
  });
});

const activeGroup = computed(() => props.groups.find((g) => g.key === props.activeKey));
const centerMain = computed(() => (activeGroup.value ? `${activeGroup.value.share_pct}%` : `${props.groups.length} 赛道`));
const centerSub = computed(() => (activeGroup.value ? '内容占比' : `共 ${totalWorks.value} 条`));

/** 折线：三档时间点（14天前 / 7天前 / 今天），横轴按 group 数取宽 */
const W = 520;
const H = 168;
const PAD = 30;
const maxMedian = computed(() => {
  const vals = props.groups.flatMap((g) => g.series?.[0]?.points?.map((p) => p.median_likes) ?? []);
  return Math.max(10, ...vals);
});
const tickX = (i: number) => PAD + ((W - PAD * 2) / 2) * i;
const yOf = (v: number) => H - 22 - (v / maxMedian.value) * (H - 46);
const gridLines = [0.25, 0.5, 0.75, 1].map((f) => H - 22 - f * (H - 46));

const lines = computed(() => props.groups
  .filter((g) => g.series?.[0]?.points?.length)
  .map((g, i) => {
    const pts = g.series[0].points;
    const dots = pts.map((p, j) => ({ x: tickX(j), y: yOf(p.median_likes) }));
    return { key: g.key, color: PALETTE[i % PALETTE.length], dots, pts: dots.map((d) => `${d.x},${d.y}`).join(' ') };
  }));

const xLabels = computed(() => props.groups[0]?.series?.[0]?.points?.map((p) => p.label) ?? ['14天前', '7天前', '今天']);
const sampleNote = computed(() => {
  const s = props.groups[0]?.series?.[0];
  if (!s) return '';
  return `近 7 天 ${s.observed.recent} 条 / 前 7 天 ${s.observed.previous} 条；前窗样本不足时基线只用于占位，等下一轮采集补上。`;
});

/** 二级细分：所有主赛道的 sub_tracks 摊平，按点赞中位数排序 */
const subRows = computed(() => props.groups
  .flatMap((g) => g.sub_tracks.map((s) => ({ ...s, macro: g.key })))
  .filter((s) => s.work_count > 0)
  .sort((a, b) => b.median_likes - a.median_likes));
const maxSubMedian = computed(() => Math.max(1, ...subRows.value.map((s) => s.median_likes)));

const fmt = (n: number) => (n >= 10000 ? `${(n / 10000).toFixed(1)}万` : String(n ?? 0));
</script>
