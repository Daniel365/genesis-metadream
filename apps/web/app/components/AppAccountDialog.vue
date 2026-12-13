<template>
  <Dialog
    :model-value="modelValue"
    :title="mode === 'wechat' ? '绑定微信' : '账户信息'"
    :description="mode === 'wechat' ? '绑定后，可用同一微信登录当前账号。' : undefined"
    class="sm:max-w-xl"
    @update:model-value="(v: boolean) => emit('update:modelValue', v)"
  >
    <!-- ─────────── 账户信息：DeepSeek 用量页范式（身份区 → 状态卡 → 两列信息 → 操作条） ─────────── -->
    <template v-if="mode === 'profile'">
      <!-- 头部身份区 -->
      <section class="flex items-start gap-3">
        <span class="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-primary/10 text-[15px] font-semibold text-primary">
          <img v-if="me?.avatar" :src="me.avatar" alt="" class="h-full w-full object-cover" />
          <template v-else>{{ initial }}</template>
        </span>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <strong class="truncate text-[15px] font-semibold leading-tight">{{ me?.name || '微信用户' }}</strong>
            <span class="shrink-0 rounded-full border border-border px-1.5 py-0.5 text-[10.5px] leading-none text-muted-foreground">{{ roleLabel }}</span>
          </div>
          <p class="mt-0.5 truncate text-[12px] text-muted-foreground">{{ me?.email || '—' }}</p>
          <p class="mt-1 truncate text-[11px] text-muted-foreground/85">当前空间：{{ workspace?.name || '—' }}</p>
        </div>
      </section>

      <!-- 状态卡行：三张等宽，上灰标签 + 下大号数值；没有数据就是 —（不写死假数字） -->
      <section class="mt-4 grid grid-cols-3 gap-2.5">
        <div v-for="s in stats" :key="s.label" class="rounded-[10px] border border-border bg-card px-3 py-2.5">
          <p class="truncate text-[11px] text-muted-foreground">{{ s.label }}</p>
          <p class="mt-1 flex items-baseline gap-1">
            <b class="text-[19px] font-semibold leading-none tabular-nums">{{ s.value }}</b>
            <span v-if="s.unit" class="text-[11px] text-muted-foreground">{{ s.unit }}</span>
          </p>
          <p v-if="s.missing" class="mt-0.5 text-[10px] leading-none text-muted-foreground/70" title="接口未提供">接口未提供</p>
        </div>
      </section>

      <!-- 两列信息区：左列键值对；右列只在有真实数据时渲染，不留空框 -->
      <section class="mt-4" :class="recentLedger.length ? 'grid gap-4 sm:grid-cols-2' : 'grid gap-4'">
        <dl class="grid grid-cols-[76px_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-[12.5px]">
          <dt class="text-muted-foreground">称呼</dt>
          <dd class="truncate font-medium">{{ me?.name || '微信用户' }}</dd>
          <dt class="text-muted-foreground">登录邮箱</dt>
          <dd class="truncate font-medium">{{ me?.email || '—' }}</dd>
          <dt class="text-muted-foreground">微信绑定</dt>
          <dd class="flex min-w-0 items-center gap-1.5">
            <span class="h-1.5 w-1.5 shrink-0 rounded-full" :class="wechat.bound ? 'bg-[#07c160]' : 'bg-muted-foreground/40'" />
            <span class="truncate" :class="wechat.bound ? 'font-medium' : 'text-muted-foreground'">
              {{ wechat.bound ? (wechat.nickname || '已绑定微信') : '未绑定' }}
            </span>
            <button
              v-if="!wechat.bound"
              type="button"
              class="ml-1 shrink-0 rounded-md border border-border px-1.5 py-0.5 text-[10.5px] text-muted-foreground transition-colors hover:border-ring/40 hover:text-foreground"
              @click="emit('switch', 'wechat')"
            >去绑定</button>
          </dd>
        </dl>

        <div v-if="recentLedger.length" class="min-w-0">
          <h3 class="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">最近积分变动</h3>
          <ul class="mt-1.5 grid gap-1">
            <li v-for="(l, i) in recentLedger" :key="i" class="flex items-center justify-between gap-2 text-[11.5px]">
              <span class="truncate text-muted-foreground">{{ l.label }}</span>
              <span class="shrink-0 font-mono tabular-nums" :class="Number(l.delta) > 0 ? 'text-[#0f9d58]' : 'text-foreground/75'">
                {{ Number(l.delta) > 0 ? '+' : '' }}{{ l.delta }}
              </span>
            </li>
          </ul>
        </div>
      </section>
    </template>

    <!-- ─────────── 绑定微信 ─────────── -->
    <template v-else>
      <!-- 状态带 -->
      <div
        class="flex items-center gap-2 rounded-lg px-3 py-2 text-[12px]"
        :class="wechat.bound ? 'bg-[#07c160]/10 text-[#07a250]' : 'bg-secondary/70 text-muted-foreground'"
      >
        <MessageCircle class="h-3.5 w-3.5 shrink-0" />
        <span class="font-medium">{{ wechat.bound ? `已绑定（${wechat.nickname || '微信用户'}）` : '未绑定' }}</span>
        <span v-if="wechat.bound" class="ml-auto text-[11px] opacity-80">可用微信登录当前账号</span>
      </div>

      <!-- 左右两栏：左二维码 168px，右绑定步骤 -->
      <div class="mt-3 grid items-start gap-4 sm:grid-cols-[168px_minmax(0,1fr)]">
        <div class="grid h-[168px] w-[168px] place-items-center rounded-[10px] border border-border bg-card p-2">
          <Skeleton v-if="qrLoading" variant="line" class="h-full w-full rounded-md" />
          <!-- 演示二维码：由 token 派生的确定性网格，真实环境替换为后端返回的二维码图片；token 为空时不出网格 -->
          <div
            v-else-if="qrToken"
            class="grid h-full w-full grid-cols-[repeat(21,minmax(0,1fr))] gap-[1px] rounded-[4px] bg-white p-1.5"
            role="img"
            aria-label="微信绑定二维码"
          >
            <span
              v-for="(on, i) in qrCells"
              :key="i"
              :class="on ? 'bg-[#111]' : 'bg-transparent'"
              class="aspect-square rounded-[1px]"
            />
          </div>
          <div v-else class="grid gap-1 text-center text-[11.5px] leading-snug text-muted-foreground">
            <QrCode class="mx-auto h-6 w-6 opacity-50" />
            <span>尚未获取二维码</span>
          </div>
        </div>

        <div class="grid content-start gap-2">
          <h3 class="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">绑定步骤</h3>
          <ol class="grid gap-1.5 text-[12px] leading-relaxed text-foreground/85">
            <li class="flex gap-2"><span class="font-mono text-[11px] text-muted-foreground">1</span>点下方「获取绑定二维码」生成绑定码</li>
            <li class="flex gap-2"><span class="font-mono text-[11px] text-muted-foreground">2</span>用微信扫码，或把绑定码发给客服</li>
            <li class="flex gap-2"><span class="font-mono text-[11px] text-muted-foreground">3</span>回到这里点「确认已扫码绑定」</li>
          </ol>
          <p v-if="qrToken" class="mt-1 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
            绑定码
            <code class="rounded bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-foreground">{{ qrToken.slice(0, 8).toUpperCase() }}</code>
          </p>
          <p v-else class="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
            绑定后可用同一微信登录当前账号，账号数据不变。
          </p>
        </div>
      </div>
    </template>

    <template #footer>
      <template v-if="mode === 'profile'">
        <button
          type="button"
          class="mr-auto rounded-lg px-2 py-1 text-[12.5px] text-destructive transition-colors hover:bg-destructive/10"
          @click="emit('logout')"
        >退出登录</button>
        <Button variant="ghost" @click="emit('update:modelValue', false)">关闭</Button>
        <Button variant="default" @click="goHelp">帮助与产品手册</Button>
      </template>
      <template v-else>
        <Button variant="ghost" @click="emit('switch', 'profile')">返回账户信息</Button>
        <template v-if="!qrToken">
          <Button variant="primary" :disabled="qrLoading" @click="getQrcode">
            {{ qrLoading ? '生成中…' : '获取绑定二维码' }}
          </Button>
        </template>
        <template v-else>
          <Button variant="ghost" @click="qrToken = ''">重置</Button>
          <Button variant="primary" :disabled="binding" @click="confirmBind">
            {{ binding ? '绑定中…' : (wechat.bound ? '重新绑定' : '确认已扫码绑定') }}
          </Button>
        </template>
        <Button v-if="wechat.bound" variant="ghost" @click="unbind">解绑</Button>
      </template>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { MessageCircle, QrCode } from 'lucide-vue-next';

const props = defineProps<{ modelValue: boolean; mode?: 'profile' | 'wechat' }>();
const emit = defineEmits<{
  'update:modelValue': [boolean];
  switch: ['profile' | 'wechat'];
  logout: [];
}>();

const api = useApi();
const me = useMe();
const workspace = useWorkspace();

const initial = computed(() => String(me.value?.name ?? '微').slice(0, 1) || '微');

const roleLabel = computed(() => {
  const r = workspace.value?.role;
  return r === 'owner' ? '所有者' : r === 'admin' ? '管理员' : r === 'member' ? '成员' : r || '成员';
});

const wechat = ref<{ bound: boolean; nickname: string }>({ bound: false, nickname: '' });
const qrToken = ref('');
const qrLoading = ref(false);
const binding = ref(false);

/** 状态卡数据：全部走真实接口（/billing、/jobs、/production/jobs），拿不到就是 — */
const credits = ref<number | null>(null);
const monthJobs = ref<number | null>(null);
const films = ref<number | null>(null);
const recentLedger = ref<any[]>([]);

const monthStart = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).toISOString();
};

const loadStats = async () => {
  const wid = workspace.value?.id;
  if (!wid) return;
  try {
    const b = await api.get<any>(`/billing?workspace_id=${encodeURIComponent(wid)}`);
    credits.value = Number.isFinite(Number(b?.balance)) ? Number(b.balance) : null;
    recentLedger.value = (b?.ledger ?? []).slice(0, 3);
  } catch {
    credits.value = null;
    recentLedger.value = [];
  }
  try {
    const jobs = await api.get<any[]>(`/workspaces/${wid}/jobs`);
    const since = monthStart();
    monthJobs.value = (jobs ?? []).filter((j) => String(j?.created_at ?? '') >= since).length;
  } catch {
    monthJobs.value = null;
  }
  try {
    const list = await api.get<any[]>(`/workspaces/${wid}/production/jobs`);
    films.value = (list ?? []).filter((j) => j?.status === 'success').length;
  } catch {
    films.value = null;
  }
};

const stats = computed(() => [
  { label: '积分余额', value: credits.value === null ? '—' : String(credits.value), unit: credits.value === null ? '' : '积分', missing: credits.value === null },
  { label: '本月任务', value: monthJobs.value === null ? '—' : String(monthJobs.value), unit: monthJobs.value === null ? '' : '个', missing: monthJobs.value === null },
  { label: '成片数', value: films.value === null ? '—' : String(films.value), unit: films.value === null ? '' : '条', missing: films.value === null },
]);

const loadStatus = async () => {
  try {
    const res = await api.get<any>('/auth/wechat/status');
    wechat.value = { bound: Boolean(res?.bound), nickname: res?.nickname || '' };
  } catch {
    wechat.value = { bound: false, nickname: '' };
  }
};

watch(
  () => props.modelValue,
  (v) => {
    if (!v) return;
    void loadStatus();
    if (props.mode !== 'wechat') void loadStats();
  },
  { immediate: true },
);
watch(() => props.mode, (m) => { if (props.modelValue && m === 'profile') void loadStats(); });

const getQrcode = async () => {
  qrLoading.value = true;
  try {
    const res = await api.post<any>('/auth/wechat/qrcode', {});
    qrToken.value = String(res?.token ?? '');
  } catch (e: any) {
    notify(e.message ?? '二维码生成失败');
  } finally {
    qrLoading.value = false;
  }
};

const confirmBind = async () => {
  if (!qrToken.value) return;
  binding.value = true;
  try {
    const res = await api.post<any>('/auth/wechat/bind', { token: qrToken.value });
    if (!res?.ok) throw new Error(res?.message ?? '绑定失败');
    notify('微信绑定成功');
    qrToken.value = '';
    await loadStatus();
    emit('switch', 'profile');
  } catch (e: any) {
    notify(e.message ?? '绑定失败');
  } finally {
    binding.value = false;
  }
};

const unbind = async () => {
  try {
    await api.post('/auth/wechat/unbind', {});
    notify('已解绑微信');
    qrToken.value = '';
    await loadStatus();
  } catch (e: any) {
    notify(e.message ?? '解绑失败');
  }
};

const goHelp = () => {
  emit('update:modelValue', false);
  void navigateTo('/help');
};

/** 由 token 派生的确定性伪二维码网格（21×21），演示用途 */
const qrCells = computed(() => {
  const token = qrToken.value || 'metadream';
  let seed = 2166136261;
  for (let i = 0; i < token.length; i++) {
    seed ^= token.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  const cells: boolean[] = [];
  for (let i = 0; i < 21 * 21; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    cells.push((seed >>> 0) % 100 < 46);
  }
  // 三个定位角
  const finder = (r: number, c: number) => r < 7 && c < 7 && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
  for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) cells[r * 21 + c] = finder(r, c);
  for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) cells[r * 21 + (20 - c)] = finder(r, c);
  for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) cells[(20 - r) * 21 + c] = finder(r, c);
  return cells;
});
</script>
