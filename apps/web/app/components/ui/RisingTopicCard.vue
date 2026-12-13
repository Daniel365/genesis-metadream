<template>
  <section class="overflow-hidden rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/[0.07] via-card to-card shadow-sm">
    <!-- 决策层头部：抢拍信号 -->
    <header class="flex flex-wrap items-start justify-between gap-3 border-b border-primary/10 bg-primary/[0.05] px-4 py-3 sm:px-5">
      <div class="grid min-w-0 gap-1">
        <div class="flex flex-wrap items-center gap-2">
          <span class="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">RISING HOT</span>
          <h2 class="text-[15px] font-semibold tracking-tight sm:text-[16px]">近 7 天飙升选题风向标</h2>
          <Badge tone="danger">实时热度破峰 · 优先抢拍窗口</Badge>
        </div>
        <p class="text-[11.5px] leading-relaxed text-muted-foreground">
          以{{ platformLabel }}飙升热点为优先，区分原生热点与趋势参考 · 对比两段等长 7 天窗口 · 更新 {{ data?.updatedAt || '—' }}
        </p>
      </div>
      <div class="flex shrink-0 items-center gap-3">
        <button type="button" class="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground hover:text-foreground" @click="collapsed = !collapsed">
          <ChevronDown class="h-3.5 w-3.5 transition-transform" :class="collapsed && '-rotate-90'" />{{ collapsed ? '展开' : '收起' }}
        </button>
        <button type="button" class="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground hover:text-foreground" @click="emit('refresh')">
          <RefreshCw class="h-3.5 w-3.5" :class="loading && 'animate-spin'" />刷新信号
        </button>
      </div>
    </header>

    <div v-show="!collapsed">
    <div v-if="!topics.length" class="grid place-items-center px-5 py-10 text-center">
      <div class="grid gap-2">
        <Flame class="mx-auto h-7 w-7 text-muted-foreground/40" />
        <p class="text-[12.5px] text-muted-foreground">暂无采集数据。点「按规则采集」拉取热点后，这里会给出优先抢拍信号。</p>
      </div>
    </div>

    <template v-else>
      <!-- TOP4 横向 tab：飙升榜 -->
      <div class="flex gap-2 overflow-x-auto border-b border-border/60 px-3 py-2.5 sm:px-4">
        <button
          v-for="t in topics"
          :key="t.id"
          type="button"
          :class="cn(
            'flex min-w-[142px] flex-1 flex-col gap-1 rounded-lg border px-2.5 py-2 text-left transition-colors',
            activeId === t.id ? 'border-primary bg-primary/[0.08]' : 'border-border/70 bg-card hover:border-ring/50',
          )"
          @click="activeId = t.id"
        >
          <span class="flex items-center justify-between gap-1.5">
            <span class="truncate text-[12.5px] font-semibold">{{ String(t.rank).padStart(2, '0') }} {{ t.title }}</span>
            <span class="shrink-0 font-mono text-[12px] text-primary">{{ t.heat }}°</span>
          </span>
          <span class="flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
            <span>{{ t.previousCount }}→{{ t.currentCount }} 条</span>
            <span class="rounded bg-success/12 px-1 font-mono text-success">+{{ t.growth }}%</span>
          </span>
        </button>
      </div>

      <!-- 选中项主卡 -->
      <div v-if="active" class="grid gap-4 px-4 py-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <!-- 折线 + 数据口径 -->
        <div class="grid min-w-0 gap-3">
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="热度值" :value="String(active.heat)" hint="本赛道峰值" />
            <Stat label="近 7 天" :value="`${active.currentCount} 条`" :hint="`前 7 天 ${active.previousCount} 条`" />
            <Stat label="环比" :value="`+${active.growth}%`" hint="等长窗口对比" />
            <Stat label="作者数" :value="String(active.authors)" hint="去重后样本" />
          </div>

          <!-- 双周期升温折线 -->
          <div class="rounded-lg border border-border/70 bg-card/70 p-3">
            <div class="mb-2 flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-muted-foreground">
              <span>双周期升温曲线（前 7 天潜伏 → 近 7 天爆发）</span>
              <span class="font-mono">7 天起量拐点 → 今日峰值</span>
            </div>
            <svg viewBox="0 0 320 90" class="h-24 w-full" preserveAspectRatio="none" role="img" aria-label="双周期升温曲线">
              <defs>
                <linearGradient id="rising-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="var(--primary)" stop-opacity="0.28" />
                  <stop offset="100%" stop-color="var(--primary)" stop-opacity="0.01" />
                </linearGradient>
              </defs>
              <line v-for="g in [22, 45, 68]" :key="g" x1="0" :y1="g" x2="320" :y2="g" stroke="currentColor" stroke-width="0.5" class="text-border/60" />
              <path :d="areaPath" fill="url(#rising-fill)" />
              <polyline :points="linePoints" fill="none" stroke="var(--primary)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
              <circle v-for="(p, i) in chartPoints" :key="i" :cx="p.x" :cy="p.y" r="3" :fill="i === chartPoints.length - 1 ? 'var(--primary)' : 'var(--card)'" stroke="var(--primary)" stroke-width="1.5" />
              <text v-for="(p, i) in chartPoints" :key="`l${i}`" :x="p.x" y="88" text-anchor="middle" class="fill-muted-foreground" font-size="8">{{ p.label }}</text>
            </svg>
          </div>

          <p class="text-[11.5px] leading-relaxed text-muted-foreground">{{ active.description }}</p>

          <!-- 证据链：默认收起 -->
          <details class="group rounded-lg border border-border/70 bg-card/60 px-3 py-2 text-[11.5px]">
            <summary class="flex cursor-pointer list-none items-center gap-1.5 font-medium text-foreground hover:text-primary">
              <ChevronRight class="h-3.5 w-3.5 transition-transform group-open:rotate-90" />判断依据 · {{ active.samples.length }} 条原作样本
            </summary>
            <p class="mt-2 leading-relaxed text-muted-foreground">{{ active.basis }}</p>
            <ul class="mt-2 grid gap-1.5">
              <li v-for="(s, i) in active.samples" :key="i" class="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-border/50 pb-1 last:border-0">
                <span class="font-medium">{{ s.author || '未知作者' }}</span>
                <span class="font-mono text-muted-foreground">{{ fmtNum(s.likes) }} 赞</span>
                <span class="min-w-0 flex-1 truncate text-muted-foreground">{{ s.title }}</span>
              </li>
            </ul>
          </details>
        </div>

        <!-- 黄金3秒 + 3步分镜 + 出口 -->
        <div class="grid min-w-0 content-start gap-3">
          <div class="rounded-lg border border-primary/20 bg-primary/[0.04] p-3">
            <div class="mb-2 flex items-center justify-between gap-2">
              <span class="flex items-center gap-1.5 text-[12px] font-semibold"><Zap class="h-3.5 w-3.5 text-primary" />黄金前 3 秒口播钩子</span>
              <Button size="sm" variant="outline" @click="copyHook">{{ copied ? '✓ 已复制开场白' : '复制开场白' }}</Button>
            </div>
            <p class="text-[12.5px] leading-relaxed text-foreground/90">{{ active.hook }}</p>
          </div>

          <div class="grid gap-2">
            <div v-for="(s, i) in active.storyboard" :key="i" class="flex gap-2.5 rounded-lg border border-border/70 bg-card/60 px-3 py-2">
              <span class="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-secondary font-mono text-[10px] font-semibold">{{ i + 1 }}</span>
              <div class="grid min-w-0 gap-0.5">
                <div class="flex flex-wrap items-center gap-1.5 text-[11.5px] font-medium">
                  <span>{{ s.step }}</span>
                  <span class="text-muted-foreground">{{ s.time }}</span>
                </div>
                <p class="text-[11.5px] leading-relaxed text-muted-foreground">{{ s.script }}</p>
              </div>
            </div>
          </div>

          <div class="flex flex-wrap gap-2 pt-0.5">
            <Button size="sm" variant="primary" @click="emit('action', { type: 'angles', topic: active })">
              <Scissors class="h-3.5 w-3.5" />拆解参考选题角度
            </Button>
            <Button size="sm" @click="emit('action', { type: 'rewrite', topic: active })">
              <FileText class="h-3.5 w-3.5" />提取参考原作并改写
            </Button>
            <Button size="sm" variant="outline" @click="emit('action', { type: 'track', topic: active })">
              <BarChart3 class="h-3.5 w-3.5" />查看对标赛道地图
            </Button>
          </div>
          <p class="text-[10.5px] leading-relaxed text-muted-foreground/80">
            出口动作会把当前选题的开场白、分镜与参考原作预填到后续步骤；AI 动作会先弹确认，明示消耗与失败退回。
          </p>
        </div>
      </div>
    </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { BarChart3, ChevronDown, ChevronRight, FileText, Flame, RefreshCw, Scissors, Zap } from 'lucide-vue-next';
import { cn } from '~/lib/utils';
const fmtNum = (n: number) => (n ?? 0) >= 10000 ? `${((n ?? 0) / 10000).toFixed(1)}万` : String(n ?? 0);

type CurvePoint = { label: string; score: number; count: number };
type Topic = {
  id: string; rank: number; title: string; heat: number; currentCount: number; previousCount: number; growth: number;
  platforms: string[]; authors: number; updatedAt: string; description: string; curve: CurvePoint[];
  hook: string; storyboard: { step: string; time: string; script: string }[];
  samples: { author: string; likes: number; title: string; url: string }[]; shareUrl: string; basis: string;
};

const props = defineProps<{ data: any; loading?: boolean }>();
const emit = defineEmits<{ refresh: []; action: [payload: { type: string; topic: Topic }] }>();
const collapsed = ref(false);

const topics = computed<Topic[]>(() => props.data?.topics ?? []);
const activeId = ref('');
watch(topics, (list) => { if (list.length && !list.some((t) => t.id === activeId.value)) activeId.value = list[0].id; }, { immediate: true });
const active = computed(() => topics.value.find((t) => t.id === activeId.value) ?? topics.value[0]);
const platformLabel = computed(() => active.value?.platforms?.join(' / ') || '抖音');

const chartPoints = computed(() => {
  const c = active.value?.curve ?? [];
  return c.map((p, i) => ({ x: 8 + (i * 304) / Math.max(1, c.length - 1), y: 80 - (p.score / 100) * 68, label: p.label }));
});
const linePoints = computed(() => chartPoints.value.map((p) => `${p.x},${p.y}`).join(' '));
const areaPath = computed(() => {
  const pts = chartPoints.value;
  return pts.length ? `M ${pts[0].x},84 L ${pts.map((p) => `${p.x},${p.y}`).join(' L ')} L ${pts[pts.length - 1].x},84 Z` : '';
});

const copied = ref(false);
const copyHook = async () => {
  if (!active.value) return;
  try {
    await navigator.clipboard.writeText(active.value.hook);
    copied.value = true;
    setTimeout(() => (copied.value = false), 2000);
  } catch {
    /* clipboard unavailable in insecure context */
  }
};
</script>
