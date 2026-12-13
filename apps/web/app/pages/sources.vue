<template>
  <div class="page-stack">
    <PageHeader title="选题" :description="searchQuery
      ? `搜索“${searchQuery}”的结果 · 命中 ${filtered.length} 条素材`
      : '发现热点，每天早 7 点更新的推荐选题、跨平台榜单与素材库。'">
      <template #actions>
        <Button v-if="searchQuery" size="sm" variant="ghost" @click="clearSearch">清除搜索</Button>
        <Button variant="primary" @click="tab = 'import'"><Plus class="h-4 w-4" />导入素材</Button>
      </template>
    </PageHeader>

    <StatusStrip>
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground/70">来源</span>
        <div class="inline-flex flex-wrap gap-0.5 rounded-full bg-secondary p-0.5">
          <button
            v-for="s in tabs"
            :key="s.key"
            type="button"
            :aria-pressed="tab === s.key"
            :class="cn('rounded-full px-2.5 py-0.5 text-[11.5px] transition-colors', tab === s.key ? 'bg-card font-semibold text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')"
            @click="tab = s.key"
          >{{ s.label }}</button>
        </div>
      </div>
      <template #right>
        <button type="button" class="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11.5px] hover:border-ring/50 hover:text-foreground" @click="filterOpen = true">
          <SlidersHorizontal class="h-3 w-3" />筛选
          <span v-if="activeFilterCount" class="rounded-full bg-primary px-1.5 font-mono text-[10px] text-primary-foreground">{{ activeFilterCount }}</span>
        </button>
      </template>
    </StatusStrip>

    <!-- 选题雷达：视图切换（轻） -->
    <div v-if="tab === 'radar'" class="flex flex-wrap items-center justify-between gap-2">
      <Segmented v-model="view" :options="views" />
      <span v-if="view === 'board'" class="text-[11px] text-muted-foreground/80">{{ collectQuote?.credits ?? 0 }} 积分 / 次采集</span>
    </div>

    <!-- 选题雷达 · 热点与采集结果 -->
    <template v-if="tab === 'radar' && view === 'board'">
      <!-- ① 决策层：上升选题卡（唯一主视觉） -->
      <RisingTopicCard
        :data="rising"
        :loading="risingLoading"
        @refresh="loadRising"
        @action="onRisingAction"
      />

      <!-- ② 数据层：选题看板 -->
      <Panel title="选题看板" description="按关键词与规则采集后的素材在这里排序、筛选并加入选题篮。">
        <template #actions>
          <Button size="sm" :disabled="busy" @click="refresh">刷新</Button>
          <Button size="sm" variant="primary" :disabled="busy" @click="collect">按规则采集</Button>
        </template>

        <div class="mb-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[11.5px] text-muted-foreground">
          <span>共 <b class="font-mono text-foreground">{{ filtered.length }}</b> 条</span>
          <span class="text-muted-foreground/50">·</span>
          <span>{{ platformLabel(platform) }}</span>
          <span v-for="f in activeFilters" :key="f" class="rounded-full bg-secondary px-2 py-0.5">{{ f }}</span>
          <button v-if="activeFilterCount" type="button" class="text-primary hover:underline" @click="resetFilters">清空筛选</button>
          <label class="ml-auto flex shrink-0 items-center gap-1.5 whitespace-nowrap">
            排序
            <Select v-model="sort" class="h-7 w-28 text-[12px]">
              <option value="heat">互动热度</option>
              <option value="ratio">赞粉比</option>
              <option value="new">最新发布</option>
            </Select>
          </label>
        </div>

        <p class="mb-3 rounded-lg bg-secondary/50 px-2.5 py-1.5 text-[11px] leading-relaxed text-muted-foreground">
          低粉爆款：粉丝 ≤ 1 万、点赞 ≥ 1000，且点赞数不低于粉丝数的作品。
        </p>

        <div v-if="listError" class="mb-3 rounded-lg border border-destructive/30 bg-destructive/8 px-3 py-2 text-[11.5px] text-destructive">加载失败：{{ listError }} · <button type="button" class="underline" @click="refresh">重试</button></div>
        <SkeletonCards v-else-if="showListSkeleton" :count="8" :cols-class="gridColsClass()" />
        <template v-else>
          <div v-if="filtered.length" :class="cn('grid grid-cols-2 gap-2.5 md:grid-cols-3', gridColsClass())">
            <MediaCard
              v-for="(item, i) in filtered"
              :key="item.id"
              :cover="item.cover_url"
              :title="item.title"
              @open="openPreview('radar', i)"
            >
              <template #badge>
                <Badge v-if="item.kind === 'hot'" tone="danger">热点</Badge>
                <Badge v-else-if="item.low_fans" tone="success">低粉爆款</Badge>
              </template>
              <template #meta>{{ item.author }} · 粉丝 {{ fmtNum(item.fans) }} · 点赞 {{ fmtNum(item.likes) }} · {{ item.hours }} 小时前</template>
              <template #actions>
                <Button size="sm" variant="primary" @click="navigateTo(`/writing?source=${item.id}`)">用它写稿</Button>
                <Button size="sm" @click="toggleSave(item)">{{ item.saved ? '已收藏' : '收藏' }}</Button>
              </template>
            </MediaCard>
          </div>
          <Empty v-else mark="题" title="暂时没有符合筛选的选题" description="调整筛选条件，或按规则采集一批新的选题。" />
        </template>
      </Panel>
    </template>

    <!-- 今日选题推荐 -->
    <template v-else-if="tab === 'radar' && view === 'topics'">
      <Panel title="今日选题推荐" description="每天早 7 点更新，按本工作台的赛道与运营档案推荐。">
        <SkeletonRows v-if="showTopicsSkeleton" :count="5" />
        <template v-else>
          <ol v-if="topics.length" class="grid gap-2.5">
            <li v-for="(t, i) in topics" :key="t.id" class="grid gap-2 rounded-[12px] border border-border p-3.5 sm:grid-cols-[110px_minmax(0,1fr)]">
              <a v-if="t.cover_url" :href="t.url || '#'" target="_blank" class="aspect-video w-full overflow-hidden rounded-[8px] bg-selected"><img :src="t.cover_url" :alt="t.title" class="h-full w-full object-cover" loading="lazy" /></a>
              <div class="grid content-start gap-1.5">
                <strong class="text-[13.5px] font-semibold">{{ i + 1 }}. {{ t.title }}</strong>
                <p class="text-[11.5px] leading-relaxed text-muted">{{ t.reason }}</p>
                <div class="flex flex-wrap gap-1.5">
                  <Button size="sm" @click="navigateTo(`/writing?topic=${encodeURIComponent(t.title)}`)">按此选题写稿</Button>
                  <a v-if="t.url" :href="t.url" target="_blank" class="inline-flex items-center rounded-[8px] border border-border px-2 py-1 text-[11.5px] hover:border-accent">看原视频</a>
                </div>
              </div>
            </li>
          </ol>
          <Empty v-else mark="荐" title="今天还没有推荐选题" description="每天早 7 点自动更新，先补齐运营档案以获得更贴合的推荐。" />
        </template>
      </Panel>
    </template>

    <!-- 素材库 -->
    <template v-else-if="tab === 'library'">
      <Panel title="素材库" :description="`已入库 ${items.length} 份素材，收藏 ${items.filter((i) => i.saved).length} 份。`">
        <SkeletonRows v-if="showListSkeleton" :count="5" />
        <template v-else>
          <div v-if="items.length" class="grid gap-1.5">
            <div v-for="item in items" :key="item.id" class="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border px-3 py-2">
              <div class="min-w-0">
                <strong class="block truncate text-[13px]">{{ item.title }}</strong>
                <small class="text-[11px] text-muted">{{ platformLabel(item.platform) }} · {{ item.author }} · 点赞 {{ item.likes }}<template v-if="item.fulltext?.trim()?.length > 40"> · 已转写 {{ item.fulltext.length }} 字</template></small>
              </div>
              <div class="flex flex-wrap justify-end gap-1.5">
                <Button size="sm" :disabled="transcribingId === item.id" @click="extractTranscript(item)">
                  {{ transcribingId === item.id ? '转写中…' : (item.fulltext?.trim()?.length > 40 ? '查看文案' : '提取口播文案') }}
                </Button>
                <Button size="sm" @click="navigateTo(`/writing?source=${item.id}`)">写稿</Button>
                <Button size="sm" @click="toggleSave(item)">{{ item.saved ? '取消收藏' : '收藏' }}</Button>
              </div>
            </div>
          </div>
          <Empty v-else mark="材" title="素材库还是空的" description="去选题雷达按规则采集，或粘贴作品链接导入。" />
        </template>
      </Panel>
    </template>

    <!-- 导入素材 -->
    <template v-else-if="tab === 'import'">
      <Panel title="导入素材" description="粘贴单条或多条作品链接，平台会自动提取标题、作者与全文。">
        <form class="grid gap-3" @submit.prevent="importSources">
          <Label label="作品链接（每行一条）"><Textarea v-model="importText" rows="6" placeholder="https://www.douyin.com/video/…" /></Label>
          <div class="flex gap-2">
            <Button variant="primary" type="submit" :disabled="importing">{{ importing ? '导入中…' : '开始导入' }}</Button>
            <Button type="button" @click="importText = ''">清空</Button>
          </div>
        </form>
      </Panel>
    </template>

    <!-- 对标账号 -->
    <template v-else-if="tab === 'accounts'">
      <Panel title="对标账号" description="赛道地图与对标博主发现。以下能力正在接入，先能看到上升选题卡里的赛道判断与参考样本。">
        <Empty mark="标" title="账号监测尚未接入本工作台" description="参照站的赛道地图是空壳（只有三步文案无入口）；我们不做空壳。要开通可先从上升选题卡里查看赛道判断与参考样本。" />
        <div class="mt-3 flex justify-center"><Button size="sm" @click="tab = 'radar'; view = 'board'">返回上升选题</Button></div>
      </Panel>
    </template>

    <!-- 视频情报 -->
    <template v-else-if="tab === 'videoIntel'">
      <Panel title="视频情报" :description="`抖音视频情报 · 采集适配器 ${vi.adapter ?? '—'} · 共 ${viCount} 条。今日热榜、关键词跟踪、对标账号与粘贴链接四种入口。`">
        <template #actions>
          <Button size="sm" :disabled="viBusy" @click="loadVideoIntel">刷新</Button>
        </template>

        <div class="mb-3 flex flex-wrap gap-1.5 border-b border-border pb-2">
          <button v-for="v in viViews" :key="v.key" type="button" :class="cn('rounded-full px-3 py-1 text-[12.5px] transition-colors', viView === v.key ? 'bg-accent text-on' : 'text-muted hover:bg-selected')" @click="viView = v.key">{{ v.label }}</button>
        </div>

        <!-- 采集操作区 -->
        <div class="mb-3 grid gap-2 rounded-[12px] border border-border p-3.5 sm:grid-cols-2">
          <Label label="抓今日热榜"><div class="flex items-center gap-2"><Input v-model.number="viMax" type="number" min="1" max="50" class="w-20" /><Button size="sm" :disabled="viBusy" @click="viFetch('hot-board', { max_items: viMax })">抓取热榜</Button></div></Label>
          <Label label="关键词跟踪"><div class="flex items-center gap-2"><Input v-model="viKeywords" placeholder="逗号分隔" class="flex-1" /><Button size="sm" :disabled="viBusy" @click="viFetch('keywords', { keywords: viKeywords.split(/[,，]/).map(s=>s.trim()).filter(Boolean), max_items: viMax })">按词抓取</Button></div></Label>
          <Label label="对标账号"><div class="flex items-center gap-2"><Select v-model="viAccountId" class="h-8 w-40 text-[12px]"><option value="">全部账号</option><option v-for="a in vi.accounts ?? []" :key="a.id" :value="a.id">{{ a.name }}</option></Select><Button size="sm" :disabled="viBusy" @click="viFetch('accounts', { account_ids: viAccountId ? [viAccountId] : (vi.accounts ?? []).map(a=>a.id), max_items: viMax })">抓账号作品</Button></div></Label>
          <Label label="粘贴作品链接"><div class="flex items-center gap-2"><Input v-model="viUrl" placeholder="https://www.douyin.com/video/…" class="flex-1" /><Button size="sm" :disabled="viBusy" @click="viFetch('url', { url: viUrl })">解析链接</Button></div></Label>
        </div>
        <p v-if="viJob" class="mb-3 text-[11.5px] text-muted">采集任务 {{ viJob }}：<b :class="viJobDone ? 'text-accent' : 'text-muted'">{{ viJobDone ? '已完成' : '进行中…' }}</b></p>

        <!-- 视频卡片列表 -->
        <SkeletonCards v-if="showViSkeleton" :count="8" :cols-class="gridColsClass()" />
        <template v-else>
          <div v-if="viList.length" :class="cn('grid grid-cols-2 gap-2.5 md:grid-cols-3', gridColsClass())">
            <MediaCard
              v-for="(v, i) in viList"
              :key="v.aweme_id ?? v.id"
              :cover="v.cover_url"
              :title="v.title"
              @open="openPreview('videoIntel', i)"
            >
              <template #badge><Badge v-if="v.status === 'new'" tone="danger">新</Badge></template>
              <template #overlay><span class="text-[11px]">{{ viSourceLabel(v.source) }} · @{{ v.author?.nickname || v.author_nickname || '未知' }}</span></template>
              <p class="text-[11px] text-muted">点赞 {{ fmtNum(v.likes ?? v.stats?.likes) }} · 评论 {{ fmtNum(v.comments ?? v.stats?.comments) }} · 粉丝 {{ fmtNum(v.author_followers ?? v.author?.follower_count) }}</p>
              <template #actions>
                <Button size="sm" @click="viOpenDetail(v)">摘要/拆解</Button>
                <Button size="sm" variant="primary" @click="viToInspiration(v)">转选题</Button>
                <a v-if="v.url" :href="v.url" target="_blank" class="inline-flex items-center rounded-[8px] border border-border px-2 py-1 text-[11.5px] hover:border-accent">原视频</a>
              </template>
            </MediaCard>
          </div>
          <Empty v-else mark="情" title="这个分组还没有视频" description="点上方任一采集入口抓一批视频情报。" />
        </template>

        <!-- 详情抽屉 -->
        <div v-if="viDetail" class="mt-4 grid gap-2 rounded-[12px] border border-accent bg-selected/40 p-3.5">
          <div class="flex items-center justify-between"><strong class="text-[13.5px]">{{ viDetail.title }}</strong><button type="button" class="text-[12px] text-muted hover:text-ink" @click="viDetail = null">关闭</button></div>
          <div class="grid gap-2 sm:grid-cols-2">
            <div><p class="font-mono text-[10.5px] uppercase tracking-wider text-muted">摘要</p><p class="whitespace-pre-wrap text-[12px] leading-relaxed">{{ viSummary || '点「生成摘要」' }}</p><Button size="sm" class="mt-1" :disabled="viBusy" @click="viGen('summary')">生成摘要</Button></div>
            <div><p class="font-mono text-[10.5px] uppercase tracking-wider text-muted">结构拆解</p><p class="whitespace-pre-wrap text-[12px] leading-relaxed">{{ viBreakdown || '点「生成拆解」' }}</p><Button size="sm" class="mt-1" :disabled="viBusy" @click="viGen('breakdown')">生成拆解</Button></div>
          </div>
        </div>
      </Panel>
    </template>

    <!-- 对标账号 -->
    <template v-else>
      <Panel title="对标账号" description="按账号追踪新作品与爆款，绑定后新作品会自动进入选题雷达。">
        <template #actions><Button size="sm" variant="primary" @click="notify('账号绑定需要采集服务连通后启用')">＋ 添加对标账号</Button></template>
        <Empty mark="账" title="还没有对标的账号" description="添加 3~5 个同赛道账号，系统会每天同步新作品并标出低粉爆款。" />
      </Panel>
    </template>

    <!-- 筛选与规则：从主区移出的配置，用抽屉承载 -->
    <Sheet v-model="filterOpen" title="筛选与采集规则" description="筛选只影响当前视图；采集规则存进这套工作台，下次进来还是它。">
      <div class="grid gap-4">
        <section class="grid gap-2">
          <h3 class="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">平台</h3>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="p in platforms"
              :key="p.key"
              type="button"
              :class="
                cn(
                  'rounded-full border px-2.5 py-1 text-[11.5px] transition-colors',
                  platform === p.key ? 'border-primary bg-primary/10 font-semibold text-primary' : 'border-border text-muted-foreground hover:text-foreground',
                )
              "
              @click="platform = p.key"
            >
              {{ p.label }}<span v-if="p.key !== 'all' && p.key !== 'saved'" class="ml-1 opacity-60">{{ countByPlatform(p.key) }}</span>
            </button>
          </div>
        </section>

        <section v-for="group in filterGroups" :key="group.title" class="grid gap-1.5">
          <h3 class="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{{ group.title }}</h3>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="opt in group.options"
              :key="opt"
              type="button"
              :class="
                cn(
                  'rounded-full border px-2.5 py-1 text-[11.5px] transition-colors',
                  group.model.value === opt ? 'border-primary bg-primary/10 font-semibold text-primary' : 'border-border text-muted-foreground hover:text-foreground',
                )
              "
              @click="group.model.value = opt"
            >{{ opt }}</button>
          </div>
        </section>

        <section class="grid gap-2 border-t border-border pt-3">
          <h3 class="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">采集规则</h3>
          <Label label="关键词（逗号分隔）"><Input v-model="keywords" placeholder="AI 写作, 自媒体" /></Label>
          <Label label="每平台条数"><Input v-model.number="limit" type="number" min="1" max="50" /></Label>
          <p class="text-[11px] leading-relaxed text-muted-foreground">
            这套规则属于「{{ workspace?.name }}」，可在工作台设置的「阶段与规则」里统一改。
          </p>
        </section>
      </div>

      <template #footer>
        <Button variant="ghost" @click="resetFilters">重置筛选</Button>
        <Button variant="primary" @click="filterOpen = false">完成</Button>
      </template>
    </Sheet>
    <VideoPreview
      v-model:open="previewOpen"
      v-model:index="previewIndex"
      :items="previewItems"
      :workspace-id="workspace?.id"
    />

    <!-- 口播文案抽屉 -->
    <Dialog v-model="transcriptOpen" title="口播文案" :description="transcriptTitle">
      <div class="grid gap-3">
        <div v-if="transcriptLoading" class="grid gap-2">
          <Skeleton variant="line" class="w-1/2" />
          <Skeleton variant="text" class="w-full" />
          <Skeleton variant="text" class="w-11/12" />
          <Skeleton variant="text" class="w-4/5" />
          <p class="text-xs text-muted">本地转写中，1 分钟音频约需十几秒，请稍候…</p>
        </div>
        <template v-else>
          <p v-if="transcriptText" class="whitespace-pre-wrap text-[13px] leading-7">{{ transcriptText }}</p>
          <Empty v-else mark="文" title="还没有文案" description="本地转写失败或该视频没有音轨。" />
        </template>
      </div>
      <template #footer>
        <Button size="sm" @click="transcriptOpen = false">关闭</Button>
      </template>
    </Dialog>
  </div>
</template>

<script setup lang="ts">
import { Plus, SlidersHorizontal } from 'lucide-vue-next';
import { cn } from '~/lib/utils';

const api = useApi();
const workspace = useWorkspace();
const route = useRoute();

const tab = ref('radar');
const view = ref(route.query.view === 'topics' ? 'topics' : 'board');
const platform = ref('all');
const typeFilter = ref('全部');
const sourceFilter = ref('全部');
const kindFilter = ref('全部');
const daysFilter = ref('全部');
const sort = ref('heat');
const keywords = ref('AI 写作, 自媒体');
const limit = ref(10);
const filterOpen = ref(false);
const busy = ref(false);
const listLoading = ref(false);
const listError = ref('');
const showListSkeleton = useDeferredLoading(listLoading);
const topicBusy = ref(false);
const showTopicsSkeleton = useDeferredLoading(topicBusy);
const importing = ref(false);
const importText = ref('');
const transcribingId = ref('');
const transcriptOpen = ref(false);
const transcriptLoading = ref(false);
const transcriptText = ref('');
const transcriptTitle = ref('');
const items = ref<any[]>([]);
const topics = ref<any[]>([]);
const topicsLoaded = ref(false);
const collectQuote = ref<any>(null);
const topicQuote = ref<any>(null);

/** 全局搜索回显：来源为 URL ?q=，跳页与刷新都能还原 */
const searchQuery = ref(String(route.query.q ?? ''));
const clearSearch = () => {
  searchQuery.value = '';
  if (route.query.q) navigateTo({ path: route.path, query: { ...route.query, q: undefined } });
  else load();
};

/** 决策层：双周期飙升选题信号 */
const rising = ref<any>(null);
const risingLoading = ref(false);
const loadRising = async () => {
  const id = workspace.value?.id ?? (await ensureWorkspace())?.id;
  if (!id) return;
  risingLoading.value = true;
  try {
    rising.value = await api.get(`/workspaces/${id}/sources/rising`);
  } catch {
    rising.value = { topics: [] };
  } finally {
    risingLoading.value = false;
  }
};

/** 三个出口：把当前选题的开场白/分镜/参考原作预填到下游步骤 */
const onRisingAction = ({ type, topic }: { type: string; topic: any }) => {
  const payload = encodeURIComponent(JSON.stringify({
    title: topic.title,
    hook: topic.hook,
    storyboard: topic.storyboard,
    samples: topic.samples,
    heat: topic.heat,
    growth: topic.growth,
  }));
  if (type === 'angles') {
    // 选题拆解：带钩子/分镜/样本进成稿页的「角度拆解」模式
    navigateTo(`/writing?mode=angle&topic=${encodeURIComponent(topic.title)}&pkg=${payload}`);
  } else if (type === 'rewrite') {
    // 提取原作改写：带素材包进成稿页
    navigateTo(`/writing?mode=rewrite&topic=${encodeURIComponent(topic.title)}&pkg=${payload}`);
  } else {
    // 赛道地图：切到对标账号来源
    tab.value = 'accounts';
    notify('已切到对标账号，可查看赛道与监控账号');
  }
};

const tabs = [
  { key: 'radar', label: '选题雷达' },
  { key: 'videoIntel', label: '视频情报' },
  { key: 'accounts', label: '对标账号' },
  { key: 'import', label: '导入素材' },
  { key: 'library', label: '素材库' },
];
const viViews = [
  { key: 'hot', label: '今日热榜' },
  { key: 'keyword', label: '关键词' },
  { key: 'account', label: '账号作品' },
  { key: 'url', label: '链接解析' },
];
const vi = ref<any>({});
const viView = ref('hot');
const viBusy = ref(false);
const viLoading = ref(false);
const showViSkeleton = useDeferredLoading(viLoading);
const viMax = ref(10);
const viKeywords = ref('AI 自动化, 企业工作台');
const viAccountId = ref('');
const viUrl = ref('');
const viJob = ref('');
const viJobDone = ref(false);
const viDetail = ref<any>(null);
const previewOpen = ref(false);
const previewIndex = ref(0);
const previewItems = ref<any[]>([]);
const openPreview = (kind: 'radar' | 'videoIntel', index: number) => {
  previewItems.value = kind === 'radar' ? [...filtered.value] : [...viList.value];
  previewIndex.value = index;
  previewOpen.value = true;
};
const viSummary = ref('');
const viBreakdown = ref('');
const viCount = computed(() => {
  const d = vi.value;
  return (d?.hot_board?.length ?? 0) + (d?.accounts_videos?.length ?? 0) + (d?.url_videos?.length ?? 0) + Object.values(d?.keyword_groups ?? {}).reduce((n: number, a: any) => n + (Array.isArray(a) ? a.length : 0), 0);
});
const viList = computed(() => {
  const d = vi.value;
  if (viView.value === 'hot') return d?.hot_board ?? [];
  if (viView.value === 'keyword') return Object.values(d?.keyword_groups ?? {}).flat();
  if (viView.value === 'account') return d?.accounts_videos ?? [];
  return d?.url_videos ?? [];
});
const viSourceLabel = (s: string) => ({ hot_board: '热榜', keyword: '关键词', account: '账号', url: '链接' }[s] ?? s ?? '—');
const fmtNum = (n: number) => n >= 10000 ? `${(n / 10000).toFixed(1)}万` : String(n ?? 0);
const views = [
  { key: 'board', label: '热点与采集结果' },
  { key: 'topics', label: '今日选题推荐' },
];
const platforms = [
  { key: 'all', label: '全部选题' },
  { key: 'douyin', label: '抖音' },
  { key: 'xiaohongshu', label: '小红书' },
  { key: 'wechat', label: '微信公众号' },
  { key: 'x', label: 'X' },
  { key: 'youtube', label: 'YouTube' },
  { key: 'other', label: '其他来源' },
  { key: 'saved', label: '我的收藏' },
];

const filterGroups = [
  { title: '按选题', model: typeFilter, options: ['全部', '低粉爆款', '上升热点', '今日热搜'] },
  { title: '内容来源', model: sourceFilter, options: ['全部', '已采榜单', '我的收藏'] },
  { title: '类型', model: kindFilter, options: ['全部', '视频', '图文'] },
  { title: '发布时间', model: daysFilter, options: ['全部', '近 24 小时', '近 7 天', '近 30 天'] },
];

const platformLabel = (k: string) => platforms.find((p) => p.key === k)?.label ?? k;
const countByPlatform = (k: string) => items.value.filter((i) => i.platform === k).length;

const filtered = computed(() => {
  let list = [...items.value];
  if (platform.value === 'saved') list = list.filter((i) => i.saved);
  else if (platform.value !== 'all') list = list.filter((i) => i.platform === platform.value);
  if (typeFilter.value === '低粉爆款') list = list.filter((i) => i.low_fans);
  if (typeFilter.value === '上升热点') list = list.filter((i) => i.kind === 'hot');
  if (sourceFilter.value === '我的收藏') list = list.filter((i) => i.saved);
  if (kindFilter.value === '视频') list = list.filter((i) => i.kind !== 'image');
  if (kindFilter.value === '图文') list = list.filter((i) => i.kind === 'image');
  if (daysFilter.value === '近 24 小时') list = list.filter((i) => i.hours <= 24);
  if (daysFilter.value === '近 7 天') list = list.filter((i) => i.hours <= 168);
  if (daysFilter.value === '近 30 天') list = list.filter((i) => i.hours <= 720);
  if (sort.value === 'heat') list.sort((a, b) => b.likes + b.comments - (a.likes + a.comments));
  if (sort.value === 'ratio') list.sort((a, b) => b.likes / Math.max(1, b.fans) - a.likes / Math.max(1, a.fans));
  if (sort.value === 'new') list.sort((a, b) => a.hours - b.hours);
  return list;
});

/** 主区只留一行摘要，具体条件都在抽屉里 */
const activeFilters = computed(() => {
  const out: string[] = [];
  if (typeFilter.value !== '全部') out.push(typeFilter.value);
  if (sourceFilter.value !== '全部') out.push(sourceFilter.value);
  if (kindFilter.value !== '全部') out.push(kindFilter.value);
  if (daysFilter.value !== '全部') out.push(daysFilter.value);
  return out;
});
const activeFilterCount = computed(
  () => activeFilters.value.length + (platform.value !== 'all' ? 1 : 0),
);

const resetFilters = () => {
  platform.value = 'all';
  typeFilter.value = '全部';
  sourceFilter.value = '全部';
  kindFilter.value = '全部';
  daysFilter.value = '全部';
};

const load = async () => {
  const ws = await ensureWorkspace();
  const id = ws?.id;
  if (!id) return;
  listLoading.value = true;
  listError.value = '';
  try {
    try { items.value = await api.get(`/workspaces/${id}/sources`); }
    catch (e: any) { items.value = []; listError.value = e.message ?? '加载失败'; }
    try { collectQuote.value = await api.post(`/workspaces/${id}/sources/collect/quote`, {}); } catch { collectQuote.value = null; }
    if (collectQuote.value?.rules) applyRules(collectQuote.value.rules);
    try { topicQuote.value = await api.post(`/workspaces/${id}/sources/topics/quote`, {}); } catch { topicQuote.value = { credits: 0 }; }
    const q = searchQuery.value;
    if (q) {
      try { items.value = await api.get(`/workspaces/${id}/sources?keyword=${encodeURIComponent(q)}`); } catch { /* noop */ }
    }
    void loadRising();
  } finally {
    listLoading.value = false;
  }
};

/** 采集规则由工作台设置统一定义，这里只回填展示，改它就去设置页 */
const applyRules = (r: any) => {
  if (!r) return;
  if (Array.isArray(r.keywords) && r.keywords.length) keywords.value = r.keywords.join(', ');
  if (r.per_platform) limit.value = r.per_platform;
  rulesPlatforms.value = Array.isArray(r.platforms) ? r.platforms : [];
};
const rulesPlatforms = ref<string[]>([]);

const refresh = async () => { busy.value = true; await load(); busy.value = false; notify('已刷新选题雷达'); };

const collect = async () => {
  const ws = await ensureWorkspace();
  const id = ws?.id;
  if (!id) return;
  busy.value = true;
  try {
    await api.post(`/workspaces/${id}/sources/collect`, {
      words: keywords.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
    });
    await load();
    notify('采集完成，已同步到选题雷达');
  } catch (e: any) {
    notify(e.message ?? '采集失败');
  } finally {
    busy.value = false;
  }
};

const toggleSave = async (item: any) => {
  try {
    await api.post(`/workspaces/${workspace.value?.id}/sources/${item.id}/save`, {});
    item.saved = !item.saved;
  } catch (e: any) {
    notify(e.message ?? '操作失败');
  }
};

/** 本地 faster-whisper 转写：先扣积分建 job，再轮询到 success 后展示全文 */
const extractTranscript = async (item: any) => {
  const id = workspace.value?.id ?? (await ensureWorkspace())?.id;
  if (!id || transcribingId.value) return;
  const existing = (item.fulltext ?? '').trim();
  if (existing.length > 40) {
    transcriptTitle.value = item.title;
    transcriptText.value = existing;
    transcriptOpen.value = true;
    return;
  }
  transcribingId.value = item.id;
  transcriptTitle.value = `正在转写：${item.title}`;
  transcriptText.value = '';
  transcriptLoading.value = true;
  transcriptOpen.value = true;
  try {
    const res = await api.post(`/workspaces/${id}/sources/${item.id}/extract`, { seconds: 1800 });
    const jobId = res?.job_id;
    if (!jobId) throw new Error('转写任务创建失败');
    let done: any = null;
    for (let i = 0; i < 180; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      done = await api.get(`/workspaces/${id}/jobs/${jobId}`);
      if (done?.status === 'success' || done?.status === 'failed') break;
    }
    if (done?.status !== 'success') throw new Error(done?.error ?? '转写超时，请稍后再试');
    const text = String(done?.result?.fulltext ?? '');
    transcriptTitle.value = `${item.title} · ${done.result?.segments ?? 0} 段 / ${done.result?.duration?.toFixed?.(0) ?? 0} 秒`;
    transcriptText.value = text;
    item.fulltext = text;
    const idx = items.value.findIndex((i) => i.id === item.id);
    if (idx >= 0) items.value[idx] = { ...item };
    notify(`转写完成，共 ${text.length} 字`);
  } catch (e: any) {
    transcriptTitle.value = `转写失败：${item.title}`;
    transcriptText.value = '';
    notify(e.message ?? '转写失败');
  } finally {
    transcribingId.value = '';
    transcriptLoading.value = false;
  }
};

const refreshTopics = async () => {
  const id = workspace.value?.id ?? (await ensureWorkspace())?.id;
  if (!id) return;
  topicBusy.value = true;
  try {
    const res = await api.post(`/workspaces/${id}/sources/topics`, {});
    topics.value = res.topics ?? [];
    topicsLoaded.value = true;
  } catch (e: any) {
    notify(e.message ?? '刷新失败');
  } finally {
    topicBusy.value = false;
  }
};

/** 进入「今日选题推荐」视图时自动拉一次真实选题，不必先点按钮 */
watch([() => tab.value, () => view.value, () => workspace.value?.id], ([t, v]) => {
  if (t === 'radar' && v === 'topics' && !topicsLoaded.value) void refreshTopics();
}, { immediate: true });

const importSources = async () => {
  const id = workspace.value?.id ?? (await ensureWorkspace())?.id;
  const urls = importText.value.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  if (!id || !urls.length) return notify('先粘贴至少一条作品链接');
  importing.value = true;
  try {
    const res = await api.post(`/workspaces/${id}/sources/import`, { urls });
    const parsed = (res.results ?? []).filter((r: any) => !r.title?.startsWith('导入作品 ')).length;
    importText.value = '';
    await load();
    tab.value = 'library';
    topicsLoaded.value = false;
    notify(`已导入 ${res.ok ?? 0}/${res.total ?? urls.length} 条，其中 ${parsed} 条解析到真实元数据`);
  } catch (e: any) {
    notify(e.message ?? '导入失败');
  } finally {
    importing.value = false;
  }
};

const loadVideoIntel = async () => {
  const id = workspace.value?.id;
  if (!id) return;
  viLoading.value = true;
  try { vi.value = await api.get(`/workspaces/${id}/video-intel/feed`); } catch { vi.value = {}; }
  finally { viLoading.value = false; }
};

const viFetch = async (kind: string, body: any) => {
  const id = workspace.value?.id;
  if (!id) return;
  viBusy.value = true;
  viJobDone.value = false;
  try {
    const res = await api.post(`/workspaces/${id}/video-intel/fetch/${kind}`, body);
    viJob.value = res?.job_id ?? '';
    if (res?.job_id) {
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        const st = await api.get(`/workspaces/${id}/video-intel/fetch/status/${res.job_id}`);
        if (st?.status === 'done' || st?.status === 'error') { viJobDone.value = true; break; }
      }
    }
    await loadVideoIntel();
    notify('采集完成');
  } catch (e: any) {
    notify(e.message ?? '采集失败');
  } finally {
    viBusy.value = false;
  }
};

const viOpenDetail = async (v: any) => {
  viDetail.value = v;
  viSummary.value = v.summary ?? '';
  viBreakdown.value = v.breakdown ?? '';
};

const viGen = async (kind: 'summary' | 'breakdown') => {
  const id = workspace.value?.id;
  if (!id || !viDetail.value) return;
  viBusy.value = true;
  try {
    const res = await api.post(`/workspaces/${id}/video-intel/videos/${viDetail.value.id}/${kind}`, {});
    if (kind === 'summary') { viSummary.value = res.summary; viDetail.value.summary = res.summary; }
    else { viBreakdown.value = res.breakdown; viDetail.value.breakdown = res.breakdown; }
  } catch (e: any) { notify(e.message ?? '生成失败'); }
  finally { viBusy.value = false; }
};

const viToInspiration = async (v: any) => {
  const id = workspace.value?.id;
  if (!id) return;
  try {
    const res = await api.post(`/workspaces/${id}/video-intel/videos/${v.id}/to-inspiration`, {});
    if (res?.content_id) navigateTo(`/writing?source=${res.content_id}`);
    else notify('已转为选题灵感');
  } catch (e: any) { notify(e.message ?? '转换失败'); }
};

watch(() => route.query.q, (q) => {
  searchQuery.value = String(q ?? '');
  void load();
});
watch(() => workspace.value?.id, () => { load(); loadVideoIntel(); });
onMounted(() => { load(); loadVideoIntel(); });
</script>
