<template>
  <!--
    @deprecated 旧名。全站请用 <SideDrawer>（components/ui/SideDrawer.vue）。
    这里只做转发，保证外部/第三方插件的旧写法还能跑：wide → size="md"。
  -->
  <SideDrawer
    :model-value="modelValue"
    :title="title"
    :description="description"
    :size="wide ? 'md' : 'sm'"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps ?? {}" />
    </template>
  </SideDrawer>
</template>

<script setup lang="ts">
const props = defineProps<{ modelValue: boolean; title?: string; description?: string; wide?: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [boolean] }>();
</script>
