<template>
  <div class="page-stack">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="grid gap-1">
        <h1 class="font-serif text-[24px] font-bold leading-[1.2] sm:text-[28px]">解析管理</h1>
        <p class="max-w-2xl text-[13px] leading-relaxed text-muted-foreground">
          粘贴作品链接去水印取回原片，粘贴主页链接采集账号资料。原片下载到本机后可以直接导入素材库。
        </p>
      </div>
      <span class="rounded-full bg-secondary px-2.5 py-1 font-mono text-[11px] text-muted-foreground">
        解析历史 {{ resolves.length }} 条
      </span>
    </div>

    <div class="flex flex-wrap gap-1.5 border-b border-border pb-2" role="tablist" aria-label="解析管理">
      <button
        v-for="t in tabs"
        :key="t.key"
        type="button"
        role="tab"
        :aria-selected="tab === t.key"
        :class="cn(
          'rounded-full px-3 py-1.5 text-[12.5px] transition-colors',
          tab === t.key ? 'bg-foreground font-medium text-background' : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
        )"
        @click="setTab(t.key)"
      >{{ t.label }}<span v-if="t.key === 'history' && resolves.length" class="ml-1 font-mono text-[10.5px] opacity-70">{{ resolves.length }}</span></button>
    </div>

    <template v-if="tab === 'video'">
      <VideoResolver :workspace-id="workspace?.id" :initial-url="reuseUrl" @imported="onImported" />
    </template>

    <template v-else-if="tab === 'profile'">
      <ProfileCollector :workspace-id="workspace?.id" @collected="loadResolves" />
    </template>

    <template v-else>
      <Panel title="解析历史" description="作品解析与主页采集的记录，可重新下载或回看资料。">
        <template #actions>
          <Button size="sm" variant="ghost" :disabled="historyLoading" @click="loadResolves">刷新</Button>
        </template>

        <SkeletonRows v-if="historyLoading && !resolves.length" :count="5" />
        <div v-else-if="resolves.length" class="grid gap-1.5" data-resolve-history>
          <div
            v-for="r in resolves"
            :key="r.id"
            class="grid items-center gap-2 rounded-lg border border-border px-2.5 py-2 sm:grid-cols-[40px_minmax(0,1fr)_auto]"
          >
            <img
              v-if="r.cover_url"
              :src="r.cover_url"
              :alt="r.title"
              class="h-10 w-10 rounded-md object-cover"
              referrerpolicy="no-referrer"
            />
            <span v-else class="grid h-10 w-10 place-items-center rounded-md bg-secondary text-[13px] font-bold">{{ (r.title || '?').slice(0, 1) }}</span>

            <div class="grid min-w-0 content-start gap-0.5">
              <div class="flex flex-wrap items-center gap-1.5">
                <span
                  class="rounded px-1.5 py-0.5 text-[10px] font-medium"
                  :class="r.kind === 'profile' ? 'bg-primary/10 text-primary' : 'bg-secondary text-secondary-foreground'"
                >{{ r.kind === 'profile' ? '主页' : '作品' }}</span>
                <strong class="truncate text-[12.5px]">{{ r.title || r.url }}</strong>
                <span v-if="r.kind === 'profile' && r.profile?.unique_id" class="font-mono text-[10.5px] text-muted-foreground">{{ r.profile.unique_id }}</span>
              </div>
              <p class="truncate text-[11px] text-muted-foreground">
                <template v-if="r.kind === 'profile'">
                  粉丝 {{ fmtNum(r.profile?.follower_count) }} · 获赞 {{ fmtNum(r.profile?.total_favorited) }} · 作品 {{ fmtNum(r.profile?.aweme_count) }}
                  · <span :class="r.profile?.works_available ? 'text-emerald-600' : 'text-amber-600'">{{ r.profile?.works_available ? '作品可取' : '作品需签名通道' }}</span>
                </template>
                <template v-else>
                  {{ platformText(r.platform) }}<template v-if="r.author"> · {{ r.author }}</template>
                  <template v-if="r.formats?.length"> · {{ r.formats.length }} 档清晰度</template>
                </template>
                · {{ formatTime(r.created_at) }}
              </p>
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
              <button
                v-if="r.kind === 'video'"
                type="button"
                class="rounded-md border border-border px-2 py-1 text-[11.5px] hover:border-ring/60"
                @click="reuse(r)"
              >重新解析</button>
              <a
                v-else-if="r.url"
                :href="r.url"
                target="_blank"
                rel="noopener"
                class="rounded-md border border-border px-2 py-1 text-[11.5px] hover:border-ring/60"
              >打开主页 ↗</a>
              <a
                v-if="r.kind === 'video'"
                :href="r.url"
                target="_blank"
                rel="noopener"
                class="rounded-md px-2 py-1 text-[11.5px] text-muted-foreground hover:bg-secondary hover:text-foreground"
              >原作品 ↗</a>
            </div>
          </div>
        </div>
        <Empty v-else mark="史" title="还没有解析记录" description="在「解析视频」或「主页采集」里解析一次，这里就会留下记录。" />
      </Panel>
    </template>

    <!-- 已下载原片：三个 tab 下都看得到 -->
    <Panel title="已下载原片" :description="`共 ${downloads.length} 条，文件保存在本机 data/resources/，删除记录会同时删文件。`">
      <template #actions>
        <Button size="sm" variant="ghost" :disabled="loading" @click="load">刷新</Button>
      </template>

      <SkeletonCards v-if="loading && !downloads.length" :count="4" cols-class="grid-cols-2 md:grid-cols-3" />
      <div v-else-if="downloads.length" class="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-4" data-resource-list>
        <BaseMediaItem
          v-for="d in downloads"
          :key="d.id"
          :item="toMedia(d)"
          :platform-label="platformText(d.platform)"
          :still-label="d.status === 'done' ? '' : STATUS_LABEL[d.status]"
          :clickable="false"
          @open="openPreview(d)"
        >
          <template #badges>
            <span class="rounded bg-black/55 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">{{ platformText(d.platform) }}</span>
            <span
              class="rounded px-1.5 py-0.5 text-[10px] font-medium text-white"
              :class="d.status === 'done' ? 'bg-emerald-500/90' : d.status === 'error' ? 'bg-destructive/90' : 'bg-black/60'"
            >{{ STATUS_LABEL[d.status] }}</span>
          </template>
          <template #metrics>
            <span>{{ d.quality }}<template v-if="d.bytes"> · {{ (d.bytes / 1024 / 1024).toFixed(1) }}MB</template></span>
          </template>
          <template #actions>
            <a
              v-if="d.status === 'done'"
              :href="`/api/resources/downloads/${d.id}/file`"
              class="rounded-md bg-foreground px-2 py-1 text-[11.5px] font-medium text-background hover:opacity-90"
            >下载</a>
            <button
              v-else-if="d.status === 'error'"
              type="button"
              class="rounded-md px-2 py-1 text-[11.5px] text-destructive hover:bg-secondary"
              :title="d.error"
              @click="notify(d.error || '下载失败')"
            >查看原因</button>
            <span v-else class="px-1 text-[11.5px] text-muted-foreground">{{ d.progress }}%</span>
            <button
              type="button"
              class="ml-auto grid h-6 w-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-destructive"
              aria-label="删除"
              @click.stop="remove(d)"
            >
              <Trash2 class="h-3.5 w-3.5" />
            </button>
          </template>
        </BaseMediaItem>
      </div>
      <Empty v-else mark="源" title="还没有下载过原片" description="把作品链接粘到「解析视频」，解析后选一档清晰度即可去水印下载。" />
    </Panel>

    <!-- 本页预览 -->
    <Teleport to="body">
      <div v-if="preview" class="fixed inset-0 z-[130] flex flex-col bg-[#0b0b0d] text-white" role="dialog" aria-modal="true" @click.self="preview = null">
        <header class="flex h-12 shrink-0 items-center justify-between border-b border-white/10 px-4">
          <strong class="truncate text-[13px]">{{ preview.title || '原片预览' }}</strong>
          <button type="button" class="rounded-md p-1.5 text-white/70 hover:bg-white/10 hover:text-white" aria-label="关闭预览" @click="preview = null">
            <X class="h-5 w-5" />
          </button>
        </header>
        <div class="grid min-h-0 flex-1 place-items-center bg-black p-3">
          <video :src="`/api/resources/downloads/${preview.id}/stream`" controls autoplay playsinline class="max-h-full max-w-full rounded-lg" />
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { Trash2, X } from 'lucide-vue-next';
import BaseMediaItem from '~/components/media/BaseMediaItem.vue';
import VideoResolver from '~/components/resources/VideoResolver.vue';
import ProfileCollector from '~/components/resources/ProfileCollector.vue';
import { fmtNum, formatTime, platformText, type MediaItem } from '~/components/media/shared';
import { cn } from '~/lib/utils';

const api = useApi();
const workspace = useWorkspace();
const route = useRoute();

const STATUS_LABEL: Record<string, string> = {
  queued: '排队中', running: '下载中', done: '已下载', error: '失败',
};

const tabs = [
  { key: 'video', label: '解析视频' },
  { key: 'profile', label: '主页采集' },
  { key: 'history', label: '解析历史' },
] as const;

/** tab 落 URL：从对标账号跳回来、刷新都能停在原来那一屏 */
const tab = ref<'video' | 'profile' | 'history'>(
  (['video', 'profile', 'history'] as string[]).includes(String(route.query.tab))
    ? (route.query.tab as any)
    : 'video',
);
const setTab = (key: 'video' | 'profile' | 'history') => {
  tab.value = key;
  navigateTo({ path: route.path, query: { ...route.query, tab: key } }, { replace: true });
};

const downloads = ref<any[]>([]);
const resolves = ref<any[]>([]);
const loading = ref(false);
const historyLoading = ref(false);
const preview = ref<any>(null);

/** 下载记录 → 基础作品卡的数据形状 */
const toMedia = (d: any): MediaItem => ({
  id: d.id,
  title: d.title || d.aweme_id || '未命名原片',
  author: d.author,
  platform: d.platform,
  cover: d.cover_url,
  url: d.url,
  createdAt: d.created_at,
  // 预览入口在这里单独处理，卡片本身不把「可播」当默认值
  videoReady: false,
  raw: d,
});

const load = async () => {
  loading.value = true;
  try {
    const res = await api.get<{ items: any[] }>(`/resources/downloads?workspace_id=${encodeURIComponent(workspace.value?.id ?? '')}`);
    downloads.value = Array.isArray(res?.items) ? res.items : [];
  } catch (e: any) {
    notify(e.message ?? '加载失败');
  } finally {
    loading.value = false;
  }
};

const loadResolves = async () => {
  historyLoading.value = true;
  try {
    const res = await api.get<{ items: any[] }>(`/resources/resolves?workspace_id=${encodeURIComponent(workspace.value?.id ?? '')}&limit=50`);
    resolves.value = Array.isArray(res?.items) ? res.items : [];
  } catch {
    resolves.value = [];
  } finally {
    historyLoading.value = false;
  }
};

const onImported = () => { void loadResolves(); };

/**
 * 历史里的作品记录点「重新解析」：切回解析视频并预填链接，组件会自动解析一次。
 * 先清空再赋值：连点同一条时值必须真的变，watch 才会再触发一次。
 */
const reuseUrl = ref('');
const reuse = (r: any) => {
  setTab('video');
  reuseUrl.value = '';
  void nextTick(() => { reuseUrl.value = r.url; });
};

const openPreview = (d: any) => {
  if (d.status !== 'done') { notify(STATUS_LABEL[d.status] ?? '文件尚未就绪'); return; }
  preview.value = d;
};

const remove = async (d: any) => {
  try {
    await api.del(`/resources/downloads/${d.id}`);
    downloads.value = downloads.value.filter((x) => x.id !== d.id);
    if (preview.value?.id === d.id) preview.value = null;
    notify('已删除，本地文件一并清理');
  } catch (e: any) {
    notify(e.message ?? '删除失败');
  }
};

watch(() => workspace.value?.id, () => { void load(); void loadResolves(); });
onMounted(() => { void load(); void loadResolves(); });
</script>
