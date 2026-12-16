<template>
  <!--
    主页采集：粘贴抖音主页链接 → 账号资料 → 写入已监控账号（对标账号 02 共用同一份账号库）。

    能力边界如实展示：抖音 web 作品列表接口要 Argus 签名，当前通道只拿得到账号资料。
    与其给一个空作品列表让人以为抓到了，不如把这条说明摆在结果卡里。
  -->
  <div class="grid gap-3" data-profile-collector>
    <div class="grid gap-1">
      <h2 class="font-serif text-[19px] font-bold leading-tight">主页采集</h2>
      <p class="text-[12px] leading-relaxed text-muted-foreground">
        粘贴抖音主页链接（分享主页时复制的那条短链就行），解析账号资料并加入「对标账号 · 已监控账号」，与对标账号共用同一份账号库。
      </p>
    </div>

    <div class="grid gap-2 rounded-xl border border-border bg-card p-3">
      <div class="flex flex-col gap-2 sm:flex-row">
        <div class="flex-1">
          <Input
            v-model="text"
            placeholder="https://v.douyin.com/xxxxxxx/ 或 https://www.douyin.com/user/MS4wLjAB…"
            :disabled="busy"
            aria-label="抖音主页链接"
            @keydown.enter.prevent="run"
          />
        </div>
        <div class="flex items-center gap-2">
          <Button variant="primary" size="sm" :disabled="busy || !text.trim()" @click="run">
            <Users class="h-3.5 w-3.5" />{{ busy ? '采集中…' : '采集账号' }}
          </Button>
          <Button size="sm" :disabled="busy || !text" @click="text = ''">清空</Button>
        </div>
      </div>
      <label class="flex w-fit cursor-pointer items-center gap-1.5 text-[11.5px] text-muted-foreground">
        <input v-model="monitor" type="checkbox" class="h-3.5 w-3.5 accent-[var(--primary)]" />
        采集后加入「对标账号 · 已监控账号」
      </label>
    </div>

    <div v-if="error" class="rounded-lg border border-destructive/30 bg-destructive/8 px-3 py-2 text-[12px] leading-relaxed text-destructive">
      {{ error }}
    </div>

    <div v-if="busy" class="grid gap-2 rounded-xl border border-border bg-card p-3">
      <div class="flex gap-3">
        <Skeleton variant="line" class="h-16 w-16 rounded-full" />
        <div class="grid flex-1 content-start gap-2">
          <Skeleton variant="text" class="w-1/3" />
          <Skeleton variant="text" class="w-2/3" />
        </div>
      </div>
    </div>

    <!-- 采集结果 -->
    <div v-if="result && !busy" class="grid gap-3 rounded-xl border border-border bg-card p-3" data-profile-result>
      <div class="flex gap-3">
        <img
          v-if="result.avatar_url"
          :src="result.avatar_url"
          :alt="result.nickname"
          class="h-16 w-16 shrink-0 rounded-full object-cover"
          referrerpolicy="no-referrer"
        />
        <div v-else class="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-secondary text-[20px] font-bold">{{ (result.nickname || '?').slice(0, 1) }}</div>
        <div class="grid min-w-0 flex-1 content-start gap-1">
          <div class="flex flex-wrap items-center gap-2">
            <strong class="truncate text-[15px]">{{ result.nickname || '未命名账号' }}</strong>
            <span v-if="result.unique_id" class="rounded bg-secondary px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground">抖音号 {{ result.unique_id }}</span>
            <span v-if="result.monitored" class="rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[10.5px] text-emerald-600">已加入监控</span>
          </div>
          <p class="line-clamp-2 text-[11.5px] leading-relaxed text-muted-foreground">{{ result.signature || '暂无简介' }}</p>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div v-for="s in stats" :key="s.label" class="rounded-lg border border-border px-2.5 py-1.5">
          <p class="font-mono text-[15px] font-semibold leading-tight">{{ s.value }}</p>
          <p class="text-[10.5px] text-muted-foreground">{{ s.label }}</p>
        </div>
      </div>

      <!-- 作品列表的能力边界：如实说明，不假装抓到 -->
      <div class="rounded-lg border border-amber-500/30 bg-amber-500/[0.07] px-2.5 py-2 text-[11.5px] leading-relaxed text-amber-700 dark:text-amber-500">
        <p class="font-medium">账号资料已拿到 · 作品列表暂不可取</p>
        <p class="mt-0.5 text-amber-600/90 dark:text-amber-500/80">{{ result.works_note }}</p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <a :href="result.url" target="_blank" rel="noopener" class="rounded-md border border-border px-2.5 py-1 text-[11.5px] hover:border-ring/60">打开主页 ↗</a>
        <a
          v-if="result.monitored"
          :href="'/sources?tab=accounts&view=02'"
          class="rounded-md bg-foreground px-2.5 py-1 text-[11.5px] font-medium text-background hover:opacity-90"
        >去对标账号查看</a>
        <button
          v-else-if="result.sec_uid"
          type="button"
          class="rounded-md bg-foreground px-2.5 py-1 text-[11.5px] font-medium text-background hover:opacity-90 disabled:opacity-50"
          :disabled="adding"
          @click="addToMonitor"
        >{{ adding ? '添加中…' : '加入已监控账号' }}</button>
        <span v-if="result.sec_uid" class="font-mono text-[10.5px] text-muted-foreground">sec_uid {{ result.sec_uid.slice(0, 18) }}…</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Users } from 'lucide-vue-next';
import { fmtNum } from '~/components/media/shared';

const props = defineProps<{ workspaceId?: string }>();
const emit = defineEmits<{ collected: [] }>();

const api = useApi();
const text = ref('');
const monitor = ref(true);
const busy = ref(false);
const adding = ref(false);
const error = ref('');
const result = ref<any>(null);

const stats = computed(() => {
  const r = result.value;
  if (!r) return [];
  return [
    { label: '粉丝', value: fmtNum(r.follower_count) },
    { label: '获赞', value: fmtNum(r.total_favorited) },
    { label: '作品数', value: fmtNum(r.aweme_count) },
    { label: '关注', value: fmtNum(r.following_count) },
  ];
});

const run = async () => {
  const value = text.value.trim();
  if (!value || busy.value) return;
  busy.value = true;
  error.value = '';
  result.value = null;
  try {
    result.value = await api.post('/resources/profile', {
      url: value,
      workspace_id: props.workspaceId,
      monitor: monitor.value,
    });
    if (result.value?.monitored) emit('collected');
  } catch (e: any) {
    error.value = e.message ?? '采集失败';
  } finally {
    busy.value = false;
  }
};

/** 采集时没勾选监控，事后补一次：同一个接口 monitor=true 会 upsert */
const addToMonitor = async () => {
  if (!result.value || adding.value) return;
  adding.value = true;
  try {
    const res = await api.post('/resources/profile', {
      url: result.value.url,
      workspace_id: props.workspaceId,
      monitor: true,
    });
    result.value = res;
    notify('已加入已监控账号');
    emit('collected');
  } catch (e: any) {
    notify(e.message ?? '添加失败');
  } finally {
    adding.value = false;
  }
};
</script>
