<template>
  <SideDrawer
    :model-value="open"
    title="筛选选题"
    description="选题、内容来源、类型与平台都收在这里；列表实时更新。"
    size="md"
    storage-key="sources-filter"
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

      <!-- 搜索 / 三组分类 / 平台 / 时间 / 排序：与左侧栏共用同一份控件模板 -->
      <SourcesFilterControls
        :filters="filters"
        :count-by-platform="countByPlatform"
        :count-by-taxonomy="countByTaxonomy"
        @update:filters="emit('update:filters', $event)"
      />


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
  </SideDrawer>
</template>

<script setup lang="ts">
import { RotateCcw, X, Zap } from 'lucide-vue-next';
import type { SourcesChip, SourcesFilterState } from '~/composables/useSourcesFilter';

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

/** 采集触点的两个输入框仍写共享 filters（控件主体在 SourcesFilterControls 里） */
const setField = <K extends keyof SourcesFilterState>(field: K, value: SourcesFilterState[K]) => {
  emit('update:filters', { ...props.filters, [field]: value });
};
</script>
