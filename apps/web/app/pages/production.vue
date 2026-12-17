<template>
  <div class="page-stack">
    <PageHeader eyebrow="STAGE 03 · 成片" title="成片" :description="`把定稿口播稿交给本机流水线，自动配音、打轴、按段落拼画面，输出 ${videoRatioKeys.join('、')} 共 ${videoRatioKeys.length} 种画幅成片。`">
      <template #actions>
        <Button size="sm" variant="outline" @click="skillPickerOpen = true">
          <Sparkles class="h-3.5 w-3.5" />
          技能
          <span class="font-mono text-[10.5px] opacity-70">{{ mountedSkillCount }}</span>
        </Button>
        <ScopeBadge scope="workspace" /><Button size="sm" @click="reload(true)">刷新列表</Button>
      </template>
    </PageHeader>

    <SkillQuickPicker v-model="skillPickerOpen" surface="production" />

    <div v-if="sourceBadge" class="flex flex-wrap items-center gap-2 rounded-[10px] border border-accent/30 bg-accent/8 px-3 py-2 text-[12px]" data-source-badge>
      <Badge tone="accent">来源 · {{ sourceBadge }}</Badge>
      <span class="text-muted">已带入口播稿与标题，可直接改后生成。</span>
    </div>

    <StageNotice v-if="!stageOn" index="03" label="成片" />

    <div class="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div class="grid content-start gap-4">
        <Panel title="新建成片" description="口播稿按空行或换行拆段，每段单独配音并生成画面。">
          <div class="grid gap-3">
            <Label label="标题（可选）">
              <Input v-model="form.title" maxlength="80" placeholder="留空则取口播稿第一行" smart target-id="production.title" field-hint="成片标题" ai-mode="polish" />
            </Label>
            <Label label="口播稿">
              <Textarea v-model="form.script" rows="9" maxlength="16000" placeholder="粘贴定稿口播稿，空行分段。例如：&#10;&#10;大家好，今天聊聊……&#10;&#10;第一点，……" smart target-id="production.body" field-hint="定稿口播稿" ai-mode="polish" />
            </Label>
            <Label label="画幅">
              <Segmented :model-value="form.ratio" :options="ratioOptions" @update:model-value="pickRatio($event as string)" />
            </Label>
            <Label label="清晰度">
              <Segmented :model-value="form.resolution" :options="resolutionOptions" @update:model-value="pickResolution($event as string)" />
            </Label>
            <Label label="模型">
              <Select :model-value="form.model" @update:model-value="pickModel($event as ModelKey)">
                <optgroup label="内置">
                  <option v-for="m in modelOptions.filter((x) => !x.custom)" :key="m.key" :value="m.key">{{ m.label }}</option>
                </optgroup>
                <optgroup v-if="modelOptions.some((x) => x.custom)" label="自定义与桥接">
                  <option v-for="m in modelOptions.filter((x) => x.custom)" :key="m.key" :value="m.key">{{ m.label }}{{ m.hint ? `（${m.hint}）` : '' }}</option>
                </optgroup>
              </Select>
              <p class="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                桥接与自带 Key 的模型在「资源 › 模型管理」里增删；这里只列当前可用的。
              </p>
            </Label>
            <Label label="音色">
              <Select v-model="form.voice" @change="voiceTouched = true">
                <option v-for="v in voiceOptions" :key="v.value" :value="v.value">{{ v.label }}</option>
              </Select>
            </Label>
            <p class="text-[11px] leading-relaxed text-muted">本机 macOS say 合成语音；声音不可用时自动降级为静音并在结果里标注。</p>
            <Button variant="primary" size="lg" class="w-fit" :disabled="busy || !form.script.trim()" @click="submit">
              {{ busy ? '提交中…' : '生成成片' }}
            </Button>
          </div>
        </Panel>

        <Panel title="产出说明" description="当前为本地合成：渐变背景 + 中文字幕烧录 + 缓慢推近动效。">
          <ul class="grid gap-1.5 text-[12px] leading-relaxed text-muted">
            <li>· 每段口播生成独立静态画面，zoompan 缓慢推近后总装。</li>
            <li>· 同时输出 .srt 字幕文件，可下载后二次剪辑复用。</li>
            <li>· 视频仅存于当前工作台目录，支持在线预览与下载。</li>
          </ul>
        </Panel>
      </div>

      <Panel title="成片任务" description="生成在后台异步进行，进行中任务会自动刷新状态与进度。">
        <template #actions><Badge tone="muted">{{ jobs.length }} 个任务</Badge></template>

        <SkeletonRows v-if="showListSkeleton" :count="4" />
        <template v-else>
          <div v-if="error" class="rounded-[10px] border border-destructive/30 bg-destructive/8 px-3 py-2 text-[12px] text-destructive">{{ error }}</div>
          <div v-else-if="jobs.length" class="grid gap-3">
            <article v-for="job in jobs" :key="job.id" class="grid gap-2.5 rounded-[12px] border border-border p-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="grid min-w-0 gap-0.5">
                  <strong class="truncate text-[13.5px] font-semibold">{{ job.title }}</strong>
                  <small class="text-[11px] text-muted">{{ job.ratio }}<template v-if="job.resolution"> · {{ job.resolution }}</template><template v-if="job.model"> · {{ job.model }}</template> · {{ voiceLabel(job.voice) }} · {{ fmtTime(job.created_at) }}</small>
                </div>
                <div class="flex items-center gap-1.5">
                  <Badge :tone="statusTone(job.status)">{{ statusLabel(job.status) }}</Badge>
                  <Button size="sm" variant="ghost" :disabled="busy" @click="removeJob(job)"><Trash2 class="h-3.5 w-3.5" />删除</Button>
                </div>
              </div>

              <div v-if="job.status === 'running' || job.status === 'queued'" class="grid gap-1">
                <div class="h-1.5 overflow-hidden rounded-full bg-secondary">
                  <div class="h-full rounded-full bg-primary transition-all" :style="{ width: `${job.progress}%` }" />
                </div>
                <small class="text-[11px] text-muted">{{ job.status === 'queued' ? '排队中' : `合成中 ${job.progress}%` }}</small>
              </div>

              <div v-if="job.error" class="rounded-[8px] border border-destructive/30 bg-destructive/8 px-2.5 py-1.5 text-[11.5px] text-destructive">{{ job.error }}</div>
              <div v-if="job.result?.warnings?.length" class="rounded-[8px] border border-border bg-secondary/40 px-2.5 py-1.5 text-[11px] text-muted">
                {{ job.result.warnings.join('；') }}
              </div>

              <div v-if="job.status === 'success' && job.output_url" class="flex flex-wrap gap-3 items-start rounded-[10px] border border-border bg-secondary/20 p-2.5">
                <video :src="job.output_url" controls preload="metadata" class="w-full max-w-[280px] rounded-[8px] bg-black" />
                <div class="grid flex-1 content-start gap-2">
                  <small class="text-[11px] text-muted">{{ job.result?.duration }} 秒 · {{ job.result?.segments }} 段 · {{ fmtSize(job.result?.size) }}</small>
                  <div class="flex flex-wrap gap-1.5">
                    <Button size="sm" as="a" :href="job.output_url" download><Download class="h-3.5 w-3.5" />下载 MP4</Button>
                    <Button v-if="job.srt_url" size="sm" as="a" :href="job.srt_url" download><Download class="h-3.5 w-3.5" />下载字幕</Button>
                  </div>
                </div>
              </div>
            </article>
          </div>
          <Empty v-else mark="片" title="还没有成片任务" description="左侧填入口播稿，选择画幅与音色，点击「生成成片」即可开始。" />
        </template>
      </Panel>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Download, Sparkles, Trash2 } from 'lucide-vue-next';
import {
  SCENE_CONFIG,
  configForScene,
  effectiveScene,
  normalizeRatio,
  resolutionLabel,
  modelLabel,
  resolveModelDef,
  type CustomModelDef,
  type ModelKey,
  type RatioKey,
  type ResolutionKey,
} from '~/constants/catalog';

useHead({ title: `成片 · ${useAppConfig().brand.name}` });

const api = useApi();
const workspace = useWorkspace();
const route = useRoute();
const settingsCache = useWorkspaceSettings();
const customModels = ref<CustomModelDef[]>([]);

/** 工作台有效场景：目录全集 ∩ platform_config.scene 收窄；缺省取工作台默认值 */
const platformConfig = computed(() => settingsCache.value[workspace.value?.id ?? '']?.platform_config ?? null);
const videoEff = computed(() => effectiveScene('video', platformConfig.value, customModels.value));
const videoScene = SCENE_CONFIG.video;
const videoRatioKeys = computed(() => videoEff.value.ratios);
/** 场景选项一律从工作台有效场景派生，禁止在页面手写比例/清晰度/模型 */
const ratioOptions = computed(() => videoEff.value.ratios.map((r) => ({ key: r, label: r, ratio: r })));
const resolutionOptions = computed(() =>
  (videoEff.value.resolutions.video ?? []).map((r) => ({ key: r, label: resolutionLabel(r, 'video') })),
);
/**
 * hint 用来在「自定义与桥接」分组里标明来源：桥接模型带上 provider（codex / opencode），
 * 让用户一眼看出这条走的是本机 agent、不是站内内置通道。自建模型给「自建」。
 */
const modelOptions = computed(() =>
  videoEff.value.models.map((m) => {
    const def = resolveModelDef(m, customModels.value);
    const custom = def ? (def as any).builtin === false : false;
    const provider = String((def as any)?.provider ?? '');
    const hint = !custom ? '' : provider && !['jimeng', ''].includes(provider) ? provider : '自建';
    return { key: m, label: def ? def.label : modelLabel(m), custom, hint };
  }),
);

/** 来源 query：job=任务回看 / content=成稿 / topic=选题 / source=入口 / sentence=一句话成片 */
const sourceQuery = computed(() => ({
  job: String(route.query.job ?? ''),
  content: String(route.query.content ?? ''),
  topic: String(route.query.topic ?? ''),
  source: String(route.query.source ?? ''),
  title: String(route.query.title ?? ''),
}));
const sourceBadge = computed(() => {
  const s = sourceQuery.value.source;
  if (s === 'topic' || sourceQuery.value.topic) return '选题';
  if (s === 'sentence' || s === 'copilot') return '一句话成片';
  if (s === 'writing' || s === 'content' || sourceQuery.value.content) return '成稿';
  if (s === 'job' || sourceQuery.value.job) return '成片任务';
  return '';
});
const sourceType = computed(() => {
  if (sourceQuery.value.topic || sourceQuery.value.source === 'topic') return 'topic';
  if (sourceQuery.value.source === 'sentence' || sourceQuery.value.source === 'copilot') return 'sentence';
  if (sourceQuery.value.content || sourceQuery.value.source === 'writing' || sourceQuery.value.source === 'content') return 'content';
  return '';
});

/* 环节技能入口：只读当前环节已挂载且已启用的技能数 */
const skillApi = useSkills();
const skillPickerOpen = ref(false);
const mountedSkillCount = ref(0);
const loadSkillCount = async () => {
  try {
    mountedSkillCount.value = ((await skillApi.list('production')).skills ?? []).filter((s) => s.enabled).length;
  } catch {
    mountedSkillCount.value = 0;
  }
};
onMounted(loadSkillCount);
const stageOn = computed(() => stageEnabled('production'));

interface Job {
  id: string;
  title: string;
  status: 'queued' | 'running' | 'success' | 'failed';
  progress: number;
  ratio: string;
  resolution?: string;
  model?: string;
  voice: string;
  source_id?: string;
  output_name?: string;
  srt_name?: string;
  output_url?: string;
  srt_url?: string;
  error?: string;
  result?: { duration?: number; segments?: number; size?: number; warnings?: string[]; error?: string } | null;
  created_at: string;
  updated_at: string;
}

/**
 * 音色一律从音色中心取，不在这里手写：
 * key 是 say 的完整音色名（带语言限定的要写全，裸 'Eddy' 会落到德语合成空音频）。
 * 接口没返回时 composable 会给内置兜底，下拉不会是空的。
 */
const tts = useTtsVoices();
const voiceOptions = computed(() => tts.selectable.value.map((v) => ({ value: v.key, label: v.label })));
const voiceLabel = tts.voiceLabel;

/** 表单默认值来自工作台有效场景（platform_config.scene.defaults）；URL ratio 预填仅在场景允许时生效 */
const initialRatioRaw = normalizeRatio(String(route.query.ratio ?? videoEff.value.defaults.ratio));
const form = reactive({
  title: '',
  script: '',
  ratio: (videoRatioKeys.value as readonly string[]).includes(initialRatioRaw) ? initialRatioRaw : (videoEff.value.defaults.ratio as RatioKey),
  resolution: videoEff.value.defaults.resolution as ResolutionKey,
  model: videoEff.value.defaults.model as ModelKey,
  // 初值取音色中心当前默认；onMounted 里 load 完会再对齐一次（接口可能还没回来）
  voice: tts.defaultVoice.value.key,
});
/** 用户手改后不再被规则覆盖 */
const ratioTouched = ref(false);
const resolutionTouched = ref(false);
const modelTouched = ref(false);
/** 切模型时按 configForScene 收窄可用比例/清晰度（再与工作台开放范围求交），非法当前值回落到第一项 */
const pickModel = (m: ModelKey) => {
  modelTouched.value = true;
  form.model = m;
  const narrowed = configForScene('video', m, customModels.value);
  const allowedRatios = narrowed.ratios.filter((r) => videoEff.value.ratios.includes(r));
  const ratios = allowedRatios.length ? allowedRatios : videoEff.value.ratios;
  if (ratios.length && !(ratios as readonly string[]).includes(form.ratio)) form.ratio = ratios[0];
  const allowedRes = (narrowed.resolutions.video ?? []).filter((r) => (videoEff.value.resolutions.video ?? []).includes(r));
  const res = allowedRes.length ? allowedRes : (videoEff.value.resolutions.video ?? []);
  if (res.length && !(res as readonly string[]).includes(form.resolution)) form.resolution = res[0];
};
watch(() => form.model, (m) => { if (m) pickModel(m as ModelKey); });
const pickRatio = (v: string) => {
  ratioTouched.value = true;
  form.ratio = v as RatioKey;
};
const pickResolution = (v: string) => {
  resolutionTouched.value = true;
  form.resolution = v as ResolutionKey;
};
/** 规则或模型列表变化时，未手改的字段回填为有效场景默认值 */
watch(videoEff, (eff) => {
  if (!ratioTouched.value && (eff.ratios as readonly string[]).includes(eff.defaults.ratio)) form.ratio = eff.defaults.ratio;
  if (!resolutionTouched.value && (eff.resolutions.video ?? []).includes(eff.defaults.resolution)) form.resolution = eff.defaults.resolution;
  if (!modelTouched.value && eff.models.includes(eff.defaults.model)) form.model = eff.defaults.model;
});
const loadSceneConfig = async () => {
  const id = workspace.value?.id ?? (await ensureWorkspace())?.id;
  if (!id) return;
  try {
    await loadWorkspaceSettings(id);
  } catch { /* 规则加载失败时回落目录全集 */ }
  try {
    const list = await api.get<any>(`/workspaces/${id}/models`);
    customModels.value = Array.isArray(list?.custom) ? list.custom : [];
  } catch { /* 模型列表加载失败不阻塞 */ }
};
const jobs = ref<Job[]>([]);
const listLoading = ref(false);
const busy = ref(false);
const error = ref('');
const showListSkeleton = useDeferredLoading(listLoading);

const fmtTime = (s?: string) => (s ? new Date(s).toLocaleString('zh-CN', { hour12: false }) : '');
const fmtSize = (n?: number) => (n ? `${(n / 1024).toFixed(1)} KB` : '');
const statusLabel = (s: Job['status']) => ({ queued: '排队中', running: '合成中', success: '已完成', failed: '失败' })[s] ?? s;
const statusTone = (s: Job['status']): 'accent' | 'muted' | 'success' | 'danger' =>
  ({ queued: 'muted', running: 'accent', success: 'success', failed: 'danger' } as const)[s] ?? 'muted';

async function reload(force = false) {
  const id = workspace.value?.id ?? (await ensureWorkspace())?.id;
  if (!id) return;
  if (force) listLoading.value = true;
  try {
    jobs.value = await api.get<Job[]>(`/workspaces/${id}/production/jobs`);
    error.value = '';
  } catch (e) {
    error.value = e instanceof Error ? e.message : '任务列表加载失败';
  } finally {
    listLoading.value = false;
  }
}

async function submit() {
  const script = form.script.trim();
  if (!script) return;
  const id = workspace.value?.id ?? (await ensureWorkspace())?.id;
  if (!id) return;
  busy.value = true;
  error.value = '';
  try {
    const job = await api.post<Job>(`/workspaces/${id}/production/jobs`, {
      script,
      title: form.title.trim(),
      ratio: form.ratio,
      resolution: form.resolution,
      model: form.model,
      voice: form.voice,
      source_id: sourceQuery.value.job || sourceQuery.value.content || sourceQuery.value.topic || undefined,
      source_type: sourceType.value || undefined,
      content_id: sourceQuery.value.content || undefined,
      topic_id: sourceQuery.value.topic || undefined,
    });
    jobs.value = [job, ...jobs.value];
    form.script = '';
    form.title = '';
    notify('成片任务已提交，正在后台合成');
    await reload();
  } catch (e) {
    error.value = e instanceof Error ? e.message : '提交失败';
  } finally {
    busy.value = false;
  }
}

async function removeJob(job: Job) {
  const id = workspace.value?.id ?? (await ensureWorkspace())?.id;
  if (!id) return;
  busy.value = true;
  try {
    await api.del(`/workspaces/${id}/production/jobs/${job.id}`);
    jobs.value = jobs.value.filter((j) => j.id !== job.id);
    notify('已删除成片任务及产物');
  } catch (e) {
    error.value = e instanceof Error ? e.message : '删除失败';
  } finally {
    busy.value = false;
  }
}

/** URL 带 content/source 时拉详情预填口播稿；job 参数用于回看角标，内容详情优先按 content_id */
async function prefillFromRoute() {
  const wsId = workspace.value?.id ?? (await ensureWorkspace())?.id;
  if (!wsId) return;
  const q = sourceQuery.value;
  if (q.title && !form.title) form.title = q.title;
  const id = q.content || (q.source === 'content' || q.source === 'writing' ? q.job : '');
  if (!id) return;
  try {
    const detail: any = await api.get(`/workspaces/${wsId}/contents/${encodeURIComponent(id)}`);
    form.title = String(detail?.title ?? form.title ?? '').slice(0, 80);
    form.script = String(detail?.body ?? detail?.script ?? '');
  } catch {
    // 带参但详情取不到时，保留 URL 上的标题，稿件由用户手动粘贴
  }
}

/** 音色：加载后把表单对齐到工作台默认音色（用户没手动选过才覆盖） */
const voiceTouched = ref(false);
const loadVoices = async () => {
  await tts.load(workspace.value?.id ?? '');
  if (!voiceTouched.value) form.voice = tts.defaultVoice.value.key;
};

let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  void loadSceneConfig();
  void loadVoices();
  void prefillFromRoute();
  void reload();
  timer = setInterval(() => {
    if (jobs.value.some((j) => j.status === 'queued' || j.status === 'running')) void reload();
  }, 3000);
});
onUnmounted(() => { if (timer) clearInterval(timer); });
</script>
