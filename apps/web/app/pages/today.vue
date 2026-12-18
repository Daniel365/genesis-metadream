<template>
  <div class="page-stack">
    <PageHeader :eyebrow="todayLabel" title="最强编导" description="从选题开始，或接着完成上次的项目。" size="lg">
      <template #actions>
        <Button variant="primary" size="lg" @click="navigateTo('/writing')"><Plus class="h-4 w-4" />开始新创作</Button>
      </template>
    </PageHeader>

    <div class="grid gap-4 lg:grid-cols-[1.05fr_0.95fr]">
      <Card class="flex flex-col justify-between gap-3 p-5 sm:p-6">
        <div class="grid gap-1.5">
          <span class="font-mono text-[10.5px] uppercase tracking-wider text-accent">找灵感</span>
          <h2 class="font-serif text-[19px] font-bold sm:text-[21px]">下一篇，写点什么</h2>
          <p class="text-[12.5px] text-muted">搜索已入库素材的标题和正文。</p>
        </div>
        <form class="flex flex-col gap-2 sm:flex-row" @submit.prevent="doSearch">
          <Input v-model="keyword" placeholder="搜索标题或正文关键词…" aria-label="搜索知识库选题" />
          <Button variant="primary" type="submit" class="shrink-0">搜索素材 ↗</Button>
        </form>
        <small class="text-[11.5px] text-muted">已有 {{ sourceCount }} 份素材可供参考</small>
      </Card>

      <Card class="flex flex-col gap-3 bg-gradient-to-br from-paper to-selected/60 p-5 sm:p-6">
        <div class="flex items-center justify-between gap-2">
          <span class="font-mono text-[10.5px] uppercase tracking-wider text-accent">素材推荐</span>
          <Button variant="ghost" size="sm" :disabled="!pick" aria-label="换一个选题" @click="rotatePick">换一条 ↻</Button>
        </div>
        <div class="rounded-[12px] border border-border bg-paper px-4 py-3.5 font-serif text-[15px] font-semibold leading-relaxed">
          {{ pick?.title ?? '从收集第一份素材开始' }}
        </div>
        <p class="text-[11.5px] text-muted">{{ pick ? `${pick.author} · 点赞 ${pick.likes} · 粉丝 ${pick.fans}` : '导入作品链接，或去选题雷达发现新内容。' }}</p>
        <div class="mt-auto flex items-center justify-between gap-2 border-t border-border pt-3">
          <span class="font-mono text-[10.5px] uppercase tracking-wider text-muted">创作起点</span>
          <Button variant="link" @click="navigateTo(pick ? `/writing?source=${pick.id}` : '/sources')">去发现选题 →</Button>
        </div>
      </Card>
    </div>

    <section class="grid gap-3">
      <div class="flex items-center justify-between">
        <h2 class="font-serif text-[17px] font-bold">创作流程</h2>
      </div>
      <div class="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
        <button
          v-for="step in steps"
          :key="step.index"
          type="button"
          :disabled="step.disabled"
          class="grid gap-1 rounded-[14px] border border-border bg-paper p-4 text-left transition-all hover:-translate-y-0.5 hover:border-accent/60 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:translate-y-0 disabled:hover:border-border disabled:hover:shadow-none"
          @click="navigateTo(step.to)"
        >
          <span class="font-mono text-[10.5px] font-semibold text-accent">{{ step.index }}</span>
          <strong class="flex items-center justify-between gap-2 text-[14px] font-semibold">{{ step.label }}<span class="text-muted" aria-hidden="true">→</span></strong>
          <small class="text-[11.5px] leading-relaxed text-muted">{{ step.hint }}</small>
        </button>
      </div>
    </section>

    <Panel title="最近的创作项目" description="保存过的稿件会按更新时间排列。">
      <template #actions>
        <Button size="sm" @click="navigateTo('/writing?panel=history')">查看稿件 →</Button>
      </template>
      <SkeletonRows v-if="showContentsSkeleton" :count="5" />
      <ul v-else-if="contents.length" class="grid gap-1.5">
        <li v-for="c in contents" :key="c.id">
          <button type="button" class="flex w-full items-center justify-between gap-3 rounded-[10px] px-2 py-2 text-left hover:bg-selected" @click="navigateTo(`/writing?content=${c.id}`)">
            <strong class="truncate text-[13px] font-semibold">{{ c.title }}</strong>
            <small class="shrink-0 text-[11px] text-muted">{{ modeLabel(c.mode) }} · {{ (c.updated_at ?? '').slice(0, 10) }}</small>
          </button>
        </li>
      </ul>
      <p v-else class="text-[12.5px] text-muted">从选题页选一份素材，或在成稿页粘贴原稿。保存的稿件会显示在这里。</p>
    </Panel>

    <div class="grid grid-cols-2 gap-3">
      <button type="button" class="flex items-center justify-between gap-2 rounded-[14px] border border-border bg-paper px-4 py-3.5 text-left hover:border-accent/60" @click="navigateTo('/sources')">
        <span class="grid"><strong class="font-serif text-xl">{{ sourceCount }}</strong><span class="text-[11.5px] text-muted">已收集素材</span></span>
        <span class="text-muted" aria-hidden="true">↗</span>
      </button>
      <button type="button" class="flex items-center justify-between gap-2 rounded-[14px] border border-border bg-paper px-4 py-3.5 text-left hover:border-accent/60" @click="navigateTo('/writing?panel=history')">
        <span class="grid"><strong class="font-serif text-xl">{{ contentCount }}</strong><span class="text-[11.5px] text-muted">创作稿件</span></span>
        <span class="text-muted" aria-hidden="true">↗</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Plus } from 'lucide-vue-next';
import { platformLabel } from '~/constants/catalog';

const api = useApi();
const workspace = useWorkspace();
const keyword = ref('');
const sources = ref<any[]>([]);
const contents = ref<any[]>([]);
const listLoading = ref(false);
const showContentsSkeleton = useDeferredLoading(listLoading);
const pickIndex = ref(0);

const todayLabel = computed(() => {
  const d = new Date();
  const week = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][d.getDay()];
  return `${d.getMonth() + 1}月${d.getDate()}日${week}`;
});

const sourceCount = computed(() => sources.value.length);
const contentCount = computed(() => contents.value.length);
const pick = computed(() => (sources.value.length ? sources.value[pickIndex.value % sources.value.length] : null));

/** 首页流水线跟着这套工作台的阶段开关走：关掉的阶段不出现 */
const allSteps = [
  { index: '01', label: '选题', hint: '发现热点，查看每天早 7 点的推荐选题', to: '/sources', stage: 'sources' },
  { index: '02', label: '成稿', hint: '选择风格，生成并打磨口播稿', to: '/writing', stage: 'writing' },
  { index: '03', label: '成片', hint: '口播稿自动配音、打轴、拼画面，输出成片', to: '/production', stage: 'production' },
  { index: '04', label: '视频封面', hint: '用文稿、视频和人物照制作封面', to: '/cover', stage: 'cover' },
  { index: '05', label: '一稿多吃', hint: `把定稿转成${platformLabel('wechat')}长文、${platformLabel('xiaohongshu')}图文和配图`, to: '/repurpose', stage: 'repurpose' },
  { index: '06', label: '发布', hint: '绑定平台账号，一键发布成片 / 长文 / 图文', to: '/distribute', stage: 'distribute' },
  { index: '07', label: '复盘', hint: '按账号查看作品数据与表现', to: '/publish', stage: 'review' },
];
const steps = computed(() => allSteps.filter((s) => stageEnabled(s.stage)));

const modeLabel = (m: string) => (m === 'rewrite' ? '单篇改写' : m === 'original' ? '按主题原创' : m === 'continuation' ? '开头续写' : '稿件');
const rotatePick = () => { if (sources.value.length) pickIndex.value += 1; };
const doSearch = () => { if (keyword.value.trim()) navigateTo(`/sources?q=${encodeURIComponent(keyword.value.trim())}`); };

const load = async () => {
  const ws = await ensureWorkspace();
  const id = ws?.id;
  if (!id) return;
  listLoading.value = true;
  try {
    try { sources.value = await api.get(`/workspaces/${id}/sources`); } catch { sources.value = []; }
    try { contents.value = (await api.get(`/workspaces/${id}/contents`)).slice(0, 5); } catch { contents.value = []; }
  } finally {
    listLoading.value = false;
  }
};

watch(() => workspace.value?.id, load);
onMounted(load);
</script>
