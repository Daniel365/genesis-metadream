<template>
  <div class="page-stack">
    <PageHeader title="插件管理" eyebrow="PLUGINS · 插件化 P1" description="放在项目 plugins/ 目录下的插件会自动出现在这里。开关与配置即时生效，不需要重启；新增插件目录后点「重新扫描」。">
      <template #actions>
        <Button variant="default" size="sm" :disabled="rescanning" @click="rescan">
          <RefreshCw class="h-3.5 w-3.5" :class="rescanning && 'animate-spin'" />重新扫描
        </Button>
      </template>
    </PageHeader>

    <div v-if="loading" class="grid gap-3 sm:grid-cols-2"><SkeletonRows v-for="i in 2" :key="i" :count="2" /></div>
    <div v-else-if="error" class="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-[12.5px] text-destructive">
      {{ error }} <button class="ml-2 underline" @click="load">重试</button>
    </div>
    <div v-else-if="!plugins.length" class="rounded-xl border border-dashed border-border p-8 text-center text-[13px] text-muted-foreground">
      还没有插件。把带 manifest.json 的目录放进项目的 plugins/ 文件夹，再点「重新扫描」。
    </div>
    <div v-else class="grid gap-3 lg:grid-cols-2">
      <Panel v-for="p in plugins" :key="p.id">
        <template #header>
          <div class="flex items-center gap-2">
            <span class="grid h-7 w-7 place-items-center rounded-md bg-secondary text-accent"><PlugZap class="h-4 w-4" /></span>
            <span>
              <strong class="text-[14px]">{{ p.name }}</strong>
              <span class="ml-1.5 font-mono text-[10.5px] text-muted-foreground">v{{ p.version }}</span>
            </span>
          </div>
        </template>
        <template #actions>
          <Badge :tone="p.enabled ? 'success' : 'muted'">{{ p.enabled ? '已启用' : '已停用' }}</Badge>
        </template>
        <p class="text-[12.5px] leading-relaxed text-muted-foreground">{{ p.description }}</p>
        <div class="mt-3 flex flex-wrap gap-1">
          <Badge v-for="c in p.capabilities ?? []" :key="c" tone="outline" class="font-mono">{{ c }}</Badge>
        </div>
        <div class="mt-3.5 flex items-center gap-2 border-t border-border pt-3">
          <button
            type="button"
            role="switch"
            :aria-checked="p.enabled"
            :class="cn('relative h-5 w-9 rounded-full transition-colors', p.enabled ? 'bg-primary' : 'bg-secondary')"
            @click="toggle(p)"
          >
            <span :class="cn('absolute top-0.5 h-4 w-4 rounded-full bg-background shadow transition-all', p.enabled ? 'left-[18px]' : 'left-0.5')" />
          </button>
          <span class="text-[12px] text-muted-foreground">{{ p.enabled ? '点击停用' : '点击启用' }}</span>
          <NuxtLink :to="`/plugins/${p.id}`" class="ml-auto text-[12px] text-accent hover:underline">详情与配置 →</NuxtLink>
        </div>
      </Panel>
    </div>

    <Panel title="插件从哪来" description="P1 采用本地目录加载：manifest.json 是唯一真源，sqlite 只记启停与配置。">
      <ol class="grid list-decimal gap-1.5 pl-5 text-[12.5px] leading-relaxed text-muted-foreground">
        <li>在 <code class="rounded bg-secondary px-1">plugins/你的插件id/manifest.json</code> 写 id、name、uiSlots、settings。</li>
        <li>点「重新扫描」——插件立即出现在侧栏对应分区和管理页，无需重启。</li>
        <li>删掉目录即彻底移除；只停用则保留配置，侧栏入口同步消失。</li>
      </ol>
    </Panel>
  </div>
</template>

<script setup lang="ts">
import { PlugZap, RefreshCw } from 'lucide-vue-next';
import { cn } from '~/lib/utils';
import type { PluginItem } from '~/composables/usePlugins';

const api = useApi();
const notify = useToast();
const plugins = ref<PluginItem[]>([]);
const loading = ref(false);
const rescanning = ref(false);
const error = ref('');

const load = async () => {
  loading.value = true;
  error.value = '';
  try {
    const data = await api.get<{ plugins: PluginItem[] }>('/plugins');
    plugins.value = data?.plugins ?? [];
  } catch (e: any) {
    error.value = e?.message ?? '插件列表加载失败';
  } finally {
    loading.value = false;
  }
};

const rescan = async () => {
  rescanning.value = true;
  try {
    const data = await api.post<{ plugins: PluginItem[] }>('/plugins/rescan');
    plugins.value = data?.plugins ?? [];
    await loadPluginSlots(true);
    notify('已重新扫描插件目录');
  } catch (e: any) {
    notify(`扫描失败：${e?.message ?? ''}`);
  } finally {
    rescanning.value = false;
  }
};

const toggle = async (p: PluginItem) => {
  try {
    await api.post(`/plugins/${p.id}/toggle`, { enabled: !p.enabled });
    p.enabled = !p.enabled;
    await loadPluginSlots(true);
    notify(`${p.name} 已${p.enabled ? '启用' : '停用'}`);
  } catch (e: any) {
    notify(`操作失败：${e?.message ?? ''}`);
  }
};

onMounted(load);
</script>
