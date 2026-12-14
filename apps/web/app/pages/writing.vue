<template>
  <div class="page-stack">
    <PageHeader :title="`成稿 · ${modeLabel}`" description="选择或粘贴原稿，说明怎么改，核对结果后定稿并进入一稿多吃。">
      <template #actions>
        <Button size="sm" variant="outline" @click="skillPickerOpen = true">
          <Sparkles class="h-3.5 w-3.5" />
          技能
          <span class="font-mono text-[10.5px] opacity-70">{{ mountedSkillCount }}</span>
        </Button>
        <Segmented v-model="mode" :options="modeOptions" aria-label="写稿模式" />
        <Button size="sm" @click="notify('按选题发起研究：先在选题页选中素材')">按选题发起研究</Button>
        <Button size="sm" @click="historyOpen = true">历史稿件</Button>
      </template>
    </PageHeader>

    <SkillQuickPicker v-model="skillPickerOpen" surface="writing" />

    <StageNotice v-if="!stageOn" index="02" label="成稿" />

    <div class="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-border bg-selected/40 px-3.5 py-2.5">
      <span class="text-[12px] font-semibold">稿件保留 30 天</span>
      <span class="text-[11.5px] text-muted">稿件自创建起保留 30 天，到期后自动清理。请提前下载或复制。</span>
    </div>

    <div class="grid gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] xl:grid-cols-[420px_minmax(0,1fr)]">
      <div class="grid content-start gap-4">
        <Panel>
          <template #header><h2 class="flex items-center gap-2 text-[15px] font-bold"><span class="font-mono text-[11px] text-accent">1</span>原稿</h2></template>
          <div class="grid gap-3">
            <template v-if="mode === 'rewrite'">
              <Segmented v-model="sourceMode" :options="[{ key: 'existing', label: '选已有原稿' }, { key: 'input', label: '自己输入文案' }]" />
              <Label v-if="sourceMode === 'existing'" label="请选择原稿">
                <Select v-model="pickedContent">
                  <option value="">请选择已保存的稿件</option>
                  <option v-for="c in contents" :key="c.id" :value="c.id">{{ c.title }}</option>
                </Select>
              </Label>
              <Label v-else label="粘贴原稿">
                <Textarea v-model="draftText" rows="10" maxlength="8000" placeholder="粘贴原稿全文，最多 8000 字" smart target-id="writing.draftText" field-hint="原稿全文" ai-mode="polish" />
              </Label>
            </template>
            <template v-else-if="mode === 'original'">
              <Label label="选题或主题"><Input v-model="topic" maxlength="160" placeholder="例如：为什么你的口播留不住人" smart target-id="writing.topic" field-hint="选题或主题" ai-mode="expand" /></Label>
              <Label label="补充要求（可选）"><Textarea v-model="draftText" rows="8" maxlength="8000" placeholder="受众、场景、必须提到的点" smart target-id="writing.draftText" field-hint="补充要求" ai-mode="polish" /></Label>
            </template>
            <template v-else>
              <Label label="开头（必填）"><Textarea v-model="draftText" rows="8" maxlength="8000" placeholder="粘贴已有的开头，AI 会继续往下写" smart target-id="writing.draftText" field-hint="续写开头" ai-mode="fix" /></Label>
            </template>
          </div>
        </Panel>

        <Panel>
          <template #header><h2 class="flex items-center gap-2 text-[15px] font-bold"><span class="font-mono text-[11px] text-accent">2</span>想怎么改？</h2></template>
          <div class="grid gap-3">
            <p class="text-[11.5px] leading-relaxed text-muted">改写会逐字保留原稿开头，从后面的正文开始改。</p>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="g in goals"
                :key="g"
                type="button"
                :aria-pressed="goal === g"
                :class="cn('rounded-full border px-3 py-1 text-[12.5px] transition-colors', goal === g ? 'border-accent bg-selected font-semibold text-accent' : 'border-border text-muted hover:text-ink')"
                @click="pickGoal(g)"
              >{{ g }}</button>
            </div>
            <Label label="篇幅">
              <Select :model-value="length" @update:model-value="pickLength">
                <option value="keep">维持原有篇幅</option>
                <option value="shorter">更短</option>
                <option value="longer">略长，补足解释</option>
              </Select>
            </Label>
            <details class="rounded-[10px] border border-border px-3 py-2">
              <summary class="cursor-pointer text-[12px] font-semibold text-muted">更多改稿选项（Skill、个人 IP、换案例、规避词）</summary>
              <div class="mt-2.5 grid gap-2.5">
                <div class="flex flex-wrap items-center gap-2 text-[12px] text-muted">改稿方法<Button size="sm" variant="link" @click="notify('Skill 库将随工作台逐步开放')">已选 0 个 Skill · 展开 Skill 库</Button></div>
                <label class="flex items-center gap-1.5 text-[12px]"><input v-model="useIp" type="checkbox" class="accent-[var(--accent)]" />结合个人 IP 素材 · {{ useIp ? '已启用' : '未启用' }}</label>
                <Label label="换案例（可选）"><Input v-model="swapCase" placeholder="例如：把健身案例换成职场案例" smart target-id="writing.swapCase" field-hint="换案例要求" ai-mode="polish" /></Label>
                <Label label="指定规避词"><Input v-model="avoid" placeholder="逗号或换行分隔，可选" smart target-id="writing.avoid" :supports-ai="false" field-hint="规避词表" /></Label>
              </div>
            </details>
            <Label label="补充修改要求（可选）"><Textarea v-model="extra" rows="3" maxlength="2000" placeholder="还有别的想强调的点" smart target-id="writing.extra" field-hint="补充修改要求" ai-mode="polish" /></Label>
            <p class="text-[11.5px] text-muted" aria-live="polite">本次消耗 <b class="text-ink">{{ quote?.credits ?? 0 }}</b> 积分 · 三版 {{ variantQuote?.credits ?? 0 }} 积分</p>
            <div class="flex flex-wrap gap-2">
              <Button variant="primary" :disabled="busy" @click="start(false)">{{ busy ? '生成中…' : '开始改写' }}</Button>
              <Button :disabled="busy" @click="start(true)">生成三版</Button>
            </div>
          </div>
        </Panel>
      </div>

      <div class="grid content-start gap-4">
        <Panel>
          <template #header>
            <div class="grid gap-0.5">
              <h2 class="line-clamp-1 text-[15px] font-bold">{{ displayTitle }}</h2>
              <p class="text-[11.5px] text-muted">{{ result ? modeLabel : '结果生成后会显示在这里' }}</p>
            </div>
          </template>
          <template #actions>
            <Segmented v-model="resultView" :options="[{ key: 'diff', label: '原文 / 改稿对照' }, { key: 'edit', label: '编辑定稿' }]" />
          </template>

          <div v-if="!result" class="grid gap-3 sm:grid-cols-2">
            <div class="rounded-[10px] bg-selected/40 p-3">
              <h3 class="text-[12.5px] font-semibold">原文</h3>
              <pre class="mt-1 whitespace-pre-wrap font-sans text-[12px] leading-relaxed text-muted">{{ draftText || '选择已有原稿或输入文案后，在这里查看全文。' }}</pre>
            </div>
            <div class="rounded-[10px] bg-selected/40 p-3">
              <h3 class="text-[12.5px] font-semibold">改写后</h3>
              <p class="mt-1 text-[12px] leading-relaxed text-muted">选择改稿目的，点击「开始改写」。</p>
              <p class="mt-1 text-[12px] leading-relaxed text-muted">左右对照：绿色为新增，红色删除线为删减。</p>
            </div>
          </div>

          <div v-else class="grid gap-3">
            <Textarea v-if="resultView === 'edit'" v-model="result.body" rows="26" maxlength="20000" smart target-id="writing.resultBody" field-hint="定稿正文" ai-mode="polish" />
            <div v-else class="grid gap-3 sm:grid-cols-2">
              <div class="rounded-[10px] bg-selected/40 p-3">
                <h4 class="text-[12.5px] font-semibold">原文</h4>
                <pre class="mt-1 whitespace-pre-wrap font-sans text-[12.5px] leading-[1.85]">{{ draftText || '（无原稿）' }}</pre>
              </div>
              <div class="rounded-[10px] bg-selected/40 p-3">
                <h4 class="text-[12.5px] font-semibold">改写后</h4>
                <pre class="mt-1 whitespace-pre-wrap font-sans text-[12.5px] leading-[1.85]">{{ result.body }}</pre>
              </div>
            </div>
            <ul v-if="result.changelog?.length" class="grid gap-1 pl-4 text-[11.5px] text-muted">
              <li v-for="c in result.changelog" :key="c" class="list-disc">{{ c }}</li>
            </ul>
            <div class="flex flex-wrap gap-2">
              <Button variant="primary" @click="saveFinal">保存定稿</Button>
              <Button @click="navigateTo('/repurpose')">进入一稿多吃 →</Button>
            </div>
          </div>
        </Panel>
      </div>
    </div>

    <Dialog v-model="historyOpen" title="历史稿件" description="最近保存的稿件，点击载入到右侧结果区。">
      <SkeletonRows v-if="showContentsSkeleton" :count="5" />
      <ul v-else-if="contents.length" class="grid gap-1.5">
        <li v-for="c in contents" :key="c.id">
          <button type="button" class="w-full rounded-[10px] px-2.5 py-2 text-left text-[12.5px] hover:bg-selected" @click="openContent(c)">{{ c.title }} · {{ modeLabelOf(c.mode) }}</button>
        </li>
      </ul>
      <p v-else class="text-[12.5px] text-muted">还没有保存过的稿件。</p>
    </Dialog>
  </div>
</template>

<script setup lang="ts">
import { Sparkles } from 'lucide-vue-next';
import { cn } from '~/lib/utils';

const api = useApi();

/* 环节技能入口：只读当前环节已挂载且已启用的技能数 */
const skillApi = useSkills();
const skillPickerOpen = ref(false);
const mountedSkillCount = ref(0);
const loadSkillCount = async () => {
  try {
    mountedSkillCount.value = ((await skillApi.list('writing')).skills ?? []).filter((s) => s.enabled).length;
  } catch {
    mountedSkillCount.value = 0;
  }
};
onMounted(loadSkillCount);
const stageOn = computed(() => stageEnabled('writing'));
const workspace = useWorkspace();
const route = useRoute();

const modeOptions = [
  { key: 'rewrite', label: '单篇改写' },
  { key: 'original', label: '按主题原创' },
  { key: 'continuation', label: '按原稿开头续写' },
];
const goals = ['更适合口播', '理顺逻辑', '重构表达', '展开讲清楚', '内容延伸'];

const mode = ref(String(route.query.mode ?? 'rewrite'));
const modeLabel = computed(() => modeOptions.find((m) => m.key === mode.value)?.label ?? '单篇改写');
const sourceMode = ref('input');
const pickedContent = ref('');
const draftText = ref('');
const topic = ref(String(route.query.topic ?? ''));
const goal = ref('更适合口播');
const writingRules = computed(() => useWorkspaceSettings().value[workspace.value?.id ?? '']?.writing ?? {});
/** 规则里配了默认目标就用它，用户手改后不再覆盖 */
const goalTouched = ref(false);
const pickGoal = (g: string) => {
  goalTouched.value = true;
  goal.value = g;
};
/** 篇幅倾向同理：规则给默认值，手选后不再覆盖 */
const length = ref('keep');
const lengthTouched = ref(false);
const pickLength = (v: string) => {
  lengthTouched.value = true;
  length.value = v;
};
watch(writingRules, (r) => {
  if (goalTouched.value) return;
  if (r?.default_goal && goals.includes(r.default_goal)) goal.value = r.default_goal;
  if (!lengthTouched.value && r?.length) length.value = r.length;
}, { immediate: true, deep: true });
const useIp = ref(false);
const swapCase = ref('');
const avoid = ref('');
const extra = ref('');
const busy = ref(false);
const result = ref<any>(null);
const resultView = ref('diff');
const quote = ref<any>(null);
const variantQuote = ref<any>(null);
const contents = ref<any[]>([]);
const contentsLoading = ref(false);
const showContentsSkeleton = useDeferredLoading(contentsLoading);
const historyOpen = ref(false);

const displayTitle = computed(() => {
  const t = String(result.value?.title ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return '标题与正文';
  return t.length > 26 ? `${t.slice(0, 26)}…` : t;
});

const modeLabelOf = (m: string) => (m === 'rewrite' ? '单篇改写' : m === 'original' ? '按主题原创' : m === 'continuation' ? '开头续写' : m);

const payload = (variants = false) => ({
  mode: mode.value,
  source_id: sourceMode.value === 'existing' ? pickedContent.value : undefined,
  text: draftText.value,
  topic: topic.value,
  goal: goal.value,
  length: length.value,
  use_ip: useIp.value,
  swap_case: swapCase.value,
  avoid: avoid.value.split(/[,，\n]/).map((s) => s.trim()).filter(Boolean),
  extra: extra.value,
  variants,
});

const refreshQuote = async () => {
  const ws = await ensureWorkspace();
  const id = ws?.id;
  if (!id) return;
  try {
    quote.value = await api.post(`/workspaces/${id}/writing/quote`, payload(false));
    variantQuote.value = await api.post(`/workspaces/${id}/writing/quote`, payload(true));
  } catch { /* noop */ }
};

const loadContents = async () => {
  const ws = await ensureWorkspace();
  const id = ws?.id;
  if (!id) return;
  contentsLoading.value = true;
  try { contents.value = await api.get(`/workspaces/${id}/contents`); } catch { contents.value = []; }
  finally { contentsLoading.value = false; }
};

const waitJob = async (id: string, jobId: string) => {
  for (let i = 0; i < 40; i += 1) {
    await new Promise((r) => setTimeout(r, 350));
    try {
      const job = await api.get(`/workspaces/${id}/jobs/${jobId}`);
      if (job.status === 'success') {
        result.value = normalize(job.result);
        notify(`生成完成 · 消耗 ${job.credits} 积分`);
        return;
      }
      if (job.status === 'failed' || job.status === 'cancelled') {
        notify(job.error ?? '生成失败，积分已退回');
        return;
      }
    } catch { /* retry */ }
  }
  notify('生成超时，可在任务与成果里查看');
};

const normalize = (r: any) => {
  if (!r) return null;
  if (Array.isArray(r.variants) && r.variants.length) {
    return {
      title: r.title,
      body: r.variants.map((v: any, i: number) => `【第 ${i + 1} 版 · ${v.angle ?? '切口 ' + (i + 1)}】\n${v.body ?? v.text ?? ''}`).join('\n\n'),
      changelog: r.changelog ?? [],
      content_id: r.content_id,
    };
  }
  const c = r.content ?? r;
  return { title: c.title, body: c.body, changelog: c.changelog ?? [], content_id: c.content_id ?? c.id, source_text: c.source_text };
};

const start = async (variants: boolean) => {
  const ws = await ensureWorkspace();
  const id = ws?.id;
  if (!id) return;
  busy.value = true;
  try {
    const res = await api.post(`/workspaces/${id}/writing`, payload(variants));
    if (res.variants) {
      result.value = normalize(res);
      notify(`已生成三版 · 消耗 ${res.credits} 积分`);
    } else {
      await waitJob(id, res.job_id);
    }
    await loadContents();
  } catch (e: any) {
    notify(e.message ?? '生成失败');
  } finally {
    busy.value = false;
  }
};

const saveFinal = async () => {
  if (!result.value?.content_id) return notify('定稿已保存');
  try {
    await api.post(`/workspaces/${workspace.value.id}/contents/${result.value.content_id}/revisions`, { body: result.value.body, label: '定稿' });
    notify('已保存定稿版本');
  } catch (e: any) {
    notify(e.message ?? '保存失败');
  }
};

const openContent = async (c: any) => {
  historyOpen.value = false;
  try {
    const full = await api.get(`/workspaces/${workspace.value.id}/contents/${c.id}`);
    result.value = { title: full.title, body: full.body, content_id: full.id };
    draftText.value = full.source_text ?? '';
  } catch { /* noop */ }
};

watch([mode, goal, length, useIp, swapCase, avoid, extra, pickedContent, draftText], refreshQuote);
watch(() => workspace.value?.id, async () => { await loadContents(); await refreshQuote(); });
onMounted(async () => { await loadContents(); await refreshQuote(); });
</script>
