<template>
  <Dialog
    :model-value="modelValue"
    title="安装 MultiPost 扩展"
    description="一键发布依赖浏览器里的 MultiPost-Extension：它在你的浏览器中打开各平台发布页并自动填好内容，本系统不接触你的平台密码。"
    class="sm:max-w-2xl"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="grid gap-3" data-ext-guide>
      <!-- 当前连接状态 -->
      <div class="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border bg-secondary/30 px-3 py-2 text-[12px]">
        <div class="flex flex-wrap items-center gap-2">
          <Badge :tone="tone">{{ label }}</Badge>
          <span class="text-muted" data-ext-guide-status>{{ hint }}</span>
        </div>
        <div class="flex flex-wrap gap-1.5">
          <Button
            v-if="status === 'untrusted'" size="sm" variant="primary" :disabled="trusting" data-ext-guide-trust
            @click="askTrust"
          >{{ trusting ? '等待弹窗确认…' : '授权本站点' }}</Button>
          <Button size="sm" variant="ghost" :disabled="status === 'checking'" data-ext-guide-redetect @click="redetect">
            {{ status === 'checking' ? '检测中…' : '重新检测扩展' }}
          </Button>
        </div>
      </div>

      <!-- 1. 安装 -->
      <section class="grid gap-2 rounded-[10px] border border-border p-3">
        <div class="flex items-center gap-2">
          <span class="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent text-[11px] font-bold text-white">1</span>
          <h3 class="text-[13px] font-semibold">安装扩展（Chrome / Edge 二选一）</h3>
        </div>
        <div class="grid gap-1.5 sm:grid-cols-2">
          <div class="grid content-start gap-1.5 rounded-[8px] border border-border bg-background px-3 py-2">
            <div class="flex items-center gap-1.5">
              <strong class="text-[12.5px]">Chrome 应用商店（推荐）</strong>
              <Badge tone="outline">在线安装</Badge>
            </div>
            <p class="text-[11.5px] leading-relaxed text-muted">打开商店页点「添加至 Chrome」，浏览器会自动安装并启用 MultiPost。</p>
            <div>
              <Button size="sm" variant="primary" data-ext-store-chrome @click="openUrl(CHROME_STORE_URL)">打开 Chrome 商店</Button>
            </div>
          </div>
          <div class="grid content-start gap-1.5 rounded-[8px] border border-border bg-background px-3 py-2">
            <div class="flex items-center gap-1.5">
              <strong class="text-[12.5px]">Edge 加载项</strong>
              <Badge tone="outline">在线安装</Badge>
            </div>
            <p class="text-[11.5px] leading-relaxed text-muted">使用 Edge 时打开加载项页点「获取」，同样自动安装。</p>
            <div>
              <Button size="sm" data-ext-store-edge @click="openUrl(EDGE_STORE_URL)">打开 Edge 加载项</Button>
            </div>
          </div>
        </div>
        <details class="rounded-[8px] border border-border bg-background px-3 py-2 text-[11.5px] leading-relaxed">
          <summary class="cursor-pointer select-none font-medium text-ink">离线安装包 / 手动加载（无商店网络时）</summary>
          <ol class="mt-2 grid list-decimal gap-1 pl-4 text-muted">
            <li>点下方「打开 GitHub Releases」，下载最新版本的 <code class="rounded bg-secondary px-1">chrome-mv3-prod.zip</code> 并解压到一个固定目录（如 <code class="rounded bg-secondary px-1">D:\multipost-ext</code>）。</li>
            <li>浏览器地址栏打开 <code class="rounded bg-secondary px-1">chrome://extensions</code>（Edge 为 <code class="rounded bg-secondary px-1">edge://extensions</code>）。</li>
            <li>打开右上角「开发者模式」，点「加载已解压的扩展程序」，选择刚解压的目录（包含 <code class="rounded bg-secondary px-1">manifest.json</code> 的那一层）。</li>
          </ol>
          <div class="mt-2 flex flex-wrap gap-1.5">
            <Button size="sm" data-ext-open-releases @click="openUrl(RELEASES_URL)">打开 GitHub Releases</Button>
            <Button size="sm" variant="ghost" data-ext-open-repo @click="openUrl(REPO_URL)">查看源码仓库</Button>
          </div>
        </details>
      </section>

      <!-- 2~4. 连接步骤 -->
      <section class="grid gap-2 rounded-[10px] border border-border p-3">
        <div class="flex items-center gap-2">
          <span class="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent text-[11px] font-bold text-white">2</span>
          <h3 class="text-[13px] font-semibold">装好后连接本站（一次即可）</h3>
        </div>
        <ol class="grid list-decimal gap-1.5 pl-4 text-[12px] leading-relaxed text-muted">
          <li><strong class="text-ink">刷新本页</strong>（扩展装好前打开的页面收不到扩展消息），然后点上方「重新检测扩展」，状态应变为「扩展已连接」。</li>
          <li>首次使用点「授权本站点」，浏览器会弹出扩展的确认窗口，点「信任」后本站才能调用扩展发布。</li>
          <li>点「检测浏览器账号」，扩展会依次读取你已登录的平台账号；读到后到「绑定账号」里确认绑定。</li>
        </ol>
        <p class="rounded-[8px] bg-secondary/40 px-2.5 py-1.5 text-[11.5px] leading-relaxed text-muted">
          扩展只在本地通过页面消息通道工作；发布时扩展会在当前浏览器里打开各平台发布页，请保持浏览器已登录对应平台账号。
        </p>
      </section>

      <div class="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-dashed border-border px-3 py-2 text-[11.5px] text-muted">
        <span>多账号矩阵发布建议用指纹浏览器隔离环境，并在这个环境里安装扩展。</span>
        <button type="button" class="shrink-0 text-accent hover:underline" data-ext-open-fingerprint @click="emit('open-fingerprint')">指纹浏览器怎么用 →</button>
      </div>
    </div>

    <template #footer>
      <Button size="sm" variant="primary" @click="emit('update:modelValue', false)">知道了</Button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
/**
 * MultiPost 扩展安装 / 授权指引弹窗（可复用）。
 * 商店与离线包地址来自 MultiPost-Extension README（Chrome Web Store / Edge Add-ons / GitHub Releases）。
 * 弹窗内直接显示扩展连接状态，支持「重新检测」「授权本站点」。
 */
const props = defineProps<{ modelValue: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [boolean]; 'open-fingerprint': [] }>();

const CHROME_STORE_URL = 'https://chromewebstore.google.com/detail/multipost/dhohkaclnjgcikfoaacfgijgjgceofih';
const EDGE_STORE_URL = 'https://microsoftedge.microsoft.com/addons/detail/multipost/ckoiphiceimehjkolnfffgbmihoppgjg';
const RELEASES_URL = 'https://github.com/leaperone/MultiPost-Extension/releases/latest';
const REPO_URL = 'https://github.com/leaperone/MultiPost-Extension';

const bridge = useMultiPostBridge();
const { status, version, message } = bridge;
const trusting = ref(false);

const label = computed(() => ({
  unknown: '检测扩展中',
  checking: '检测扩展中',
  'not-installed': '未安装扩展',
  untrusted: '未授权本站点',
  connected: '扩展已连接',
  error: '扩展异常',
} as Record<string, string>)[status.value] ?? status.value);

const tone = computed<'accent' | 'muted' | 'success' | 'danger' | 'outline'>(() => ({
  connected: 'success',
  untrusted: 'accent',
  'not-installed': 'muted',
  error: 'danger',
  checking: 'muted',
  unknown: 'muted',
} as Record<string, 'accent' | 'muted' | 'success' | 'danger' | 'outline'>)[status.value] ?? 'muted');

const hint = computed(() => {
  switch (status.value) {
    case 'connected': return `MultiPost 扩展${version.value ? ` v${version.value}` : ''} 已连接，可以发起发布`;
    case 'untrusted': return '扩展已安装，还没有授权本站点';
    case 'not-installed': return '还没有检测到扩展，按下面步骤安装后刷新本页';
    case 'error': return message.value || '扩展未就绪，请刷新重试';
    default: return '正在检测 MultiPost 扩展…';
  }
});

const openUrl = (url: string) => {
  try { window.open(url, '_blank', 'noopener,noreferrer'); } catch { /* ignore */ }
};

const redetect = async () => {
  await bridge.detect();
};

const askTrust = async () => {
  if (trusting.value) return;
  trusting.value = true;
  try {
    const res = await bridge.requestTrust();
    if (res.trusted) notify('已授权本站点，可以检测浏览器账号了');
    else if (res.timeout) notify('还没有在扩展弹窗里确认授权');
    else notify('未授权本站点');
  } finally {
    trusting.value = false;
  }
};

// 每次打开弹窗自动刷新一次扩展状态
watch(() => props.modelValue, (open) => {
  if (open) bridge.detect();
});
</script>
