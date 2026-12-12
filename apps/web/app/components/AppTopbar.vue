<template>
  <header class="sticky top-0 z-30 flex h-14 min-h-14 items-center gap-1.5 border-b border-border bg-background/80 px-2 backdrop-blur-md supports-[backdrop-filter]:bg-background/65 sm:gap-2 sm:px-4">
    <button
      type="button"
      class="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground lg:hidden"
      aria-label="打开导航"
      @click="emit('toggle')"
    >
      <Menu class="h-4 w-4" />
    </button>

    <button
      type="button"
      class="hidden h-9 w-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground lg:grid"
      :aria-label="collapsed ? '展开侧栏' : '收起侧栏'"
      @click="emit('collapse')"
    >
      <PanelLeftClose v-if="!collapsed" class="h-4 w-4" />
      <PanelLeftOpen v-else class="h-4 w-4" />
    </button>

    <nav class="flex min-w-0 items-center gap-1.5 text-[12.5px]" aria-label="面包屑">
      <span class="flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-secondary/60 px-2 py-0.5">
        <span class="h-1.5 w-1.5 rounded-full" :style="{ background: 'var(--accent)' }" />
        <span class="max-w-[14ch] truncate text-[11.5px] text-muted-foreground">{{ workspace?.name ?? 'AI自媒体工作台' }}</span>
      </span>
      <ChevronRight class="h-3 w-3 shrink-0 text-muted-foreground/60" />
      <b class="truncate font-semibold">{{ title }}</b>
    </nav>

    <div class="ml-auto flex items-center gap-1.5">
      <button
        type="button"
        class="flex h-9 items-center gap-2 rounded-lg border border-border bg-background px-2.5 text-[12.5px] text-muted-foreground transition-colors hover:border-ring/40 hover:text-foreground md:w-56 lg:w-64"
        role="search"
        @click="openSearch"
      >
        <Search class="h-3.5 w-3.5 shrink-0" />
        <span class="hidden truncate md:inline">搜索素材与稿件</span>
        <kbd class="ml-auto hidden shrink-0 rounded border border-border px-1 py-0.5 font-mono text-[10px] lg:inline">⌘K</kbd>
      </button>

      <ThemeToggle class="hidden sm:flex" />

      <Button variant="primary" class="h-9 shrink-0 rounded-lg" @click="open = true">
        <Plus class="h-4 w-4" /><span class="hidden sm:inline">新建</span>
      </Button>
    </div>
  </header>

  <!-- 搜索面板 -->
  <Dialog v-model="searchOpen" title="搜索素材与稿件" description="输入关键词，回车在素材库里检索。">
    <form class="grid gap-3" @submit.prevent="doSearch">
      <div class="flex items-center gap-2 rounded-lg border border-input px-3">
        <Search class="h-4 w-4 shrink-0 text-muted-foreground" />
        <input v-model="keyword" autofocus placeholder="标题、正文关键词或作者" class="h-10 flex-1 bg-transparent text-[13px] outline-none" />
      </div>
      <div class="flex flex-wrap gap-1.5">
        <button v-for="s in suggestions" :key="s" type="button" class="rounded-full border border-border px-2.5 py-1 text-[11.5px] text-muted-foreground hover:border-ring/40 hover:text-foreground" @click="keyword = s">{{ s }}</button>
      </div>
      <div class="flex justify-end"><Button variant="primary" type="submit">搜索</Button></div>
    </form>
  </Dialog>

  <!-- 新建任务 -->
  <Dialog v-model="open" title="新建任务" description="从常用任务、榜单热点或采集工具直接开始。" class="sm:max-w-2xl">
    <div class="grid gap-5">
      <section v-for="g in groups" :key="g.title" class="grid gap-2">
        <h3 class="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{{ g.title }}</h3>
        <div class="grid gap-1.5 sm:grid-cols-2">
          <button
            v-for="item in g.items"
            :key="item.label"
            type="button"
            class="group grid gap-0.5 rounded-lg border border-border px-3 py-2 text-left transition-colors hover:border-ring/50 hover:bg-secondary"
            @click="runTask(item)"
          >
            <strong class="text-[12.5px] font-semibold leading-snug">{{ item.label }}</strong>
            <small v-if="item.hint" class="text-[10.5px] leading-snug text-muted-foreground">{{ item.hint }}</small>
          </button>
        </div>
      </section>
    </div>
  </Dialog>
</template>

<script setup lang="ts">
import { ChevronRight, Menu, PanelLeftClose, PanelLeftOpen, Plus, Search } from 'lucide-vue-next';

defineProps<{ title: string; collapsed?: boolean }>();
const emit = defineEmits<{ toggle: []; collapse: [] }>();

const workspace = useWorkspace();
const route = useRoute();
const keyword = ref('');
const open = ref(false);
const searchOpen = ref(false);

/** 打开搜索时用 URL ?q= 回填，关闭后清空；搜索词在结果页由 sources.vue 回显 */
const openSearch = () => {
  keyword.value = String(route.query.q ?? '');
  searchOpen.value = true;
};

const suggestions = ['口播开头', '低粉爆款', 'AI 选题', '公众号排版'];
const groups = [
  {
    title: '常用',
    items: [
      { label: '一键找选题', hint: '用已采榜单和口播研究选题', to: '/sources' },
      { label: '按选题写文案', to: '/writing?mode=original' },
      { label: '文案改写', hint: '贴原稿按定位改成三版', to: '/writing?mode=rewrite' },
      { label: '自己的账号复盘', to: '/publish' },
      { label: '爆款衍生与热点切入', to: '/repurpose' },
      { label: '公众号长文', to: '/repurpose' },
    ],
  },
  {
    title: '榜单热点',
    items: [
      { label: '低粉爆款', to: '/sources' },
      { label: '今日选题', to: '/sources?view=topics' },
      { label: '视频热榜', hint: '查看已采作品排行', to: '/sources' },
      { label: '上升热点', to: '/sources' },
      { label: '高点赞率', to: '/sources' },
      { label: '趋势榜', to: '/sources' },
    ],
  },
  {
    title: '采集工具',
    items: [
      { label: '关键词搜索', to: '/sources' },
      { label: '多条链接导入', to: '/sources' },
      { label: '视频封面出图', to: '/cover' },
      { label: 'IP 风格分析', to: '/styles' },
      { label: '补提失败任务', hint: '打开未完成记录，单条重试', to: '/tasks' },
      { label: '积分与账单', to: '/billing' },
    ],
  },
];

const runTask = (item: any) => {
  open.value = false;
  navigateTo(item.to);
};

const doSearch = () => {
  const q = keyword.value.trim();
  if (!q) return;
  searchOpen.value = false;
  navigateTo(`/sources?q=${encodeURIComponent(q)}`);
};

const onKey = (e: KeyboardEvent) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openSearch();
  }
};

onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
watch(searchOpen, (v) => {
  if (!v) keyword.value = '';
});
</script>
