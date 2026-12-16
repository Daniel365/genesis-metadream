<template>
  <div class="page-stack">
    <PageHeader
      title="系统配置"
      eyebrow="SYSTEM"
      description="全局连接与调度：环境变量、赛道地图自动采集周期、服务通道状态。与「工作台设置」分工——那边只管一个工作台的规则与模型，这边管全局。"
    >
      <template #actions>
        <Button v-if="tab === 'env'" size="sm" variant="dark" :disabled="!cfg.dirty.value || cfg.saving.value" @click="cfg.save()">
          {{ cfg.saving.value ? '保存中…' : `保存${cfg.dirty.value ? ` ${cfg.dirty.value} 项` : ''}` }}
        </Button>
        <Button size="sm" variant="ghost" :disabled="cfg.loading.value" @click="reload">刷新</Button>
      </template>
    </PageHeader>

    <Tabs v-model="tab" :tabs="tabs" />

    <!-- ① 环境变量 -->
    <template v-if="tab === 'env'">
      <SkeletonRows v-if="cfg.showSkeleton.value" :count="6" />
      <template v-else>
        <Panel
          v-for="g in cfg.groups.value"
          :key="g.key"
          :title="g.label"
          :description="g.desc"
        >
          <div class="grid gap-2.5">
            <div
              v-for="item in g.items"
              :key="item.key"
              class="grid gap-2 rounded-[12px] border border-border px-3.5 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_auto] sm:items-center"
            >
              <div class="grid gap-0.5">
                <div class="flex flex-wrap items-center gap-1.5">
                  <strong class="text-[13px]">{{ item.label }}</strong>
                  <Badge :tone="sourceTone(item.source)">{{ sourceLabel(item.source) }}</Badge>
                  <Badge v-if="item.restart_required" tone="muted">需重启</Badge>
                </div>
                <code class="font-mono text-[10.5px] text-muted-foreground">{{ item.key }}</code>
                <p class="text-[11.5px] leading-relaxed text-muted">{{ item.desc }}</p>
              </div>

              <div class="min-w-0">
                <template v-if="item.type === 'switch'">
                  <label class="inline-flex items-center gap-2 text-[12.5px]">
                    <input
                      :checked="boolOf(item)"
                      type="checkbox"
                      class="h-4 w-4 accent-[var(--primary)]"
                      @change="setDraft(item, ($event.target as HTMLInputElement).checked ? 'on' : 'off')"
                    />
                    {{ boolOf(item) ? '开启' : '关闭' }}
                  </label>
                </template>
                <Select
                  v-else-if="item.options"
                  :value="draftOf(item)"
                  class="h-8 w-full text-[12px]"
                  @change="setDraft(item, ($event.target as HTMLSelectElement).value)"
                >
                  <option v-for="o in item.options" :key="o.value" :value="o.value">{{ o.label }}</option>
                </Select>
                <div v-else-if="item.secret" class="flex items-center gap-1.5">
                  <Input
                    :type="shown[item.key] ? 'text' : 'password'"
                    :value="shown[item.key] ? draftOf(item) : item.value"
                    :placeholder="item.configured ? '已配置，留空保持不变' : '未配置'"
                    class="h-8 flex-1 text-[12px]"
                    @input="setDraft(item, ($event.target as HTMLInputElement).value)"
                  />
                  <Button size="sm" variant="ghost" class="h-8 shrink-0 text-[11px]" @click="toggleReveal(item)">
                    {{ shown[item.key] ? '隐藏' : '显示' }}
                  </Button>
                </div>
                <Input
                  v-else
                  :type="item.type === 'number' ? 'number' : 'text'"
                  :value="draftOf(item)"
                  :placeholder="item.default || '未设置'"
                  class="h-8 w-full text-[12px]"
                  @input="setDraft(item, ($event.target as HTMLInputElement).value)"
                />
              </div>

              <div class="flex shrink-0 items-center gap-1">
                <Button
                  v-if="item.source === 'db'"
                  size="sm"
                  variant="ghost"
                  class="h-7 text-[11px]"
                  @click="cfg.reset(item.key)"
                >回落 env</Button>
              </div>
            </div>
          </div>
        </Panel>

        <p class="text-[11px] leading-relaxed text-muted-foreground">
          优先级：页面设置 &gt; 环境变量 &gt; 默认值。在页面改过的项存进数据库，保存后即时生效，不用重启；
          点「回落 env」会删掉页面覆盖，回到 <code class="rounded border border-border bg-background px-1 font-mono text-[10.5px] text-foreground">.env</code> 里的值。
        </p>
      </template>
    </template>

    <!-- ② 模型路由：全局（workspace_id 为空）的环节 × 模型配置 -->
    <template v-else-if="tab === 'routing'">
      <div class="rounded-[12px] border border-dashed border-border bg-muted/20 px-3.5 py-3 text-[12px] leading-relaxed text-muted-foreground">
        这里是<strong class="text-foreground">全局路由</strong>：所有工作台默认继承它。
        单个工作台要覆盖时，去「资源 → 模型管理」。模型的增删与探测也在那边。
      </div>
      <ModelRouteMatrix />
    </template>

    <!-- ③ 自动采集 -->
    <template v-else-if="tab === 'schedule'">
      <SkeletonRows v-if="cfg.statusLoading.value" :count="4" />
      <template v-else-if="sc">
        <Panel title="赛道地图自动采集" description="按周期自动抓取热榜、已监控账号与赛道关键词，01 赛道地图随之更新。">
          <div class="grid gap-3">
            <div class="grid gap-2 sm:grid-cols-3">
              <Label label="开关">
                <button
                  type="button"
                  role="switch"
                  :aria-checked="sc.enabled"
                  class="inline-flex h-8 w-fit items-center gap-2 rounded-lg border border-border px-3 text-[12.5px] transition-colors hover:border-ring"
                  @click="patchSchedule({ SCHEDULE_ENABLED: sc.enabled ? 'off' : 'on' })"
                >
                  <span class="h-2 w-2 rounded-full" :class="sc.enabled ? 'bg-emerald-500' : 'bg-muted-foreground'" />
                  {{ sc.enabled ? '已开启' : '已关闭' }}
                </button>
              </Label>
              <Label label="抓取周期（天）">
                <Input
                  :model-value="String(sc.interval_days)"
                  type="number"
                  min="1"
                  class="h-8 text-[12px]"
                  @change="onIntervalChange(($event.target as HTMLInputElement).value)"
                />
              </Label>
              <Label label="单次抓取条数">
                <Input
                  :model-value="String(sc.max_items)"
                  type="number"
                  min="1"
                  max="100"
                  class="h-8 text-[12px]"
                  @change="patchSchedule({ SCHEDULE_MAX_ITEMS: ($event.target as HTMLInputElement).value })"
                />
              </Label>
            </div>

            <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div class="grid gap-0.5 rounded-lg border border-border px-3 py-2">
                <span class="text-[10.5px] text-muted-foreground">上次成功</span>
                <strong class="text-[12.5px]" :title="`最近执行：${timeLabel(sc.last_run_at)}`">{{ sc.last_ok_at ? timeLabel(sc.last_ok_at) : '从未成功' }}</strong>
              </div>
              <div class="grid gap-0.5 rounded-lg border border-border px-3 py-2">
                <span class="text-[10.5px] text-muted-foreground">{{ sc.retry_at ? '失败重试' : '下次执行' }}</span>
                <strong class="text-[12.5px]" :class="sc.retry_at ? 'text-amber-600' : ''">{{ sc.enabled ? timeLabel(sc.next_run_at) : '已关闭' }}</strong>
              </div>
              <div class="grid gap-0.5 rounded-lg border border-border px-3 py-2">
                <span class="text-[10.5px] text-muted-foreground">状态</span>
                <strong class="text-[12.5px]" :class="sc.running ? 'text-primary' : ''">{{ sc.running ? '运行中…' : sc.due ? '待执行' : '等待下一轮' }}</strong>
              </div>
              <div class="grid gap-0.5 rounded-lg border border-border px-3 py-2">
                <span class="text-[10.5px] text-muted-foreground">赛道关键词</span>
                <strong class="truncate text-[12.5px]" :title="sc.keywords.join('、')">{{ sc.keywords.join('、') || '未设置' }}</strong>
              </div>
            </div>

            <!--
              参与采集的工作台：上游数据源是全局的，同一个赛道词在任何工作台抓回来都是同一批作品，
              按台重复抓只是重复烧额度。默认只跑作品最多的主台，需要多台时填 SCHEDULE_WORKSPACES。
            -->
            <div class="grid gap-1.5 rounded-lg border border-border p-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <strong class="text-[12.5px]">参与采集的工作台</strong>
                <Badge tone="muted">{{ sc.workspaces?.length ?? 0 }} 个</Badge>
              </div>
              <ul v-if="sc.workspaces?.length" class="grid gap-1">
                <li v-for="w in sc.workspaces" :key="w.id" class="flex items-center justify-between gap-2 text-[11.5px]">
                  <span class="truncate">{{ w.name }}</span>
                  <code class="font-mono text-[10px] text-muted-foreground">{{ w.id.slice(0, 8) }}</code>
                </li>
              </ul>
              <p class="text-[11px] leading-relaxed text-muted-foreground">
                留空 = 只跑作品最多的主台。工作台之间共享同一上游数据源，按台重复抓取只会重复烧额度；
                需要多台时在「环境变量 · 自动采集」里把工作台 ID 填进
                <code class="rounded border border-border bg-background px-1 font-mono text-[10.5px] text-foreground">SCHEDULE_WORKSPACES</code>（逗号分隔）。
              </p>
            </div>

            <p class="rounded-lg bg-secondary/40 px-3 py-2 text-[11.5px] leading-relaxed text-muted">
              每次约 {{ sc.max_items * 3 * (sc.workspaces?.length ?? 1) }} 条 × $0.005 ≈ ${{ (sc.max_items * 3 * (sc.workspaces?.length ?? 1) * 0.005).toFixed(2) }}。
              周期越短费用越高；小于 7 天需要二次确认。
            </p>

            <div v-if="sc.last_result" class="grid gap-1.5 rounded-lg border border-border p-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <strong class="text-[12.5px]">上次执行结果</strong>
                <Badge :tone="resultTone(sc.last_result.status)">{{ resultLabel(sc.last_result.status) }}</Badge>
              </div>
              <p class="text-[11.5px] text-muted">
                {{ timeLabel(sc.last_result.started_at) }} 起 · 新增 {{ sc.last_result.added ?? 0 }} 条 · {{ sc.last_result.steps?.length ?? 0 }} 步
                <template v-if="sc.last_result.error"> · {{ sc.last_result.error }}</template>
              </p>
              <ul v-if="sc.last_result.steps?.length" class="grid gap-1">
                <li v-for="(s, i) in sc.last_result.steps" :key="i" class="flex items-center justify-between gap-2 text-[11px]">
                  <span class="truncate">{{ s.step }} · {{ s.ws?.slice(0, 8) }}</span>
                  <span :class="s.status === 'done' ? 'text-emerald-600' : 'text-muted-foreground'">{{ s.status }}{{ s.error ? ` · ${s.error}` : '' }}</span>
                </li>
              </ul>
            </div>

            <div class="flex flex-wrap gap-2">
              <Button size="sm" variant="dark" :disabled="running" @click="runNow">
                {{ running ? '执行中…' : '立即执行一次' }}
              </Button>
            </div>
          </div>
        </Panel>
      </template>
      <Empty v-else mark="调" title="调度状态读取失败" description="后端 /system/schedule 没有返回，检查 API 是否正常。" />
    </template>

    <!-- ③ 服务状态 -->
    <template v-else-if="tab === 'status'">
      <SkeletonRows v-if="cfg.statusLoading.value" :count="3" />
      <template v-else-if="st">
        <Panel title="文本模型" description="写稿、拆解、建档与复盘分析。">
          <div class="grid gap-2 sm:grid-cols-3">
            <Stat label="状态" :value="st.model.configured ? '已连接' : '未配置'" />
            <Stat label="模型" :value="st.model.model || '—'" />
            <Stat label="本机 Agent" :value="st.model.local_agent || '未启用'" />
          </div>
        </Panel>

        <Panel
          title="采集通道"
          description="统一采集层：按「场景 × 平台」自动选通道，免费直连优先，付费通道受日预算约束。"
        >
          <!-- 今日花费：付费通道按次计费，必须能核对，否则出了事只能看供应商账单 -->
          <div class="mb-3 grid gap-2 sm:grid-cols-3">
            <Stat label="今日已花" :value="`¥${(cfg.collect.value?.spend.spent ?? 0).toFixed(2)}`" />
            <Stat
              label="日预算"
              :value="cfg.collect.value?.spend.budget ? `¥${cfg.collect.value.spend.budget}` : '不限'"
            />
            <Stat
              label="剩余"
              :value="cfg.collect.value?.spend.remaining == null ? '不限' : `¥${cfg.collect.value.spend.remaining.toFixed(2)}`"
            />
          </div>

          <!-- 通道能力面：一眼看出每条通道配没配、能干什么、多少钱一次 -->
          <div class="grid gap-2" data-collect-channels>
            <div
              v-for="c in cfg.collect.value?.channels ?? []"
              :key="c.name"
              class="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-border px-3.5 py-2.5"
            >
              <div class="grid gap-0.5">
                <strong class="text-[12.5px]">{{ channelLabel(c.name) }}</strong>
                <small class="text-[11px] text-muted">
                  {{ [...new Set(c.supports.map((s) => platformLabel(s.platform)))].filter(Boolean).join(' / ') || '—' }}
                  · {{ [...new Set(c.supports.flatMap((s) => s.scenes))].map(sceneLabel).join('、') }}
                </small>
                <small v-if="!c.available && c.reason" class="text-[11px] text-amber-700">{{ c.reason }}</small>
              </div>
              <div class="flex items-center gap-2">
                <span class="text-[11px] text-muted">{{ c.cost_per_call ? `¥${c.cost_per_call}/次` : '免费' }}</span>
                <Badge :tone="c.available ? 'success' : 'muted'">{{ c.available ? '可用' : '未接入' }}</Badge>
              </div>
            </div>
          </div>

          <!-- 场景优先级：解释「为什么这条被跳过了」 -->
          <div v-if="cfg.collect.value?.matrix?.length" class="mt-3 grid gap-1.5" data-collect-matrix>
            <div
              v-for="m in cfg.collect.value.matrix"
              :key="m.scene"
              class="flex flex-wrap items-baseline gap-2 text-[11.5px]"
            >
              <span class="w-20 shrink-0 text-muted">{{ sceneLabel(m.scene) }}</span>
              <span class="text-foreground">{{ m.order.map(channelLabel).join(' → ') || '无可用通道' }}</span>
            </div>
          </div>
        </Panel>

        <Panel title="自动采集" description="当前调度状态。">
          <div class="grid gap-2 sm:grid-cols-3">
            <Stat label="开关" :value="st.schedule.enabled ? '开启' : '关闭'" />
            <Stat label="周期" :value="`${st.schedule.interval_days} 天`" />
            <Stat label="下次" :value="st.schedule.enabled ? timeLabel(st.schedule.next_run_at) : '—'" />
          </div>
        </Panel>
      </template>
      <Empty v-else mark="服" title="服务状态读取失败" description="后端 /system/status 没有返回。" />
    </template>
  </div>
</template>

<script setup lang="ts">
import type { ConfigItem, ScheduleStatus } from '~/composables/useSystemConfig';

const route = useRoute();
const cfg = useSystemConfig();
const tab = ref(String(route.query.tab ?? 'env'));
const tabs = [
  { key: 'env', label: '环境变量' },
  { key: 'routing', label: '模型路由' },
  { key: 'schedule', label: '自动采集' },
  { key: 'status', label: '服务状态' },
];

const shown = reactive<Record<string, boolean>>({});
const running = ref(false);

/** 采集通道与场景的中文名：设置页要让人看懂「谁能干什么」 */
const CHANNEL_LABEL: Record<string, string> = {
  direct_douyin: '直连抖音',
  tikhub: 'TikHub',
  redfox: 'RedFox',
  apify_douyin: 'Apify',
  upstream_proxy: '上游代理',
  seed_fixture: '种子快照',
};
const SCENE_LABEL: Record<string, string> = {
  hot: '热榜', search: '搜索', accounts: '账号作品', url: '链接解析',
  comments: '评论', profile: '主页资料', download: '下载',
};
const PLATFORM_LABEL: Record<string, string> = {
  douyin: '抖音', xiaohongshu: '小红书', wechat_channels: '视频号', wechat_mp: '公众号',
  bilibili: 'B站', kuaishou: '快手', weibo: '微博', zhihu: '知乎', toutiao: '头条',
  youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram', twitter: 'X',
};
const channelLabel = (n: string) => CHANNEL_LABEL[n] ?? n;
const sceneLabel = (n: string) => SCENE_LABEL[n] ?? n;
const platformLabel = (n: string) => PLATFORM_LABEL[n] ?? n;

const sc = computed<ScheduleStatus | null>(() => cfg.status.value?.schedule ?? null);
const st = computed(() => cfg.status.value);

const reload = () => {
  void cfg.load();
  void cfg.loadStatus();
};

/** 草稿优先，其次接口回的值 */
const draftOf = (item: ConfigItem) => (item.key in cfg.draft ? cfg.draft[item.key] : item.value);
const boolOf = (item: ConfigItem) => ['on', '1', 'true', 'yes'].includes(String(draftOf(item)).toLowerCase());

const setDraft = (item: ConfigItem, value: string) => { cfg.draft[item.key] = value; };

const toggleReveal = async (item: ConfigItem) => {
  if (shown[item.key]) { shown[item.key] = false; return; }
  if (!(item.key in cfg.draft)) {
    // 首次显示才去取明文，避免默认把密钥拉到前端
    cfg.draft[item.key] = await cfg.reveal(item.key);
  }
  shown[item.key] = true;
};

const sourceLabel = (s: string) => ({ db: '页面设置', env: '环境变量', default: '默认值' }[s] ?? s);
const sourceTone = (s: string) => ({ db: 'success', env: 'muted', default: 'muted' }[s] ?? 'muted') as any;

const timeLabel = (raw?: string | null) => {
  if (!raw) return '—';
  const t = new Date(raw);
  if (Number.isNaN(t.getTime())) return String(raw);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}`;
};

const resultTone = (s: string) => ({ done: 'success', partial: 'muted', error: 'danger' }[s] ?? 'muted') as any;
const resultLabel = (s: string) => ({ done: '全部成功', partial: '部分失败', error: '失败' }[s] ?? s);

/** 周期改成 < 7 天要二次确认，避免手滑烧钱 */
const onIntervalChange = async (raw: string) => {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) { notify('周期至少 1 天'); return; }
  if (n < 7) {
    const ok = window.confirm(`把周期改成 ${n} 天？Apify 按条计费，周期越短费用越高。`);
    if (!ok) return;
  }
  await cfg.saveRaw({ SCHEDULE_INTERVAL_DAYS: String(n) });
  await cfg.loadStatus();
};

const patchSchedule = async (patch: Record<string, string>) => {
  await cfg.saveRaw(patch);
  await cfg.loadStatus();
};

const runNow = async () => {
  running.value = true;
  try {
    const res = await cfg.runSchedule();
    notify(res?.ok ? `采集完成，新增 ${res.added ?? 0} 条` : `采集未执行：${res?.reason ?? res?.error ?? '未知原因'}`);
  } catch (e: any) {
    notify(e?.message ?? '执行失败');
  } finally {
    running.value = false;
  }
};

onMounted(reload);
watch(tab, (t) => { if (t === 'status' || t === 'schedule') void cfg.loadStatus(); });
</script>
