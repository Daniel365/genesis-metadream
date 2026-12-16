<template>
  <div class="page-stack">
    <div class="grid gap-1">
      <h1 class="font-serif text-[24px] font-bold leading-[1.2] sm:text-[28px]">资源</h1>
      <p class="max-w-2xl text-[13px] leading-relaxed text-muted-foreground">
        粘贴作品链接，去掉平台水印取回原片。原片下载到本机后可以直接导入素材库，当成参考语料或二次创作素材。
      </p>
    </div>

    <VideoResolver :workspace-id="workspace?.id" />

    <!-- 下载记录：本机已落盘的原片 -->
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
      <Empty v-else mark="源" title="还没有下载过原片" description="把作品链接粘到上面的输入框，解析后选一档清晰度即可去水印下载。" />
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
import { platformText, type MediaItem } from '~/components/media/shared';

const api = useApi();
const workspace = useWorkspace();

const STATUS_LABEL: Record<string, string> = {
  queued: '排队中', running: '下载中', done: '已下载', error: '失败',
};

const downloads = ref<any[]>([]);
const loading = ref(false);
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

watch(() => workspace.value?.id, load);
onMounted(load);
</script>
