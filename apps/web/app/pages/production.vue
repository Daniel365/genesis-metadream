<template>
  <div class="page-stack">
    <PageHeader eyebrow="STAGE 03 · 成片" title="成片（待开发）" description="视频包装、语音合成与自动剪辑正在开发中，上线后会出现在这里。">
      <template #actions>
        <Button size="sm" @click="navigateTo('/writing')">先去写稿</Button>
      </template>
    </PageHeader>

    <StageNotice v-if="!stageOn" index="03" label="成片" />

    <Panel title="这一阶段会做什么" description="把定稿的口播稿交给系统，自动完成配音、字幕、画面与封面，直接产出可发布的成片。">
      <ul class="grid gap-2 text-[12.5px] leading-relaxed text-muted-foreground">
        <li>· 定稿口播 → 语音合成，可选音色与语速，按分钟计费。</li>
        <li>· 自动打轴生成字幕，支持双语与关键词高亮。</li>
        <li>· 按稿件段落自动匹配画面素材，输出 9:16 与 16:9 两个版本。</li>
        <li>· 与「04 视频封面」联动，成片直接带封面导出。</li>
      </ul>
      <div class="mt-4 flex flex-wrap gap-2">
        <Badge tone="muted">开发中</Badge>
        <Badge tone="outline">暂不可用</Badge>
      </div>
    </Panel>

    <Empty mark="片" title="还没有可处理的成片任务" description="先在「02 成稿」把稿件定稿，成片功能上线后即可一键生成。" />
  </div>
</template>

<script setup lang="ts">
useHead({ title: `成片（待开发）· ${useAppConfig().brand.name}` });
const stageOn = computed(() => stageEnabled('production'));
</script>
