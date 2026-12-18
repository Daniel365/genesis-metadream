<template>
  <SideDrawer
    :model-value="modelValue"
    title="绑定发布账号"
    description="只记录昵称 / 账号 ID 用于发布前比对，不保存密码与 cookie；真正发布用的是浏览器里已登录的账号。"
    size="md"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div data-account-bind-drawer>
      <PublishAccountPanel @changed="emit('changed')" />
    </div>
    <template #footer>
      <Button size="sm" variant="primary" data-account-bind-done @click="emit('update:modelValue', false)">完成</Button>
    </template>
  </SideDrawer>
</template>

<script setup lang="ts">
/**
 * 绑定发布账号侧边栏：把 PublishAccountPanel（扩展状态 + 8 平台绑定卡 + 手动绑定弹窗）放进右侧抽屉，
 * 任何页面用一个按钮 + v-model 即可打开，不必把整块账号面板内嵌在页面里。
 */
defineProps<{ modelValue: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [boolean]; changed: [] }>();
</script>
