<template>
  <Sheet v-model="open" title="技能管理" description="启停、挂载与安装技能，所有修改保存后自动生效。" wide>
    <SkillManagerPanel embedded :focus-surface="focusSurface" />
  </Sheet>
</template>

<script setup lang="ts">
import type { SkillSurface } from '~/composables/useSkills';

const open = defineModel<boolean>({ required: true });
defineProps<{ focusSurface?: SkillSurface }>();
</script>
