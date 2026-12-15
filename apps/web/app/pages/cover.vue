<template>
  <div class="page-stack">
    <PageHeader title="视频封面" description="从口播文稿或 MP4 提炼标题，选人物和画幅，生成后可修改或下载。" />

    <StageNotice v-if="!stageOn" index="04" label="视频封面" />

    <form class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,460px)]" novalidate @submit.prevent="generate">
      <div class="grid content-start gap-3">
        <fieldset class="grid gap-3 rounded-[12px] border border-border bg-card px-4 py-4 sm:px-5">
          <legend class="px-1 text-[14px] font-semibold">内容参考</legend>
          <p class="text-[11.5px] leading-relaxed text-muted">选已保存的稿件，或直接粘贴本期文稿；MP4 可选，只上传视频时读取开头最多 90 秒口播。</p>

          <div class="grid gap-1.5 text-[12px] font-medium text-muted-foreground">
            <label for="cover-content">母稿</label>
            <Select v-model="pickedContent">
              <option value="">不导入，使用下方粘贴文稿</option>
              <option v-for="c in contents" :key="c.id" :value="c.id">{{ c.title }}</option>
            </Select>
          </div>
          <p v-if="pickedContent" class="rounded-[8px] bg-selected/40 px-2.5 py-1.5 text-[11.5px] text-muted" data-script-source>
            已带入「{{ contents.find((c) => c.id === pickedContent)?.title ?? '母稿' }}」正文，生成标题与封面都以这份文稿为准。
          </p>

          <div class="grid gap-1.5 text-[12px] font-medium text-muted-foreground">
            <label for="cover-script">本期文稿 <span class="text-[11px] font-normal text-muted">（必填其一：选母稿或粘贴文稿 · {{ resolvedScript.length }} 字）</span></label>
            <Textarea v-model="scriptText" rows="7" maxlength="16000" placeholder="粘贴本期口播全文" smart target-id="cover.script" field-hint="封面用文稿" ai-mode="shorten" @input="scriptError = ''" />
            <p v-if="scriptError" class="text-[11.5px] text-danger" role="alert" data-cover-script-error>{{ scriptError }}</p>
          </div>

          <div class="grid gap-1.5 text-[12px] font-medium text-muted-foreground">
            <label for="cover-video">上传 MP4（可选）</label>
            <input
              id="cover-video"
              ref="videoInput"
              type="file"
              accept="video/mp4"
              class="block w-full max-w-sm rounded-[8px] border border-border bg-background px-2.5 py-1.5 text-[11.5px] file:mr-2 file:rounded-lg file:border file:border-border file:bg-secondary file:px-2 file:py-1"
            />
            <p class="text-[11px] font-normal text-muted">只上传视频、不填文稿时，读取开头最多 90 秒口播。</p>
          </div>
        </fieldset>

        <fieldset class="grid gap-3 rounded-[12px] border border-border bg-card px-4 py-4 sm:px-5">
          <legend class="px-1 text-[14px] font-semibold">封面标题</legend>
          <p class="text-[11.5px] leading-relaxed text-muted">可以自己写主标题，也可以让 AI 从文稿里挑 5 个短标题再选一个。</p>

          <div class="grid gap-1.5 text-[12px] font-medium text-muted-foreground">
            <label for="cover-title">主标题 <span class="text-[11px] font-normal text-muted">（{{ titleMode === 'ai' ? 'AI 生成后默认选中第一条，可改选' : '建议 12~20 字，最多 40 字' }}）</span></label>
            <Segmented v-model="titleMode" :options="[{ key: 'ai', label: 'AI 出标题' }, { key: 'self', label: '自己写' }]" />
            <Input v-model="coverTitle" maxlength="40" placeholder="写一个 12~20 字的主标题" smart target-id="cover.title" field-hint="封面主标题" ai-mode="shorten" @input="titleError = ''" />
            <p v-if="titleError" class="text-[11.5px] text-danger" role="alert" data-cover-title-error>{{ titleError }}</p>
            <div v-if="titleMode === 'ai'" class="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" :disabled="titleBusy || !resolvedScript.trim()" @click="genTitles">{{ titleBusy ? '生成中…' : '生成标题方案' }}</Button>
              <span v-if="!resolvedScript.trim()" class="text-[11px] text-muted">先在上方填入文稿，才能生成标题。</span>
            </div>
          </div>

          <div v-if="titles.length" class="grid gap-1.5">
            <p class="text-[11.5px] font-medium text-muted">候选标题（选一个作为主标题）</p>
            <label v-for="t in titles" :key="t" class="flex cursor-pointer items-start gap-2 rounded-[10px] border border-border px-3 py-2 text-[12.5px]" :class="coverTitle === t && 'border-accent bg-selected'">
              <input v-model="coverTitle" type="radio" :value="t" class="mt-0.5 accent-[var(--accent)]" /><span class="leading-snug">{{ t }}</span>
            </label>
          </div>

          <div class="grid gap-1.5 text-[12px] font-medium text-muted-foreground">
            <label for="cover-focus">指定画面重点（可选）</label>
            <Textarea v-model="focus" rows="2" maxlength="160" placeholder="例如：人物在左侧，右侧留出大字空间" smart target-id="cover.focus" field-hint="画面重点" ai-mode="polish" />
          </div>
        </fieldset>

        <fieldset class="grid gap-3 rounded-[12px] border border-border bg-card px-4 py-4 sm:px-5">
          <legend class="px-1 text-[14px] font-semibold">画面与形象</legend>

          <div class="grid gap-1.5 text-[12px] font-medium text-muted-foreground">
            <span>人物形象</span>
            <div class="flex flex-wrap gap-2">
              <Button type="button" size="sm" @click="portraitInput?.click()">上传照片</Button>
              <Button v-if="portraits.length" type="button" size="sm" variant="outline" @click="pickPortrait = portraits[0]?.name">选择历史人物：{{ portraits[0]?.name }}</Button>
              <Button v-if="pickPortrait" type="button" size="sm" variant="ghost" @click="pickPortrait = ''">清除</Button>
            </div>
            <p class="text-[11px] font-normal text-muted">选一张人物照片；不传则由出图服务按标题设计画面。</p>
          </div>
          <input ref="portraitInput" type="file" accept="image/*" class="hidden" @change="onPortrait" />
          <p v-if="pickPortrait" class="text-[11.5px] font-semibold text-accent">已选：{{ pickPortrait }}</p>

          <div class="grid gap-1.5 text-[12px] font-medium text-muted-foreground">
            <span id="cover-ratio-label">封面画幅</span>
            <Segmented :model-value="ratio" :options="ratioOptions" aria-labelledby="cover-ratio-label" @update:model-value="pickRatio" />
            <p class="text-[11px] font-normal text-muted">从工作台统一比例目录派生，规则里的旧值自动归一。</p>
          </div>

          <div class="grid gap-3 sm:grid-cols-2">
            <Label label="清晰度">
              <Segmented v-model="resolution" :options="resolutionOptions" />
            </Label>
            <Label label="出图模型">
              <Select :model-value="model" @update:model-value="pickModel($event as ModelKey)">
                <option v-for="m in modelOptions" :key="m.key" :value="m.key">{{ m.label }}</option>
              </Select>
            </Label>
          </div>
          <p class="text-[11px] font-normal text-muted">选视频模型时用视频清晰度档（智能/480P/720P/1080P），选图片模型时用图片清晰度档（智能/1.5K/2K/3K）。</p>
        </fieldset>

        <div class="flex flex-wrap items-center gap-3 rounded-[12px] border border-border bg-card px-4 py-3">
          <Button type="submit" variant="primary" size="lg" :disabled="busy">{{ busy ? '生成中…' : `生成封面 · ${quote?.credits ?? 4} 积分` }}</Button>
          <p class="text-[11.5px] text-muted">生成会先设计构图，再打开出图确认。</p>
        </div>
      </div>

      <section aria-label="封面结果" class="grid content-start gap-3 rounded-[12px] border border-border bg-card px-4 py-4 sm:px-5">
        <div class="grid gap-0.5">
          <h2 class="text-[14px] font-semibold">封面结果</h2>
          <p class="text-[11.5px] text-muted">生成后的封面在此预览与下载。</p>
        </div>
        <SkeletonCards v-if="showCoversSkeleton" :count="2" :ratio="ratio" />
        <template v-else>
          <div v-if="covers.length" class="grid gap-3">
            <article v-for="c in covers" :key="c.id" class="grid gap-2 rounded-[12px] border border-border p-3">
              <div class="mx-auto grid w-full max-w-[240px] place-items-center rounded-[10px] bg-gradient-to-br from-accent/15 to-selected" :class="aspectClass(normalizeRatio(String(c.ratio ?? '')))">
                <div class="grid gap-1 px-4 text-center">
                  <strong class="font-serif text-[15px] font-bold leading-snug">{{ c.title }}</strong>
                  <small class="text-[11px] text-muted">{{ c.focus || '封面构图已生成' }}</small>
                </div>
              </div>
              <div class="flex flex-wrap gap-1.5">
                <Badge tone="muted">{{ c.ratio }} · {{ ratioPixels(c.ratio) }}<template v-if="c.resolution"> · {{ c.resolution }}</template><template v-if="c.model"> · {{ c.model }}</template></Badge>
                <Button size="sm" @click="notify('演示环境封面为本地渲染，下载功能待接入生图服务')">下载</Button>
              </div>
            </article>
          </div>
          <Empty v-else mark="封" title="还没有生成封面" description="左侧选好内容参考、标题、人物与画幅后，点击「生成封面」。" />
        </template>
      </section>
    </form>
  </div>
</template>

<script setup lang="ts">
import {
  SCENE_CONFIG,
  configForScene,
  DEFAULT_COVER_RATIO,
  RATIOS,
  MODELS,
  aspectClass,
  normalizeRatio,
  ratioLabel,
  modelLabel,
  resolutionLabel,
  type ModelKey,
  type RatioKey,
  type ResolutionKey,
} from '~/constants/catalog';

const coverScene = SCENE_CONFIG.cover;
/** 封面清晰度按当前模型所属媒体切换；默认取图片档 */
const resolution = ref<ResolutionKey>(coverScene.defaults.resolution as ResolutionKey);
const resolutionOptions = computed(() => {
  const media = (MODELS.find((m) => m.key === model.value)?.usage ?? 'image') as 'video' | 'image';
  const keys = coverScene.resolutions[media] ?? [];
  return keys.map((r) => ({ key: r, label: resolutionLabel(r, media) }));
});
const modelOptions = coverScene.models.map((m) => ({ key: m, label: modelLabel(m) }));
const model = ref<ModelKey>(coverScene.defaults.model as ModelKey);
const pickModel = (m: ModelKey) => {
  model.value = m;
  const media = (MODELS.find((x) => x.key === m)?.usage ?? 'image') as 'video' | 'image';
  const keys = configForScene('cover', m).resolutions[media] ?? [];
  if (keys.length && !(keys as readonly string[]).includes(resolution.value)) resolution.value = keys[0];
};

const api = useApi();
const stageOn = computed(() => stageEnabled('cover'));
const workspace = useWorkspace();

const videoInput = ref<HTMLInputElement>();
const portraitInput = ref<HTMLInputElement>();
const scriptText = ref('');
const pickedContent = ref('');
const titleMode = ref('ai');
const titles = ref<string[]>([]);
const coverTitle = ref('');
const focus = ref('');
/** 封面画幅统一从场景契约派生，规则旧值用 normalizeRatio 归一 */
const ratioOptions = coverScene.ratios.map((r) => ({ key: r, label: r, ratio: r }));
const ratio = ref<RatioKey>(DEFAULT_COVER_RATIO);
const scriptError = ref('');
const titleError = ref('');
const coverRules = computed(() => useWorkspaceSettings().value[workspace.value?.id ?? '']?.cover ?? {});
const ratioTouched = ref(false);
const pickRatio = (v: string) => {
  ratioTouched.value = true;
  ratio.value = normalizeRatio(String(v));
};
watch(coverRules, (r) => {
  if (ratioTouched.value) return;
  const first = r?.ratios?.[0];
  if (!first) return;
  const normalized = normalizeRatio(String(first));
  // 规则值必须落在封面可选集里，避免归一出 video-only 的比例
  if (ratioOptions.some((o) => o.key === normalized)) ratio.value = normalized;
}, { immediate: true, deep: true });
/** 内容参考与标题生成共用同一份文稿：选了母稿就以母稿正文为准 */
const resolvedScript = computed(() => {
  const pasted = String(scriptText.value ?? '').trim();
  return pasted || String((contents.value.find((c) => c.id === pickedContent.value) as any)?.body ?? '').trim();
});

const ratioPixels = (key: string) => {
  const r = RATIOS.find((x) => x.key === normalizeRatio(String(key ?? '')));
  return r ? `${r.width}×${r.height}` : ratioLabel(String(key ?? ''));
};

const pickPortrait = ref('');
const portraits = ref<any[]>([]);
const covers = ref<any[]>([]);
const contents = ref<any[]>([]);
const coversLoading = ref(false);
const showCoversSkeleton = useDeferredLoading(coversLoading);
const quote = ref<any>(null);
const busy = ref(false);
const titleBusy = ref(false);

const load = async () => {
  const ws = await ensureWorkspace();
  const id = ws?.id;
  if (!id) return;
  coversLoading.value = true;
  try {
    try { contents.value = await api.get(`/workspaces/${id}/contents`); } catch { contents.value = []; }
    try { covers.value = await api.get(`/workspaces/${id}/video-covers`); } catch { covers.value = []; }
    try { portraits.value = await api.get(`/workspaces/${id}/visual-studio/cover-portraits`); } catch { portraits.value = []; }
    try { quote.value = await api.post(`/workspaces/${id}/video-covers/quote`, {}); } catch { quote.value = { credits: 4 }; }
  } finally {
    coversLoading.value = false;
  }
};

const genTitles = async () => {
  const id = workspace.value?.id;
  const text = resolvedScript.value;
  if (!text) {
    scriptError.value = '先选母稿或粘贴文稿，才能生成标题。';
    return;
  }
  scriptError.value = '';
  titleBusy.value = true;
  try {
    const res = await api.post(`/workspaces/${id}/video-covers/titles`, { text, count: 5 });
    titles.value = (res.titles ?? []).map((t: any) => (typeof t === 'string' ? t : t.title));
    coverTitle.value = titles.value[0] ?? '';
    titleError.value = '';
  } catch (e: any) {
    notify(e.message ?? '生成标题失败');
  } finally {
    titleBusy.value = false;
  }
};

const waitJob = async (id: string, jobId: string) => {
  for (let i = 0; i < 40; i += 1) {
    await new Promise((r) => setTimeout(r, 350));
    try {
      const job = await api.get(`/workspaces/${id}/jobs/${jobId}`);
      if (job.status === 'success') return true;
      if (job.status === 'failed' || job.status === 'cancelled') {
        notify(job.error ?? '生成失败，积分已退回');
        return false;
      }
    } catch { /* retry */ }
  }
  notify('生成超时，可在任务与成果里查看');
  return false;
};

const onPortrait = (e: Event) => {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (file) pickPortrait.value = file.name;
};

const generate = async () => {
  const script = resolvedScript.value;
  scriptError.value = script ? '' : '选一份母稿或粘贴本期文稿。';
  titleError.value = String(coverTitle.value ?? '').trim() ? '' : '填一个主标题，或点「生成标题方案」。';
  if (!script || !String(coverTitle.value ?? '').trim()) return;
  const ws = await ensureWorkspace();
  const id = ws?.id;
  if (!id) return;
  busy.value = true;
  try {
    const res = await api.post(`/workspaces/${id}/video-covers`, {
      title: String(coverTitle.value).trim(),
      focus: focus.value,
      ratio: ratio.value,
      resolution: resolution.value,
      model: model.value,
      script,
      portrait: pickPortrait.value,
    });
    const ok = res.job_id ? await waitJob(id, res.job_id) : true;
    covers.value = await api.get(`/workspaces/${id}/video-covers`);
    if (ok) notify(`封面已生成 · 消耗 ${res.credits ?? 4} 积分`);
  } catch (e: any) {
    notify(e.message ?? '生成失败');
  } finally {
    busy.value = false;
  }
};

watch(() => workspace.value?.id, load);
onMounted(load);
</script>
