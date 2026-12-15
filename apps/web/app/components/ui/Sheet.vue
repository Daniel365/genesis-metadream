<template>
  <Teleport to="body">
    <Transition enter-active-class="transition duration-150" enter-from-class="opacity-0" leave-active-class="transition duration-100" leave-to-class="opacity-0">
      <div v-if="modelValue" class="fixed inset-0 z-[120] bg-black/35" @click.self="close" />
    </Transition>
    <Transition
      enter-active-class="transition duration-200 ease-out"
      enter-from-class="translate-x-full"
      leave-active-class="transition duration-150 ease-in"
      leave-to-class="translate-x-full"
    >
      <aside
        v-if="modelValue"
        :class="cn('fixed inset-y-0 right-0 z-[121] flex w-full flex-col border-l border-border bg-popover text-popover-foreground shadow-2xl', widthClass)"
        role="dialog"
        aria-modal="true"
      >
        <header class="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
          <div class="grid gap-0.5">
            <h2 class="text-[14px] font-semibold leading-snug">{{ title }}</h2>
            <p v-if="description" class="text-[11.5px] leading-relaxed text-muted-foreground">{{ description }}</p>
          </div>
          <button type="button" class="rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground" aria-label="关闭" @click="close">
            <X class="h-4 w-4" />
          </button>
        </header>
        <div class="min-h-0 flex-1 overflow-y-auto px-4 py-3.5">
          <slot />
        </div>
        <footer v-if="$slots.footer" class="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
          <slot name="footer" />
        </footer>
      </aside>
    </Transition>
  </Teleport>
</template>

<script lang="ts">
// 真正的模块作用域（只初始化一次，所有 Sheet 实例共享）。
// 用「打开序号」而非挂载顺序决定层级：嵌套抽屉是后打开的，应在上层；
// 挂载顺序受组件树影响（子先于父 mounted），不能当作打开顺序。
interface SheetEntry {
  id: symbol;
  isOpen: () => boolean;
  close: () => void;
  openSeq: number;
}
const sheetStack: SheetEntry[] = [];
let sheetSeq = 0;
</script>

<script setup lang="ts">
import { X } from 'lucide-vue-next';
import { cn } from '~/lib/utils';

const props = defineProps<{ modelValue: boolean; title?: string; description?: string; wide?: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [boolean] }>();
const widthClass = computed(() => (props.wide ? 'sm:max-w-[560px]' : 'sm:max-w-[420px]'));

const close = () => emit('update:modelValue', false);

const entry: SheetEntry = { id: Symbol('sheet'), isOpen: () => props.modelValue, close, openSeq: -1 };

// 每次打开刷新序号，成为当前栈顶（关闭再打开也会重新置顶）。
watch(
  () => props.modelValue,
  (open) => {
    if (open) entry.openSeq = ++sheetSeq;
  },
  { immediate: true },
);

onMounted(() => {
  if (!sheetStack.includes(entry)) sheetStack.push(entry);
  window.addEventListener('keydown', onKey);
});
onBeforeUnmount(() => {
  const i = sheetStack.indexOf(entry);
  if (i >= 0) sheetStack.splice(i, 1);
  window.removeEventListener('keydown', onKey);
});

const onKey = (e: KeyboardEvent) => {
  if (e.key !== 'Escape' || !props.modelValue) return;
  // 栈顶 = 当前打开层中 openSeq 最大者；只有它响应，嵌套一次 Esc 只关最上层。
  let top: SheetEntry | undefined;
  for (const item of sheetStack) {
    if (item.isOpen() && (!top || item.openSeq > top.openSeq)) top = item;
  }
  if (top?.id === entry.id) close();
};
</script>
