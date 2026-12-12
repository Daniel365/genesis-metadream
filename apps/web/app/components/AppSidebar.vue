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
        <span class="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-primary font-serif text-[15px] font-bold text-primary-foreground">稿</span>
        <span v-if="!collapsed" class="truncate font-serif text-[15px] font-bold tracking-tight">MetaDream 元造梦媒</span>
      </NuxtLink>
      <button
        v-if="!collapsed"
        type="button"
        class="ml-auto rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground lg:hidden"
        aria-label="关闭导航"
        @click="close"
      >✕</button>
    </div>

    <!-- 工作台切换 -->
    <div :class="cn('shrink-0 border-b border-border', collapsed ? 'px-1.5 py-2' : 'px-3 py-2.5')">
      <div v-if="!collapsed" class="relative">
        <select
          :value="currentId"
          aria-label="切换工作台"
          class="h-9 w-full cursor-pointer appearance-none rounded-lg border border-input bg-background pl-2.5 pr-7 text-[12.5px] font-medium focus:border-ring focus:outline-none"
          @change="onSwitch"
        >
          <option v-for="w in workspaces" :key="w.id" :value="w.id">{{ w.name }} · {{ roleLabel(w.role) }}</option>
          <option value="__new__">＋ 新建工作台</option>
        </select>
        <ChevronsUpDown class="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      </div>
      <button
        v-else
        type="button"
        class="grid h-9 w-full place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
        :title="workspace?.name ?? '切换工作台'"
        @click="navigateTo('/settings')"
      >
        <Boxes class="h-4 w-4" />
      </button>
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
          </button>
        </li>
      </ul>

      <p v-if="!collapsed" class="mt-4 px-2 pb-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">资源</p>
      <div v-else class="my-2 border-t border-border" />
      <ul class="grid gap-0.5">
        <li v-for="item in resources" :key="item.path">
          <button type="button" :title="collapsed ? item.label : undefined" :class="navClass(item.path, false)" @click="go(item)">
            <component :is="item.icon" class="h-4 w-4 shrink-0 opacity-65" />
            <span v-if="!collapsed" class="truncate">{{ item.label }}</span>
          </button>
        </li>
      </ul>
    </nav>

    <!-- 账户 -->
    <div class="shrink-0 border-t border-border p-1.5">
      <div v-if="!collapsed" class="flex items-center gap-2">
        <button
          type="button"
          class="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 py-1.5 text-left hover:bg-secondary"
          :aria-expanded="menuOpen"
          @click="menuOpen = !menuOpen"
        >
          <span class="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary text-[11.5px] font-semibold text-primary-foreground">{{ (me?.name ?? '微')[0] }}</span>
          <span class="min-w-0 flex-1">
            <strong class="block truncate text-[12.5px] font-semibold leading-tight">{{ me?.name ?? '微信用户' }}</strong>
            <small class="block truncate text-[10px] leading-tight text-muted-foreground">{{ me?.email }}</small>
          </span>
          <ChevronsUpDown class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </button>
        <ThemeToggle />
      </div>
      <div v-else class="grid justify-items-center gap-1">
        <ThemeToggle compact />
        <button type="button" class="grid h-8 w-8 place-items-center rounded-full bg-primary text-[11.5px] font-semibold text-primary-foreground" :title="me?.email" @click="menuOpen = !menuOpen">{{ (me?.name ?? '微')[0] }}</button>
      </div>

      <div v-if="menuOpen" :class="cn('mt-1.5 grid gap-0.5 rounded-lg border border-border bg-popover p-1.5 shadow-lg', collapsed && 'absolute bottom-2 left-[64px] w-56')">
        <div class="grid px-2 py-1">
          <strong class="truncate text-[12.5px]">{{ me?.name }}</strong>
          <small class="block truncate text-[10.5px] text-muted-foreground">{{ me?.email }}</small>
        </div>
        <button v-for="a in accountActions" :key="a.label" type="button" class="rounded-md px-2 py-1.5 text-left text-[12.5px] text-muted-foreground hover:bg-secondary hover:text-foreground" @click="a.run">{{ a.label }}</button>
        <button type="button" class="rounded-md px-2 py-1.5 text-left text-[12.5px] text-muted-foreground hover:bg-secondary hover:text-foreground" @click="navigateTo('/help')">帮助与产品手册</button>
      </div>
    </div>
  </aside>

  <Transition enter-active-class="transition-opacity" enter-from-class="opacity-0" leave-active-class="transition-opacity" leave-to-class="opacity-0">
    <div v-if="open" class="fixed inset-0 z-40 bg-black/45 lg:hidden" @click="close" />
  </Transition>
</template>

<script setup lang="ts">
import { BookOpen, Boxes, ChevronsUpDown, Gem, Package, SlidersHorizontal, Sparkles, Ticket } from 'lucide-vue-next';
import { cn } from '~/lib/utils';

defineProps<{ open?: boolean; collapsed?: boolean }>();
const emit = defineEmits<{ close: [] }>();

const route = useRoute();
const me = useMe();
const workspace = useWorkspace();
const api = useApi();
const menuOpen = ref(false);
const workspaces = ref<any[]>([]);

const close = () => emit('close');

const flow = [
  { index: '01', label: '选题', path: '/sources' },
  { index: '02', label: '成稿', path: '/writing' },
  { index: '03', label: '成片', path: '/production', disabled: true },
  { index: '04', label: '视频封面', path: '/cover' },
  { index: '05', label: '一稿多吃', path: '/repurpose' },
  { index: '06', label: '复盘', path: '/publish' },
];
const studio = [
  { label: '任务与成果', path: '/tasks', icon: Package },
  { label: '会员与积分', path: '/billing', icon: Gem },
  { label: '邀请奖励', path: '/referral', icon: Ticket },
  { label: '工作台设置', path: '/settings', icon: SlidersHorizontal },
];
const resources = [
  { label: 'IP 风格', path: '/styles', icon: Sparkles },
  { label: '帮助与产品手册', path: '/help', icon: BookOpen },
];
const accountActions = [
  { label: '账户信息', run: () => notify(`当前账号：${me.value?.email}`) },
  { label: '空间设置', run: () => navigateTo('/settings') },
  { label: '退出登录', run: () => notify('当前为本机演示账号') },
];

const navClass = (path: string, disabled: boolean) =>
  cn(
    'group flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors',
    route.path === path ? 'bg-secondary font-semibold text-foreground' : 'text-foreground/80 hover:bg-secondary/70 hover:text-foreground',
    disabled && 'cursor-not-allowed opacity-45 hover:bg-transparent',
  );

const currentId = computed(() => workspace.value?.id ?? workspaces.value[0]?.id ?? '');
const roleLabel = (role?: string) => (role === 'owner' ? '管理员' : role === 'editor' ? '可编辑' : role === 'viewer' ? '仅查看' : '成员');

const go = (item: any) => {
  if (item.disabled) return;
  close();
  navigateTo(item.path);
};

const onSwitch = (e: Event) => {
  const value = (e.target as HTMLSelectElement).value;
  if (value === '__new__') return navigateTo('/settings');
  const found = workspaces.value.find((w) => w.id === value);
  if (found) {
    workspace.value = found;
    notify(`已切换到「${found.name}」`);
  }
};

onMounted(async () => {
  try {
    workspaces.value = await api.get('/workspaces');
    if (!workspace.value && workspaces.value.length) workspace.value = workspaces.value[0];
  } catch {
    workspaces.value = [];
  }
});
</script>
