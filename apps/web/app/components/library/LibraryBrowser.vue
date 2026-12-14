<template>
  <div class="grid gap-3" data-library-browser>
    <LibraryFilterPanel
      v-model="filters"
      v-model:keyword="keyword"
      :total="total"
      @apply="reload"
      @reset="resetFilters"
    />

    <!-- 窄屏：分类改成横向 chip 行，不做侧栏挤压 -->
    <div class="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5 lg:hidden" aria-label="素材分类（横向）">
      <button type="button" :class="chipClass(isAllScope)" @click="selectScope({ kind: 'all' })">全部 {{ facetTotal }}</button>
      <button
        v-for="g in platformGroups"
        :key="`mp-${g.value}`"
        type="button"
        :class="chipClass(filters.sources.includes(g.value))"
        @click="selectScope({ kind: 'source', value: g.value })"
      >{{ g.label }} {{ g.count }}</button>
      <button
        v-for="g in typeGroups"
        :key="`mt-${g.value}`"
        type="button"
        :class="chipClass(filters.types.includes(g.value))"
        @click="selectScope({ kind: 'type', value: g.value })"
      >{{ g.label }} {{ g.count }}</button>
      <button type="button" :class="chipClass(filters.favorite === 'true')" @click="selectScope({ kind: 'favorite' })">
        只看收藏 {{ favoriteCount }}
      </button>
    </div>

    <div class="grid items-start gap-4 lg:grid-cols-[176px_minmax(0,1fr)]">
      <aside class="sticky top-3 hidden rounded-xl border border-border bg-card p-2.5 lg:block">
        <LibrarySideTree
          :total="facetTotal"
          :favorite-count="favoriteCount"
          :platform-groups="platformGroups"
          :type-groups="typeGroups"
          :active-sources="filters.sources"
          :active-types="filters.types"
          :active-favorite="filters.favorite === 'true'"
          @select="selectScope"
        />
      </aside>

      <Panel padded>
        <template #header>
          <div class="flex items-center gap-2">
            <FolderOpen class="h-4 w-4 text-primary" />
            <span>素材资产</span>
          </div>
        </template>
        <template #actions>
          <Segmented :model-value="view" :options="viewOptions" aria-label="素材视图" @update:model-value="setView" />
          <span class="text-[11px] text-muted-foreground">共 {{ total }} 条 · 已选 {{ selectedIds.length }} 条</span>
          <Button size="sm" variant="ghost" :disabled="busy" @click="reload">刷新</Button>
        </template>

        <div v-if="error" class="mb-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-[12px] text-destructive">
          {{ error }} <button type="button" class="underline" @click="reload">重试</button>
        </div>

        <template v-if="items.length">
          <template v-if="view === 'cards'">
            <div class="mb-2 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
              <button
                type="button"
                class="rounded-md border border-border px-1.5 py-0.5 transition-colors hover:border-ring/60 hover:text-foreground"
                :disabled="!items.length"
                @click="togglePageSelection"
              >{{ pageAllSelected ? '取消本页全选' : '全选本页' }}</button>
              <Button v-if="selectedIds.length" size="sm" variant="outline" class="h-6 px-2 text-[11px]" @click="batchRemove">批量删除 {{ selectedIds.length }}</Button>
              <Button size="sm" variant="primary" class="h-6 px-2 text-[11px]" @click="importOpen = true"><Plus class="h-3 w-3" />导入素材</Button>
            </div>
            <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              <LibraryAssetCard
                v-for="item in items"
                :key="item.id"
                :item="item"
                :selected="selectedIds.includes(item.id)"
                @update:selected="setSelected(item.id, $event)"
                @toggle-favorite="toggleFavorite"
                @remove="remove"
                @open="openItem"
              />
            </div>
          </template>
          <LibraryTimeline
            v-else
            :groups="timelineGroups"
            :selected-ids="selectedIds"
            @update:selected="setSelected"
            @toggle-favorite="toggleFavorite"
            @remove="remove"
          />
        </template>
        <Empty v-else-if="!busy" mark="材" title="没有符合条件的素材" description="调整筛选条件，或点右上角「导入素材」粘贴链接，也可以在选题雷达采集内容。">
          <Button size="sm" variant="primary" @click="importOpen = true">导入素材</Button>
        </Empty>
        <div v-else class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          <div v-for="n in pageSize" :key="n" class="grid gap-1.5">
            <Skeleton variant="line" class="aspect-video h-auto w-full" />
            <Skeleton variant="text" class="h-3.5 w-full" />
            <Skeleton variant="text" class="h-3 w-3/4" />
          </div>
        </div>

        <template #footer>
          <div class="flex items-center justify-between">
            <span class="text-[11px] text-muted-foreground">第 {{ page }} / {{ totalPages }} 页</span>
            <div class="flex gap-1.5">
              <Button size="sm" :disabled="page <= 1 || busy" @click="goPage(page - 1)"><ChevronLeft class="h-3.5 w-3.5" />上一页</Button>
              <Button size="sm" :disabled="page >= totalPages || busy" @click="goPage(page + 1)">下一页<ChevronRight class="h-3.5 w-3.5" /></Button>
            </div>
          </div>
        </template>
      </Panel>
    </div>

    <LibraryImportDrawer v-model="importOpen" @imported="reload" />

    <!-- 素材 item 点击复用视频情报的预览层：有视频源播放，无源显示大封面 -->
    <VideoPreview
      v-model:open="previewOpen"
      v-model:index="previewIndex"
      :items="previewItems"
      :workspace-id="workspace?.id"
    />
  </div>
</template>

<script setup lang="ts">
import { ChevronLeft, ChevronRight, FolderOpen, Plus } from 'lucide-vue-next';
import type { LibraryFilters, LibraryItem, SideTreeGroup } from '~/components/library/shared';
import { groupByTimeline, sourceLabel } from '~/components/library/shared';
import { cn } from '~/lib/utils';

const VIEW_STORAGE_KEY = 'metadream-library-view';
const FACET_PAGE_SIZE = 200;

const api = useApi();
const workspace = useWorkspace();
const route = useRoute();
const keyword = ref(String(route.query.q ?? ''));
const filters = ref<LibraryFilters>({ sources: [], favorite: 'all', range: 'all', types: [] });
const view = ref<'cards' | 'timeline'>('cards');
const viewOptions = [
  { key: 'cards', label: '封面卡' },
  { key: 'timeline', label: '时间轴' },
];
const page = ref(1);
const pageSize = 24;
const items = ref<LibraryItem[]>([]);
const total = ref(0);
const selectedIds = ref<number[]>([]);
const importOpen = ref(false);
const busy = ref(false);
const error = ref('');

/**
 * 预览层状态：素材点击复用 VideoPreview。
 * 有 source_id 的素材是真语料行，按 source 预览才能拿到 stream_url 直接播；
 * 纯演示素材（无 source_id）只展示封面与已有字段，不发无意义的预览请求。
 */
const previewOpen = ref(false);
const previewIndex = ref(0);
const previewItems = ref<any[]>([]);
const toPreviewItem = (i: LibraryItem) => (i.source_id && i.video_ready
  ? { ...i, id: i.source_id, __preview_kind: 'source' }
  : { ...i, cover: i.cover || '', __preview_kind: 'library' });
const openItem = (item: LibraryItem) => {
  const idx = items.value.findIndex((i) => i.id === item.id);
  previewItems.value = items.value.map(toPreviewItem);
  previewIndex.value = Math.max(0, idx);
  previewOpen.value = true;
};

/** 分类树计数：从一份全量样本派生（后端分页，最多取 200 条），不写死 */
const facetItems = ref<LibraryItem[]>([]);
const facetTotal = computed(() => Math.max(total.value, facetItems.value.length));

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)));
const timelineGroups = computed(() => groupByTimeline(items.value));
const pageAllSelected = computed(() => items.value.length > 0 && items.value.every((i) => selectedIds.value.includes(i.id)));

const countBy = (pick: (item: LibraryItem) => string | undefined): SideTreeGroup[] => {
  const map = new Map<string, number>();
  for (const item of facetItems.value) {
    const key = pick(item);
    if (!key) continue;
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  return [...map.entries()]
    .map(([value, count]) => ({ value, count, label: value === 'other' ? '其他' : sourceLabel(value) }))
    .sort((a, b) => b.count - a.count);
};

const platformGroups = computed(() => countBy((i) => i.source || 'other'));
const typeGroups = computed<SideTreeGroup[]>(() => {
  const labelOf: Record<string, string> = {
    video: '视频', image: '图片', article: '图文', post: '动态', other: '其他',
    import: '导入', analysis: '分析', render: '成片',
  };
  return countBy((i) => i.type || 'other').map((g) => ({ ...g, label: labelOf[g.value] ?? g.value }));
});
const favoriteCount = computed(() => facetItems.value.filter((i) => i.favorite).length);
const isAllScope = computed(
  () => !filters.value.sources.length && !filters.value.types.length && filters.value.favorite !== 'true',
);

const chipClass = (active: boolean) =>
  cn(
    'shrink-0 whitespace-nowrap rounded-full border px-2 py-1 text-[11.5px] transition-colors',
    active
      ? 'border-primary/40 bg-primary/10 font-medium text-primary'
      : 'border-border text-muted-foreground hover:border-ring/60 hover:text-foreground',
  );

const setView = (next: string) => {
  view.value = next === 'timeline' ? 'timeline' : 'cards';
  try { localStorage.setItem(VIEW_STORAGE_KEY, view.value); } catch { /* ignore storage failure */ }
};

const setSelected = (id: number, checked: boolean) => {
  const next = new Set(selectedIds.value);
  if (checked) next.add(id); else next.delete(id);
  selectedIds.value = [...next];
};

const togglePageSelection = () => {
  const pageIds = items.value.map((i) => i.id);
  if (pageAllSelected.value) {
    selectedIds.value = selectedIds.value.filter((id) => !pageIds.includes(id));
    return;
  }
  selectedIds.value = [...new Set([...selectedIds.value, ...pageIds])];
};

/** 侧树 / 窄屏 chip 的点击：单值切换（平台、类型、收藏），全部=清空 */
const selectScope = (payload: { kind: 'all' | 'source' | 'type' | 'favorite'; value?: string }) => {
  const next: LibraryFilters = { ...filters.value, sources: [...filters.value.sources], types: [...filters.value.types] };
  if (payload.kind === 'all') {
    next.sources = [];
    next.types = [];
    next.favorite = 'all';
  } else if (payload.kind === 'favorite') {
    next.favorite = next.favorite === 'true' ? 'all' : 'true';
  } else if (payload.kind === 'source' && payload.value) {
    next.sources = next.sources.includes(payload.value)
      ? next.sources.filter((s) => s !== payload.value)
      : [...next.sources, payload.value];
  } else if (payload.kind === 'type' && payload.value) {
    next.types = next.types.includes(payload.value)
      ? next.types.filter((t) => t !== payload.value)
      : [...next.types, payload.value];
  }
  filters.value = next;
  reload();
};

const loadFacets = async () => {
  try {
    const res = await api.get<{ items: LibraryItem[]; total: number }>(`/library?page=1&pageSize=${FACET_PAGE_SIZE}`);
    facetItems.value = Array.isArray(res?.items) ? res.items : [];
  } catch {
    facetItems.value = [];
  }
};

const load = async () => {
  busy.value = true;
  error.value = '';
  try {
    const params = new URLSearchParams({
      page: String(page.value),
      pageSize: String(pageSize),
      q: keyword.value.trim(),
    });
    if (filters.value.sources.length) params.set('source', filters.value.sources.join(','));
    if (filters.value.types.length) params.set('type', filters.value.types.join(','));
    if (filters.value.favorite !== 'all') params.set('favorite', filters.value.favorite);
    if (filters.value.range !== 'all') params.set('range', filters.value.range);

    const res = await api.get<{ items: LibraryItem[]; total: number }>(`/library?${params}`);
    items.value = Array.isArray(res?.items) ? res.items : [];
    total.value = Number(res?.total ?? 0);
    selectedIds.value = selectedIds.value.filter((id) => items.value.some((i) => i.id === id));
  } catch (e: any) {
    error.value = e.message ?? '加载失败';
    items.value = [];
    total.value = 0;
  } finally {
    busy.value = false;
  }
};

const reload = () => { page.value = 1; void load(); void loadFacets(); };
const goPage = (p: number) => { page.value = Math.max(1, p); void load(); };
const resetFilters = () => {
  keyword.value = '';
  filters.value = { sources: [], favorite: 'all', range: 'all', types: [] };
  reload();
};

const toggleFavorite = async (item: LibraryItem) => {
  try {
    const updated = await api.post(`/library/${item.id}/favorite`, {});
    item.favorite = !!updated?.favorite;
    const facet = facetItems.value.find((i) => i.id === item.id);
    if (facet) facet.favorite = item.favorite;
    notify(item.favorite ? '已收藏' : '已取消收藏');
  } catch (e: any) { notify(e.message ?? '操作失败'); }
};

const remove = async (id: number) => {
  try { await api.del(`/library/${id}`); notify('已删除'); await load(); await loadFacets(); }
  catch (e: any) { notify(e.message ?? '删除失败'); }
};

const batchRemove = async () => {
  const ids = [...selectedIds.value];
  if (!ids.length) return;
  try {
    for (const id of ids) await api.del(`/library/${id}`);
    selectedIds.value = [];
    notify(`已删除 ${ids.length} 条素材`);
    await load();
    await loadFacets();
  } catch (e: any) { notify(e.message ?? '批量删除失败'); }
};

onMounted(() => {
  try {
    const saved = localStorage.getItem(VIEW_STORAGE_KEY);
    if (saved === 'timeline' || saved === 'cards' || saved === 'list') {
      view.value = saved === 'timeline' ? 'timeline' : 'cards';
    }
  } catch { /* ignore storage failure */ }
  void load();
  void loadFacets();
});
</script>
