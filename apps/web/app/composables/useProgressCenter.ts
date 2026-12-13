/**
 * 进度中心的全局打开入口。
 *
 * 现状：`components/ProgressCenter.vue` 只在 AppTopbar 内自持 `open` 状态，
 * 仅 `defineExpose({ refresh })`，没有受控 props / emit，且本轮改造不允许修改它。
 * 因此这里用两种手段做到「别处也能把进度中心打开」：
 *   1. `requestOpenProgressCenter()` —— 写入共享 state，并把 pending 信号发出去，
 *      供将来 ProgressCenter 改为受控时直接消费（不破坏现有实现）。
 *   2. `openProgressCenter()` —— 找到顶栏那颗「任务进度中心」按钮并触发 click，
 *      视觉上等价于用户自己点开；找不到按钮时退化为跳转 `/tasks`。
 */
export const PROGRESS_CENTER_OPEN_EVENT = 'metadream:progress-center-open';

export const useProgressCenter = () => {
  const pending = useState<boolean>('progress-center-pending-open', () => false);

  const requestOpenProgressCenter = () => {
    pending.value = true;
    if (import.meta.client) {
      window.dispatchEvent(new CustomEvent(PROGRESS_CENTER_OPEN_EVENT));
    }
  };

  const openProgressCenter = () => {
    requestOpenProgressCenter();
    if (!import.meta.client) return;
    const trigger = document.querySelector<HTMLButtonElement>('button[aria-label="任务进度中心"]');
    if (trigger) {
      trigger.click();
      return;
    }
    // 顶栏尚未挂载（例如窄屏把进度收进菜单）时，退化为任务页
    void navigateTo('/tasks');
  };

  return { pending, requestOpenProgressCenter, openProgressCenter };
};
