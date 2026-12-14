<template>
  <div class="page-stack">
    <PageHeader title="素材库" description="已导入的作品素材：封面卡浏览、按平台/类型收窄、收藏与批量操作。进度统一在顶栏「进度」。">
      <template #actions>
        <Button variant="primary" size="sm" @click="openInTopics">
          在选题页打开
        </Button>
      </template>
    </PageHeader>

    <LibraryBrowser />
  </div>
</template>

<script setup lang="ts">
/** 素材库页现在是薄壳：与选题页共用同一份 LibraryBrowser（筛选/卡片/预览），保证行为一致。 */
const openInTopics = () => navigateTo('/sources?tab=library');
</script>
