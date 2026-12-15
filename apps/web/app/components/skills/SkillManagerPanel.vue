<template>
  <div :class="cn('mx-auto w-full max-w-[1180px] @container', embedded ? 'px-0 py-0' : 'px-4 py-5 sm:px-6')">
    <PageHeader v-if="!embedded" title="技能" description="内置技能 + GitHub 收录，按环节灵活挂载。装完默认停用，你决定用不用。">
      <template #actions>
        <Button size="sm" variant="primary" @click="marketOpen = true">
          <Github class="mr-1 h-3.5 w-3.5" />从 GitHub 安装
        </Button>
        <Button size="sm" variant="secondary" :disabled="loading" @click="load(true)">
          <RefreshCw :class="cn('mr-1 h-3.5 w-3.5', loading && 'animate-spin')" />刷新
        </Button>
      </template>
    </PageHeader>

    <div v-else class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <p v-if="!descriptionHidden" class="text-[12px] text-muted-foreground">内置技能 + GitHub 收录，按环节灵活挂载。装完默认停用。</p>
      <div class="flex items-center gap-1.5">
        <Button size="sm" variant="primary" @click="marketOpen = true">
          <Github class="mr-1 h-3.5 w-3.5" />从 GitHub 安装
        </Button>
        <Button size="sm" variant="secondary" :disabled="loading" @click="load(true)">
          <RefreshCw :class="cn('mr-1 h-3.5 w-3.5', loading && 'animate-spin')" />刷新
        </Button>
      </div>
    </div>

    <!-- 4 张状态卡：整页保持视口断点，embedded 只认容器宽度 -->
    <div :class="cn('grid grid-cols-2 gap-2.5', embedded ? '@xl:grid-cols-4' : 'sm:grid-cols-4')">
      <Stat v-for="s in stats" :key="s.label" v-bind="s" :compact="embedded" />
    </div>

    <div :class="cn('mt-4 grid gap-3', embedded ? '@2xl:grid-cols-[200px_minmax(0,1fr)] gap-2.5' : 'lg:grid-cols-[220px_minmax(0,1fr)]')">
      <!-- 左：分类树 -->
      <aside :class="cn('h-fit', embedded ? 'p-0' : 'rounded-lg border border-border bg-card p-2')">
        <template v-for="group in TREE" :key="group.title">
          <p class="px-2 pb-1 pt-2 text-[10.5px] font-medium uppercase tracking-wide text-muted-foreground">{{ group.title }}</p>
          <button
            v-for="node in group.nodes"
            :key="node.key"
            type="button"
            :class="
              cn(
                'flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-[12.5px] transition-colors',
                active.key === node.key ? 'bg-accent/10 text-foreground' : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
              )
            "
            @click="active = node"
          >
            <span class="truncate">{{ node.label }}</span>
            <span class="ml-auto font-mono text-[10.5px] opacity-70">{{ countOf(node) }}</span>
          </button>
        </template>
      </aside>

      <!-- 右：卡片网格 -->
      <section class="min-w-0">
        <div class="mb-2.5 flex flex-wrap items-center gap-2">
          <component :is="embedded ? 'h3' : 'h2'" class="text-[13.5px] font-semibold">{{ active.label }}</component>
          <Badge tone="outline" class="font-mono">{{ shown.length }}</Badge>
          <input
            v-model="keyword"
            type="search"
            aria-label="按名称、描述或来源过滤技能"
            placeholder="按名称 / 描述 / 来源过滤"
            :class="cn('h-8 rounded-md border border-border bg-background px-2.5 text-[12px] outline-none focus:border-accent', embedded ? 'w-full @sm:w-44' : 'ml-auto w-44')"
          />
        </div>

        <div v-if="loading && !all.length" :class="cn('grid gap-2.5', embedded ? '@xl:grid-cols-2' : 'sm:grid-cols-2 xl:grid-cols-3')">
          <div v-for="i in 6" :key="i" :class="cn('animate-pulse rounded-lg border border-border bg-secondary/40', embedded ? 'h-[168px]' : 'h-[196px]')" />
        </div>

        <Empty
          v-else-if="!shown.length"
          mark="技"
          :title="all.length ? '该分类下没有技能' : '还没有安装任何技能'"
          :description="all.length ? '换一个分类，或用右上角搜索过滤。' : '从 GitHub 收录一个，或者先用内置的三条把流程跑通。'"
          :class="embedded && '!px-3 !py-6'"
        >
          <Button size="sm" variant="primary" @click="marketOpen = true">从 GitHub 安装</Button>
        </Empty>

        <div v-else :class="cn('grid gap-2.5', embedded ? '@xl:grid-cols-2' : 'sm:grid-cols-2 xl:grid-cols-3')">
          <SkillCard
            v-for="s in shown"
            :key="s.id"
            :skill="s"
            :compact="embedded"
            @toggle-enabled="toggleEnabled"
            @toggle-mount="toggleMount"
            @remove="remove"
          />
        </div>
      </section>
    </div>

    <SkillMarketDrawer v-model="marketOpen" @installed="onInstalled" />
  </div>
</template>

<script setup lang="ts">
import { Github, RefreshCw } from 'lucide-vue-next';
import { cn } from '~/lib/utils';
import { SKILL_SURFACES, STAGE_SURFACES, SURFACE_LABEL, type SkillItem, type SkillSurface } from '~/composables/useSkills';

const props = withDefaults(defineProps<{ embedded?: boolean; focusSurface?: SkillSurface }>(), { embedded: false, focusSurface: undefined });

const emit = defineEmits<{ changed: [] }>();

const api = useSkills();
const loading = ref(false);
const all = ref<SkillItem[]>([]);
const keyword = ref('');
const marketOpen = ref(false);

type NodeKey = 'all' | 'builtin' | 'github' | 'local' | 'enabled' | 'disabled' | `surface:${SkillSurface}`;
const active = ref<{ key: NodeKey; label: string; surface?: SkillSurface }>({ key: 'all', label: '全部技能' });

const TREE: { title: string; nodes: { key: NodeKey; label: string; surface?: SkillSurface }[] }[] = [
  {
    title: '来源',
    nodes: [
      { key: 'all', label: '全部' },
      { key: 'builtin', label: '内置' },
      { key: 'github', label: '来自 GitHub' },
      { key: 'local', label: '本地' },
    ],
  },
  {
    title: '状态',
    nodes: [
      { key: 'enabled', label: '已启用' },
      { key: 'disabled', label: '已停用' },
    ],
  },
  {
    title: '按环节',
    nodes: STAGE_SURFACES.map((s) => ({ key: `surface:${s}` as NodeKey, label: SURFACE_LABEL[s], surface: s })),
  },
];

// 抽屉入口可指定聚焦环节，打开即定位到对应分类树节点
watch(
  () => props.focusSurface,
  (surface) => {
    if (surface && STAGE_SURFACES.includes(surface)) {
      active.value = { key: `surface:${surface}`, label: SURFACE_LABEL[surface], surface };
    }
  },
  { immediate: true },
);

/** 计数全部从数据派生 */
const countOf = (node: { key: NodeKey; surface?: SkillSurface }) => {
  if (node.key === 'all') return all.value.length;
  if (node.key === 'builtin') return all.value.filter((s) => s.source === 'builtin').length;
  if (node.key === 'github') return all.value.filter((s) => s.source === 'github').length;
  if (node.key === 'local') return all.value.filter((s) => s.source === 'local').length;
  if (node.key === 'enabled') return all.value.filter((s) => s.enabled).length;
  if (node.key === 'disabled') return all.value.filter((s) => !s.enabled).length;
  return all.value.filter((s) => s.mountedSurfaces?.includes(node.surface!)).length;
};

const shown = computed(() => {
  const k = keyword.value.trim().toLowerCase();
  return all.value.filter((s) => {
    const node = active.value;
    if (node.key === 'builtin' && s.source !== 'builtin') return false;
    if (node.key === 'github' && s.source !== 'github') return false;
    if (node.key === 'local' && s.source !== 'local') return false;
    if (node.key === 'enabled' && !s.enabled) return false;
    if (node.key === 'disabled' && s.enabled) return false;
    if (node.surface && !s.mountedSurfaces?.includes(node.surface)) return false;
    if (!k) return true;
    return (
      s.name.toLowerCase().includes(k) ||
      s.description.toLowerCase().includes(k) ||
      s.id.toLowerCase().includes(k) ||
      `${s.owner ?? ''}/${s.repo ?? ''}`.toLowerCase().includes(k)
    );
  });
});

const enabledCount = computed(() => all.value.filter((s) => s.enabled).length);
const githubCount = computed(() => all.value.filter((s) => s.source === 'github').length);
const builtinCount = computed(() => all.value.filter((s) => s.source === 'builtin').length);
const localCount = computed(() => all.value.filter((s) => s.source === 'local').length);
const totalMountLinks = computed(() => all.value.reduce((n, s) => n + (s.mountedSurfaces?.length ?? 0), 0));
/** 「已挂载环节 N」= 被至少一个技能覆盖的环节数（STAGE_SURFACES 里的覆盖数） */
const mountedSurfaceCount = computed(() => {
  const set = new Set<string>();
  for (const s of all.value) for (const f of s.mountedSurfaces ?? []) set.add(f);
  return SKILL_SURFACES.filter((f) => set.has(f)).length;
});

// embedded 隐藏重复说明（保留整页文案本身），状态卡数据配置供模板 v-for 复用
const descriptionHidden = computed(() => props.embedded);
const stats = computed(() => [
  { label: '已安装', value: all.value.length, hint: '个', description: undefined },
  { label: '已启用', value: enabledCount.value, hint: undefined, description: `占比 ${pct(enabledCount.value, all.value.length)}` },
  { label: '已挂载环节', value: mountedSurfaceCount.value, hint: undefined, description: `共 ${totalMountLinks.value} 条挂载关系` },
  { label: '来自 GitHub', value: githubCount.value, hint: undefined, description: `内置 ${builtinCount.value} · 本地 ${localCount.value}` },
]);

const pct = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)}%` : '—');

async function load(force = false) {
  if (loading.value && !force) return;
  loading.value = true;
  try {
    all.value = (await api.list()).skills ?? [];
  } catch (e: any) {
    notify(`加载技能失败：${e?.message ?? '未知错误'}`);
  } finally {
    loading.value = false;
  }
}

async function toggleEnabled(skill: SkillItem) {
  const next = !skill.enabled;
  skill.enabled = next;
  try {
    const res = await api.setEnabled(skill.id, next);
    if (res.skill) skill.enabled = res.skill.enabled;
    emit('changed');
  } catch (e: any) {
    skill.enabled = !next;
    notify(`切换启用状态失败：${e?.message ?? '未知错误'}`);
  }
}

async function toggleMount(skill: SkillItem, surface: SkillSurface) {
  const on = !skill.mountedSurfaces.includes(surface);
  const backup = [...skill.mountedSurfaces];
  skill.mountedSurfaces = on ? [...backup, surface] : backup.filter((s) => s !== surface);
  try {
    const res = await api.setMount(skill.id, surface, on);
    if (res.skill) skill.mountedSurfaces = res.skill.mountedSurfaces;
    emit('changed');
  } catch (e: any) {
    skill.mountedSurfaces = backup;
    notify(`更新挂载失败：${e?.message ?? '未知错误'}`);
  }
}

async function remove(skill: SkillItem) {
  try {
    await api.uninstall(skill.id);
    all.value = all.value.filter((s) => s.id !== skill.id);
    notify(`已卸载 ${skill.name}`);
    emit('changed');
  } catch (e: any) {
    notify(`卸载失败：${e?.message ?? '未知错误'}`);
  }
}

function onInstalled() {
  load(true);
  emit('changed');
}

onMounted(() => load());
</script>
