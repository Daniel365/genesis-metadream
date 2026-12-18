<template>
  <SideDrawer
    v-model="open"
    size="lg"
    storage-key="skill-manager"
    title="技能管理"
    description="启停、挂载与安装技能，所有修改保存后自动生效。"
  >
    <SkillManagerPanel embedded :focus-surface="focusSurface" />
  </SideDrawer>
</template>

<script setup lang="ts">
import type { SkillSurface } from '~/composables/useSkills';

const open = defineModel<boolean>({ required: true });
defineProps<{ focusSurface?: SkillSurface }>();
</script>
