<template>
  <div class="grid gap-3">
    <Panel
      title="本地桥接"
      description="探测插件声明的本地 Agent 桥接是否在线；Host / Port 作为插件配置保存，供后端探测读取。"
    >
      <template #actions>
        <Button size="sm" variant="default" :disabled="probing" @click="emit('probe', plugin.id)">
          {{ probing ? '探测中…' : '重新探测' }}
        </Button>
      </template>

      <div class="grid gap-3">
        <!-- 状态条：ok 与 online 同义 -->
        <div
          :class="
            cn(
              'flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-[12.5px]',
              online ? 'border-success/30 bg-success/10 text-success' : 'border-border bg-secondary/50 text-muted-foreground',
            )
          "
        >
          <span :class="cn('h-2 w-2 rounded-full', online ? 'bg-success' : 'bg-muted-foreground')" />
          <span class="font-medium">{{ online ? '桥接在线' : '桥接离线 / 未探测' }}</span>
          <span v-if="probe?.url" class="truncate font-mono text-[11px] opacity-80">{{ probe.url }}</span>
          <Badge v-if="typeof probe?.latencyMs === 'number'" tone="outline" class="ml-auto font-mono">
            {{ probe.latencyMs }}ms
          </Badge>
        </div>
        <p v-if="probe?.detail" class="text-[11.5px] leading-relaxed text-muted-foreground">{{ probe.detail }}</p>
        <p v-if="probe?.agents?.length" class="font-mono text-[11px] leading-relaxed text-muted-foreground">
          本机可用：<span v-for="(a, i) in probe.agents" :key="a.name">{{ i ? ' · ' : '' }}{{ a.name }} → {{ a.path }}</span>
        </p>
        <p v-if="probe?.observedAt" class="text-[11px] text-muted-foreground/80">
          探测时间：{{ new Date(probe.observedAt).toLocaleString() }}
        </p>

        <!-- 端点字段与插件 settings 共用同一个表单组件，不再手写第二份表单 -->
        <PluginSettingsForm
          v-model="draft"
          :schema="bridgeSchema"
          :disabled="saving"
          layout="grid"
          @validity="hasError = $event"
        />

        <div class="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="primary" :disabled="saving || hasError" @click="doSave">保存配置</Button>
          <Button size="sm" variant="secondary" :disabled="saving" @click="toggleRunning">
            {{ plugin.enabled ? '停止桥接' : '启动桥接' }}
          </Button>
          <span class="text-[11.5px] text-muted-foreground">启动 / 停止对应插件启用状态；探测由后端发起，避免浏览器跨域。</span>
        </div>

        <!-- 插件自身 manifest.settings 也走同一组件（保留旧链路，避免双重实现） -->
        <div v-if="(plugin.settings?.length ?? 0) > 0" class="grid gap-2 rounded-lg border border-border bg-background/40 p-3">
          <p class="text-[12px] font-medium">插件配置项</p>
          <PluginSettingsForm
            v-model="settingsDraft"
            :schema="(plugin.settings ?? []) as PluginSetting[]"
            :disabled="saving"
            layout="stack"
            @validity="(v: boolean) => (settingsDraftError = v)"
          />
          <div class="flex justify-end">
            <Button size="sm" variant="primary" :disabled="saving || settingsDraftError" @click="doSaveSettings">
              保存插件配置
            </Button>
          </div>
        </div>

        <div class="grid gap-1 rounded-lg border border-border bg-background/50 p-3">
          <span class="text-[12px] font-medium">日志摘要</span>
          <pre class="max-h-40 overflow-auto whitespace-pre-wrap break-all font-mono text-[11.5px] leading-relaxed text-muted-foreground">{{ logSummary }}</pre>
          <p class="text-[11px] text-muted-foreground/80">来源：后端探测 / 扫描 / 保存事件，重启后清空。</p>
        </div>
      </div>
    </Panel>
  </div>
</template>

<script setup lang="ts">
import { cn } from '~/lib/utils';
import type { PluginBridgeProbe, PluginEvent, PluginItem, PluginSetting } from '~/types/plugin';

const props = defineProps<{
  plugin: PluginItem;
  probe?: PluginBridgeProbe;
  /** 该插件最近事件（真实记录，没有就空态） */
  events?: PluginEvent[];
  probing?: boolean;
  saving?: boolean;
}>();
const emit = defineEmits<{
  'probe': [id: string];
  'save-config': [id: string, config: Record<string, any>];
  'save-settings': [id: string, settings: Record<string, any>];
  'toggle': [id: string, enabled: boolean];
}>();

const hasError = ref(false);
const settingsDraftError = ref(false);

/**
 * 端点字段走 schema 描述，复用 PluginSettingsForm。
 * 这两个键不在 manifest.settings 里（属于运行期连接参数），保存时与 settings 合并进 config。
 */
const bridgeSchema = computed<PluginSetting[]>(() => [
  {
    key: 'host',
    label: '桥接 Host',
    type: 'string',
    placeholder: '127.0.0.1',
    help: '本机或局域网内 Agent 桥地址',
  },
  {
    key: 'port',
    label: '桥接 Port',
    type: 'number',
    min: 1,
    max: 65535,
    placeholder: '18472',
    help: 'opencode-bridge 默认 18472',
  },
]);

const draft = ref<Record<string, any>>({ host: '127.0.0.1', port: 18472 });
const settingsDraft = ref<Record<string, any>>({});

const sync = () => {
  draft.value = {
    host: String(props.plugin.config?.host ?? props.plugin.config?.bridgeHost ?? '127.0.0.1'),
    port: Number(props.plugin.config?.port ?? props.plugin.config?.bridgePort ?? 18472) || 18472,
  };
  const next: Record<string, any> = {};
  for (const s of props.plugin.settings ?? []) {
    const raw = props.plugin.config?.[s.key];
    next[s.key] = raw === undefined || raw === null ? (s.default ?? '') : raw;
  }
  settingsDraft.value = next;
};
watch(() => [props.plugin.id, props.plugin.config] as const, sync, { immediate: true, deep: true });

const online = computed(() => props.probe?.ok ?? props.probe?.online ?? false);

const logSummary = computed(() => {
  const lines: string[] = [];
  const p = props.probe;
  if (p) {
    lines.push(`[${p.observedAt ?? '未知时间'}] ${online.value ? 'ONLINE' : 'OFFLINE'}${typeof p.latencyMs === 'number' ? ` ${p.latencyMs}ms` : ''}`);
    if (p.url) lines.push(`endpoint: ${p.url}`);
    if (p.detail) lines.push(p.detail);
    if (p.agents?.length) lines.push(`agents: ${p.agents.map((a) => a.name).join(', ')}`);
  }
  for (const e of (props.events ?? []).slice(0, 6)) {
    lines.push(`[${e.at}] ${e.kind}${e.ok === false ? ' FAIL' : ''}${e.detail ? ` · ${e.detail}` : ''}`);
  }
  return lines.length ? lines.join('\n') : '尚未探测，也没有事件记录。点击「重新探测」获取状态。';
});

const mergedConfig = () => ({
  ...props.plugin.config,
  ...settingsDraft.value,
  host: String(draft.value.host || '127.0.0.1').trim(),
  port: Number(draft.value.port) || 18472,
});
const doSave = () => emit('save-config', props.plugin.id, mergedConfig());
const doSaveSettings = () => emit('save-settings', props.plugin.id, { ...settingsDraft.value });
const toggleRunning = () => emit('toggle', props.plugin.id, !props.plugin.enabled);
</script>
