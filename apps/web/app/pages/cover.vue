<template>
  <div class="page-stack">
    <PageHeader title="视频封面" description="从口播文稿或 MP4 提炼标题，选人物和画幅，生成后可修改或下载。">
    </PageHeader>

    <StageNotice v-if="!stageOn" index="04" label="视频封面" />

    <div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,460px)]">
      <div class="grid content-start gap-4">
        <Panel title="内容参考">
          <div class="grid gap-3">
            <div class="grid gap-1.5 rounded-[10px] border border-dashed border-border px-3.5 py-4 text-center">
              <span class="text-[12.5px] font-semibold">上传 MP4（可选）</span>
              <small class="text-[11px] text-muted">有文稿时直接用文稿出标题。只上传 MP4 时，读取开头最多 90 秒口播。</small>
              <input ref="videoInput" type="file" accept="video/mp4" class="mx-auto mt-1 block w-full max-w-xs text-[11.5px] file:mr-2 file:rounded-lg file:border file:border-border file:bg-paper file:px-2.5 file:py-1 file:text-[11.5px]" />
            </div>
            <details class="rounded-[10px] border border-border px-3 py-2">
              <summary class="cursor-pointer text-[12px] font-semibold text-muted">导入文稿</summary>
              <div class="mt-2.5 grid gap-2.5">
                <Label label="母稿">
                  <Select v-model="pickedContent">
                    <option value="">请选择已保存的稿件</option>
                    <option v-for="c in contents" :key="c.id" :value="c.id">{{ c.title }}</option>
                  </Select>
                </Label>
                <Label label="定稿版本"><Select model-value="none" disabled><option value="none">先保存正式版本</option></Select></Label>
                <p class="text-[11px] text-muted">基于当前选中的定稿版本生成长文；后续如重新改稿，可再生成新版。</p>
              </div>
            </details>
            <Label label="或粘贴本期文稿"><Textarea v-model="scriptText" rows="6" maxlength="16000" placeholder="粘贴本期口播全文" smart target-id="cover.script" field-hint="封面用文稿" ai-mode="shorten" /></Label>
          </div>
        </Panel>

        <Panel title="封面标题">
          <div class="grid gap-3">
            <Segmented v-model="titleMode" :options="[{ key: 'ai', label: 'AI 出标题' }, { key: 'self', label: '自己写' }]" />
            <div v-if="titleMode === 'ai'" class="grid gap-2">
              <Button size="sm" class="w-fit" :disabled="titleBusy" @click="genTitles">{{ titleBusy ? '生成中…' : '生成标题方案' }}</Button>
              <div v-if="titles.length" class="grid gap-1.5">
                <label v-for="t in titles" :key="t" class="flex cursor-pointer items-start gap-2 rounded-[10px] border border-border px-3 py-2 text-[12.5px]" :class="coverTitle === t && 'border-accent bg-selected'">
                  <input v-model="coverTitle" type="radio" :value="t" class="mt-0.5 accent-[var(--accent)]" /><span class="leading-snug">{{ t }}</span>
                </label>
              </div>
            </div>
            <Label v-else label="封面主标题"><Input v-model="coverTitle" maxlength="40" placeholder="写一个 12~20 字的主标题" smart target-id="cover.title" field-hint="封面主标题" ai-mode="shorten" /></Label>
            <Label label="指定画面重点（可选）"><Textarea v-model="focus" rows="2" maxlength="160" placeholder="例如：人物在左侧，右侧留出大字空间" smart target-id="cover.focus" field-hint="画面重点" ai-mode="polish" /></Label>
          </div>
        </Panel>

        <div class="grid gap-4 sm:grid-cols-2">
          <Panel title="人物形象">
            <div class="grid gap-2.5">
              <div class="flex gap-2">
                <Button size="sm" @click="portraitInput?.click()">上传照片</Button>
                <Button size="sm" :disabled="!portraits.length" @click="pickPortrait = portraits[0]?.name">选择历史人物</Button>
              </div>
              <input ref="portraitInput" type="file" accept="image/*" class="hidden" @change="onPortrait" />
              <p class="text-[11px] text-muted">上传一张人物照片。确认出图时，选中的照片会送至封面生图服务。</p>
              <p v-if="pickPortrait" class="text-[11.5px] font-semibold text-accent">已选：{{ pickPortrait }}</p>
            </div>
          </Panel>
          <Panel title="封面画幅">
            <Segmented :model-value="ratio" @update:model-value="pickRatio" :options="[{ key: '3:4', label: '3:4 竖版' }, { key: '4:3', label: '4:3 横版' }]" />
            <p class="mt-2.5 text-[11px] text-muted">生成封面会先设计构图，再打开出图确认。</p>
          </Panel>
        </div>

        <Button variant="primary" size="lg" class="w-fit" :disabled="busy" @click="generate">{{ busy ? '生成中…' : `生成封面 · ${quote?.credits ?? 4} 积分` }}</Button>
      </div>

      <Panel title="封面结果" description="在左侧上传 MP4 或导入文稿、选好人物与画幅后，点击「生成封面」即可在此预览与下载。" class="content-start">
        <SkeletonCards v-if="showCoversSkeleton" :count="2" ratio="16:9" />
        <template v-else>
          <div v-if="covers.length" class="grid gap-3">
            <article v-for="c in covers" :key="c.id" class="grid gap-2 rounded-[12px] border border-border p-3">
              <div class="mx-auto grid w-full max-w-[240px] place-items-center rounded-[10px] bg-gradient-to-br from-accent/15 to-selected" :class="c.ratio === '3:4' ? 'aspect-[3/4]' : 'aspect-[4/3]'">
                <div class="grid gap-1 px-4 text-center">
                  <strong class="font-serif text-[15px] font-bold leading-snug">{{ c.title }}</strong>
                  <small class="text-[11px] text-muted">{{ c.focus || '封面构图已生成' }}</small>
                </div>
              </div>
              <div class="flex flex-wrap gap-1.5">
                <Badge tone="muted">{{ c.ratio }} · {{ c.ratio === '3:4' ? '1080×1440' : '1440×1080' }}</Badge>
                <Button size="sm" @click="notify('演示环境封面为本地渲染，下载功能待接入生图服务')">下载</Button>
              </div>
            </article>
          </div>
          <Empty v-else mark="封" title="还没有生成封面" description="左侧选好内容参考、标题、人物与画幅后，点击「生成封面」。" />
        </template>
      </Panel>
    </div>
  </div>
</template>

<script setup lang="ts">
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
const ratio = ref('3:4');
const coverRules = computed(() => useWorkspaceSettings().value[workspace.value?.id ?? '']?.cover ?? {});
const ratioTouched = ref(false);
const pickRatio = (v: string) => {
  ratioTouched.value = true;
  ratio.value = v;
};
/** 规则里配的画幅是 3:4/9:16/1:1/16:9，页面只出 3:4 与 4:3 两种，横向的都归到 4:3 */
watch(coverRules, (r) => {
  if (ratioTouched.value) return;
  const first = r?.ratios?.[0];
  if (!first) return;
  ratio.value = first === '3:4' || first === '9:16' ? '3:4' : '4:3';
}, { immediate: true, deep: true });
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
  titleBusy.value = true;
  try {
    const res = await api.post(`/workspaces/${id}/video-covers/titles`, { text: scriptText.value || '口播文稿', count: 5 });
    titles.value = (res.titles ?? []).map((t: any) => (typeof t === 'string' ? t : t.title));
    coverTitle.value = titles.value[0] ?? '';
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
      if (job.status === 'success') return;
      if (job.status === 'failed' || job.status === 'cancelled') {
        notify(job.error ?? '生成失败，积分已退回');
        return;
      }
    } catch { /* retry */ }
  }
};

const onPortrait = (e: Event) => {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (file) pickPortrait.value = file.name;
};

const generate = async () => {
  const ws = await ensureWorkspace();
  const id = ws?.id;
  if (!id) return;
  busy.value = true;
  try {
    const res = await api.post(`/workspaces/${id}/video-covers`, { title: coverTitle.value, focus: focus.value, ratio: ratio.value, script: scriptText.value, portrait: pickPortrait.value });
    await waitJob(id, res.job_id);
    covers.value = await api.get(`/workspaces/${id}/video-covers`);
    notify(`封面已生成 · 消耗 ${res.credits ?? 4} 积分`);
  } catch (e: any) {
    notify(e.message ?? '生成失败');
  } finally {
    busy.value = false;
  }
};

watch(() => workspace.value?.id, load);
onMounted(load);
</script>
