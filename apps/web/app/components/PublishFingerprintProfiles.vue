<template>
  <section class="grid gap-2 rounded-[10px] border border-border p-3" data-fp-panel>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="text-[13px] font-semibold">指纹浏览器环境</h3>
        <Badge :tone="tone" data-fp-status>{{ statusLabel }}</Badge>
        <span class="text-[11px] text-muted">{{ baseUrlText }}</span>
      </div>
      <Button size="sm" variant="ghost" :disabled="loading" data-fp-refresh @click="load">
        {{ loading ? '读取中…' : '刷新环境' }}
      </Button>
    </div>

    <!-- 品牌切换：各自走各自的本地 API -->
    <div class="flex flex-wrap gap-1.5" role="tablist" data-fp-vendors>
      <Button
        v-for="v in vendors" :key="v.key" size="sm"
        :variant="vendor === v.key ? 'primary' : 'default'"
        :data-fp-vendor="v.key" :data-active="vendor === v.key ? '1' : '0'"
        @click="pickVendor(v.key)"
      >{{ v.label }} · <span class="text-[11px] opacity-70">{{ v.port }}</span></Button>
    </div>

    <!-- MoreLogin 需要 API ID / Key 签名，未配置时提示去系统设置 -->
    <p
      v-if="vendor === 'morelogin' && needsCredentials"
      class="rounded-[8px] border border-warning/40 bg-warning/10 px-2.5 py-2 text-[11.5px] leading-relaxed text-muted"
      data-fp-need-credentials
    >
      MoreLogin 本地 API 需要签名：请到「系统设置 → 发布」填写 MoreLogin API ID 与 API Key（客户端「开发者与 AI Agent → 开发者」页可查看）。
      <button type="button" class="ml-1 text-accent hover:underline" @click="navigateTo('/system/settings')">去填写</button>
    </p>

    <div
      v-if="!loading && result && !result.ok" class="grid gap-1.5 rounded-[8px] border border-warning/40 bg-warning/10 px-2.5 py-2 text-[11.5px] leading-relaxed text-muted"
      data-fp-offline
    >
      <p>{{ result.message }}</p>
      <div v-if="!needsCredentials" class="flex flex-wrap gap-1.5">
        <Button size="sm" variant="ghost" data-fp-settings @click="navigateTo('/system/settings')">去系统设置填写地址</Button>
      </div>
    </div>

    <template v-else-if="result?.ok">
      <div class="flex flex-wrap items-center gap-2">
        <Input
          v-model="query" size="sm" class="max-w-[260px]" placeholder="搜索环境名 / ID / 备注 / 分组"
          data-fp-search
        />
        <span class="text-[11px] text-muted">共 {{ result.profiles.length }} 个环境<template v-if="query.trim()">，匹配 {{ filtered.length }} 个</template></span>
      </div>

      <div v-if="filtered.length" class="grid gap-1.5 sm:grid-cols-2" data-fp-list>
        <article
          v-for="p in filtered" :key="p.id"
          class="grid content-start gap-1.5 rounded-[10px] border border-border bg-card px-3 py-2 text-[12px]"
          :data-fp-env="p.id" :data-running="p.running ? '1' : '0'"
        >
          <div class="flex flex-wrap items-center justify-between gap-1.5">
            <span class="min-w-0 flex-1 truncate font-semibold">{{ p.name }}</span>
            <Badge :tone="p.running ? 'success' : 'muted'">{{ p.running ? '已打开' : '未打开' }}</Badge>
          </div>
          <span class="truncate text-[11px] text-muted">
            ID {{ p.id }}<template v-if="p.group_name"> · {{ p.group_name }}</template><template v-if="p.ip"> · {{ p.ip }}</template><template v-if="p.remark"> · {{ p.remark }}</template>
          </span>
          <p v-if="p.running" class="rounded-[8px] bg-secondary/40 px-2 py-1 text-[11px] leading-relaxed text-muted" data-fp-hint>
            环境已打开<template v-if="p.debug_port">（调试端口 {{ p.debug_port }}）</template>：<template v-if="p.opened_url">已在该窗口打开本站 → 点「授权本站点」→「检测浏览器账号」→ 在绑定侧边栏确认。</template><template v-else>请在该指纹浏览器窗口里访问本站 → 点「授权本站点」→「检测浏览器账号」→ 在绑定侧边栏确认。</template>
          </p>
          <div class="flex flex-wrap gap-1.5">
            <Button
              v-if="!p.running" size="sm" variant="primary" :disabled="busyId === p.id" data-fp-start
              @click="start(p)"
            >{{ busyId === p.id ? '启动中…' : '打开环境' }}</Button>
            <template v-else>
              <Button size="sm" :disabled="busyId === p.id" data-fp-copy @click="copySite">复制本站地址</Button>
              <Button size="sm" variant="ghost" :disabled="busyId === p.id" data-fp-stop @click="stop(p)">
                {{ busyId === p.id ? '关闭中…' : '关闭环境' }}
              </Button>
            </template>
          </div>
        </article>
      </div>
      <p v-else-if="result.profiles.length" class="text-[11.5px] text-muted">没有匹配「{{ query.trim() }}」的环境。</p>
      <p v-else class="text-[11.5px] leading-relaxed text-muted" data-fp-empty>
        还没有{{ vendorLabel }}环境：先在客户端里新建环境（建议一个平台账号一个环境，配好代理 IP），再回来刷新。
      </p>
    </template>

    <p v-else-if="loading" class="text-[11.5px] text-muted">正在读取本机{{ vendorLabel }}环境…</p>
    <p v-else-if="loadError" class="text-[11.5px] leading-relaxed text-destructive">{{ loadError }}</p>
  </section>
</template>

<script setup lang="ts">
/**
 * 指纹浏览器环境面板（可复用）：AdsPower / 比特浏览器 / MoreLogin 三个品牌切换，
 * 统一通过后端代理读取本机 Local API 的环境列表，支持搜索 / 打开环境 / 关闭环境 / 复制本站地址。
 * 打开环境时会把本站地址一起传过去，尽量让新窗口直接载入本站。
 */
import type { FingerprintProfile, FingerprintVendor } from '~/composables/usePublish';

/** 面板展示用的扩展字段：本次是否已把本站地址载入该环境窗口 */
type PanelProfile = FingerprintProfile & { opened_url?: string | null };

const props = withDefaults(defineProps<{ initialVendor?: FingerprintVendor }>(), { initialVendor: 'adspower' });

const workspace = useWorkspace();
const publishApi = usePublish();

const vendors: Array<{ key: FingerprintVendor; label: string; port: string }> = [
  { key: 'adspower', label: 'AdsPower', port: ':50325' },
  { key: 'bitbrowser', label: '比特浏览器', port: ':54345' },
  { key: 'morelogin', label: 'MoreLogin', port: ':40000' },
];

const vendor = ref<FingerprintVendor>(props.initialVendor);
const vendorLabel = computed(() => vendors.find((v) => v.key === vendor.value)?.label ?? vendor.value);

const loading = ref(false);
const loadError = ref('');
const result = ref<{ vendor: FingerprintVendor; ok: boolean; base_url: string; message: string; profiles: PanelProfile[] } | null>(null);
const query = ref('');
const busyId = ref('');
/** 已成功读取过的品牌（避免挂载时重复请求） */
const loaded = reactive<Record<string, boolean>>({});
let run = 0;

const needsCredentials = computed(() => {
  if (vendor.value !== 'morelogin') return false;
  const r = result.value;
  if (!r) return false;
  return !r.ok && /签名|API ID|API Key|Authorization|401|403/i.test(r.message || '');
});

const baseUrlText = computed(() => (result.value?.base_url ? `本地 API：${result.value.base_url}` : ''));
const statusLabel = computed(() => {
  if (loading.value && !result.value) return '检测中';
  if (!result.value) return loadError.value ? '连接失败' : '待检测';
  if (needsCredentials.value) return '需要 API ID / Key';
  if (!result.value.ok) return '未检测到本地 API';
  return `已连接 · ${result.value.profiles.length} 个环境`;
});
const tone = computed<'success' | 'muted'>(() => (result.value?.ok ? 'success' : 'muted'));

const filtered = computed(() => {
  const list = result.value?.profiles ?? [];
  const q = query.value.trim().toLowerCase();
  if (!q) return list;
  return list.filter((p) => [p.name, p.id, p.remark, p.group_name, p.ip].some((v) => String(v ?? '').toLowerCase().includes(q)));
});

const siteUrl = () => (typeof window === 'undefined' ? '' : `${window.location.origin}/distribute`);

const load = async () => {
  const id = workspace.value?.id ?? (await ensureWorkspace())?.id;
  if (!id) return;
  const current = ++run;
  loading.value = true;
  loadError.value = '';
  try {
    const res = await publishApi.listFingerprintProfiles(id, vendor.value);
    if (current !== run) return;
    result.value = res;
    loaded[vendor.value] = true;
  } catch (e: any) {
    if (current !== run) return;
    loadError.value = e?.message ?? `读取${vendorLabel.value}环境失败`;
  } finally {
    if (current === run) loading.value = false;
  }
};

const pickVendor = (v: FingerprintVendor) => {
  if (vendor.value === v) return;
  vendor.value = v;
  result.value = null;
  loadError.value = '';
  query.value = '';
  load();
};

const patchProfile = (profileId: string, patch: Partial<PanelProfile>) => {
  const list = result.value?.profiles;
  if (!list) return;
  const i = list.findIndex((p) => p.id === profileId);
  if (i >= 0) list.splice(i, 1, { ...list[i], ...patch });
};

const start = async (p: PanelProfile) => {
  const id = workspace.value?.id ?? (await ensureWorkspace())?.id;
  if (!id || busyId.value) return;
  busyId.value = p.id;
  try {
    const res = await publishApi.startFingerprintProfile(id, vendor.value, p.id, siteUrl());
    patchProfile(p.id, {
      running: true,
      debug_port: res.debug_port ?? null,
      started_at: new Date().toISOString(),
      opened_url: res.opened_url ?? null,
    });
    if (res.opened_url) {
      notify(`已打开${vendorLabel.value}环境「${p.name}」并载入本站，请在该窗口里授权并检测账号`);
    } else {
      notify(`已打开${vendorLabel.value}环境「${p.name}」：${res.open_message || '请在该窗口里访问本站并授权'}`);
    }
  } catch (e: any) {
    notify(e?.message ?? `打开${vendorLabel.value}环境失败`);
  } finally {
    busyId.value = '';
  }
};

const stop = async (p: PanelProfile) => {
  const id = workspace.value?.id ?? (await ensureWorkspace())?.id;
  if (!id || busyId.value) return;
  busyId.value = p.id;
  try {
    const res = await publishApi.stopFingerprintProfile(id, vendor.value, p.id);
    patchProfile(p.id, { running: false, debug_port: null, started_at: '', opened_url: null });
    notify(res.message || `已关闭${vendorLabel.value}环境「${p.name}」`);
  } catch (e: any) {
    notify(e?.message ?? `关闭${vendorLabel.value}环境失败`);
  } finally {
    busyId.value = '';
  }
};

const copySite = async () => {
  const url = siteUrl();
  if (!url) return;
  try {
    await navigator.clipboard.writeText(url);
    notify(`已复制本站地址：${url}`);
  } catch {
    notify(`请手动在环境里访问：${url}`);
  }
};

const ensureLoad = () => {
  if (!loaded[vendor.value] && !loading.value) load();
};

defineExpose({ load, ensureLoad });
onMounted(ensureLoad);
</script>
