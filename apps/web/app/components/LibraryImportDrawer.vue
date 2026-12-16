<template>
  <Sheet
    :model-value="modelValue"
    title="导入素材"
    description="粘贴作品链接，可一次多条：换行、逗号或空格分隔都行。"
    wide
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="grid gap-3.5">
      <!--
        两种导入方式：解析链接（去水印原片，复用资源模块的解析器）
        / 批量粘贴链接（只要素材记录，不落原片）。
      -->
      <div class="flex flex-wrap items-center gap-1.5">
        <button
          v-for="m in modes"
          :key="m.key"
          type="button"
          class="rounded-full px-3 py-1 text-[12.5px] transition-colors"
          :class="mode === m.key ? 'bg-foreground font-medium text-background' : 'border border-border bg-card text-muted-foreground hover:text-foreground'"
          :aria-pressed="mode === m.key"
          @click="mode = m.key"
        >{{ m.label }}</button>
        <span class="ml-auto text-[10.5px] text-muted-foreground/80">{{ modes.find((m) => m.key === mode)?.desc }}</span>
      </div>

      <!-- 解析导入：一条链接 → 标题/封面/无水印直链 → 导入素材库 -->
      <VideoResolver
        v-if="mode === 'resolve'"
        :workspace-id="workspaceId"
        embed
        can-import
        @imported="onResolvedImported"
      />

      <!-- 批量导入：只要素材记录 -->
      <template v-else>
      <section class="grid gap-2">
        <div class="flex items-center justify-between">
          <Label label="作品链接" />
          <span class="font-mono text-[10.5px] text-muted-foreground">
            {{ entries.length }} 条 · 合法 {{ validEntries.length }} · 剔除 {{ entries.length - validEntries.length }}
          </span>
        </div>
        <Textarea
          :model-value="text"
          rows="6"
          placeholder="https://www.douyin.com/video/…&#10;https://www.xiaohongshu.com/explore/…&#10;也支持逗号 / 空格分隔一次贴多条"
          @update:model-value="text = $event"
        />
        <p class="text-[11px] leading-relaxed text-muted-foreground">
          支持抖音 / 小红书 / 公众号 / B站 / YouTube / X 链接；仅接受 http(s) 开头的地址，其余条目会被自动剔除。
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <Button variant="primary" size="sm" :disabled="busy || !selectableCount" @click="submit">
            <Upload class="h-3.5 w-3.5" />{{ busy ? '提交中…' : `提交 ${selectableCount} 条` }}
          </Button>
          <Button size="sm" :disabled="busy || !text" @click="text = ''">清空</Button>
          <span v-if="submitted" class="ml-auto text-[11.5px] text-muted-foreground">
            已提交 {{ submitted.count }} 条，进度见右上角
          </span>
        </div>
      </section>

      <!-- 待导入列表（可勾选 / 可收起） -->
      <section v-if="entries.length" class="grid gap-1.5 rounded-lg border border-border bg-background/40 p-2.5">
        <header class="flex flex-wrap items-center gap-2 text-[11.5px] text-muted-foreground">
          <label class="flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              class="h-3 w-3 accent-[var(--primary)]"
              :checked="allSelected"
              :indeterminate.prop="someSelected && !allSelected"
              @change="toggleAll(($event.target as HTMLInputElement).checked)"
            />
            全选
          </label>
          <span class="text-muted-foreground/60">|</span>
          <span>已选 {{ selectedCount }} / {{ validEntries.length }} 条</span>
          <button
            v-if="entries.length > COLLAPSE_AT && expanded"
            type="button"
            class="ml-auto rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            @click="expanded = false"
          >
            全部收起
          </button>
        </header>

        <ul class="grid gap-1">
          <li
            v-for="(entry, idx) in visibleEntries"
            :key="`${idx}-${entry.url}`"
            :class="cn(
              'grid grid-cols-[14px_minmax(0,1fr)_auto] items-center gap-2 rounded-md border px-2 py-1.5',
              entry.valid ? 'border-border/60' : 'border-destructive/40 bg-destructive/[0.06]',
            )"
          >
            <input
              type="checkbox"
              class="h-3 w-3 accent-[var(--primary)]"
              :disabled="!entry.valid"
              :checked="entry.valid && selected.has(entry.url)"
              :aria-label="`选择 ${entry.url}`"
              @change="toggleOne(entry.url, ($event.target as HTMLInputElement).checked)"
            />
            <p class="min-w-0 truncate font-mono text-[11px]" :class="entry.valid ? 'text-foreground/90' : 'text-destructive/90'" :title="entry.url">
              {{ entry.url }}
            </p>
            <Badge v-if="!entry.valid" tone="danger" class="shrink-0">非 http(s)</Badge>
            <span v-else class="shrink-0 text-[10.5px] text-muted-foreground">{{ entry.host }}</span>
          </li>
        </ul>

        <button
          v-if="entries.length > COLLAPSE_AT && !expanded"
          type="button"
          class="justify-self-start rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          @click="expanded = true"
        >
          展开其余 {{ entries.length - visibleEntries.length }} 条
        </button>
      </section>

      <!-- 提交结果 -->
      <section v-if="submitted" class="grid gap-1.5 rounded-lg border border-success/40 bg-success/[0.07] p-2.5">
        <p class="flex items-center gap-1.5 text-[12px] font-medium text-foreground">
          <CheckCircle2 class="h-3.5 w-3.5 text-success" />
          已提交 {{ submitted.count }} 条，进度见右上角
        </p>
        <p class="text-[11px] leading-relaxed text-muted-foreground">
          解析在后台进行，这里不轮询进度；<template v-if="submitted.taskIds.length">任务 ID：<span class="font-mono">{{ submitted.taskIds.join(', ') }}</span>。</template>
          完成后素材会出现在列表里。
        </p>
        <div class="flex gap-2">
          <Button size="sm" variant="outline" @click="viewProgress">查看进度</Button>
          <Button size="sm" variant="ghost" @click="reset">再导入一批</Button>
        </div>
      </section>
      </template>
    </div>

    <template #footer>
      <Button variant="ghost" size="sm" @click="emit('update:modelValue', false)">关闭</Button>
      <Button v-if="mode === 'batch'" size="sm" variant="primary" :disabled="busy || !selectableCount" @click="submit">
        <Upload class="h-3.5 w-3.5" />{{ busy ? '提交中…' : '导入素材' }}
      </Button>
    </template>
  </Sheet>
</template>

<script setup lang="ts">
import { CheckCircle2, Upload } from 'lucide-vue-next';
import { cn } from '~/lib/utils';
import VideoResolver from '~/components/resources/VideoResolver.vue';

interface Entry { url: string; valid: boolean; host: string }

const COLLAPSE_AT = 5;

const props = defineProps<{ modelValue: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [boolean]; imported: [] }>();
const api = useApi();
const { openProgressCenter } = useProgressCenter();
const workspaceId = useWorkspace().value?.id;

/**
 * 导入方式：
 *   resolve —— 解析视频（去水印），复用资源模块的解析器，带标题/封面/直链
 *   batch   —— 批量粘贴链接，只建素材记录
 */
const modes = [
  { key: 'resolve', label: '解析视频（去水印）', desc: '抖音 / 小红书 / B站 … 解析标题、封面与无水印原片' },
  { key: 'batch', label: '批量粘贴链接', desc: '一次多条，只建素材记录，不下载原片' },
] as const;
const mode = ref<'resolve' | 'batch'>('resolve');

const onResolvedImported = () => {
  submitted.value = null;
  emit('imported');
};

const text = ref('');
/** 选中集按 url 存：用户改动文本时行号会漂移，url 不会 */
const selected = ref<Set<string>>(new Set());
const expanded = ref(false);
const busy = ref(false);
const submitted = ref<{ count: number; taskIds: number[] } | null>(null);

/** 逐行 / 逗号 / 分号 / 空格 / 顿号 均可分隔，一次贴一大批也不用手工整理 */
const entries = computed<Entry[]>(() => {
  const seenUrl = new Set<string>();
  return text.value
    .split(/[\s,，、;；]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .filter((url) => (seenUrl.has(url) ? false : (seenUrl.add(url), true)))
    .map((url) => {
      const valid = /^https?:\/\/\S+$/i.test(url);
      let host = '';
      try { host = valid ? new URL(url).hostname.replace(/^www\./, '') : ''; } catch { host = ''; }
      return { url, valid, host };
    });
});

const validEntries = computed(() => entries.value.filter((e) => e.valid));
const visibleEntries = computed(() => (expanded.value ? entries.value : entries.value.slice(0, COLLAPSE_AT)));
const selectedCount = computed(() => validEntries.value.filter((e) => selected.value.has(e.url)).length);
const selectableCount = selectedCount;
const allSelected = computed(() => validEntries.value.length > 0 && validEntries.value.every((e) => selected.value.has(e.url)));
const someSelected = computed(() => validEntries.value.some((e) => selected.value.has(e.url)));

const toggleOne = (url: string, checked: boolean) => {
  const next = new Set(selected.value);
  if (checked) next.add(url); else next.delete(url);
  selected.value = next;
};
const toggleAll = (checked: boolean) => {
  selected.value = checked ? new Set(validEntries.value.map((e) => e.url)) : new Set<string>();
};

/** 新出现的合法链接默认勾选；用户手动取消过的不再回填 */
const seen = new Set<string>();
watch(validEntries, (list) => {
  const next = new Set(selected.value);
  for (const e of list) {
    if (seen.has(e.url)) continue;
    seen.add(e.url);
    next.add(e.url);
  }
  selected.value = next;
}, { immediate: true });

const submit = async () => {
  const urls = validEntries.value.filter((e) => selected.value.has(e.url)).map((e) => e.url);
  if (!urls.length || busy.value) return;
  busy.value = true;
  try {
    const res = await api.post<{ taskIds?: number[]; results?: { taskId?: number }[] }>('/library/import', { urls });
    const taskIds = Array.isArray(res?.taskIds)
      ? res.taskIds.filter((id): id is number => typeof id === 'number')
      : Array.isArray(res?.results)
        ? res.results.map((r) => r?.taskId).filter((id): id is number => typeof id === 'number')
        : [];
    submitted.value = { count: urls.length, taskIds };
    notify(`已提交 ${urls.length} 条，进度见右上角`);
    text.value = '';
    selected.value = new Set<string>();
    emit('imported');
  } catch (e: any) {
    notify(e.message ?? '导入失败');
  } finally {
    busy.value = false;
  }
};

const viewProgress = () => {
  openProgressCenter();
  emit('update:modelValue', false);
};

const reset = () => {
  text.value = '';
  selected.value = new Set<string>();
  seen.clear();
  expanded.value = false;
  submitted.value = null;
};

watch(() => props.modelValue, (v) => { if (v) expanded.value = false; });
</script>
