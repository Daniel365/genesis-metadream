import type { Ref } from 'vue';

/**
 * 判断一个吸顶元素是否还停在视野里。
 *
 * 用法：给吸顶元素本身绑定 `sentinelRef`，它会挂一个 observer。
 * 吸顶元素滚出视口时 `stuck` 变 true —— 这正是「筛选栏看不到了」的时刻，
 * 调用方据此把筛选控件挪到左侧栏，用户在任何滚动位置都摸得到筛选。
 *
 * 用 IntersectionObserver 而不是 scroll 事件：滚动回调在长列表上会掉帧，
 * observer 只在元素进出视口时触发一次。
 */
export function useStickySentinel() {
  const sentinelRef = ref<HTMLElement | null>(null);
  /** true = 吸顶元素已滚出视野，主区看不到筛选控件 */
  const stuck = ref(false);

  let observer: IntersectionObserver | null = null;

  const observe = (el: HTMLElement | null) => {
    sentinelRef.value = el;
    observer?.disconnect();
    if (!el || typeof IntersectionObserver === 'undefined') {
      stuck.value = false;
      return;
    }
    observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) stuck.value = !entry.isIntersecting;
      },
      // 视口顶部内缩 1px：元素刚贴顶时仍算可见，避免临界抖动
      { rootMargin: '-1px 0px 0px 0px', threshold: 0 },
    );
    observer.observe(el);
  };

  onMounted(() => observe(sentinelRef.value));
  onBeforeUnmount(() => {
    observer?.disconnect();
    observer = null;
  });

  return { sentinelRef: sentinelRef as Ref<HTMLElement | null>, stuck, observe };
}
