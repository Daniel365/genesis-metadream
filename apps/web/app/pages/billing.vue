<template>
  <div class="grid gap-5">
    <header class="rounded-[16px] border border-border bg-gradient-to-br from-paper to-selected/50 p-5 sm:p-7">
      <span class="flex items-center gap-2"><span class="font-mono text-[10.5px] uppercase tracking-wider text-accent">ACCOUNT &amp; CREDITS · 会员与积分</span><ScopeBadge scope="account" /></span>
      <h1 class="mt-1.5 font-serif text-[24px] font-bold leading-tight sm:text-[30px]">把会员特权、积分充值与透明计费，收在同一处。</h1>
      <p class="mt-2 max-w-3xl text-[12.5px] leading-relaxed text-muted">
        基础兑换 <b class="text-ink">¥1 = 10 积分</b> · 会员写稿统一 <b class="text-ink">2 积分 / 篇</b> · {{ wechatLabel }}深度长文按
        <b class="text-ink">正文 + 实际动态配图张数</b> 计费 · 平台原因失败自动退分。
      </p>
      <div class="mt-4 flex flex-wrap gap-2">
        <Button size="sm" @click="navigateTo('/referral')">邀请好友享 20% 现金返佣 →</Button>
        <Button size="sm" :disabled="busy" @click="load">{{ busy ? '刷新中…' : '刷新余额' }}</Button>
      </div>

      <div class="mt-4 grid gap-2.5 sm:grid-cols-3">
        <div class="rounded-[12px] border border-border bg-paper p-3.5">
          <div class="flex items-center justify-between gap-2"><span class="text-[12px] text-muted">可用积分余额</span><span class="rounded-full bg-selected px-2 py-0.5 text-[10.5px] text-muted">实时计费已开启</span></div>
          <strong class="mt-1 block font-serif text-[22px]">{{ data?.balance ?? '—' }}<span class="ml-1 text-[12px] font-normal text-muted">积分</span></strong>
          <p class="mt-1 text-[11px] leading-relaxed text-muted">提交任务前弹窗确认积分，平台失败自动原路退回。</p>
        </div>
        <div class="rounded-[12px] border border-border bg-paper p-3.5">
          <div class="flex items-center justify-between gap-2"><span class="text-[12px] text-muted">当前会员身份</span><span class="rounded-full bg-selected px-2 py-0.5 text-[10.5px] text-muted">{{ data?.member ? '有效期内' : '尚未开通' }}</span></div>
          <strong class="mt-1 block font-serif text-[22px]">{{ data?.member?.label ?? '普通用户' }}</strong>
          <p class="mt-1 text-[11px] leading-relaxed text-muted">{{ data?.member ? '会员期内写稿统一 2 积分 / 篇' : '开通会员立享到账积分 + 写稿 2 积分/篇特权' }}</p>
        </div>
        <div class="rounded-[12px] border border-border bg-paper p-3.5">
          <div class="flex items-center justify-between gap-2"><span class="text-[12px] text-muted">会员写稿与长文单价</span><span class="rounded-full bg-selected px-2 py-0.5 text-[10.5px] text-muted">立省 75%~83%</span></div>
          <strong class="mt-1 block font-serif text-[22px]">2<span class="ml-1 text-[12px] font-normal text-muted">积分 / 篇</span></strong>
          <p class="mt-1 text-[11px] leading-relaxed text-muted">会员改写、原创、开头续写、{{ wechatLabel }}长文正文统一 2 积分/篇（写一篇扣 2 分）。</p>
        </div>
      </div>
    </header>

    <Tabs v-model="tab" :tabs="tabs" />

    <template v-if="tab === 'products'">
      <Panel title="01 月度创作会员套餐（含大额积分 + 写稿 2 积分/篇 + 多任务优先排队）" :description="`开通即刻到账对应积分，会员有效期内写稿及${wechatLabel}长文正文仅需 2 积分/篇；多任务并行排队优先级：高频创作会员（最高优先） ＞ 日常创作会员（优先处理） ＞ 普通用户（无排队优先级）。`">
        <div class="grid gap-3 sm:grid-cols-2">
          <article v-for="p in memberProducts" :key="p.sku" class="grid gap-2.5 rounded-[13px] border p-4" :class="p.featured ? 'border-accent bg-selected/40 shadow-sm' : 'border-border'">
            <div class="flex items-start justify-between gap-2">
              <h3 class="font-serif text-[15px] font-bold">{{ p.label }}</h3>
              <Badge :tone="p.featured ? 'accent' : 'muted'">{{ p.tag }}</Badge>
            </div>
            <div class="flex items-baseline gap-1.5">
              <strong class="font-serif text-[26px] leading-none">{{ yuan(p.amount) }}</strong><span class="text-[11.5px] text-muted">/ {{ p.days }} 天</span>
            </div>
            <p class="text-[12px] text-muted">到账 {{ p.credits.toLocaleString() }} 积分 · 享会员 2 积分/篇写稿</p>
            <ul class="grid gap-1 text-[11.5px] leading-relaxed text-ink/80">
              <li v-for="perk in p.perks" :key="perk" class="flex gap-1.5"><span class="text-accent">·</span><span>{{ perk }}</span></li>
            </ul>
            <Button variant="primary" :disabled="buying === p.sku" class="mt-1" @click="ask(p)">{{ buying === p.sku ? '下单中…' : '立即开通会员' }}</Button>
          </article>
        </div>
      </Panel>

      <Panel title="02 单次积分充值包（随用随充 · 长期有效）" :description="`可与会员权益叠加使用，适合补充全网采集、音视频转写、${wechatLabel}/${xhsLabel}动态配图与可复用知识库分析额度`">
        <div class="grid gap-3 sm:grid-cols-3">
          <article v-for="p in creditProducts" :key="p.sku" class="grid gap-2.5 rounded-[13px] border p-4" :class="p.featured ? 'border-accent bg-selected/40 shadow-sm' : 'border-border'">
            <div class="flex items-start justify-between gap-2">
              <h3 class="font-serif text-[15px] font-bold">{{ p.label }}</h3>
              <Badge :tone="p.featured ? 'accent' : 'muted'">{{ p.tag }}</Badge>
            </div>
            <div class="flex items-baseline gap-1.5">
              <strong class="font-serif text-[26px] leading-none">{{ yuan(p.amount) }}</strong><span class="text-[11.5px] text-muted">单次充值</span>
            </div>
            <p class="text-[12px] text-muted">到账 {{ p.credits.toLocaleString() }} 积分</p>
            <ul class="grid gap-1 text-[11.5px] leading-relaxed text-ink/80">
              <li v-for="perk in p.perks" :key="perk" class="flex gap-1.5"><span class="text-accent">·</span><span>{{ perk }}</span></li>
            </ul>
            <Button variant="primary" class="mt-1" :disabled="buying === p.sku" @click="ask(p)">{{ buying === p.sku ? '下单中…' : '立即微信充值' }}</Button>
          </article>
        </div>
      </Panel>
    </template>

    <Panel v-else-if="tab === 'prices'" title="积分消耗标准（动态与固定计费全览）" description="每次任务提交前均会弹窗显示准确积分 · 平台原因失败自动退回 · 重新查看或下载同一结果免费">
      <div class="grid gap-3">
        <div class="rounded-[13px] border border-border bg-selected/30 p-4">
          <h3 class="font-serif text-[14px] font-bold">动态计费规则说明（用多少算多少，拒绝捆绑高价）</h3>
          <div class="mt-2.5 grid gap-2.5 sm:grid-cols-3">
            <article v-for="d in dynamicRules" :key="d.title" class="grid gap-1 rounded-[10px] bg-paper p-3">
              <Badge tone="muted" class="w-fit">{{ d.tag }}</Badge>
              <h4 class="mt-0.5 text-[12.5px] font-semibold">{{ d.title }}</h4>
              <p class="font-mono text-[11px] text-accent">{{ d.formula }}</p>
              <p class="text-[11px] leading-relaxed text-muted">{{ d.desc }}</p>
            </article>
          </div>
        </div>

        <section v-for="g in priceGroups" :key="g.title" class="grid gap-2 rounded-[13px] border border-border p-4">
          <h3 class="flex flex-wrap items-center gap-2 font-serif text-[14px] font-bold">
            <span class="font-mono text-[10.5px] text-accent">{{ g.index }}</span>{{ g.title }}
            <span class="rounded-full bg-selected px-2 py-0.5 font-sans text-[10.5px] font-normal text-muted">{{ g.note }}</span>
          </h3>
          <div v-for="item in g.items" :key="item.name" class="grid gap-0.5 border-b border-border/60 pb-2 last:border-0 last:pb-0">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-[12.5px] font-medium">{{ item.name }}</span>
              <span class="rounded-full px-2 py-0.5 text-[11.5px] font-semibold" :class="item.highlight ? 'bg-accent/12 text-accent' : 'bg-selected text-muted'">{{ item.cost }}</span>
            </div>
            <small class="text-[11px] leading-relaxed text-muted">{{ item.desc }}</small>
          </div>
        </section>
      </div>
    </Panel>

    <Panel v-else title="积分变动明细" description="每一次扣分与退分都会留痕，可核对来源与余额。">
      <div class="overflow-x-auto">
        <table class="w-full min-w-[600px] text-[12.5px]">
          <caption class="flex items-center gap-2 pb-2 text-left text-[11px] text-muted">最近 {{ ledger.length }} 条积分变动 <ScopeBadge /></caption>
          <thead class="text-left text-[11px] uppercase tracking-wider text-muted">
            <tr class="border-b border-border"><th class="py-2">时间</th><th>类型</th><th>说明</th><th>变动</th><th>余额</th></tr>
          </thead>
          <tbody>
            <tr v-if="showLedgerSkeleton"><td colspan="5" class="py-2"><SkeletonTable :rows="6" :cols="5" /></td></tr>
            <template v-else>
              <tr v-for="row in ledger" :key="row.created_at" class="border-b border-border/60">
                <td class="py-2 whitespace-nowrap">{{ (row.created_at ?? '').slice(0, 16).replace('T', ' ') }}</td>
                <td>{{ kindLabel(row.kind) }}</td>
                <td class="max-w-[280px] truncate">{{ row.label }}</td>
                <td class="font-semibold" :class="row.delta > 0 ? 'text-success' : 'text-danger'">{{ row.delta > 0 ? '+' : '' }}{{ row.delta }}</td>
                <td>{{ row.balance_after }}</td>
              </tr>
              <tr v-if="!ledger.length"><td colspan="5" class="py-6 text-center text-muted">暂无积分变动记录。</td></tr>
            </template>
          </tbody>
        </table>
      </div>
    </Panel>
  </div>

  <Dialog :model-value="!!pending" title="确认支付" @update:model-value="(v:boolean)=>!v && (pending=null)">
    <div v-if="pending" class="grid gap-2 text-[13px]">
      <div class="flex items-center justify-between"><span class="text-muted">套餐</span><span class="font-semibold">{{ pending.label }}</span></div>
      <div class="flex items-center justify-between"><span class="text-muted">应付金额</span><span class="font-semibold">{{ yuan(pending.amount) }}</span></div>
      <div class="flex items-center justify-between"><span class="text-muted">到账积分</span><span class="font-semibold">{{ pending.credits.toLocaleString() }} 积分</span></div>
      <p class="rounded-[8px] bg-selected/60 px-3 py-2 text-[12px] leading-relaxed text-muted">支付成功后积分立即到账，长期有效；会员权益按 30 天计算，到期不自动续费。</p>
    </div>
    <template #footer>
      <div class="flex justify-end gap-2">
        <Button variant="outline" @click="pending=null">取消</Button>
        <Button variant="primary" @click="buy">确认支付</Button>
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { platformLabel } from '~/constants/catalog';

const wechatLabel = platformLabel('wechat');
const xhsLabel = platformLabel('xiaohongshu');
const videoAccountLabel = platformLabel('wechat_channels');
const douyinLabel = platformLabel('douyin');

const api = useApi();
const workspace = useWorkspace();
const data = ref<any>(null);
const ledger = ref<any[]>([]);
const tab = ref('products');
const busy = ref(false);
const ledgerLoading = ref(false);
const ledgerError = ref('');
const showLedgerSkeleton = useDeferredLoading(ledgerLoading);
const buying = ref('');

const tabs = [
  { key: 'products', label: '套餐与充值' },
  { key: 'prices', label: '积分消耗标准' },
  { key: 'ledger', label: '积分变动明细' },
];

const yuan = (fen: number) => `¥${(fen / 100).toFixed(2)}`;

const PERKS: Record<string, { tag: string; featured?: boolean; perks: string[] }> = {
  creator: {
    tag: '日常主力',
    perks: [
      '到账 1,100 积分（价值 ¥110，含赠送 210 积分）',
      '会员期内写稿统一 2 积分 / 篇（改写 / 原创 / 开头续写）',
      `${wechatLabel}深度长文正文仅 2 积分 / 篇，配图按需动态计费（4 积分/张）`,
      '后台多任务并行排队时，享有「优先排队」特权（优先于普通用户处理）',
      '积分通用于转写、拆解、知识库分析、配图与 AI 复盘',
    ],
  },
  team: {
    tag: '高频首选 · 推荐',
    featured: true,
    perks: [
      '到账 1,800 积分（价值 ¥180，含赠送 410 积分，单分成本最低）',
      '会员期内写稿统一 2 积分 / 篇（改写 / 原创 / 开头续写）',
      `${wechatLabel}深度长文正文仅 2 积分 / 篇，配图按需动态计费（4 积分/张）`,
      '后台多任务并行排队时，享有「最高优先级极速插队」特权（优先于日常会员与普通用户处理）',
      '大额积分充足覆盖高频全网采集、多篇长文动态配图与团队复盘',
    ],
  },
  credits100: {
    tag: '新手体验',
    perks: ['到账 100 积分（基础兑换 ¥1 = 10 积分）', '适合首次体验链接提取转写、爆款拆解与单篇改写', '积分长期有效，平台原因失败自动原路退回积分'],
  },
  credits500: {
    tag: '加赠 50 积分',
    perks: ['到账 500 积分（基础 450 积分 + 赠送 50 积分）', '折算约 ¥0.90 / 10 积分，适合日常补充配图与转写额度', '积分长期有效，可与会员权益叠加使用'],
  },
  credits1200: {
    tag: '加赠 210 积分 · 划算',
    featured: true,
    perks: ['到账 1,200 积分（基础 990 积分 + 赠送 210 积分）', '折算约 ¥0.82 / 10 积分，高频生图与全网采集补充首选', '积分长期有效，可与会员 2 积分/篇写稿特权叠加使用'],
  },
};

const decorate = (p: any) => ({ ...p, tag: PERKS[p.sku]?.tag ?? '', featured: !!PERKS[p.sku]?.featured, perks: PERKS[p.sku]?.perks ?? [] });
const memberProducts = computed(() => (data.value?.products ?? []).filter((p: any) => p.kind === 'membership').map(decorate));
const creditProducts = computed(() => (data.value?.products ?? []).filter((p: any) => p.kind !== 'membership').map(decorate));

const dynamicRules = [
  { tag: '按实际内容动态计算', title: `${wechatLabel}深度长文（动态计费）`, formula: '正文（会员 2/篇）+ 实际配图张数 × 4', desc: '不捆绑高价套餐、不固定死 3 张配图。长文正文按普通写稿计费（会员仅 2 积分/篇，非会员 4 积分/篇）；配图张数根据文章内容、章节结构与篇幅动态规划（1~6 张）。' },
  { tag: '按条数动态计费', title: '可复用知识库全面分析', formula: '参与分析的素材条数 × 2（5~60 积分）', desc: '根据实际纳入分析的爆款作品/文稿数量动态计算，提炼跨作品共性钩子、骨架模板与行动清单（最低 5 积分，单次上限 60 积分）。' },
  { tag: '按时长动态计费', title: '链接提取与音视频转写', formula: '每 5 分钟 5 积分（向上取整）', desc: `支持${douyinLabel}、${xhsLabel}、${videoAccountLabel}及本地音视频文件。图文直提免费；音视频转写按系统探测的真实媒体时长计费。` },
];

const priceGroups = [
  {
    index: '01', title: `写稿与${wechatLabel}长文`, note: '核心创作',
    items: [
      { name: '会员写稿（改写 / 原创 / 开头续写）', cost: '2 积分 / 篇', highlight: true, desc: '会员写一篇扣 2 积分，直接明了，无日包套路' },
      { name: `${wechatLabel}深度长文（正文）`, cost: '2 积分 / 篇', highlight: true, desc: '非会员 4 积分/篇；仅收文稿费，不强制捆绑配图包' },
      { name: `${wechatLabel}长文动态配图`, cost: '4 积分 / 张', desc: '按文章内容与章节动态规划 1~6 张，实际生成几张扣几张（本地图解 0 积分）' },
      { name: '非会员单篇改写', cost: '4 积分 / 篇', desc: '未开通会员时，按单篇标准口播改写计费' },
      { name: '非会员按主题原创 / 开头续写 / 选题成稿', cost: '4 积分 / 篇', desc: '未开通会员时，按主题原创、开头续写或热点/爆款选题生成完整稿（与普通写稿同价）' },
      { name: '一键生成三版口播', cost: '12 积分 / 组', desc: '同一原稿一次产出 3 个不同切口版本，单版失败按比例自动退分' },
    ],
  },
  {
    index: '02', title: '选题、提取与知识库', note: '选题与素材',
    items: [
      { name: '今日选题推荐', cost: '0 积分', desc: '每日 07:00 平台统一采集 AI 自媒体热点，自动同步、查看和刷新均为 0 积分' },
      { name: `${douyinLabel} / ${xhsLabel} / ${videoAccountLabel}提取转写`, cost: '5 积分 / 5 分钟', desc: '按实际音视频时长每 5 分钟 5 积分向上取整；纯图文提取不扣转写分' },
      { name: '爆款文案拆解 / 爆款衍生', cost: '5 积分 / 次', desc: '拆解原作品钩子、结构与证据链，并生成可迁移衍生选题' },
      { name: '可复用知识库全面分析（动态）', cost: '2 积分 / 份', desc: '按实际勾选分析的可复用知识素材数量动态计算（最低 5 分，上限 60 分）' },
      { name: '全网关键词主动采集', cost: '2 积分 / 次请求', desc: '按实际标准检索请求次数计费（如 5 个词 × 3 平台 = 15 次 = 30 积分），未达标请求自动退分' },
    ],
  },
  {
    index: '03', title: '多端视觉与复盘诊断', note: '分发与复盘',
    items: [
      { name: `${xhsLabel}图文卡片配图（动态）`, cost: '4 积分 / 张', desc: '按实际生成的图卡张数动态计费，需要几张算几张' },
      { name: 'AI 账号复盘分析报告', cost: '15 积分 / 份', desc: '提炼高表现作品共性规律、问题诊断与下周测试计划' },
      { name: '视频封面排版 / 报表导入 / 趋势看板', cost: '0 积分（免费）', desc: '本地视频封面设计、作品数据报表导入与复盘看板均免费使用' },
    ],
  },
];

const kindLabel = (k: string) =>
  ({ invite_bonus: '邀请赠送', charge: '消耗', refund: '退还', topup: '充值', order: '订单', commission: '返佣' } as Record<string, string>)[k] ?? k;

const load = async () => {
  busy.value = true;
  ledgerLoading.value = true;
  ledgerError.value = '';
  try {
    // 积分余额全局共享，但流水按当前工作台隔离
    const wid = workspace.value?.id ? `?workspace_id=${encodeURIComponent(workspace.value.id)}` : '';
    data.value = await api.get(`/billing${wid}`);
    ledger.value = data.value?.ledger ?? [];
  } catch (e: any) {
    ledgerError.value = e.message ?? '加载失败';
    notify(ledgerError.value);
  } finally {
    busy.value = false;
    ledgerLoading.value = false;
  }
};

const pending = ref<any>(null);
const ask = (p: any) => {
  pending.value = p;
};
const buy = async () => {
  const p = pending.value;
  if (!p) return;
  pending.value = null;
  buying.value = p.sku;
  try {
    const order = await api.post('/billing/orders', { sku: p.sku, catalog_revision: data.value?.catalog_revision ?? 1 });
    await api.post(`/billing/orders/${order.id}/pay`, {});
    await load();
    notify(`已到账 ${p.credits} 积分`);
  } catch (e: any) {
    notify(e.message ?? '下单失败');
  } finally {
    buying.value = '';
  }
};

watch(() => workspace.value?.id, (id) => { if (id) load(); });
onMounted(load);
</script>
