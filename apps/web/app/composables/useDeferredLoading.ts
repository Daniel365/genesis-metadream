/**
 * 延迟显示 loading：只有加载超过 delay 毫秒才亮骨架，快速返回直接出内容，避免闪屏。
 * 传入的 source 通常是某个 loading ref；返回只读的 shown ref 供模板判断。
 */
export function useDeferredLoading(source: Ref<boolean>, delay = 180) {
  const shown = ref(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  watch(
    source,
    (v) => {
      clearTimeout(timer);
      if (v) timer = setTimeout(() => (shown.value = true), delay);
      else shown.value = false;
    },
    { immediate: true },
  );

  onScopeDispose(() => clearTimeout(timer));

  return readonly(shown);
}
