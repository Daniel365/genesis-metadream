<template>
  <Sheet
    :model-value="open"
    title="筛选选题"
    description="选题、内容来源、类型与平台都收在这里；列表实时更新。"
    wide
    @update:model-value="emit('update:open', $event)"
  >
    <div class="grid gap-4" data-testid="filter-drawer-body">
      <!-- 顶部：激活数 + 一键清除（只操作共享 filters） -->
      <div class="flex items-center justify-between rounded-lg border border-border bg-background/50 px-3 py-2">
        <span class="text-[12px] text-muted-foreground">
          已选 <b class="font-mono text-foreground" data-testid="drawer-active-count">{{ activeCount }}</b> 项筛选条件
        </span>
        <Button size="sm" variant="ghost" class="h-7 text-[11.5px]" data-testid="clear-all" @click="emit('reset')">
          <RotateCcw class="mr-1 h-3 w-3" />清除全部
        </Button>
      </div>

      <!-- 搜索：直接读写共享 keyword，不造本地副本 -->
      <section class="grid gap-1.5">
        <Label label="搜索" />
        <div class="relative">
          <Search class="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground/60" />
          <Input
            :model-value="filters.keyword"
            class="h-8 bg-card pl-8 text-[12.5px]"
            placeholder="搜索标题、作者、关键词（含历史）"
            data-testid="drawer-keyword"
            @update:model-value="setField('keyword', String($event))"
          />
        </div>
      </section>

      <!-- 选题 / 内容来源 / 类型：原分类树三组，收编进抽屉 -->
      <section
        v-for="group in FACET_GROUPS"
        :key="group.key"
        class="grid gap-1.5"
        :data-testid="`facet-${group.key}`"
      >
        <Label :label="group.label" />
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            :data-testid="`facet-${group.key}-all`"
            :aria-pressed="groupValues(group.key).length === 0"
            :class="chipClass(groupValues(group.key).length === 0)"
            @click="clearGroup(group.key)"
          >{{ group.allLabel }}</button>
          <button
            v-for="item in group.items"
            :key="item.key"
            type="button"
            :data-testid="`facet-${group.key}-${item.key}`"
            :aria-pressed="groupValues(group.key).includes(item.key)"
            :class="chipClass(groupValues(group.key).includes(item.key))"
            :title="item.hint"
            @click="toggleFacet(group.key, item.key)"
          >
            {{ item.label }}<span class="ml-1 font-mono text-[9.5px] opacity-70">{{ countByTaxonomy(group.key, item.key) }}</span>
          </button>
        </div>
      </section>

      <!-- 平台多选（统一表达：全部 + 各平台，替代旧下拉 + 胶囊双源） -->
      <section class="grid gap-1.5">
        <Label label="平台" />
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="platform-all"
            :aria-pressed="filters.platforms.length === 0"
            :class="chipClass(filters.platforms.length === 0)"
            @click="togglePlatform('all')"
          >全部</button>
          <button
            v-for="p in SOURCE_PLATFORMS"
            :key="p.key"
            type="button"
            :data-testid="`platform-${p.key}`"
            :aria-pressed="filters.platforms.includes(p.key)"
            :class="chipClass(filters.platforms.includes(p.key))"
            @click="togglePlatform(p.key)"
          >
            {{ p.label }}<span class="ml-1 font-mono text-[9.5px] opacity-70">{{ countByPlatform(p.key) }}</span>
          </button>
        </div>
      </section>

      <!-- 发布时间 -->
      <section class="grid gap-1.5">
        <Label label="发布时间" />
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            v-for="opt in DAYS_OPTIONS"
            :key="opt"
            type="button"
            :data-testid="`days-${opt}`"
            :aria-pressed="filters.days === opt"
            :class="chipClass(filters.days === opt)"
            @click="setField('days', opt)"
          >{{ opt }}</button>
        </div>
      </section>

      <!-- 排序 -->
      <section class="grid gap-1.5">
        <Label label="排序" />
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            v-for="opt in sortOptions"
            :key="opt.key"
            type="button"
            :data-testid="`sort-${opt.key}`"
            :aria-pressed="filters.sort === opt.key"
            :class="chipClass(filters.sort === opt.key)"
            @click="setField('sort', opt.key)"
          >{{ opt.label }}</button>
        </div>
      </section>

      <!-- 已选条件回显 -->
      <section class="grid gap-1.5 rounded-lg border border-border bg-background/40 p-2.5">
        <p class="text-[10.5px] font-medium text-muted-foreground">已选条件</p>
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            v-for="chip in activeChips"
            :key="chip.id"
            type="button"
            class="group inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[10.5px] text-foreground"
            :aria-label="`移除筛选 ${chip.label}`"
            @click="emit('remove', chip)"
          >
            {{ chip.label }}<X class="h-3 w-3 text-muted-foreground group-hover:text-foreground" />
          </button>
          <span v-if="!activeCount" class="text-[10.5px] text-muted-foreground/70">当前无附加筛选</span>
        </div>
      </section>

      <!-- 采集触点（可折叠） -->
      <CollapsibleModule title="采集触点" description="采集关键词、每平台条数与采集动作" :default-collapsed="true">
        <div class="grid gap-2">
          <div class="flex flex-wrap items-end gap-2">
            <label class="min-w-[150px] flex-1 text-[10.5px] font-medium text-muted-foreground">
              采集关键词（逗号分隔）
              <Input
                :model-value="filters.keywords"
                data-testid="collect-keywords"
                class="mt-1 h-8 bg-card text-[12.5px]"
                placeholder="逗号分隔采集关键词"
                @update:model-value="setField('keywords', String($event))"
              />
            </label>
            <label class="w-20 text-[10.5px] font-medium text-muted-foreground">
              每平台条数
              <Input
                :model-value="String(filters.limit)"
                type="number"
                min="1"
                max="50"
                data-testid="collect-limit"
                class="mt-1 h-8 bg-card text-[12.5px]"
                @update:model-value="setField('limit', Math.max(1, Math.min(50, Number($event) || 1)))"
              />
            </label>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="ghost" class="h-8 border border-border text-[12px]" :disabled="collecting" data-testid="collect-hot" @click="emit('collect', 'hot')">
              <Zap class="mr-1 h-3 w-3" />热点采集
            </Button>
            <Button size="sm" variant="dark" class="h-8 text-[12px]" :disabled="collecting" data-testid="collect-rules" @click="emit('collect', 'rules')">
              {{ collecting ? '采集中…' : '按规则采集' }}
            </Button>
          </div>
        </div>
      </CollapsibleModule>

      <p class="text-[10.5px] leading-relaxed text-muted-foreground/80">
        ⓘ 低粉爆款：粉丝 ≤ 1 万、点赞 ≥ 1,000 且赞粉比 ≥ 1；热度与互动口径仅在同一平台内比较。
      </p>
    </div>

    <template #footer>
      <Button variant="ghost" size="sm" @click="emit('update:open', false)">关闭</Button>
      <Button size="sm" variant="dark" @click="emit('reset')">清除全部筛选</Button>
    </template>
  </Sheet>
</template>

<script setup lang="ts">
import { RotateCcw, Search, X, Zap } from 'lucide-vue-next';
import { cn } from '~/lib/utils';
import {
  DAYS_OPTIONS,
  FACET_GROUPS,
  SOURCE_PLATFORMS,
  type SourcesChip,
  type SourcesFilterState,
} from '~/composables/useSourcesFilter';

type FacetKey = 'topic' | 'source' | 'kind';

const props = defineProps<{
  open: boolean;
  filters: SourcesFilterState;
  activeChips: SourcesChip[];
  activeCount: number;
  countByPlatform: (key: string) => number;
  countByTaxonomy: (groupKey: FacetKey, itemKey: string) => number;
  collecting?: boolean;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  'update:filters': [value: SourcesFilterState];
  'remove': [chip: SourcesChip];
  'reset': [];
  'collect': [mode: 'rules' | 'hot'];
}>();

const sortOptions = [
  { key: 'heat' as const, label: '互动热度' },
  { key: 'ratio' as const, label: '赞粉比' },
  { key: 'new' as const, label: '最新发布' },
];

const FIELD: Record<FacetKey, 'topics' | 'contents' | 'kinds'> = {
  topic: 'topics',
  source: 'contents',
  kind: 'kinds',
};

/** 单一状态源：控件通过 emit 写回父层共享 filters ref，不建本地副本；副驾 bridge 写入即实时回显。 */
const setField = <K extends keyof SourcesFilterState>(field: K, value: SourcesFilterState[K]) => {
  emit('update:filters', { ...props.filters, [field]: value });
};

const groupValues = (key: FacetKey) => props.filters[FIELD[key]];

const toggleFacet = (group: FacetKey, itemKey: string) => {
  const field = FIELD[group];
  const current = props.filters[field];
  const next = current.includes(itemKey)
    ? current.filter((v) => v !== itemKey)
    : [...current, itemKey];
  setField(field, next);
};

const clearGroup = (group: FacetKey) => setField(FIELD[group], []);

const togglePlatform = (key: string) => {
  const platforms = key === 'all'
    ? []
    : props.filters.platforms.includes(key)
      ? props.filters.platforms.filter((p) => p !== key)
      : [...props.filters.platforms, key];
  setField('platforms', platforms);
};

const chipClass = (active: boolean) => cn(
  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition-colors',
  active ? 'border-foreground bg-foreground font-semibold text-background' : 'border-border text-muted-foreground hover:border-ring',
);
</script>
