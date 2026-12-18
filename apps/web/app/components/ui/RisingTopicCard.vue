<template>
  <section class="relative overflow-hidden rounded-2xl border border-primary/20 bg-card shadow-sm dark:border-primary/25">
    <!-- 顶部细渐变条 -->
    <div class="h-[3px] w-full bg-gradient-to-r from-primary via-primary/70 to-primary/40" />

    <div class="grid gap-4 px-4 py-4 sm:px-5">
      <!-- ① 徽标行 -->
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex min-w-0 flex-wrap items-center gap-2">
          <span class="inline-flex items-center gap-1.5 rounded-md bg-primary px-2 py-1 text-[11px] font-bold tracking-wide text-primary-foreground">
            <Flame class="h-3 w-3" />RISING HOT · 近 7 天飙升选题风向标
          </span>
          <span class="rounded-full border border-primary/30 bg-primary/8 px-2.5 py-0.5 text-[11px] font-medium text-primary dark:border-primary/30 dark:bg-primary/12">
            实时热度破峰 · 优先抢拍窗口
          </span>
        </div>
        <div class="flex items-center gap-1.5">
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11.5px] font-medium text-foreground transition-colors hover:bg-secondary"
            @click="emit('action', { type: 'track', topic: active })"
          >
            <BarChart3 class="h-3.5 w-3.5" />查看对标赛道地图<ChevronRight class="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            class="grid h-7 w-7 place-items-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            aria-label="刷新飙升信号"
            @click="emit('refresh')"
          >
            <RefreshCw class="h-3.5 w-3.5" :class="loading && 'animate-spin'" />
          </button>
        </div>
      </div>

      <!-- ② 大标题（整行可点击收起/展开） -->
      <button
        type="button"
        :aria-expanded="!collapsed"
        class="flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 rounded-lg text-left transition-colors hover:bg-secondary/40"
        @click="collapsed = !collapsed"
      >
        <h2 class="flex items-center gap-1.5 text-[18px] font-bold leading-tight tracking-tight sm:text-[20px]">
          <ChevronDown class="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200" :class="collapsed && '-rotate-90'" />
          <span><span class="mr-1">🔥</span>近期趋势飙升 · 今日优先拍方案</span>
        </h2>
        <p class="text-[11.5px] leading-relaxed text-muted-foreground">
          以抖音主战场飙升热点为优先，明确区分抖音原生热点与海外趋势参考 · 更新于 {{ updatedLabel }}
        </p>
      </button>

      <!-- ③ 左右两栏 -->
      <div v-show="!collapsed" class="grid gap-3 lg:grid-cols-[minmax(220px,270px)_minmax(0,1fr)]">
        <!-- 左栏：飙升榜纵向排名卡 -->
        <div class="grid content-start gap-2">
          <div class="flex items-center justify-between gap-2">
            <span class="inline-flex items-center gap-1 text-[12.5px] font-semibold">🔥 近 7 天热度飙升榜</span>
            <span class="text-[10px] text-muted-foreground">TOP 4 · 含升温曲线</span>
          </div>

          <button
            v-for="(t, i) in list"
            :key="t.id ?? i"
            type="button"
            :class="cn(
              'grid grid-cols-[26px_minmax(0,1fr)_auto] items-start gap-2 rounded-xl border px-2.5 py-2 text-left transition-all',
              t.id && t.id === activeId
                ? 'border-primary/50 bg-primary/[0.04] shadow-sm ring-1 ring-primary/25'
                : 'border-border bg-card hover:border-primary/25',
            )"
            @click="pick(t, i)"
          >
            <span
              :class="cn(
                'mt-0.5 grid h-[22px] w-[22px] place-items-center rounded-md font-mono text-[11px] font-bold',
                t.id && t.id === activeId ? 'bg-primary text-primary-foreground' : 'border border-border bg-card text-muted-foreground',
              )"
            >{{ String(t.rank ?? i + 1).padStart(2, '0') }}</span>

            <span class="grid min-w-0 gap-1">
              <strong class="line-clamp-2 text-[13px] font-semibold leading-snug">{{ t.title }}</strong>
              <span class="text-[10px] text-muted-foreground">{{ subLabel(t) }}</span>
              <svg viewBox="0 0 120 26" class="h-6 w-full max-w-[130px]" preserveAspectRatio="none" aria-hidden="true">
                <polyline
                  :points="sparkPoints(t)"
                  fill="none"
                  :stroke="t.id && t.id === activeId ? 'var(--primary)' : 'currentColor'"
                  :class="t.id && t.id === activeId ? '' : 'text-muted-foreground/50'"
                  stroke-width="1.6"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </span>

            <span class="grid justify-items-end gap-1">
              <span class="inline-flex items-center gap-0.5 text-[12px] font-bold text-primary">
                <Flame class="h-3 w-3" />{{ t.heat ? `${t.heat}°` : '—' }}
              </span>
              <span class="rounded border border-border bg-card px-1 py-0.5 font-mono text-[10px] text-muted-foreground">{{ rangeLabel(t) }}</span>
            </span>
          </button>

          <p v-if="!topics.length" class="rounded-lg border border-dashed border-border px-2.5 py-3 text-[10.5px] leading-relaxed text-muted-foreground">
            骨架预览 · 数据待采集。点右上方「刷新」或下方「按规则采集」拉取热点后，这里会按真实热度排序。
          </p>
        </div>

        <!-- 右栏：选题详情 -->
        <div class="grid content-start gap-3">
          <!-- 徽标行 + 热度小卡 -->
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="flex min-w-0 flex-wrap items-center gap-1.5">
              <span class="rounded-md bg-primary/12 px-2 py-1 text-[10.5px] font-semibold text-primary">
                抖音原生热点（{{ platformMain }} {{ active.currentCount || '—' }} 条）
              </span>
              <span class="rounded-md bg-primary/18 px-2 py-1 text-[10.5px] font-semibold text-primary">
                🔥 环比 {{ active.growth ? `+${active.growth}%` : '—' }}（{{ active.previousCount || '—' }} → {{ active.currentCount || '—' }} 条）
              </span>
              <span class="rounded-md border border-border bg-card px-2 py-1 text-[10.5px] text-muted-foreground">{{ active.category || '赛道待标注' }}</span>
              <span class="rounded-md border border-border bg-card px-2 py-1 text-[10.5px] text-muted-foreground">
                {{ active.authors ? `${active.authors} 位作者` : '作者数待补' }} · {{ platformsLabel }}
              </span>
            </div>

            <div class="grid shrink-0 justify-items-center gap-0.5 rounded-xl border border-primary/20 bg-primary/[0.06] px-3 py-1.5 dark:border-primary/25 dark:bg-primary/10">
              <span class="text-[10px] text-muted-foreground">🔥 飙升热度值</span>
              <span class="font-mono text-[19px] font-bold leading-none text-primary">{{ active.heat ? `${active.heat}` : '—' }}<small class="text-[11px]">°C</small></span>
              <span class="text-[9.5px] text-muted-foreground">近 7 天升温指数</span>
            </div>
          </div>

          <!-- 大标题 + 说明 -->
          <div class="grid gap-1">
            <h3 class="text-[15px] font-bold leading-snug sm:text-[16px]">
              围绕「{{ active.title }}」切入：{{ hookHeadline }}
            </h3>
            <p class="text-[11.5px] leading-relaxed text-muted-foreground">{{ active.description || '—' }}</p>
          </div>

          <!-- 折线图 -->
          <div class="rounded-xl border border-border/70 bg-secondary/20 p-3">
            <div class="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <div class="flex min-w-0 flex-wrap items-center gap-1.5">
                <span class="rounded bg-primary/12 px-1.5 py-0.5 text-[10.5px] font-semibold text-primary">近 7 天热度飙升折线图</span>
                <span class="text-[10.5px] text-muted-foreground">
                  前 7 天潜伏期（{{ active.previousCount || '—' }} 条）→ 近 7 天爆发期（{{ active.currentCount || '—' }} 条 高热度作品）
                </span>
              </div>
              <div class="flex items-center gap-2.5 text-[10px] text-muted-foreground">
                <span class="inline-flex items-center gap-1"><span class="h-[2px] w-3.5 rounded bg-primary" />升温指数曲线</span>
                <span class="inline-flex items-center gap-1"><span class="h-1.5 w-1.5 rounded-full border border-muted-foreground/70" />7 天起量拐点</span>
              </div>
            </div>

            <svg viewBox="0 0 680 214" class="h-auto w-full" role="img" aria-label="近 7 天热度飙升折线图">
              <defs>
                <linearGradient id="rising-area-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" style="stop-color: var(--primary)" stop-opacity="0.24" />
                  <stop offset="100%" style="stop-color: var(--primary)" stop-opacity="0.02" />
                </linearGradient>
              </defs>

              <!-- Y 轴刻度 -->
              <g class="fill-muted-foreground" font-size="9">
                <line v-for="g in gridLines" :key="g.y" x1="40" :y1="g.y" x2="664" :y2="g.y" stroke="currentColor" stroke-width="0.5" class="text-border/70" />
                <text v-for="g in gridLines" :key="`t${g.y}`" x="34" :y="g.y + 3" text-anchor="end">{{ g.label }}</text>
              </g>

              <!-- 面积 + 折线 -->
              <path :d="areaPath" fill="url(#rising-area-fill)" />
              <polyline
                :points="linePoints"
                fill="none"
                stroke="var(--primary)"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
                :stroke-dasharray="isPlaceholder ? '5 4' : undefined"
              />

              <!-- 7 天起量拐点虚线 -->
              <g v-if="pivotX !== null">
                <line :x1="pivotX" y1="18" :x2="pivotX" :y2="172" stroke="#94a3b8" stroke-width="1" stroke-dasharray="4 4" />
                <text :x="pivotX + 4" y="16" class="fill-slate-500" font-size="9">📍 7 天起量拐点</text>
              </g>

              <!-- 数据点 + 数值标注 -->
              <g v-for="(p, i) in chartPoints" :key="`p${i}`">
                <circle :cx="p.x" :cy="p.y" r="3.4" fill="var(--card)" stroke="var(--primary)" stroke-width="1.8" />
                <text :x="p.x" :y="p.y - 9" text-anchor="middle" class="fill-foreground" font-size="9.5" font-weight="600">{{ p.valueText }}</text>
                <text :x="p.x" :y="196" text-anchor="middle" :class="i === chartPoints.length - 1 ? 'fill-primary' : 'fill-muted-foreground'" :font-weight="i === chartPoints.length - 1 ? 700 : 400" font-size="9">{{ p.label }}</text>
              </g>
            </svg>
          </div>

          <!-- 黄金前 3 秒 -->
          <div class="rounded-xl border border-border/70 bg-card p-3">
            <div class="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <span class="inline-flex items-center gap-1.5 text-[12.5px] font-semibold">
                <Volume2 class="h-3.5 w-3.5 text-primary" />黄金前 3 秒 开头直接这样说（口播开场钩子）
              </span>
              <Button size="sm" variant="outline" :disabled="!topics.length" @click="copyHook">{{ copied ? '✓ 已复制' : '复制开场白' }}</Button>
            </div>
            <p class="rounded-lg bg-secondary/40 px-2.5 py-2 text-[12px] leading-relaxed text-foreground/90">{{ active.hook || '—' }}</p>
          </div>

          <!-- 三步结构 -->
          <div class="grid gap-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="inline-flex items-center gap-1.5 text-[12.5px] font-semibold">
                <Clapperboard class="h-3.5 w-3.5 text-primary" />3 步内容结构与分镜建议
              </span>
              <span class="text-[10.5px] text-muted-foreground">按「钩子开场 → 核心拆解 → 行动收尾」顺序表达，完播与收藏转化最高</span>
            </div>
            <div class="grid gap-2 sm:grid-cols-3">
              <div v-for="(s, i) in steps" :key="i" class="grid content-start gap-1 rounded-xl border border-border/70 bg-secondary/20 p-2.5">
                <div class="flex flex-wrap items-baseline gap-1.5">
                  <span class="rounded bg-card px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary">STEP {{ String(i + 1).padStart(2, '0') }}</span>
                  <strong class="text-[11.5px] font-semibold">{{ s.step }}</strong>
                </div>
                <span class="font-mono text-[10px] text-muted-foreground">{{ s.time }}</span>
                <p class="text-[11px] leading-relaxed text-muted-foreground">{{ s.script }}</p>
              </div>
            </div>
          </div>

          <!-- 出口动作 -->
          <div class="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
            <div class="flex flex-wrap gap-2">
              <Button variant="primary" size="sm" :disabled="!topics.length" @click="emit('action', { type: 'angles', topic: active })">
                <Scissors class="h-3.5 w-3.5" />拆解参考选题角度<ChevronRight class="h-3.5 w-3.5" />
              </Button>
              <Button size="sm" :disabled="!topics.length" @click="emit('action', { type: 'rewrite', topic: active })">
                <FileText class="h-3.5 w-3.5" />提取参考原作并改写
              </Button>
            </div>
            <p class="text-[10px] text-muted-foreground/80">当前聚焦飙升选题：{{ topics.length ? active.title : '—' }}</p>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { BarChart3, ChevronDown, ChevronRight, Clapperboard, FileText, Flame, RefreshCw, Scissors, Volume2 } from 'lucide-vue-next';
import { cn } from '~/lib/utils';

type CurvePoint = { label: string; score: number; count: number };
type Topic = {
  id: string; rank: number; title: string; heat: number; currentCount: number; previousCount: number; growth: number;
  platforms: string[]; authors: number; updatedAt: string; description: string; curve: CurvePoint[];
  hook: string; storyboard: { step: string; time: string; script: string }[];
  samples: { author: string; likes: number; title: string; url: string }[]; shareUrl: string; basis: string;
  category?: string;
};

const props = defineProps<{ data: any; loading?: boolean }>();
const emit = defineEmits<{ refresh: []; action: [payload: { type: string; topic: Topic }] }>();

/** 标题行整行可点收起/展开（对齐 lead 的折叠诉求：不用点小按钮） */
const collapsed = ref(false);

/** 无数据时的骨架预览：结构与真实数据完全一致，数值全部显示「—」 */
const SKELETON_CURVE: CurvePoint[] = [
  { label: '前7天·1', score: 0, count: 0 },
  { label: '前7天·2', score: 0, count: 0 },
  { label: '前7天·3', score: 0, count: 0 },
  { label: '近7天·1', score: 0, count: 0 },
  { label: '近7天·2', score: 0, count: 0 },
  { label: '今日峰值', score: 0, count: 0 },
];
const SKELETON_TOPIC: Topic = {
  id: '__skeleton__', rank: 1, title: '—', heat: 0, currentCount: 0, previousCount: 0, growth: 0,
  platforms: [], authors: 0, updatedAt: '', description: '',
  curve: SKELETON_CURVE, hook: '', storyboard: [], samples: [], shareUrl: '', basis: '', category: '',
};
const SKELETON_ROWS: Topic[] = [1, 2, 3, 4].map((rank) => ({ ...SKELETON_TOPIC, id: `__skeleton_${rank}__`, rank, curve: SKELETON_CURVE }));

const topics = computed<Topic[]>(() => props.data?.topics ?? []);
const isPlaceholder = computed(() => topics.value.length === 0);
const list = computed<Topic[]>(() => (isPlaceholder.value ? SKELETON_ROWS : topics.value.slice(0, 4)));

const activeId = ref('');
watch(topics, (rows) => {
  if (rows.length && !rows.some((t) => t.id === activeId.value)) activeId.value = rows[0].id;
}, { immediate: true });
const active = computed<Topic>(() => topics.value.find((t) => t.id === activeId.value) ?? topics.value[0] ?? SKELETON_TOPIC);

const pick = (t: Topic, index: number) => {
  if (isPlaceholder.value) return;
  activeId.value = t.id ?? topics.value[index]?.id ?? '';
};

/** 更新时间：优先取榜单快照时间（data.date），退化到当前选题的 updatedAt */
const updatedLabel = computed(() => {
  const snap = String(props.data?.date ?? '').trim();
  if (snap) {
    const d = new Date(snap);
    if (!Number.isNaN(d.getTime())) {
      return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
    return snap;
  }
  return active.value.updatedAt || '—';
});

const platformsLabel = computed(() => active.value.platforms?.length ? active.value.platforms.join(' / ') : '抖音 / 小红书');
const platformMain = computed(() => active.value.platforms?.[0] ?? '抖音');
const subLabel = (t: Topic) => `抖音原生热点 · ${t.platforms?.length ? t.platforms.join('/') : '抖音/小红书'}`;
const rangeLabel = (t: Topic) => (t.previousCount || t.currentCount ? `${t.previousCount}-${t.currentCount}条` : '—');

/**
 * 大标题后缀：参考站是「围绕『X』切入：<热度最高的那条原作标题>」。
 * 有 samples 时取点赞最高且与原选题不同的一条；否则退化为钩子首句。
 */
const hookHeadline = computed(() => {
  const t = active.value;
  if (!t.title || t.title === '—') return '—';
  const samples = (t.samples ?? []).filter((s) => s?.title && s.title.trim() && s.title.trim() !== t.title.trim());
  if (samples.length) {
    const top = [...samples].sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0))[0];
    return top.title;
  }
  const first = (t.hook ?? '').split(/[。！!？?]/).map((s) => s.trim()).filter(Boolean)[0] ?? '';
  return first || t.category || '真实需求实测与避坑对比';
});

/** 折线图坐标：viewBox 680x214，绘图区 y 20–172，x 46–650 */
const CHART = { x0: 46, x1: 650, yTop: 20, yBottom: 172 };
const chartPoints = computed(() => {
  const curve = active.value.curve?.length ? active.value.curve : SKELETON_CURVE;
  const max = Math.max(100, ...curve.map((p) => p.score || 0));
  return curve.map((p, i) => {
    const ratio = (p.score || 0) / max;
    return {
      x: CHART.x0 + (i * (CHART.x1 - CHART.x0)) / Math.max(1, curve.length - 1),
      y: CHART.yBottom - ratio * (CHART.yBottom - CHART.yTop),
      label: p.label,
      valueText: p.score ? `${p.score}分(${p.count}条)` : '—',
    };
  });
});
const linePoints = computed(() => chartPoints.value.map((p) => `${p.x},${p.y}`).join(' '));
const areaPath = computed(() => {
  const pts = chartPoints.value;
  if (!pts.length) return '';
  return `M ${pts[0].x},${CHART.yBottom} L ${pts.map((p) => `${p.x},${p.y}`).join(' L ')} L ${pts[pts.length - 1].x},${CHART.yBottom} Z`;
});
const pivotX = computed(() => {
  const curve = active.value.curve ?? [];
  if (isPlaceholder.value || curve.length < 4) return chartPoints.value[3]?.x ?? null;
  return chartPoints.value[3]?.x ?? null;
});
const gridLines = computed(() => [
  { y: CHART.yTop, label: '100' },
  { y: (CHART.yTop + CHART.yBottom) / 2, label: '62' },
  { y: CHART.yBottom, label: '23' },
]);

/** 左栏小 sparkline */
const sparkPoints = (t: Topic) => {
  const curve = t.curve?.length ? t.curve : SKELETON_CURVE;
  const max = Math.max(1, ...curve.map((p) => p.score || 0));
  return curve
    .map((p, i) => `${4 + (i * 112) / Math.max(1, curve.length - 1)},${24 - ((p.score || 0) / max) * 20}`)
    .join(' ');
};

const steps = computed(() => {
  const sb = active.value.storyboard ?? [];
  if (sb.length) return sb;
  return [
    { step: '开屏立钩子', time: '0—3 秒', script: '—' },
    { step: '核心展开', time: '中段', script: '—' },
    { step: '观点对比与行动点', time: '结尾', script: '—' },
  ];
});

const copied = ref(false);
const copyHook = async () => {
  const hook = active.value.hook;
  if (!hook) return;
  try {
    await navigator.clipboard.writeText(hook);
    copied.value = true;
    setTimeout(() => (copied.value = false), 2000);
  } catch {
    /* clipboard 在非安全上下文不可用，静默忽略 */
  }
};
</script>
