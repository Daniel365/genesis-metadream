<template>
  <!--
    选题雷达卡 = 基础作品卡 + 雷达专属插槽。

    版面按「一屏能扫完」来定，动作只留必要入口：
      封面上     平台 · 低粉爆款；右下角时长
      封面右上   批选勾选 + 收藏星星（悬停显形）
      动作行     只有 ⋯，点它直接展开右侧抽屉
      数字行     赞 · 藏 · 评 · 转 · 播 · 粉，赞粉比跟在最后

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
    :favorite="Boolean(item.saved)"
    clickable
    :data-source-id="item.id"
    data-source-card
    @update:selected="emit('batch', item)"
    @favorite="emit('save', item)"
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
        动作行只剩「⋯」，点它直接展开右侧抽屉（提取全文 / 选题拆解 / 文案分析 / 数据）。

        原来这里是「提取全文 · 收藏 · ⋯」三项，⋯ 再弹一个五项菜单：
          · 收藏 —— 封面右上角本来就有星星（BaseMediaItem 的 favorite），重复了；
          · 加入批选 —— 封面右上角本来就有勾选框，重复了；
          · 查看原作 —— 挪到抽屉头部，跟着素材信息一起出现更合适；
          · 提取全文 —— 它本来就是抽屉里的一个 tab，卡片上再放一个等于两处入口。
        去掉之后卡片高度不变，扫十条不用滚屏，而且不会出现「点提取全文却要等 9 分钟
        才有结果」那种没有反馈的状态——进抽屉就能看到进度。
      -->
      <button
        type="button"
        class="relative ml-auto grid h-6 w-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        :aria-label="missingNote ? `更多操作，${missingNote}` : '更多操作'"
        data-card-more
        @click="emit('action', { kind: 'angles', item })"
      >
        <MoreHorizontal class="h-4 w-4" />
        <!-- 缺指标的状态点长在 ⋯ 角上，不单独占一席：动作行每多一项就可能折行 -->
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
        <!--
          粉丝数。后端一直有 metrics.fans，但之前只在「数据」tab 和赞粉比的计算里用到，
          卡面上看不到——判断「低粉爆款」时用户得点进去才知道粉丝多少，很不方便。
        -->
        <div class="flex items-baseline gap-0.5 whitespace-nowrap" title="作者粉丝数" data-card-fans>
          <dt class="text-[10px]">粉</dt>
          <dd class="font-mono text-[10.5px] tabular-nums text-foreground/85">{{ fmtNum(metrics.fans) }}</dd>
        </div>
        <div v-if="ratio !== null" class="flex items-baseline gap-0.5 whitespace-nowrap text-orange-600" title="赞粉比：点赞 ÷ 粉丝">
          <dt class="text-[10px]">赞粉比</dt>
          <dd class="font-mono text-[10.5px] tabular-nums">{{ ratio.toFixed(2) }}</dd>
        </div>
      </dl>

      <!-- 提取失败的降级说明：说清楚缺的是哪一段，而不是静默失败 -->
      <!--
        ⋯ 直接展开右侧抽屉，不再弹下拉菜单。
        原来菜单里的五项各有去处：选题拆解 / 文案分析 / 数据 是抽屉的 tab，
        查看原作 挪到抽屉头部，加入批选 用封面右上角的勾选框，提取全文 是抽屉的「全文」tab。
      -->
    </template>
  </BaseMediaItem>
</template>

<script setup lang="ts">
import { MoreHorizontal } from 'lucide-vue-next';
import BaseMediaItem from '~/components/media/BaseMediaItem.vue';
import { fmtNum, fromSource } from '~/components/media/shared';

/** 抽屉里的 tab；'batch' 已移除——批选改用封面右上角的勾选框，不再走菜单 */
export type SourceActionKind = 'angles' | 'copy' | 'fulltext' | 'data';

const props = defineProps<{
  item: any;
  checked?: boolean;
  platformLabel: string;
  /* extracting 已移除：提取全文不再有卡片上的入口，卡片无需知道提取状态 */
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

/* menu / extractError 已随内联菜单一起移除：菜单改由抽屉承载，失败原因也存在抽屉里 */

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
    plays: props.item?.plays ?? null,
    fans: props.item?.fans ?? null,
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
/* hasFulltext / extractBusy / extractLabel 已随「提取全文」按钮一起移除：
   提取是抽屉里的一个 tab，卡片上不再有它的入口，也就不需要这些状态 */
</script>
