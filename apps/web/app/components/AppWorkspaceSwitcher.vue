<template>
  <div ref="root" class="relative">
    <button
      type="button"
      :class="
        cn(
          'flex w-full items-center gap-2 rounded-lg border border-input bg-background px-2 py-1.5 text-left transition-colors hover:bg-secondary/60',
          collapsed && 'justify-center px-0 py-2',
        )
      "
      :aria-expanded="open"
      aria-haspopup="listbox"
      :title="collapsed ? current?.name : undefined"
      @click="open = !open"
    >
      <span
        v-if="!collapsed"
        class="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-primary/12 font-mono text-[10.5px] font-bold text-primary"
      >{{ (current?.name ?? '台')[0] }}</span>
      <span v-if="!collapsed" class="min-w-0 flex-1">
        <strong class="block truncate text-[12.5px] font-semibold leading-tight">{{ current?.name ?? '选择工作台' }}</strong>
        <small class="block truncate text-[10px] leading-tight text-muted-foreground">
          {{ current?.template_label ?? '内置工具台' }} · {{ stageCount }} 步
        </small>
      </span>
      <ChevronsUpDown v-if="!collapsed" class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      <Boxes v-else class="h-4 w-4" />
    </button>

    <Teleport to="body">
      <Transition enter-active-class="transition duration-120" enter-from-class="opacity-0 -translate-y-1">
        <div v-if="open" class="fixed inset-0 z-[80]" @click="open = false" />
      </Transition>
      <Transition enter-active-class="transition duration-150" enter-from-class="opacity-0 translate-y-1">
        <div
          v-if="open"
          class="fixed z-[85] w-[300px] overflow-hidden rounded-xl border border-border bg-popover shadow-2xl"
          :style="panelStyle"
          role="listbox"
        >
          <header class="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
            <span class="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">切换工具台</span>
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-secondary hover:text-foreground"
              @click="createOpen = true; open = false"
            >
              <Plus class="h-3 w-3" /> 新建
            </button>
          </header>

          <ul class="max-h-[320px] overflow-y-auto p-1.5">
            <li v-for="w in workspaces" :key="w.id">
              <button
                type="button"
                :class="
                  cn(
                    'flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left transition-colors',
                    w.id === current?.id ? 'bg-secondary' : 'hover:bg-secondary/60',
                  )
                "
                @click="pick(w)"
              >
                <span
                  :class="
                    cn(
                      'mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md font-mono text-[11px] font-bold',
                      w.id === current?.id ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground',
                    )
                  "
                >{{ (w.name ?? '台')[0] }}</span>
                <span class="min-w-0 flex-1">
                  <strong class="block truncate text-[12.5px] font-semibold leading-snug">{{ w.name }}</strong>
                  <small class="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] text-muted-foreground">
                    <span>{{ w.template_label }}</span>
                    <span v-if="w.counts" class="font-mono">{{ countText(w.counts) }}</span>
                  </small>
                  <span class="mt-1 flex gap-0.5">
                    <span
                      v-for="s in stageList"
                      :key="s.key"
                      :class="
                        cn(
                          'h-1 flex-1 rounded-full',
                          stagesOf(w)?.[s.key] === false ? 'bg-border' : w.id === current?.id ? 'bg-primary/70' : 'bg-muted-foreground/40',
                        )
                      "
                      :title="s.label"
                    />
                  </span>
                </span>
                <Check v-if="w.id === current?.id" class="mt-1 h-3.5 w-3.5 shrink-0 text-primary" />
              </button>
            </li>
          </ul>

          <footer class="grid gap-1 border-t border-border px-3 py-2">
            <button
              type="button"
              class="flex items-center gap-1.5 text-left text-[11.5px] text-muted-foreground hover:text-foreground"
              @click="open = false; navigateTo('/settings')"
            >
              <SlidersHorizontal class="h-3.5 w-3.5" /> 管理当前工作台的规则
            </button>
            <p class="text-[10.5px] leading-relaxed text-muted-foreground/80">每个工作台是独立的一套工具台，规则与数据互不影响。</p>
          </footer>
        </div>
      </Transition>
    </Teleport>

    <WorkspaceCreateDialog v-model="createOpen" @created="onCreated" />
  </div>
</template>

<script setup lang="ts">
import { Boxes, Check, ChevronsUpDown, Plus, SlidersHorizontal } from 'lucide-vue-next';
import { cn } from '~/lib/utils';

const props = defineProps<{ collapsed?: boolean }>();

const workspace = useWorkspace();
const workspaces = useWorkspaces();
const settingsCache = useWorkspaceSettings();
const api = useApi();
const open = ref(false);
const createOpen = ref(false);
const root = ref<HTMLElement | null>(null);
const panelStyle = ref<Record<string, string>>({});

const current = computed(() => workspace.value ?? workspaces.value[0] ?? null);
const stageList = [
  { key: 'sources', label: '选题' },
  { key: 'writing', label: '成稿' },
  { key: 'production', label: '成片' },
  { key: 'cover', label: '封面' },
  { key: 'repurpose', label: '多吃' },
  { key: 'review', label: '复盘' },
];
/** 阶段开关以规则设置为准（设置里刚改过、还没重拉列表时也能对上） */
const stagesOf = (w: any) => settingsCache.value[w?.id ?? '']?.stages ?? w?.stages ?? {};
const stageCount = computed(() => {
  const s = stagesOf(current.value);
  return stageList.filter((x) => s[x.key] !== false).length;
});

const countText = (c: any) => {
  const parts: string[] = [];
  if (c.sources) parts.push(`素材 ${c.sources}`);
  if (c.contents) parts.push(`稿件 ${c.contents}`);
  if (c.covers) parts.push(`封面 ${c.covers}`);
  if (c.repurpose) parts.push(`多吃 ${c.repurpose}`);
  return parts.length ? parts.join(' · ') : '暂无内容';
};

const place = () => {
  const el = root.value;
  if (!el) return;
  const r = el.getBoundingClientRect();
  const left = props.collapsed ? r.right + 8 : r.left;
  panelStyle.value = { left: `${Math.max(8, left)}px`, top: `${r.bottom + 6}px` };
};

const pick = async (w: any) => {
  open.value = false;
  if (w.id === workspace.value?.id) return;
  await switchWorkspace(w.id);
};

const refresh = async () => {
  try {
    workspaces.value = await api.get('/workspaces');
  } catch { /* noop */ }
};

const onCreated = async (ws: any) => {
  await refresh();
  if (ws?.id) await switchWorkspace(ws.id, { silent: true });
  notify(`已创建「${ws?.name}」，这是一套新的工具台`);
  navigateTo('/settings');
};

watch(open, (v) => {
  if (v) place();
});
onMounted(() => {
  if (!workspaces.value.length) refresh();
});
</script>
