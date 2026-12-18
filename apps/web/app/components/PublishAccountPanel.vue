<template>
  <div class="grid gap-3" data-publish-account-panel>
    <!-- 扩展状态条 -->
    <div class="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border bg-secondary/30 px-3 py-2">
      <div class="flex flex-wrap items-center gap-2 text-[12px]">
        <Badge :tone="bridgeTone">{{ bridgeLabel }}</Badge>
        <span class="text-muted">{{ bridgeHint }}</span>
      </div>
      <div class="flex flex-wrap gap-1.5">
        <Button v-if="bridgeStatus === 'untrusted'" size="sm" variant="primary" :disabled="trusting" @click="askTrust">
          {{ trusting ? '等待弹窗确认…' : '授权本站点' }}
        </Button>
        <Button v-if="bridgeStatus === 'connected'" size="sm" variant="primary" :disabled="detecting || !wsId" data-panel-detect @click="detectAccounts">
          {{ detecting ? '检测中…' : '检测浏览器账号' }}
        </Button>
        <Button v-if="detecting" size="sm" @click="detecting = false">完成检测</Button>
        <Button
          size="sm" :variant="bridgeStatus === 'not-installed' ? 'primary' : 'ghost'" data-ext-guide-open
          @click="guideOpen = true"
        >{{ bridgeStatus === 'not-installed' ? '安装扩展指引' : '安装指引' }}</Button>
        <Button size="sm" variant="ghost" :disabled="bridgeStatus === 'checking'" @click="redetect">重新检测扩展</Button>
      </div>
    </div>

    <p v-if="bridgeStatus === 'not-installed'" class="text-[11.5px] leading-relaxed text-muted" data-bridge-hint>
      还没有检测到 MultiPost 扩展：请先在 Chrome / Edge 安装并启用 MultiPost-Extension（商店安装，或以开发者模式加载解压后的扩展目录），装好后刷新本页。
    </p>
    <p v-else-if="bridgeStatus === 'untrusted'" class="text-[11.5px] leading-relaxed text-muted" data-bridge-hint>
      扩展已安装，但本站点还没被信任。点「授权本站点」，在弹出的扩展窗口里确认后即可开始检测。
    </p>
    <p v-else-if="bridgeStatus === 'connected'" class="text-[11.5px] leading-relaxed text-muted" data-bridge-hint>
      「检测浏览器账号」会打开扩展的账号刷新窗口：扩展依次打开各平台页面，读取你已登录的账号；读到后回到本页确认绑定。发布时同样需要浏览器里保持登录。
    </p>

    <!-- 平台卡片 -->
    <div class="grid gap-2 sm:grid-cols-2">
      <div
        v-for="p in platforms" :key="p.key"
        class="grid content-start gap-2 rounded-[12px] border border-border bg-card p-3"
        :data-platform="p.key" :data-state="stateOf(p)"
      >
        <div class="flex items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-[13px] font-semibold">{{ p.label }}</span>
            <Badge :tone="p.detectable ? 'outline' : 'muted'">{{ p.detectable ? '可自动识别' : '不可校验' }}</Badge>
          </div>
          <Badge :tone="stateTone(p)">{{ stateLabel(p) }}</Badge>
        </div>

        <!-- 已绑定 -->
        <template v-if="accountOf(p)">
          <div class="flex items-center gap-2">
            <span class="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-secondary text-[12px] font-semibold text-muted">
              <img
                v-if="accountOf(p)!.avatar_url && !brokenAvatar[accountOf(p)!.id]"
                :src="accountOf(p)!.avatar_url" :alt="accountOf(p)!.nickname"
                class="h-full w-full object-cover" @error="brokenAvatar[accountOf(p)!.id] = true"
              />
              <template v-else>{{ initial(accountOf(p)!.nickname) }}</template>
            </span>
            <div class="grid min-w-0 gap-0.5">
              <span class="truncate text-[12.5px] font-semibold">{{ accountOf(p)!.nickname }}</span>
              <span class="truncate text-[11px] text-muted">
                {{ accountOf(p)!.detect_source === 'extension' ? '扩展识别' : '手动登记' }}<template v-if="accountOf(p)!.account_id"> · ID {{ accountOf(p)!.account_id }}</template>
              </span>
            </div>
          </div>

          <p v-if="stateOf(p) === 'bound-mismatch'" class="rounded-[8px] border border-warning/40 bg-warning/10 px-2 py-1 text-[11.5px] leading-relaxed text-ink" data-state-hint>
            浏览器当前登录的是「{{ detectedOf(p)?.username || detectedOf(p)?.accountId || '未知账号' }}」，与绑定账号不一致。发布会被拦截，请换绑或切回绑定账号。
          </p>
          <p v-else-if="stateOf(p) === 'bound-offline'" class="rounded-[8px] border border-border bg-secondary/40 px-2 py-1 text-[11.5px] leading-relaxed text-muted" data-state-hint>
            扩展没有读到这个平台的登录态。发布前请确认浏览器里已登录，或点「检测浏览器账号」刷新。
          </p>
          <p v-else-if="!p.detectable" class="text-[11px] leading-relaxed text-muted">
            扩展无法自动校验该平台账号，发布前请确认浏览器里登录的就是这个账号。
          </p>

          <div class="flex flex-wrap gap-1.5">
            <Button
              v-if="p.detectable && detectedOf(p) && stateOf(p) !== 'bound-ok'"
              size="sm" variant="primary" :disabled="busy" @click="bindDetected(p)"
            >{{ stateOf(p) === 'bound-mismatch' ? '换绑为当前账号' : '绑定到当前账号' }}</Button>
            <Button size="sm" :disabled="busy" @click="openManual(p)">{{ p.detectable ? '手动修改' : '修改' }}</Button>
            <Button
              v-if="p.review"
              size="sm" variant="ghost"
              :disabled="busy || registeringId === accountOf(p)!.id || reviewLinked(accountOf(p)!)"
              data-register-review
              @click="registerReview(p)"
            >{{ reviewLinked(accountOf(p)!) ? '已在复盘' : registeringId === accountOf(p)!.id ? '登记中…' : '登记到复盘' }}</Button>
            <Button size="sm" variant="ghost" :disabled="busy" @click="unbind(p)">解绑</Button>
          </div>
        </template>

        <!-- 未绑定 -->
        <template v-else>
          <template v-if="p.detectable">
            <template v-if="detectedOf(p)">
              <div class="flex items-center gap-2">
                <span class="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-secondary text-[12px] font-semibold text-muted">
                  <img
                    v-if="detectedOf(p)!.avatarUrl && !brokenAvatar['live:' + p.mp_account_key]"
                    :src="detectedOf(p)!.avatarUrl" :alt="detectedOf(p)!.username"
                    class="h-full w-full object-cover" @error="brokenAvatar['live:' + p.mp_account_key] = true"
                  />
                  <template v-else>{{ initial(detectedOf(p)!.username || detectedOf(p)!.accountId) }}</template>
                </span>
                <div class="grid min-w-0 gap-0.5">
                  <span class="truncate text-[12.5px] font-semibold">{{ detectedOf(p)!.username || detectedOf(p)!.accountId }}</span>
                  <span class="truncate text-[11px] text-muted">扩展读到已登录<template v-if="detectedOf(p)!.accountId"> · ID {{ detectedOf(p)!.accountId }}</template></span>
                </div>
              </div>
              <p class="text-[11.5px] leading-relaxed text-muted">确认这是你的{{ p.label }}账号后绑定到当前工作台。</p>
              <div class="flex flex-wrap gap-1.5">
                <Button size="sm" variant="primary" :disabled="busy" @click="bindDetected(p)">绑定此账号</Button>
                <Button size="sm" variant="ghost" :disabled="busy" @click="openManual(p)">手动登记</Button>
              </div>
            </template>
            <template v-else>
              <p class="text-[11.5px] leading-relaxed text-muted">
                还没有读到浏览器里已登录的{{ p.label }}账号。先确认浏览器已登录{{ p.label }}，再点上方「检测浏览器账号」。
              </p>
              <div>
                <Button size="sm" variant="ghost" :disabled="busy" @click="openManual(p)">手动登记</Button>
              </div>
            </template>
          </template>
          <template v-else>
            <p class="text-[11.5px] leading-relaxed text-muted">
              扩展无法读取{{ p.label }}的登录态，请先在浏览器登录{{ p.label }}，再手动登记账号资料；发布时会打开发布页，使用你浏览器里已登录的账号。
            </p>
            <div>
              <Button size="sm" variant="primary" :disabled="busy" @click="openManual(p)">绑定账号</Button>
            </div>
          </template>
        </template>
      </div>
    </div>

    <Empty v-if="!platforms.length && loading" mark="发" title="正在加载平台清单…" />
    <Empty v-else-if="!platforms.length" mark="发" title="还没有可发布的平台" description="请确认工作台启用了发布平台，或刷新重试。" />

    <!-- 手动绑定弹窗 -->
    <Dialog
      v-model="manualOpen"
      :title="`绑定${manualPlatform?.label ?? ''}账号`"
      :description="manualPlatform?.detectable
        ? '手动登记不会读取浏览器登录态，只用于记录绑定信息；发布前仍会校验浏览器里登录的是不是同一个账号。'
        : '该平台扩展无法自动校验，请确认填写的账号与浏览器里登录的一致。'"
    >
      <div class="grid gap-3">
        <Label label="账号昵称 *">
          <Input v-model="manualForm.nickname" size="sm" placeholder="浏览器里登录的账号昵称" maxlength="80" />
        </Label>
        <Label label="主页链接（选填）">
          <Input v-model="manualForm.profile_url" size="sm" placeholder="https://..." maxlength="500" />
        </Label>
      </div>
      <template #footer>
        <Button size="sm" @click="manualOpen = false">取消</Button>
        <Button size="sm" variant="primary" :disabled="busy || !manualForm.nickname.trim()" @click="submitManual">保存绑定</Button>
      </template>
    </Dialog>

    <PublishExtensionGuideDialog v-model="guideOpen" @open-fingerprint="guideOpen = false; fpOpen = true" />
    <PublishFingerprintBrowserDialog v-model="fpOpen" />
  </div>
</template>

<script setup lang="ts">
/**
 * 发布账号面板（/distribute 与插件页共用）：
 * 上半部分是 MultiPost 扩展连接状态与授权/检测入口，下半部分是 8 个发布平台的账号绑定卡。
 *
 * 绑定状态机：
 * - 可自动识别平台（抖音/小红书/B站）：未绑定且扩展读到账号 → 待绑定；读到 0 个 → 未检测到；
 *   已绑定但扩展读不到 → 未读到登录；读到但 accountId 不同 → 账号不一致（发布会被拦）。
 * - 不可校验平台（视频号/公众号/快手/微博/知乎）：只能手动登记，绑定后标「不可校验」，发布前提醒确认。
 * 永远不自动绑定：检测到账号后也要用户点「绑定此账号」。
 */
import type { PublishAccount, PublishPlatformMeta } from '~/composables/usePublish';
import type { MpAccountInfo } from '~/composables/useMultiPostBridge';

const emit = defineEmits<{ changed: [] }>();

const workspace = useWorkspace();
const api = useApi();
const publishApi = usePublish();
const bridge = useMultiPostBridge();
const {
  status: bridgeStatus, version: bridgeVersion, message: bridgeMessage,
} = bridge;

const meta = ref<{ platforms: PublishPlatformMeta[] } | null>(null);
const accounts = ref<PublishAccount[]>([]);
const liveInfos = ref<Record<string, MpAccountInfo>>({});
const loading = ref(false);
const detecting = ref(false);
const trusting = ref(false);
const busy = ref(false);
const brokenAvatar = reactive<Record<string, boolean>>({});
const manualOpen = ref(false);
const guideOpen = ref(false);
const fpOpen = ref(false);
const manualPlatform = ref<PublishPlatformMeta | null>(null);
const manualForm = reactive({ nickname: '', profile_url: '' });
const reviewAccounts = ref<Array<{ id: string; platform: string; handle: string }>>([]);
const registeringId = ref('');
let detectRun = 0;

const wsId = computed(() => workspace.value?.id ?? '');
const platforms = computed<PublishPlatformMeta[]>(() => meta.value?.platforms ?? []);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const bridgeLabel = computed(() => ({
  unknown: '检测扩展中',
  checking: '检测扩展中',
  'not-installed': '未安装扩展',
  untrusted: '未授权本站点',
  connected: '扩展已连接',
  error: '扩展异常',
} as Record<string, string>)[bridgeStatus.value] ?? bridgeStatus.value);

const bridgeTone = computed<'accent' | 'muted' | 'success' | 'danger' | 'outline'>(() => ({
  connected: 'success',
  untrusted: 'accent',
  'not-installed': 'muted',
  error: 'danger',
  checking: 'muted',
  unknown: 'muted',
} as Record<string, 'accent' | 'muted' | 'success' | 'danger' | 'outline'>)[bridgeStatus.value] ?? 'muted');

const bridgeHint = computed(() => {
  switch (bridgeStatus.value) {
    case 'connected': return `MultiPost 扩展${bridgeVersion.value ? ` v${bridgeVersion.value}` : ''} 已连接`;
    case 'untrusted': return '点「授权本站点」，在扩展弹窗里确认';
    case 'not-installed': return '先在浏览器安装 / 启用 MultiPost-Extension';
    case 'error': return bridgeMessage.value || '扩展未就绪，请刷新重试';
    default: return '正在检测 MultiPost 扩展…';
  }
});

const accountOf = (p: PublishPlatformMeta) => accounts.value.find((a) => a.platform === p.key) ?? null;
const detectedOf = (p: PublishPlatformMeta): MpAccountInfo | null => liveInfos.value?.[p.mp_account_key] ?? null;

type AccountState = 'found' | 'offline' | 'manual' | 'bound-ok' | 'bound-mismatch' | 'bound-offline';
const stateOf = (p: PublishPlatformMeta): AccountState => {
  const acc = accountOf(p);
  const live = detectedOf(p);
  if (!acc) {
    if (!p.detectable) return 'manual';
    return live ? 'found' : 'offline';
  }
  if (!p.detectable) return 'bound-ok';
  if (!live) return 'bound-offline';
  if (acc.account_id && live.accountId && acc.account_id !== live.accountId) return 'bound-mismatch';
  return 'bound-ok';
};

const stateLabel = (p: PublishPlatformMeta) => ({
  found: '待绑定',
  offline: '未检测到',
  manual: '待绑定',
  'bound-ok': '已绑定',
  'bound-mismatch': '账号不一致',
  'bound-offline': '未读到登录',
} as Record<AccountState, string>)[stateOf(p)];

const stateTone = (p: PublishPlatformMeta): 'accent' | 'muted' | 'success' | 'danger' | 'outline' => ({
  'bound-ok': 'success',
  'bound-mismatch': 'danger',
  found: 'accent',
  'bound-offline': 'outline',
  offline: 'muted',
  manual: 'muted',
} as Record<AccountState, 'accent' | 'muted' | 'success' | 'danger' | 'outline'>)[stateOf(p)];

const initial = (name?: string) => String(name ?? '').trim().slice(0, 1).toUpperCase() || '?';

/** 与后端口径一致：handle 优先 profile_url，其次 account_id，最后昵称 */
const handleOf = (acc: PublishAccount) => String(acc.profile_url || acc.account_id || acc.nickname || '').trim();
const reviewLinked = (acc: PublishAccount) => reviewAccounts.value.some((r) => r.platform === acc.platform && r.handle === handleOf(acc));

const loadReviewAccounts = async (id: string) => {
  try {
    const data: any = await api.get(`/workspaces/${id}/review-accounts`);
    reviewAccounts.value = Array.isArray(data?.accounts) ? data.accounts : [];
  } catch {
    reviewAccounts.value = [];
  }
};

const registerReview = async (p: PublishPlatformMeta) => {
  const id = wsId.value;
  const acc = accountOf(p);
  if (!id || !acc || registeringId.value) return;
  registeringId.value = acc.id;
  try {
    const res = await publishApi.registerReview(id, acc.id, { handle: handleOf(acc) });
    if (res.created) {
      reviewAccounts.value = [...reviewAccounts.value, res.account];
      notify(`已登记到复盘：${p.label} · ${res.account.handle}`);
    } else {
      notify(`复盘里已有该账号：${p.label} · ${res.account.handle}`);
      if (!reviewAccounts.value.some((r) => r.id === res.account.id)) reviewAccounts.value = [...reviewAccounts.value, res.account];
    }
  } catch (e: any) {
    notify(e?.message ?? '登记复盘失败');
  } finally {
    registeringId.value = '';
  }
};

const upsertAccount = (acc: PublishAccount) => {
  const i = accounts.value.findIndex((a) => a.platform === acc.platform);
  if (i >= 0) accounts.value.splice(i, 1, acc);
  else accounts.value.push(acc);
};

const pullAccounts = async () => {
  const infos = await bridge.getAccountInfos();
  if (infos) liveInfos.value = infos;
};

const redetect = async () => {
  const s = await bridge.detect();
  if (s === 'connected') await pullAccounts();
};

const askTrust = async () => {
  if (trusting.value) return;
  trusting.value = true;
  try {
    const res = await bridge.requestTrust();
    if (res.trusted) {
      notify('已授权本站点，可以检测浏览器账号了');
      await pullAccounts();
    } else if (res.timeout) {
      notify('还没有在扩展弹窗里确认授权');
    } else {
      notify('未授权本站点');
    }
  } finally {
    trusting.value = false;
  }
};

const detectAccounts = async () => {
  if (bridgeStatus.value !== 'connected') {
    notify('请先安装并授权 MultiPost 扩展');
    return;
  }
  if (detecting.value) return;
  detecting.value = true;
  const run = ++detectRun;
  try {
    const ok = await bridge.refreshAccountInfos();
    if (!ok) {
      notify('扩展没有响应，请刷新本页后再试');
      detecting.value = false;
      return;
    }
    notify('已打开扩展的账号检测窗口，正在读取账号…');
    const deadline = Date.now() + 45_000;
    while (detecting.value && run === detectRun && Date.now() < deadline) {
      await sleep(1500);
      if (!detecting.value || run !== detectRun) break;
      const infos = await bridge.getAccountInfos();
      if (infos) liveInfos.value = infos;
    }
    if (run === detectRun) notify('账号检测已结束，请确认下方绑定结果');
  } finally {
    if (run === detectRun) detecting.value = false;
  }
};

const bindDetected = async (p: PublishPlatformMeta) => {
  const id = wsId.value;
  const live = detectedOf(p);
  if (!id || !live) return;
  busy.value = true;
  try {
    const saved = await publishApi.bindAccount(id, {
      platform: p.key,
      account_id: String(live.accountId ?? ''),
      nickname: String(live.username || live.accountId || p.label),
      avatar_url: live.avatarUrl || '',
      profile_url: live.profileUrl || '',
      detect_source: 'extension',
    });
    upsertAccount(saved);
    emit('changed');
    notify(`已绑定${p.label}：${saved.nickname}`);
  } catch (e: any) {
    notify(e?.message ?? '绑定失败');
  } finally {
    busy.value = false;
  }
};

const openManual = (p: PublishPlatformMeta) => {
  manualPlatform.value = p;
  const acc = accountOf(p);
  const live = detectedOf(p);
  manualForm.nickname = acc?.nickname ?? (live?.username || '');
  manualForm.profile_url = acc?.profile_url ?? (live?.profileUrl || '');
  manualOpen.value = true;
};

const submitManual = async () => {
  const id = wsId.value;
  const p = manualPlatform.value;
  const nickname = manualForm.nickname.trim();
  if (!id || !p || !nickname) return;
  busy.value = true;
  try {
    const live = p.detectable ? detectedOf(p) : null;
    const saved = await publishApi.bindAccount(id, {
      platform: p.key,
      account_id: live ? String(live.accountId ?? '') : '',
      nickname,
      avatar_url: live?.avatarUrl || '',
      profile_url: manualForm.profile_url.trim(),
      detect_source: 'manual',
    });
    upsertAccount(saved);
    manualOpen.value = false;
    emit('changed');
    notify(`已保存${p.label}账号绑定`);
  } catch (e: any) {
    notify(e?.message ?? '保存失败');
  } finally {
    busy.value = false;
  }
};

const unbind = async (p: PublishPlatformMeta) => {
  const id = wsId.value;
  const acc = accountOf(p);
  if (!id || !acc) return;
  busy.value = true;
  try {
    await publishApi.unbindAccount(id, acc.id);
    accounts.value = accounts.value.filter((a) => a.id !== acc.id);
    emit('changed');
    notify(`已解绑${p.label}`);
  } catch (e: any) {
    notify(e?.message ?? '解绑失败');
  } finally {
    busy.value = false;
  }
};

const load = async () => {
  const id = workspace.value?.id ?? (await ensureWorkspace())?.id;
  if (!id) return;
  loading.value = true;
  try {
    try {
      meta.value = (await publishApi.loadMeta(id)) ?? meta.value;
    } catch { /* 401/网络失败时保持空列表 */ }
    try {
      accounts.value = await publishApi.listAccounts(id);
    } catch {
      accounts.value = [];
    }
    await loadReviewAccounts(id);
    if (bridgeStatus.value === 'unknown' || bridgeStatus.value === 'error') {
      const s = await bridge.detect();
      if (s === 'connected') await pullAccounts();
    } else if (bridgeStatus.value === 'connected') {
      await pullAccounts();
    }
  } finally {
    loading.value = false;
  }
};

watch(() => workspace.value?.id, (id, old) => {
  if (id && id !== old) load();
});
onMounted(load);
onBeforeUnmount(() => {
  detecting.value = false;
  detectRun += 1;
});
</script>
