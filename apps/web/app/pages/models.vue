<template>
  <div class="page-stack">
    <PageHeader
      title="模型管理"
      description="内置、自带 Key、本地引擎三种来源的模型清单。本地引擎在「插件中心 → 本地桥接」配置与检测，在上方「本地引擎」里选择开放哪些引擎与模型。哪个环节用哪个模型，去「系统配置 → 模型路由」。"
    />
    <ModelHubPanel v-if="workspace?.id" :workspace-id="workspace.id" />
    <!-- 没有工作台时不能白屏：面板依赖 workspace_id 决定可见范围 -->
    <Panel v-else-if="ready" title="还没有可用的工作台">
      <p class="text-[12.5px] leading-relaxed text-muted-foreground">
        模型清单按工作台隔离，先创建一套工作台再来这里。去
        <NuxtLink to="/settings?tab=invites" class="font-medium text-foreground underline underline-offset-2">工作台设置</NuxtLink>
        新建。
      </p>
    </Panel>
    <SkeletonRows v-else :count="3" />
  </div>
</template>

<script setup lang="ts">
definePageMeta({ title: '模型管理' });

const workspace = useWorkspace();
/** ensureWorkspace 是异步的；ready 用来区分「还在解析」和「确实没有」 */
const ready = ref(false);
onMounted(async () => {
  if (!workspace.value?.id) await ensureWorkspace();
  ready.value = true;
});
</script>
