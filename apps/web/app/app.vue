<template>
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
</template>

<script setup lang="ts">
const { init } = useTheme();
const palette = usePalette();
useHead({
  htmlAttrs: { lang: 'zh-CN' },
  bodyAttrs: { class: 'min-h-screen bg-background text-foreground antialiased' },
});

const workspace = useWorkspace();
watch(
  () => workspace.value?.theme,
  (t) => t && palette.apply(t),
);

onMounted(async () => {
  init();
  palette.init();
});
</script>
