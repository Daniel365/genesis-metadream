<template>
  <div class="page-stack">
    <PageHeader title="IP 风格" description="提供参考作品，让 AI 分析表达风格；结果写入运营档案，写稿时自动复用。">
      <template #actions>
        <Button size="sm" @click="navigateTo('/settings')">去运营档案 →</Button>
      </template>
    </PageHeader>

    <Panel title="参考作品" description="粘贴 3~5 条你自己的作品，或一段风格描述；分析一次 2 积分。">
      <div class="grid gap-3">
        <Textarea v-model="reference" rows="8" placeholder="粘贴 3~5 条你写过的口播稿，每条之间空一行。也可以直接描述：句子短、爱用数字、结尾给行动。" smart target-id="styles.input" field-hint="风格描述" ai-mode="polish" />
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-[11.5px] text-muted" aria-live="polite">本次消耗 <b class="text-ink">2</b> 积分（知识库分析按条数 ×2，5~60 积分）</p>
          <Button variant="primary" :disabled="busy || !reference.trim()" @click="analyze">{{ busy ? '分析中…' : '开始分析风格' }}</Button>
        </div>
      </div>
    </Panel>

    <Panel title="风格档案" description="分析完成后，这些字段会作为写稿时的默认语气与结构约束。">
      <div v-if="showStyleSkeleton" class="grid gap-2">
        <Skeleton v-for="i in 5" :key="i" variant="line" class="h-6" />
      </div>
      <div v-else-if="!style" class="text-[12.5px] text-muted">还没有分析过的风格。先在上面粘贴参考作品。</div>
      <div v-else class="grid gap-2 text-[12.5px]">
        <div v-for="(v, k) in style" :key="k" class="flex gap-3 border-b border-border pb-1.5 last:border-0">
          <span class="w-24 shrink-0 text-muted">{{ k }}</span><span>{{ v }}</span>
        </div>
      </div>
    </Panel>
  </div>
</template>

<script setup lang="ts">
const api = useApi();
const reference = ref('');
const busy = ref(false);
const showStyleSkeleton = useDeferredLoading(busy);
const style = ref<any>(null);


const analyze = async () => {
  const ws = await ensureWorkspace();
  const id = ws?.id;
  if (!id) return;
  busy.value = true;
  try {
    const res = await api.post(`/workspaces/${id}/style-intake`, { text: reference.value });
    style.value = res.fields ?? res;
    notify('风格分析完成');
  } catch (e: any) {
    notify(e.message ?? '分析失败');
  } finally {
    busy.value = false;
  }
};
</script>
