<template>
  <div class="page-stack">
    <PageHeader :title="plugin?.name ?? '插件详情'" :description="plugin?.page?.description ?? plugin?.description" eyebrow="PLUGIN DETAIL">
      <template #actions><NuxtLink to="/plugins" class="text-[12.5px] text-accent hover:underline">← 插件管理</NuxtLink></template>
    </PageHeader>

    <div v-if="loading" class="rounded-xl border border-border p-5"><SkeletonRows :count="4" /></div>
    <div v-else-if="!plugin" class="rounded-xl border border-dashed border-border p-8 text-center text-[13px] text-muted-foreground">插件不存在或目录已移除。</div>
    <template v-else>
      <Panel :title="`能力声明 · ${plugin.capabilities?.length ?? 0} 项`">
        <div class="flex flex-wrap gap-1.5">
          <Badge v-for="c in plugin.capabilities ?? []" :key="c" tone="outline" class="font-mono">{{ c }}</Badge>
          <span v-if="!plugin.capabilities?.length" class="text-[12px] text-muted-foreground">无</span>
        </div>
        <p class="mt-3 text-[12px] leading-relaxed text-muted-foreground">能力声明用于展示插件用途；P1 不做权限沙箱（那是 P3）。启用即表示信任该本地插件目录里的代码。</p>
      </Panel>

      <Panel title="配置" description="配置保存在本机 sqlite，仅影响当前安装。">
        <div v-if="!plugin.settings?.length" class="text-[12.5px] text-muted-foreground">该插件没有可配置项。</div>
        <div v-else class="grid gap-3.5">
          <label v-for="s in plugin.settings" :key="s.key" class="grid gap-1.5">
            <span class="text-[12.5px] font-medium">{{ s.label }}</span>
            <select
              v-if="s.type === 'select'"
              :value="cfg[s.key] ?? s.default"
              class="h-9 rounded-lg border border-input bg-background px-2 text-[13px]"
              @change="cfg[s.key] = ($event.target as HTMLSelectElement).value"
            >
              <option v-for="o in s.options ?? []" :key="o" :value="o">{{ o }}</option>
            </select>
            <input
              v-else-if="s.type === 'boolean'"
              type="checkbox"
              :checked="cfg[s.key] ?? s.default"
              class="h-4 w-4 accent-[var(--primary)]"
              @change="cfg[s.key] = ($event.target as HTMLInputElement).checked"
            />
            <Input v-else v-model="cfg[s.key] as string" :placeholder="String(s.default ?? '')" size="md" />
            <span v-if="s.help" class="text-[11.5px] leading-relaxed text-muted-foreground">{{ s.help }}</span>
          </label>
          <div class="flex items-center gap-2 border-t border-border pt-3">
            <Button variant="primary" size="sm" :disabled="saving" @click="save">{{ saving ? '保存中…' : '保存配置' }}</Button>
            <span v-if="saved" class="text-[12px] text-success">已保存</span>
          </div>
        </div>
      </Panel>

      <Panel v-if="plugin.id === 'local-agent-bridge'" title="本机 Agent 状态" description="探测本机 codex / opencode-bridge 是否可用。">
        <div class="grid gap-2 text-[12.5px]">
          <div class="flex items-center justify-between rounded-lg border border-border px-3 py-2">
            <span>opencode-bridge · 127.0.0.1:18472</span>
            <Badge :tone="bridge === null ? 'muted' : bridge ? 'success' : 'danger'">{{ bridge === null ? '检测中' : bridge ? '在线' : '离线' }}</Badge>
          </div>
          <p class="text-[11.5px] leading-relaxed text-muted-foreground">写稿走的是后端 <code class="rounded bg-secondary px-1">common/ai.service.ts</code> 的 codex 通道（<code class="rounded bg-secondary px-1">AI_LOCAL_AGENT=codex</code>），成稿正文由本机 agent 生成，不出本机。</p>
        </div>
      </Panel>
    </template>
  </div>
</template>

<script setup lang="ts">
import type { PluginItem } from '~/composables/usePlugins';

const route = useRoute();
const api = useApi();
const notify = useToast();
const plugin = ref<PluginItem | null>(null);
const cfg = ref<Record<string, any>>({});
const loading = ref(true);
const saving = ref(false);
const saved = ref(false);
const bridge = ref<boolean | null>(null);

const load = async () => {
  loading.value = true;
  try {
    const data = await api.get<{ plugin: PluginItem | null }>(`/plugins/${route.params.id}`);
    plugin.value = data?.plugin ?? null;
    cfg.value = { ...(data?.plugin?.config ?? {}) };
  } catch {
    plugin.value = null;
  } finally {
    loading.value = false;
  }
};

const save = async () => {
  if (!plugin.value) return;
  saving.value = true;
  saved.value = false;
  try {
    const data = await api.post<{ plugin: PluginItem }>(`/plugins/${plugin.value.id}/config`, { config: cfg.value });
    plugin.value = data.plugin;
    saved.value = true;
    notify('配置已保存');
  } catch (e: any) {
    notify(`保存失败：${e?.message ?? ''}`);
  } finally {
    saving.value = false;
  }
};

onMounted(async () => {
  await load();
  if (plugin.value?.id === 'local-agent-bridge') {
    try {
      const data = await api.get<{ probe: { online: boolean } }>(`/plugins/${plugin.value.id}/probe`);
      bridge.value = !!data?.probe?.online;
    } catch {
      bridge.value = false;
    }
  }
});
</script>
