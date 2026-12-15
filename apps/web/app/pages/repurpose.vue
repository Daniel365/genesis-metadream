<template>
  <div class="page-stack">
    <PageHeader title="一稿多吃" :description="`选一篇已确认的稿件，制作${formatLabel('wechat')}长文或${formatLabel('xiaohongshu')}图文。`">
      <template #actions>
        <Button size="sm" @click="navigateTo('/publish')">去复盘 →</Button>
        <Button size="sm" :disabled="busy" @click="load">刷新</Button>
      </template>
    </PageHeader>

    <StageNotice v-if="!stageOn" index="05" label="一稿多吃" />

    <div class="flex flex-wrap gap-2">
      <button
        v-for="f in formats"
        :key="f.key"
        type="button"
        :class="cn('rounded-[12px] border px-3.5 py-2 text-[12.5px] font-semibold transition-colors', format === f.key ? 'border-accent bg-selected text-accent' : 'border-border bg-paper text-muted hover:text-ink')"
        @click="pickFormat(f.key)"
      >{{ f.label }}</button>
      <span v-if="busy" class="self-center text-[11.5px] text-muted">正在处理…</span>
    </div>

    <div class="grid gap-4 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <Panel>
        <template #header><h2 class="text-[15px] font-bold">生成{{ formatLabel(format) }}{{ format === 'wechat' ? '长文' : '图文' }}</h2></template>
        <div class="grid gap-3">
          <p class="text-[11.5px] text-muted">选择成稿中已确认的稿件版本。</p>
          <Label label="母稿">
            <Select v-model="pickedContent">
              <option value="">请选择已保存的稿件</option>
              <option v-for="c in contents" :key="c.id" :value="c.id">{{ c.title }}</option>
            </Select>
          </Label>
          <Label label="定稿版本"><Select model-value="none" disabled><option value="none">先保存正式版本</option></Select></Label>
          <p class="text-[11px] text-muted">基于当前选中的定稿版本生成长文；后续如重新改稿，可再生成新版。</p>
          <Label v-if="format === 'wechat'" label="长文类型">
            <Select v-model="articleType">
              <option value="auto">根据稿件自动选择</option>
              <option value="personal">个人实战</option>
              <option value="tech">科技资讯</option>
              <option value="tutorial">实操教程</option>
              <option value="opinion">观点深读</option>
            </Select>
          </Label>
          <template v-if="format === 'xiaohongshu'">
            <Label label="图卡画幅">
              <Segmented v-model="imageRatio" :options="imageRatioOptions" />
            </Label>
            <div class="grid gap-3 sm:grid-cols-2">
              <Label label="清晰度">
                <Segmented v-model="imageResolution" :options="imageResolutionOptions" />
              </Label>
              <Label label="出图模型">
                <Select :model-value="imageModel" @update:model-value="pickImageModel($event as ModelKey)">
                  <optgroup label="内置">
                    <option v-for="m in imageModelOptions.filter((x) => !x.custom)" :key="m.key" :value="m.key">{{ m.label }}</option>
                  </optgroup>
                  <optgroup v-if="imageModelOptions.some((x) => x.custom)" label="自定义">
                    <option v-for="m in imageModelOptions.filter((x) => x.custom)" :key="m.key" :value="m.key">{{ m.label }}</option>
                  </optgroup>
                </Select>
              </Label>
            </div>
          </template>
          <Label label="改写要求（选填）"><Textarea v-model="requirements" rows="3" maxlength="3000" placeholder="希望强调的重点、需要的结构" smart target-id="repurpose.requirement" field-hint="改写要求" ai-mode="polish" /></Label>
          <p class="rounded-[10px] bg-selected/50 px-3 py-2 text-[11px] leading-relaxed text-muted">
            正文按标准写稿计费（会员 2 积分/篇）；配图会根据文章章节与内容篇幅动态规划（1~6 张），按实际生图张数动态计费（4 积分/张，本地文字图解免费）。
          </p>
          <p class="text-[11.5px] text-muted" aria-live="polite">本次预计 <b class="text-ink">{{ quote?.credits ?? 0 }}</b> 积分<template v-if="quote?.breakdown?.length">（{{ quote.breakdown.map((b: any) => `${b.label} ${b.credits}`).join(' + ') }}）</template></p>
          <Button variant="primary" :disabled="busy" class="w-fit" @click="generate">{{ busy ? '生成中…' : `生成${formatLabel(format)}${format === 'wechat' ? '长文' : '图文'}` }}</Button>
          <p v-if="!result" class="text-[11.5px] text-muted">生成后可在这里查看成稿。</p>
        </div>
      </Panel>

      <div class="grid content-start gap-4">
        <Panel v-if="result" :title="`${formatLabel(format)}图文排版`">
          <template #actions>
            <Button size="sm" @click="copyHtml">复制{{ formatLabel('wechat') }}富文本</Button>
            <Button size="sm" @click="downloadHtml">下载排版 HTML</Button>
          </template>
          <div class="grid gap-3">
            <div class="grid gap-1.5">
              <span class="font-mono text-[10.5px] uppercase tracking-wider text-muted">排版主题</span>
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="t in themes"
                  :key="t.key"
                  type="button"
                  :class="cn('flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px]', theme === t.key ? 'border-accent bg-selected font-semibold' : 'border-border text-muted')"
                  @click="pickTheme(t.key)"
                >
                  <span class="h-2.5 w-2.5 rounded-full" :style="{ background: t.color }" />{{ t.label }}
                </button>
              </div>
            </div>
            <div class="mx-auto w-full max-w-[430px] overflow-hidden rounded-[20px] border-[6px] border-[#1b1824] bg-white shadow-lg">
              <div class="flex items-center justify-between bg-[#1b1824] px-3 py-1.5 text-[10px] text-white/70">
                <span>{{ formatLabel(result?.format ?? format) }} · 图文预览</span>
                <span>{{ themeLabel }}</span>
              </div>
              <iframe :srcdoc="resultHtml" class="h-[560px] w-full bg-white" title="排版预览" sandbox="allow-same-origin" />
            </div>
          </div>
        </Panel>
        <Empty v-else mark="长" title="还没有生成多端内容" :description="`左侧选一篇定稿，生成${formatLabel('wechat')}长文或${formatLabel('xiaohongshu')}图文，成稿会在这里预览、复制和下载。`" />
      </div>
    </div>

    <Panel :title="`${formatLabel('wechat')}长文任务记录`" description="最近 30 条 · 每 3 秒刷新">
      <SkeletonRows v-if="showRecordsSkeleton" :count="4" />
      <div v-else-if="records.length" class="grid gap-1.5">
        <div v-for="r in records" :key="r.id" class="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border px-3 py-2 text-[12.5px]">
          <span class="min-w-0 flex-1 truncate">{{ r.title }}</span>
          <div class="flex items-center gap-1.5">
            <Badge tone="muted">{{ formatLabel(r.format) }}{{ r.format === 'wechat' ? '长文' : '图文' }}</Badge>
            <Button size="sm" @click="openRecord(r)">查看</Button>
          </div>
        </div>
      </div>
      <p v-else class="text-[12.5px] text-muted">暂无{{ formatLabel('wechat') }}长文任务。</p>
      <p class="mt-3 text-[11.5px] leading-relaxed text-muted">💡 选择已保存的定稿，生成其他内容形式；生成的改写稿单独保存；发布后的表现到「06 复盘」查看。</p>
    </Panel>
  </div>
</template>

<script setup lang="ts">
import { cn } from '~/lib/utils';
import {
  PLATFORMS,
  SCENE_CONFIG,
  configForScene,
  effectiveScene,
  resolveModelDef,
  normalizePlatform,
  normalizePlatformConfig,
  platformLabel,
  modelLabel,
  resolutionLabel,
  type CustomModelDef,
  type ModelKey,
  type RatioKey,
  type ResolutionKey,
} from '~/constants/catalog';

const formatLabel = (key: string) => platformLabel(normalizePlatform(key));

const api = useApi();
const { pollJob } = useJobPolling();
const stageOn = computed(() => stageEnabled('repurpose'));
const workspace = useWorkspace();

/** 产出平台从工作台统一 platform_config.enabledPlatforms ∩ repurpose 能力派生；空清单回退能力全集 */
const workspaceSettings = computed(() => useWorkspaceSettings().value[workspace.value?.id ?? ''] ?? {});
const enabledPlatforms = computed(() => {
  const s = workspaceSettings.value;
  return normalizePlatformConfig({ platform_config: s?.platform_config, collect: s?.collect, repurpose: s?.repurpose }).enabledPlatforms;
});
/** 后端目前只实现「公众号长文 / 小红书图文」两条产出线，取 repurpose 能力与已实现集的交集 */
const IMPLEMENTED_FORMATS = ['wechat', 'xiaohongshu'] as const;
const formats = computed(() => {
  const capable = PLATFORMS.filter((p) => p.surfaces?.includes('repurpose') && (IMPLEMENTED_FORMATS as readonly string[]).includes(p.key));
  const source = enabledPlatforms.value.length ? capable.filter((p) => enabledPlatforms.value.includes(p.key)) : capable;
  const list = (source.length ? source : capable).map((p) => ({
    key: p.key,
    label: `${p.label}${p.key === 'wechat' ? '长文' : '图文'}`,
  }));
  return list;
});
const themes = [
  { key: 'classic_blue', label: '经典蓝', color: '#1f5f9e' },
  { key: 'book_purple', label: '书卷紫', color: '#843d60' },
  { key: 'fresh_green', label: '清爽绿', color: '#287457' },
  { key: 'warm_magazine', label: '暖色杂志', color: '#b3653a' },
  { key: 'minimal_black_gold', label: '极简黑金', color: '#1b1824' },
];

/** 图卡场景三件套：工作台有效场景（platform_config.scene.image 收窄 + 旧 repurpose 规则作默认值），切模型时按 configForScene 收窄 */
const imageScene = SCENE_CONFIG.image;
const customModels = ref<CustomModelDef[]>([]);
const repurposeRules = computed(() => workspaceSettings.value?.repurpose ?? {});
const imagePlatformConfig = computed(() => {
  const base: any = workspaceSettings.value?.platform_config ?? { enabledPlatforms: [], scene: {} };
  const rules = repurposeRules.value ?? {};
  const sc: any = { ...(base.scene?.image ?? {}) };
  sc.defaults = {
    ratio: sc.defaults?.ratio ?? rules.ratios?.[0],
    resolution: sc.defaults?.resolution ?? rules.resolution,
    model: sc.defaults?.model ?? rules.model,
  };
  return { ...base, scene: { ...(base.scene ?? {}), image: sc } };
});
const imageEff = computed(() => effectiveScene('image', imagePlatformConfig.value, customModels.value));
const imageRatioOptions = computed(() => imageEff.value.ratios.map((r) => ({ key: r, label: r, ratio: r })));
const imageModelOptions = computed(() =>
  imageEff.value.models.map((m) => {
    const def = resolveModelDef(m, customModels.value);
    return { key: m, label: def ? def.label : modelLabel(m), custom: def ? (def as any).builtin === false : false };
  }),
);
const imageRatio = ref<RatioKey>(imageEff.value.defaults.ratio as RatioKey);
const imageResolution = ref<ResolutionKey>(imageEff.value.defaults.resolution as ResolutionKey);
const imageModel = ref<ModelKey>(imageEff.value.defaults.model as ModelKey);
const imageTouched = ref(false);
const imageResolutionOptions = computed(() => {
  const narrowed = configForScene('image', imageModel.value, customModels.value).resolutions.image ?? [];
  const allowed = narrowed.filter((r) => (imageEff.value.resolutions.image ?? []).includes(r));
  const keys = allowed.length ? allowed : (imageEff.value.resolutions.image ?? []);
  return keys.map((r) => ({ key: r, label: resolutionLabel(r, 'image') }));
});
const pickImageModel = (m: ModelKey) => {
  imageTouched.value = true;
  imageModel.value = m;
  const narrowed = configForScene('image', m, customModels.value);
  const allowedRatios = narrowed.ratios.filter((r) => imageEff.value.ratios.includes(r));
  const ratios = allowedRatios.length ? allowedRatios : imageEff.value.ratios;
  if (ratios.length && !(ratios as readonly string[]).includes(imageRatio.value)) imageRatio.value = ratios[0];
  const allowedRes = (narrowed.resolutions.image ?? []).filter((r) => (imageEff.value.resolutions.image ?? []).includes(r));
  const res = allowedRes.length ? allowedRes : (imageEff.value.resolutions.image ?? []);
  if (res.length && !(res as readonly string[]).includes(imageResolution.value)) imageResolution.value = res[0];
};
watch(imageEff, (eff) => {
  if (imageTouched.value) return;
  if ((eff.ratios as readonly string[]).includes(eff.defaults.ratio)) imageRatio.value = eff.defaults.ratio;
  if ((eff.resolutions.image ?? []).includes(eff.defaults.resolution)) imageResolution.value = eff.defaults.resolution;
  if (eff.models.includes(eff.defaults.model)) imageModel.value = eff.defaults.model;
}, { immediate: true });

const format = ref('wechat');
const articleType = ref('auto');
const requirements = ref('');
const pickedContent = ref('');
const theme = ref('book_purple');
const contents = ref<any[]>([]);
const records = ref<any[]>([]);
const recordsLoading = ref(false);
const showRecordsSkeleton = useDeferredLoading(recordsLoading);
const result = ref<any>(null);
const resultHtml = ref('');
const quote = ref<any>(null);
const busy = ref(false);

const themeLabel = computed(() => themes.find((t) => t.key === theme.value)?.label ?? '书卷紫');
/** 图卡数量来自工作台规则 image_count（未配回落 3） */
const imageCount = computed(() => {
  const n = Number(repurposeRules.value?.image_count ?? 3);
  return Math.max(1, Math.min(12, Number.isFinite(n) ? n : 3));
});

/** 一稿多吃的默认产出 / 主题色来自工作台规则；用户手点后不再覆盖 */
const themeMap: Record<string, string> = { plum: 'book_purple', blue: 'classic_blue', green: 'fresh_green', amber: 'warm_magazine' };
/** 存量规则别名归一统一走 catalog（xhs → xiaohongshu） */
const normalizeFormat = (key: string) => normalizePlatform(key);
const ruleTouched = ref(false);
const pickFormat = (k: string) => {
  ruleTouched.value = true;
  format.value = k;
};
watch(repurposeRules, (r) => {
  if (ruleTouched.value || !r) return;
  const firstFormat = normalizeFormat(r.formats?.[0] ?? '');
  if (formats.value.some((f) => f.key === firstFormat)) format.value = firstFormat;
  const mapped = themeMap[r.theme];
  if (mapped) theme.value = mapped;
  if (r.article_type) articleType.value = r.article_type;
}, { immediate: true, deep: true });

const statusLabel = (s: string) => ({ success: '已完成', running: '生成中', failed: '失败', refunded: '已退分' } as Record<string, string>)[s] ?? s;

const loadContents = async () => {
  const ws = await ensureWorkspace();
  const id = ws?.id;
  if (!id) return;
  try { contents.value = await api.get(`/workspaces/${id}/contents`); } catch { contents.value = []; }
  if (!pickedContent.value && contents.value.length) pickedContent.value = contents.value[0].id;
};

const refreshQuote = async () => {
  const ws = await ensureWorkspace();
  const id = ws?.id;
  if (!id) return;
  try { quote.value = await api.post(`/workspaces/${id}/repurpose/quote`, { format: format.value, article_type: articleType.value }); } catch { quote.value = null; }
};

const loadRecords = async () => {
  const ws = await ensureWorkspace();
  const id = ws?.id;
  if (!id) return;
  recordsLoading.value = true;
  try { records.value = await api.get(`/workspaces/${id}/repurpose`); } catch { records.value = []; }
  finally { recordsLoading.value = false; }
};

const load = async () => {
  busy.value = true;
  const ws = await ensureWorkspace();
  const id = ws?.id;
  const loadConfig = async () => {
    if (!id) return;
    try { await loadWorkspaceSettings(id); } catch { /* 规则加载失败时回落目录全集 */ }
    try {
      const list = await api.get<any>(`/workspaces/${id}/models`);
      customModels.value = Array.isArray(list?.custom) ? list.custom : [];
    } catch { /* 模型列表加载失败不阻塞 */ }
  };
  await Promise.all([loadContents(), loadRecords(), refreshQuote(), loadConfig()]);
  busy.value = false;
};

const renderPreview = async () => {
  const id = workspace.value?.id;
  if (!id || !result.value?.id) return;
  try {
    const res = await fetch(`http://localhost:3101/api/workspaces/${id}/repurpose/${result.value.id}/preview?theme=${theme.value}`, { credentials: 'include' });
    resultHtml.value = await res.text();
  } catch {
    resultHtml.value = `<pre>${result.value.body ?? ''}</pre>`;
  }
};

const pickTheme = async (key: string) => {
  theme.value = key;
  await renderPreview();
};

const generate = async () => {
  const ws = await ensureWorkspace();
  const id = ws?.id;
  if (!id) return;
  busy.value = true;
  try {
    const res = await api.post(`/workspaces/${id}/repurpose`, {
      format: format.value,
      content_id: pickedContent.value,
      article_type: articleType.value,
      requirements: requirements.value,
      images: format.value === 'wechat' ? imageCount.value : 0,
      ...(format.value === 'xiaohongshu' ? { cards: imageCount.value, ratio: imageRatio.value, resolution: imageResolution.value, model: imageModel.value } : {}),
    });
    await pollJob(id, res.job_id, {
      interval: 400,
      maxAttempts: 60,
      onSuccess: async (job) => {
        const outId = job.result?.output_id ?? job.result?.id;
        if (outId) {
          result.value = await api.get(`/workspaces/${id}/repurpose/${outId}`);
        } else {
          result.value = job.result?.repurpose ?? job.result;
        }
        await renderPreview();
        notify(`已生成 · 消耗 ${job.credits} 积分`);
      },
      onFailure: (job) => notify(job?.error ?? '生成失败，积分已退回'),
      onTimeout: () => notify('生成超时，可在任务与成果里查看'),
    });
    await loadRecords();
  } catch (e: any) {
    notify(e.message ?? '生成失败');
  } finally {
    busy.value = false;
  }
};

const openRecord = async (r: any) => {
  try {
    result.value = await api.get(`/workspaces/${workspace.value?.id}/repurpose/${r.id}`);
    theme.value = result.value?.theme ?? 'book_purple';
    await renderPreview();
  } catch (e: any) {
    notify(e.message ?? '加载失败');
  }
};

const copyHtml = async () => {
  try {
    await navigator.clipboard.writeText(resultHtml.value);
    notify('已复制，可粘贴到公众号编辑器');
  } catch {
    notify('复制失败，可改用下载 HTML');
  }
};

const downloadHtml = () => {
  const blob = new Blob([resultHtml.value], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${result.value?.title ?? '公众号长文'}.html`;
  a.click();
  URL.revokeObjectURL(url);
};

watch([format, articleType], refreshQuote);
watch(() => workspace.value?.id, load);
onMounted(load);
</script>
