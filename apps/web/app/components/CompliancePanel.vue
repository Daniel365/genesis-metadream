<template>
  <div class="grid gap-2.5" data-compliance-panel>
    <div class="flex flex-wrap items-center gap-2">
      <span class="text-[12px] font-semibold">违禁词检测</span>
      <span
        v-if="report"
        :class="
          cn(
            'rounded-full border px-2 py-0.5 text-[11px] font-semibold',
            report.verdict === 'blocked'
              ? 'border-danger/40 bg-danger/10 text-danger'
              : report.verdict === 'review'
                ? 'border-warning/40 bg-warning/10 text-warning'
                : 'border-accent bg-selected text-accent',
          )
        "
        data-compliance-verdict
      >
        {{ verdictText }}
      </span>
      <span v-if="report" class="text-[11px] text-muted" data-compliance-count>
        必拦 {{ report.summary.block }} · 建议改 {{ report.summary.warn }} · 标注 {{ report.summary.info }}
      </span>
      <span v-if="libSize" class="text-[11px] text-muted" data-compliance-lib>{{ libSize }}</span>
      <button
        type="button"
        class="ml-auto text-[11.5px] text-accent hover:underline disabled:opacity-50"
        :disabled="busy || !hasText"
        @click="run"
      >{{ busy ? '检测中…' : '重新检测' }}</button>
    </div>

    <ChipGroup v-model="platforms" multiple :options="platformOptions" aria-label="目标平台" />

    <p v-if="!hasText" class="text-[11.5px] text-muted">正文为空，暂无可检测内容。</p>

    <div v-else-if="report && !report.hits.length" class="rounded-[8px] bg-selected/50 px-2.5 py-1.5 text-[11.5px] text-muted">
      未命中词库中的规则。当前词库 {{ libSize || '已加载' }}，覆盖广告法、医疗、金融、教育、美妆、迷信、未成年、竞业、隐私、违法信息、低俗、自残 12 类；仍建议人工过一遍平台社区规范。
    </div>

    <div v-else-if="report" class="rounded-[8px] border border-border bg-selected/30 px-2.5 py-2" data-compliance-highlight>
      <div class="flex items-center justify-between text-[11px] text-muted">
        <span>正文高亮 · {{ report.hits.length }} 处命中</span>
        <span>点击命中词可按建议替换</span>
      </div>
      <p class="mt-1.5 whitespace-pre-wrap break-words text-[12.5px] leading-[1.9] text-foreground">
        <template v-for="(seg, si) in highlightSegments" :key="si">
          <mark
            v-if="seg.hit"
            :class="
              cn(
                'cursor-pointer rounded px-0.5 font-semibold',
                seg.hit.level === 'block'
                  ? 'bg-danger/20 text-danger underline decoration-danger/60'
                  : seg.hit.level === 'warn'
                    ? 'bg-warning/20 text-warning underline decoration-warning/60'
                    : 'bg-selected text-accent',
              )
            "
            :title="`${seg.hit.label}：${seg.hit.suggestion}`"
            @click="replaceHit(seg.hit)"
          >{{ seg.text }}</mark>
          <template v-else>{{ seg.text }}</template>
        </template>
      </p>
      <ul class="mt-2 grid gap-1.5 border-t border-border pt-2" data-compliance-hits>
        <li
          v-for="(h, i) in report.hits.slice(0, 12)"
          :key="`${h.ruleId}-${h.index}-${i}`"
          class="rounded-[8px] border border-border bg-background px-2.5 py-1.5"
        >
          <div class="flex flex-wrap items-center gap-1.5">
            <span
              :class="
                cn(
                  'rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold',
                  h.level === 'block' ? 'bg-danger/10 text-danger' : h.level === 'warn' ? 'bg-warning/10 text-warning' : 'bg-selected text-muted',
                )
              "
            >{{ LEVEL_LABEL[h.level] ?? h.level }}</span>
            <span class="text-[12px] font-semibold">{{ h.label }}</span>
            <span class="rounded bg-selected px-1.5 py-0.5 font-mono text-[11px]">{{ h.word }}</span>
            <span class="text-[10.5px] text-muted">第 {{ h.index + 1 }} 字</span>
            <button
              type="button"
              class="ml-auto rounded border border-accent/40 px-1.5 py-0.5 text-[11px] text-accent hover:bg-selected disabled:cursor-not-allowed disabled:opacity-40"
              :disabled="!replacementOf(h) || busy"
              @click="replaceHit(h)"
            >按建议替换</button>
          </div>
          <p class="mt-1 text-[11.5px] leading-relaxed text-muted">{{ h.suggestion }}</p>
        </li>
        <li v-if="report.hits.length > 12" class="text-[11.5px] text-muted">还有 {{ report.hits.length - 12 }} 处命中未展开。</li>
      </ul>
    </div>

    <ul v-else-if="report" class="grid gap-1.5" data-compliance-hits>
      <li
        v-for="(h, i) in report.hits.slice(0, 12)"
        :key="`${h.ruleId}-${h.index}-${i}`"
        class="rounded-[8px] border border-border px-2.5 py-1.5"
      >
        <div class="flex flex-wrap items-center gap-1.5">
          <span
            :class="
              cn(
                'rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold',
                h.level === 'block' ? 'bg-danger/10 text-danger' : h.level === 'warn' ? 'bg-warning/10 text-warning' : 'bg-selected text-muted',
              )
            "
          >{{ LEVEL_LABEL[h.level] ?? h.level }}</span>
          <span class="text-[12px] font-semibold">{{ h.label }}</span>
          <span class="rounded bg-selected px-1.5 py-0.5 font-mono text-[11px]">{{ h.word }}</span>
          <span class="text-[10.5px] text-muted">第 {{ h.index + 1 }} 字</span>
        </div>
        <p class="mt-1 text-[11.5px] leading-relaxed text-muted">{{ h.suggestion }}</p>
      </li>
      <li v-if="report.hits.length > 12" class="text-[11.5px] text-muted">还有 {{ report.hits.length - 12 }} 处命中未展开。</li>
    </ul>

    <details v-if="report?.byPlatform?.length" class="rounded-[8px] border border-border px-2.5 py-1.5">
      <summary class="cursor-pointer text-[11.5px] font-semibold text-muted">按平台看差异</summary>
      <ul class="mt-1.5 grid gap-1">
        <li v-for="p in report.byPlatform" :key="p.platform" class="flex items-center justify-between text-[11.5px] text-muted">
          <span>{{ p.label }}</span>
          <span class="font-mono">必拦 {{ p.block }} / 建议改 {{ p.warn }} / 标注 {{ p.info }}</span>
        </li>
      </ul>
    </details>
  </div>
</template>

<script setup lang="ts">
/**
 * 违禁词 / 敏感词检测面板：成稿页与复盘页共用。
 * 检测本身不消耗积分，规则库在后端 compliance.rules.ts（内置）+ compliance_rules 表（运营追加）。
 */
import { cn } from '~/lib/utils';
import { highlightSegments as segmentsOf, suggestionReplacement, type ComplianceHit, type ComplianceReport } from '~/composables/useCompliance';

const emit = defineEmits<{
  'update:verdict': [ComplianceReport['verdict'] | null];
  replace: [{ index: number; length: number; replacement: string }];
}>();

const props = withDefaults(
  defineProps<{
    /** 初次加载/从选题页跳入时上游可能还没拿到正文，默认空串避免 .trim() 崩 */
    text?: string;
    contentId?: string;
    /** 目标平台，默认全平台取并集 */
    defaultPlatforms?: string[];
    /** 文本变化后自动跑一次（防抖 600ms） */
    auto?: boolean;
  }>(),
  { text: '', contentId: '', defaultPlatforms: () => [], auto: true },
);

/** 模板与逻辑里统一走它，避免上游短暂传 undefined */
const textValue = computed(() => props.text ?? '');
const hasText = computed(() => textValue.value.trim().length > 0);

const api = useCompliance();
// notify / ensureWorkspace 由 Nuxt 从 composables/useSession.ts 自动导入
const workspace = useWorkspace();


const platforms = ref<string[]>(props.defaultPlatforms);
const platformOptions = ref<{ key: string; label: string }[]>([]);
const report = ref<ComplianceReport | null>(null);
const busy = ref(false);
/** 词库规模，给用户一个「它到底查了多少东西」的锚点 */
const libSize = ref('');

const LEVEL_LABEL: Record<string, string> = { block: '必拦', warn: '建议改', info: '仅标注' };

const highlightSegments = computed(() => (report.value ? computedSegments(textValue.value, report.value.hits) : []));

function computedSegments(text: string, hits: ComplianceHit[]) {
  return segmentsOf(text, hits);
}

const replacementOf = (h: ComplianceHit) => suggestionReplacement(h.suggestion);

const replaceHit = (h: ComplianceHit) => {
  const replacement = replacementOf(h);
  if (!replacement || h.index < 0 || h.length <= 0 || h.index + h.length > textValue.value.length) {
    notify('该建议需人工编辑后再检测');
    return;
  }
  emit('replace', { index: h.index, length: h.length, replacement });
};

const verdictText = computed(() => {
  const v = report.value?.verdict;
  if (v === 'blocked') return '有必拦项，先改再发';
  if (v === 'review') return '有建议修改项';
  if (v === 'pass') return '通过';
  return '';
});

const run = async () => {
  const ws = await ensureWorkspace();
  const id = ws?.id;
  if (!id || !hasText.value) return;
  busy.value = true;
  try {
    // 有正文就以正文为准（用户可能刚改过），只有正文为空时才回落到库里存的稿子
    report.value = hasText.value
      ? await api.check(id, textValue.value, platforms.value, props.contentId || undefined)
      : await api.checkContent(id, props.contentId, platforms.value);
    emit('update:verdict', report.value?.verdict ?? null);
  } catch (e: any) {
    notify(e?.message ?? '检测失败');
    emit('update:verdict', null);
  } finally {
    busy.value = false;
  }
};

let timer: ReturnType<typeof setTimeout> | null = null;
const schedule = () => {
  if (!props.auto) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(run, 600);
};

watch(() => props.text, schedule);
watch(platforms, run, { deep: true });

onMounted(async () => {
  try {
    const m = await api.meta();
    platformOptions.value = m.platforms;
    libSize.value = `${m.rules} 条规则 / ${m.words} 个词条`;
  } catch {
    platformOptions.value = [];
  }
  await run();
});

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer);
});

defineExpose({ run, report });
</script>
