<template>
  <!--
    选题雷达卡 = 基础作品卡 + 雷达专属插槽。

    版面按「一屏能扫完」来定，不做动作平铺：
      封面上     平台 · 低粉爆款；右下角时长
      封面右上   批选（悬停显形）
      动作行     提取全文 · ☆收藏 · ⋯
      ⋯ 菜单     选题拆解 / 文案分析 / 查看原作 / 数据 / 加入批选
      数字行     赞 · 藏 · 评 · 转 · 播，赞粉比跟在赞后

    这里**只 emit，不请求**（PRD §4.1）：上一版卡片里自带接口调用、模式切换、
    重新拆解，分析结果就地展开。两个后果——展开把网格撑高、把下面的卡挤走；
    结果只在卡片存活期间存在，关掉页面就没了，下次点还要重新扣一次积分。
    现在所有带副作用的操作都交给 /sources 页持有的 SourceActionDrawer，
    卡片只负责「看」和「挑」。
  -->
  <BaseMediaItem
    :item="media"
    :platform-label="platformLabel"
    :kind-label="media.kindLabel"
    :selectable="true"
    :selected="checked"
    clickable
    :data-source-id="item.id"
    data-source-card
    @update:selected="emit('batch', item)"
    @open="emit('open')"
  >
    <template #badges>
      <span class="rounded bg-black/55 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">{{ platformLabel }}</span>
      <span v-if="lowFans" class="rounded bg-orange-500/95 px-1.5 py-0.5 text-[10px] font-semibold text-white">低粉爆款</span>
    </template>

    <!-- 封面右下：时长（没取到就不显示，不補 0） -->
    <template #coverMeta>
      <span
        v-if="durLabel"
        class="rounded bg-black/55 px-1.5 py-0.5 font-mono text-[10px] leading-none text-white backdrop-blur-sm"
        data-card-duration
      >{{ durLabel }}</span>
    </template>

    <template #actions>
      <!--
        动作行只放每张卡都会用的一两个动作，其余进 ⋯ 菜单。
        六个动作平铺会折成两行，一张卡的高度就翻倍，扫十条要滚屏。
      -->
      <button
        type="button"
        class="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11.5px] text-foreground transition-colors hover:bg-secondary disabled:opacity-50"
        :disabled="extractBusy"
        :data-card-extract="hasFulltext ? 'view' : 'extract'"
        @click="onExtract"
      >
        <FileText class="h-3 w-3" />{{ extractLabel }}
      </button>

      <button
        type="button"
        class="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11.5px] transition-colors hover:bg-secondary"
        :class="item.saved ? 'text-orange-600' : 'text-muted-foreground hover:text-foreground'"
        :aria-pressed="!!item.saved"
        :aria-label="item.saved ? '取消收藏' : '收藏'"
        data-card-save
        @click="emit('save', item)"
      >
        <Star class="h-3 w-3" :class="item.saved && 'fill-current'" />{{ item.saved ? '已收藏' : '收藏' }}
      </button>

      <!--
        缺指标的状态点长在 ⋯ 按钮角上，不单独占动作行的一席。
        动作行每多一项就可能折行，卡片一折行就白丢 20px 高度。
      -->
      <button
        type="button"
        class="relative ml-auto grid h-6 w-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        :class="menu ? 'text-foreground' : ''"
        :aria-label="missingNote ? `更多操作，${missingNote}` : '更多操作'"
        :aria-expanded="menu"
        data-card-more
        @click="menu = !menu"
      >
        <MoreHorizontal class="h-4 w-4" />
        <span
          v-if="missingNote"
          class="absolute right-0 top-0 h-1.5 w-1.5 rounded-full bg-amber-500 ring-2 ring-card"
          aria-hidden="true"
        />
      </button>
    </template>

    <template #footer>
      <!--
        指标行：赞 / 藏 / 评 / 转 / 播，赞粉比跟赞挨着。
        网格列太窄（桌面 6 列时卡内容只有 ~147px），两字标签会挤压换行，
        所以用单字标签 + 10px 字号，整行两排内排完；title 给全称。
        缺数据的就是「—」（平台没回传，不补 0）。
      -->
      <dl class="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 leading-none text-muted-foreground" data-card-metrics>
        <div class="flex items-baseline gap-0.5 whitespace-nowrap" title="点赞">
          <dt class="text-[10px]">赞</dt>
          <dd class="font-mono text-[10.5px] tabular-nums text-foreground/85">{{ fmtNum(metrics.likes) }}</dd>
        </div>
        <div class="flex items-baseline gap-0.5 whitespace-nowrap" title="收藏">
          <dt class="text-[10px]">藏</dt>
          <dd class="font-mono text-[10.5px] tabular-nums text-foreground/85">{{ fmtNum(metrics.collects) }}</dd>
        </div>
        <div class="flex items-baseline gap-0.5 whitespace-nowrap" title="评论">
          <dt class="text-[10px]">评</dt>
          <dd class="font-mono text-[10.5px] tabular-nums text-foreground/85">{{ fmtNum(metrics.comments) }}</dd>
        </div>
        <div class="flex items-baseline gap-0.5 whitespace-nowrap" title="分享">
          <dt class="text-[10px]">转</dt>
          <dd class="font-mono text-[10.5px] tabular-nums text-foreground/85">{{ fmtNum(metrics.shares) }}</dd>
        </div>
        <div class="flex items-baseline gap-0.5 whitespace-nowrap" title="播放">
          <dt class="text-[10px]">播</dt>
          <dd class="font-mono text-[10.5px] tabular-nums text-foreground/85">{{ fmtNum(playsValue) }}</dd>
        </div>
        <div v-if="ratio !== null" class="flex items-baseline gap-0.5 whitespace-nowrap text-orange-600" title="赞粉比：点赞 ÷ 粉丝">
          <dt class="text-[10px]">赞粉比</dt>
          <dd class="font-mono text-[10.5px] tabular-nums">{{ ratio.toFixed(2) }}</dd>
        </div>
      </dl>

      <!-- 提取失败的降级说明：说清楚缺的是哪一段，而不是静默失败 -->
      <p v-if="extractError" class="rounded-md border border-destructive/30 bg-destructive/8 px-2 py-1 text-[10.5px] text-destructive">
        {{ extractError }}
      </p>

      <!--
        ⋯ 菜单：低频动作收在这里。用回旧版的下拉（覆盖在卡片底部、有遮罩），
        因为它不占卡片高度。菜单项里的 data-card-* 是既有 e2e 的点击锚点，别改。
      -->
      <template v-if="menu">
        <div class="fixed inset-0 z-10" aria-hidden="true" @click="menu = false" />
        <div
          class="absolute bottom-11 right-3 z-20 grid w-40 overflow-hidden rounded-lg border border-border bg-popover py-1 text-[12px] shadow-lg"
          role="menu"
        >
          <button
            type="button"
            class="px-2.5 py-1.5 text-left hover:bg-secondary disabled:opacity-50"
            role="menuitem"
            data-card-angles
            @click="onMenu('angles')"
          >选题拆解</button>
          <button
            type="button"
            class="px-2.5 py-1.5 text-left hover:bg-secondary disabled:opacity-50"
            role="menuitem"
            data-card-analysis
            @click="onMenu('copy')"
          >文案分析</button>
          <a
            v-if="item.url"
            :href="item.url"
            target="_blank"
            rel="noopener"
            class="px-2.5 py-1.5 text-left hover:bg-secondary"
            role="menuitem"
            @click="menu = false"
          >查看原作 ↗</a>
          <!-- 「数据」不再是就地展开，改为打开抽屉的数据 tab（同一个抽屉，可互切） -->
          <button
            type="button"
            class="px-2.5 py-1.5 text-left hover:bg-secondary"
            role="menuitem"
            data-card-data
            @click="onMenu('data')"
          >数据</button>
          <button
            type="button"
            class="px-2.5 py-1.5 text-left hover:bg-secondary"
            role="menuitem"
            @click="onMenu('batch')"
          >{{ checked ? '取消批选' : '加入批选' }}</button>
        </div>
      </template>
    </template>
  </BaseMediaItem>
</template>

<script setup lang="ts">
import { FileText, MoreHorizontal, Star } from 'lucide-vue-next';
import BaseMediaItem from '~/components/media/BaseMediaItem.vue';
import { fmtNum, fromSource } from '~/components/media/shared';

export type SourceActionKind = 'angles' | 'copy' | 'data' | 'batch';

const props = defineProps<{
  item: any;
  checked?: boolean;
  extracting?: boolean;
  platformLabel: string;
}>();

const emit = defineEmits<{
  open: [];
  extract: [item: any];
  save: [item: any];
  /** 封面上的批选勾选框（BaseMediaItem 的 update:selected） */
  batch: [item: any];
  /** 菜单动作：由页面决定打开抽屉的哪个 tab / 切换批选 */
  action: [payload: { kind: SourceActionKind; item: any }];
}>();

const media = computed(() => fromSource(props.item));

const menu = ref(false);
const extractError = ref('');

/**
 * 指标直接读后端 metrics（缺的就是 null）。没有 metrics 字段的旧数据
 * 退回顶层 likes/collects/comments，同样可能是 null —— fmtNum 会显示「—」。
 */
const metrics = computed(() => {
  const m = props.item?.metrics;
  if (m) return m;
  return {
    likes: props.item?.likes ?? null,
    collects: props.item?.collects ?? null,
    comments: props.item?.comments ?? null,
    shares: props.item?.shares ?? null,
  };
});
const analysis = computed(() => props.item?.data_analysis ?? null);
const ratio = computed(() => analysis.value?.ratio ?? null);

/** 播放量：采集链没回传时库里是 0；0 不是真值，显示「—」 */
const playsValue = computed(() => {
  const p = Number(metrics.value?.plays ?? 0);
  return Number.isFinite(p) && p > 0 ? p : null;
});

/** 时长（秒 → m:ss）；没取到就不显示角标，不补 0 */
const durLabel = computed(() => {
  const d = Number(props.item?.duration);
  if (!Number.isFinite(d) || d <= 0) return '';
  const s = Math.round(d);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
});

const METRIC_LABEL: Record<string, string> = {
  likes: '点赞', collects: '收藏', comments: '评论', shares: '分享', fans: '粉丝', plays: '播放',
};
const metricLabel = (k: string) => METRIC_LABEL[k] ?? k;

/** 动作行右侧的小状态点：有指标没取到才出现，悬停看是哪几项 */
const missingNote = computed(() => {
  const f = analysis.value?.missing_fields ?? [];
  if (!f.length) return '';
  return `${f.length} 项指标平台未回传：${f.map(metricLabel).join('、')}`;
});

const lowFans = computed(() => Boolean(props.item?.low_fans || props.item?.selection_eligibility?.low_fans));
const hasFulltext = computed(() => {
  if (typeof props.item?.has_fulltext === 'boolean') return props.item.has_fulltext;
  const text = String(props.item?.fulltext ?? '').trim();
  return text.length > 40 && !(text.includes('原链接：') && text.length < 2000);
});
const extractBusy = computed(() => Boolean(props.extracting));

/** 状态文案按真实状态给：有全文→查看全文，排队/提取中→对应文案 */
const extractLabel = computed(() => {
  if (props.extracting) return '排队/提取中…';
  return hasFulltext.value ? '查看全文' : '提取全文';
});

const onExtract = () => {
  extractError.value = '';
  emit('extract', props.item);
};

/** 菜单项一律先收菜单再 emit：菜单是卡片内的浮层，抽屉打开后它要一起消失 */
const onMenu = (kind: SourceActionKind) => {
  menu.value = false;
  if (kind === 'batch') {
    emit('batch', props.item);
    return;
  }
  emit('action', { kind, item: props.item });
};

// 列表刷新/换筛选后同一位置可能换成另一条素材：菜单必须跟着关，否则会对着新卡片开着旧菜单
watch(() => props.item?.id, () => {
  menu.value = false;
  extractError.value = '';
});
</script>
