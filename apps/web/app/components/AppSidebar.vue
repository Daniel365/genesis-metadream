<template>
  <aside
    :class="
      cn(
        'fixed inset-y-0 left-0 z-50 flex flex-col border-r border-border bg-side transition-[width,transform] duration-200 lg:translate-x-0',
        collapsed ? 'w-[60px]' : 'w-[248px]',
        open ? 'translate-x-0 shadow-2xl' : '-translate-x-full',
      )
    "
    aria-label="主导航"
  >
    <!-- 品牌 -->
    <div :class="cn('flex h-14 shrink-0 items-center border-b border-border', collapsed ? 'justify-center px-0' : 'gap-2 px-3')">
      <NuxtLink to="/today" class="flex min-w-0 items-center gap-2.5" @click="close">
        <span class="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-primary font-serif text-[15px] font-bold text-primary-foreground">{{ brandName.charAt(0) }}</span>
        <span v-if="!collapsed" class="truncate font-serif text-[15px] font-bold tracking-tight">{{ brandName }}</span>
      </NuxtLink>
      <button
        v-if="!collapsed"
        type="button"
        class="ml-auto rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground lg:hidden"
        aria-label="关闭导航"
        @click="close"
      >✕</button>
    </div>

    <!-- 工作台切换：一套工作台 = 一套工具台 -->
    <div :class="cn('shrink-0 border-b border-border', collapsed ? 'px-1.5 py-2' : 'px-3 py-2.5')">
      <AppWorkspaceSwitcher :collapsed="collapsed" />
    </div>

    <nav class="flex-1 overflow-y-auto overflow-x-hidden px-1.5 py-2.5 scrollbar-none" aria-label="创作流程">
      <p v-if="!collapsed" class="px-2 pb-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">创作流程</p>
      <ul class="grid gap-0.5">
        <li v-for="item in flow" :key="item.path">
          <button
            type="button"
            :disabled="item.disabled"
            :title="collapsed ? `${item.index} ${item.label}` : undefined"
            :class="navClass(item.path, item.disabled)"
            :aria-current="route.path === item.path ? 'page' : undefined"
            @click="go(item)"
          >
            <span class="grid h-6 w-6 shrink-0 place-items-center rounded-md font-mono text-[10.5px] font-semibold" :class="route.path === item.path ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground'">{{ item.index }}</span>
            <span v-if="!collapsed" class="truncate">{{ item.label }}</span>
            <span v-if="!collapsed && item.disabled" class="ml-auto rounded-full border border-border px-1.5 py-0.5 text-[9.5px] text-muted-foreground">待开发</span>
          </button>
        </li>
      </ul>

      <p v-if="!collapsed" class="mt-4 px-2 pb-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">工作室</p>
      <div v-else class="my-2 border-t border-border" />
      <ul class="grid gap-0.5">
        <li v-for="item in studio" :key="item.path">
          <button
            type="button"
            :title="collapsed ? item.label : undefined"
            :class="navClass(item.path, false)"
            :aria-current="route.path === item.path ? 'page' : undefined"
            @click="go(item)"
          >
            <component :is="item.icon" class="h-4 w-4 shrink-0" :class="route.path === item.path ? 'opacity-100' : 'opacity-65'" />
            <span v-if="!collapsed" class="truncate">{{ item.label }}</span>
            <span v-if="!collapsed && item.badge" class="ml-auto rounded-full border border-border px-1.5 py-0.5 text-[9px] text-muted-foreground">{{ item.badge }}</span>
          </button>
        </li>
      </ul>

      <p v-if="!collapsed" class="mt-4 px-2 pb-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">资源</p>
      <div v-else class="my-2 border-t border-border" />
      <ul class="grid gap-0.5">
        <li v-for="item in resources" :key="item.path">
          <button
            type="button"
            :title="collapsed ? item.label : undefined"
            :class="navClass(item.path, false)"
            :aria-current="item.path && route.path === item.path ? 'page' : undefined"
            @click="go(item)"
          >
            <component :is="item.icon" class="h-4 w-4 shrink-0" :class="item.path && route.path === item.path ? 'opacity-100' : 'opacity-65'" />
            <span v-if="!collapsed" class="truncate">{{ item.label }}</span>
            <span v-if="!collapsed && item.badge" class="ml-auto rounded-full border border-border px-1.5 py-0.5 text-[9px] text-muted-foreground">{{ item.badge }}</span>
          </button>
        </li>
      </ul>

      <!--
        系统管理：管理员视角的系统级配置（环境变量、自动采集调度、服务状态）。
        与「工作台设置」分工：那边只管一个工作台的规则与模型，这边管全局连接与调度。
        首版只有一个子项，用与「工作室」「资源」同构的分组；后续加子项时这里再升级成可折叠。
      -->
      <p v-if="!collapsed" class="mt-4 px-2 pb-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">系统管理</p>
      <div v-else class="my-2 border-t border-border" />
      <ul class="grid gap-0.5">
        <li v-for="item in system" :key="item.path">
          <button
            type="button"
            :title="collapsed ? item.label : undefined"
            :class="navClass(item.path, false)"
            :aria-current="route.path === item.path ? 'page' : undefined"
            @click="go(item)"
          >
            <component :is="item.icon" class="h-4 w-4 shrink-0" :class="route.path === item.path ? 'opacity-100' : 'opacity-65'" />
            <span v-if="!collapsed" class="truncate">{{ item.label }}</span>
          </button>
        </li>
      </ul>

      <!-- 帮助：单独一行，不占「资源」组的位置 -->
      <div class="mt-2 border-t border-border/70 pt-2">
        <NuxtLink
          to="/help"
          :title="collapsed ? '帮助与产品手册' : undefined"
          :aria-current="route.path === '/help' ? 'page' : undefined"
          :class="cn(
            'flex items-center gap-2.5 rounded-lg text-[12.5px] text-muted-foreground transition-colors hover:bg-secondary/70 hover:text-foreground',
            collapsed ? 'justify-center px-0 py-2' : 'px-2 py-1.5',
            route.path === '/help' && 'bg-secondary/70 text-foreground',
          )"
          @click="close"
        >
          <BookOpen class="h-4 w-4 shrink-0 opacity-70" />
          <span v-if="!collapsed" class="truncate">帮助与产品手册</span>
        </NuxtLink>
      </div>
    </nav>

    <!-- 账户：触发器一行 + 一层浮层卡片（参考 gxai 侧栏账户区） -->
    <div ref="accountRef" class="relative shrink-0 border-t border-border p-1.5">
      <button
        v-if="!collapsed"
        type="button"
        class="flex w-full min-w-0 items-center gap-2 rounded-lg px-1.5 py-1.5 text-left transition-colors hover:bg-secondary"
        :class="menuOpen && 'bg-secondary/70'"
        :aria-expanded="menuOpen"
        aria-haspopup="menu"
        @click="menuOpen = !menuOpen"
      >
        <span class="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full bg-primary/10 text-[11.5px] font-semibold text-primary">
          <img v-if="me?.avatar" :src="me.avatar" alt="" class="h-full w-full object-cover" />
          <template v-else>{{ initial }}</template>
        </span>
        <span class="min-w-0 flex-1">
          <strong class="block truncate text-[12.5px] font-semibold leading-tight">{{ me?.name ?? '微信用户' }}</strong>
          <small class="block truncate text-[10.5px] leading-tight text-muted-foreground">{{ me?.email ?? '—' }}</small>
        </span>
        <ChevronsUpDown class="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform" :class="menuOpen && 'rotate-180'" />
      </button>
      <div v-else class="grid justify-items-center">
        <button
          type="button"
          class="grid h-8 w-8 place-items-center overflow-hidden rounded-full bg-primary/10 text-[11.5px] font-semibold text-primary hover:bg-primary/15"
          :title="me?.email ?? '账户'"
          :aria-expanded="menuOpen"
          aria-haspopup="menu"
          @click="menuOpen = !menuOpen"
        >
          <img v-if="me?.avatar" :src="me.avatar" alt="" class="h-full w-full object-cover" />
          <template v-else>{{ initial }}</template>
        </button>
      </div>

      <Transition
        enter-active-class="transition duration-150 ease-out"
        enter-from-class="translate-y-1 opacity-0"
        leave-active-class="transition duration-100 ease-in"
        leave-to-class="translate-y-1 opacity-0"
      >
        <div
          v-if="menuOpen"
          role="menu"
          :class="cn(
            'absolute z-[60] w-[210px] rounded-[10px] border border-border bg-popover p-1.5 shadow-[0_14px_40px_-12px_rgba(0,0,0,0.22)]',
            collapsed ? 'bottom-1.5 left-[54px]' : 'bottom-full left-1.5 mb-1',
          )"
        >
          <!-- 身份块：无 hover，只读展示 -->
          <div class="grid gap-0.5 px-2.5 py-2">
            <strong class="text-[13px] font-semibold leading-snug">{{ me?.name ?? '微信用户' }}</strong>
            <small class="break-all text-[11px] leading-snug text-muted-foreground">{{ me?.email ?? '—' }}</small>
          </div>
          <div class="-mx-1.5 my-1 border-t border-border" />

          <button
            v-for="a in menuActions"
            :key="a.label"
            type="button"
            role="menuitem"
            class="flex w-full items-center rounded-md px-2.5 py-2 text-left text-[13px] text-foreground/85 transition-colors hover:bg-secondary hover:text-foreground"
            @click="runMenuAction(a)"
          >
            {{ a.label }}
          </button>

          <div class="-mx-1.5 my-1 border-t border-border" />
          <button
            type="button"
            role="menuitem"
            class="flex w-full items-center rounded-md px-2.5 py-2 text-left text-[13px] text-destructive transition-colors hover:bg-destructive/10"
            @click="runLogout"
          >
            退出登录
          </button>
        </div>
      </Transition>
    </div>
  </aside>

  <AppAccountDialog v-model="accountOpen" :mode="accountMode" @switch="accountMode = $event" @logout="onDialogLogout" />
  <PluginCenterDrawer />

  <Transition enter-active-class="transition-opacity" enter-from-class="opacity-0" leave-active-class="transition-opacity" leave-to-class="opacity-0">
    <div v-if="open" class="fixed inset-0 z-40 bg-black/45 lg:hidden" @click="close" />
  </Transition>
</template>

<script setup lang="ts">
import { Blocks, BookOpen, ChevronsUpDown, Download, Gem, Package, Settings, SlidersHorizontal, Sparkles, Ticket } from 'lucide-vue-next';
import { cn } from '~/lib/utils';

defineProps<{ open?: boolean; collapsed?: boolean }>();
const emit = defineEmits<{ close: [] }>();

const brandName = useAppConfig().brand.name;
const route = useRoute();
const me = useMe();
const workspace = useWorkspace();
const api = useApi();
const menuOpen = ref(false);
const accountRef = ref<HTMLElement | null>(null);
const workspaces = useWorkspaces();
const settingsCache = useWorkspaceSettings();

const close = () => emit('close');

const initial = computed(() => String(me.value?.name ?? '微').slice(0, 1) || '微');

const allFlow = [
  { index: '01', label: '选题', path: '/sources', stage: 'sources' },
  { index: '02', label: '成稿', path: '/writing', stage: 'writing' },
  { index: '03', label: '成片', path: '/production', stage: 'production' },
  { index: '04', label: '视频封面', path: '/cover', stage: 'cover' },
  { index: '05', label: '一稿多吃', path: '/repurpose', stage: 'repurpose' },
  { index: '06', label: '复盘', path: '/publish', stage: 'review' },
];
/** 当前工作台的阶段开关：关掉的阶段直接不出现，而不是灰着占位 */
const stageOn = (key: string) => {
  const s = settingsCache.value[workspace.value?.id ?? ''];
  if (!s) return true;
  const v = s.stages?.[key];
  return v === undefined ? true : Boolean(v);
};
const flow = computed(() =>
  allFlow.filter((f) => stageOn(f.stage)).map((f) => ({ ...f, disabled: false })),
);
const studioBase = [
  { label: '任务与成果', path: '/tasks', icon: Package },
  { label: '会员与积分', path: '/billing', icon: Gem },
  { label: '邀请奖励', path: '/referral', icon: Ticket },
  { label: '工作台设置', path: '/settings', icon: SlidersHorizontal },
];
/** 系统管理：全局配置，不随工作台切换 */
const system = [
  { label: '系统配置', path: '/system/settings', icon: Settings },
];
const resourcesBase = [
  { label: '素材库', path: '/library', icon: Package },
  { label: '解析管理', path: '/resources', icon: Download },
  { label: '技能管理', path: '/skills', icon: Sparkles },
  { label: 'IP 风格', path: '/styles', icon: Sparkles },
];
/** 插件中心统一收敛：插件入口只在 Drawer 内按 section 分组展示，侧栏恒定一个入口，插件数量与菜单项解耦 */
const pluginCenter = usePluginCenter();
const studio = computed(() => studioBase);
const pluginEntryCount = ref(0);
watch(
  () => pluginCenter.groupedSlots.value.reduce((n, g) => n + g.slots.length, 0),
  (n) => (pluginEntryCount.value = n),
  { immediate: true },
);
const resources = computed(() => [
  ...resourcesBase,
  {
    label: '插件中心',
    path: '',
    icon: Blocks,
    badge: pluginEntryCount.value > 0 ? String(pluginEntryCount.value) : undefined,
    action: () => pluginCenter.openDrawer(undefined, 'entries'),
  },
]);
const accountOpen = ref(false);
const accountMode = ref<'profile' | 'wechat'>('profile');
const openAccount = (mode: 'profile' | 'wechat' = 'profile') => {
  menuOpen.value = false;
  accountMode.value = mode;
  accountOpen.value = true;
};
const logout = async () => {
  try { await api.post('/auth/logout'); } catch { /* 本地态照样清 */ }
  useMe().value = null;
  useWorkspace().value = null;
  useWorkspaces().value = [];
  try { localStorage.removeItem('metadream-workspace'); } catch { /* noop */ }
  notify('已退出登录');
  await navigateTo('/login', { replace: true });
};
/** 用户明确不要「空间设置」：菜单只有账户信息 / 绑定微信 / 帮助与产品手册 */
const menuActions = [
  { label: '账户信息', run: () => openAccount('profile') },
  { label: '绑定微信', run: () => openAccount('wechat') },
  { label: '帮助与产品手册', run: () => navigateTo('/help') },
];
const runMenuAction = (a: { run: () => unknown }) => {
  menuOpen.value = false;
  void a.run();
};
const runLogout = () => {
  menuOpen.value = false;
  void logout();
};
const onDialogLogout = () => {
  accountOpen.value = false;
  void logout();
};

/** 点外部关闭：监听 document，注意在卸载时解绑 */
const onDocPointerDown = (e: MouseEvent) => {
  if (!menuOpen.value) return;
  const el = accountRef.value;
  if (el && e.target instanceof Node && !el.contains(e.target)) menuOpen.value = false;
};
onMounted(() => document.addEventListener('mousedown', onDocPointerDown));
onBeforeUnmount(() => document.removeEventListener('mousedown', onDocPointerDown));
watch(() => route.path, () => { menuOpen.value = false; });

const navClass = (path: string, disabled: boolean) =>
  cn(
    'group flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors',
    route.path === path ? 'bg-secondary font-semibold text-foreground' : 'text-foreground/80 hover:bg-secondary/70 hover:text-foreground',
    disabled && 'cursor-not-allowed opacity-45 hover:bg-transparent',
  );


const go = (item: any) => {
  if (item.disabled) return;
  close();
  if (item.action) return item.action();
  navigateTo(item.path);
};

onMounted(async () => {
  void loadPluginSlots();
  try {
    if (!workspaces.value.length) workspaces.value = await api.get('/workspaces');
    if (!workspace.value && workspaces.value.length) workspace.value = workspaces.value[0];
  } catch {
    workspaces.value = [];
  }
});
</script>
