<template>
  <Panel padded class="gap-3 rounded-xl">
    <template #header>
      <div class="flex items-center gap-2">
        <SlidersHorizontal class="h-4 w-4 text-primary" />
        <span>筛选素材</span>
        <span v-if="activeCount" class="rounded-full bg-primary px-1.5 py-0.5 font-mono text-[10px] leading-none text-primary-foreground">{{ activeCount }}</span>
      </div>
    </template>
    <template #actions>
      <button
        type="button"
        class="text-[11.5px] text-muted-foreground transition-colors hover:text-primary hover:underline disabled:opacity-40"
        :disabled="!activeCount && !keyword"
        @click="emit('reset')"
      >
        全部 / 清空筛选
      </button>
    </template>

    <label class="relative block">
      <Search class="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        :model-value="keyword"
        size="sm"
        class="pl-8"
        placeholder="搜索标题、作者或链接"
        smart
        target-id="library.keyword"
        :supports-ai="false"
        field-hint="素材库关键词过滤"
        @update:model-value="emit('update:keyword', String($event ?? ''))"
        @keyup.enter="emit('apply')"
      />
    </label>

    <div class="grid gap-3">
      <div class="grid grid-cols-[72px_minmax(0,1fr)] items-start gap-3">
        <span class="pt-1 text-[11.5px] font-medium text-muted-foreground">来源</span>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="option in sourceOptions"
            :key="option.value"
            type="button"
            :aria-pressed="option.value === 'all' ? !modelValue.sources.length : modelValue.sources.includes(option.value)"
            :class="chipClass(option.value === 'all' ? !modelValue.sources.length : modelValue.sources.includes(option.value))"
            @click="toggle('sources', option.value)"
          >
            <span class="h-1.5 w-1.5 rounded-full" :class="sourceColor(option.value)" />
            {{ option.label }}
          </button>
        </div>
      </div>

      <div class="grid grid-cols-[72px_minmax(0,1fr)] items-start gap-3">
        <span class="pt-1 text-[11.5px] font-medium text-muted-foreground">收藏</span>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="option in favoriteOptions"
            :key="option.value"
            type="button"
            :aria-pressed="option.value === 'all' ? modelValue.favorite === 'all' : modelValue.favorite === option.value"
            :class="chipClass(option.value === 'all' ? modelValue.favorite === 'all' : modelValue.favorite === option.value)"
            @click="emit('update:modelValue', { ...modelValue, favorite: option.value as FavoriteFilter })"
          >
            <Star v-if="option.value === 'true'" class="h-3 w-3" :class="modelValue.favorite === 'true' ? 'fill-amber-400' : ''" />
            {{ option.label }}
          </button>
        </div>
      </div>

      <div class="grid grid-cols-[72px_minmax(0,1fr)] items-start gap-3">
        <span class="pt-1 text-[11.5px] font-medium text-muted-foreground">时间</span>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="option in rangeOptions"
            :key="option.value"
            type="button"
            :aria-pressed="modelValue.range === option.value"
            :class="chipClass(modelValue.range === option.value)"
            @click="emit('update:modelValue', { ...modelValue, range: option.value as RangeFilter })"
          >
            {{ option.label }}
          </button>
        </div>
      </div>

      <div class="grid grid-cols-[72px_minmax(0,1fr)] items-start gap-3">
        <span class="pt-1 text-[11.5px] font-medium text-muted-foreground">类型</span>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="option in typeOptions"
            :key="option.value"
            type="button"
            :aria-pressed="option.value === 'all' ? !modelValue.types.length : modelValue.types.includes(option.value)"
            :class="chipClass(option.value === 'all' ? !modelValue.types.length : modelValue.types.includes(option.value))"
            @click="toggle('types', option.value)"
          >
            {{ option.label }}
          </button>
        </div>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-1.5 border-t border-border pt-2.5 text-[11px] text-muted-foreground">
      <span>已选：</span>
      <template v-if="activeTags.length">
        <span v-for="tag in activeTags" :key="tag.key" class="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5">
          {{ tag.label }}
          <button type="button" class="text-[13px] leading-none hover:text-primary" :aria-label="`移除 ${tag.label}`" @click="removeTag(tag)">×</button>
        </span>
      </template>
      <span v-else>全部素材</span>
      <span class="ml-auto font-mono">筛选后 {{ total }} 条</span>
      <Button size="sm" @click="emit('apply')">应用筛选</Button>
    </div>
  </Panel>
</template>

<script setup lang="ts">
import { Search, SlidersHorizontal, Star } from 'lucide-vue-next';
import { cn } from '~/lib/utils';
import type { FavoriteFilter, LibraryFilters, RangeFilter } from './shared';

const props = defineProps<{
  modelValue: LibraryFilters;
  keyword: string;
  total: number;
}>();
const emit = defineEmits<{
  'update:modelValue': [LibraryFilters];
  'update:keyword': [string];
  apply: [];
  reset: [];
}>();

const sourceOptions = [
  { value: 'all', label: '全部来源' },
  { value: 'douyin', label: '抖音' },
  { value: 'xiaohongshu', label: '小红书' },
  { value: 'wechat', label: '微信公众号' },
  { value: 'bilibili', label: 'B站' },
  { value: 'youtube', label: 'YouTube' },
  { value: 'x', label: 'X' },
  { value: 'other', label: '其他' },
];
const favoriteOptions = [
  { value: 'all', label: '全部' },
  { value: 'true', label: '已收藏' },
  { value: 'false', label: '未收藏' },
];
const rangeOptions = [
  { value: 'all', label: '全部时间' },
  { value: '7d', label: '近 7 天' },
  { value: '30d', label: '近 30 天' },
];
const typeOptions = [
  { value: 'all', label: '全部类型' },
  { value: 'video', label: '视频' },
  { value: 'image', label: '图片' },
  { value: 'article', label: '图文' },
  { value: 'post', label: '动态' },
  { value: 'other', label: '其他' },
];

const sourceLabel = (value: string) => sourceOptions.find((o) => o.value === value)?.label ?? value;
const typeLabel = (value: string) => typeOptions.find((o) => o.value === value)?.label ?? value;

const activeCount = computed(() =>
  props.modelValue.sources.length + props.modelValue.types.length +
  (props.modelValue.favorite === 'all' ? 0 : 1) + (props.modelValue.range === 'all' ? 0 : 1),
);

const activeTags = computed(() => [
  ...props.modelValue.sources.map((value) => ({ key: `s-${value}`, label: sourceLabel(value), field: 'sources' as const, value })),
  ...props.modelValue.types.map((value) => ({ key: `t-${value}`, label: typeLabel(value), field: 'types' as const, value })),
  ...(props.modelValue.favorite === 'all' ? [] : [{ key: 'favorite', label: props.modelValue.favorite === 'true' ? '已收藏' : '未收藏', field: 'favorite' as const, value: 'all' }]),
  ...(props.modelValue.range === 'all' ? [] : [{ key: 'range', label: props.modelValue.range === '7d' ? '近 7 天' : '近 30 天', field: 'range' as const, value: 'all' }]),
]);

const chipClass = (active: boolean) => cn(
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] transition-colors',
  active
    ? 'border-primary/60 bg-primary/10 font-medium text-primary shadow-sm'
    : 'border-border bg-background text-muted-foreground hover:border-ring/50 hover:bg-secondary/60 hover:text-foreground',
);

const sourceColor = (s: string) => ({
  douyin: 'bg-rose-400', xiaohongshu: 'bg-red-400', wechat: 'bg-emerald-400',
  bilibili: 'bg-sky-400', youtube: 'bg-red-500', x: 'bg-foreground', other: 'bg-muted-foreground',
}[s] ?? 'bg-muted-foreground');

const toggle = (field: 'sources' | 'types', value: string) => {
  const current = props.modelValue[field];
  const next = value === 'all' ? [] : current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
  emit('update:modelValue', { ...props.modelValue, [field]: next });
};

const removeTag = (tag: (typeof activeTags.value)[number]) => {
  if (tag.field === 'favorite' || tag.field === 'range') {
    emit('update:modelValue', { ...props.modelValue, [tag.field]: tag.value });
  } else {
    emit('update:modelValue', { ...props.modelValue, [tag.field]: props.modelValue[tag.field].filter((v) => v !== tag.value) });
  }
};
</script>
