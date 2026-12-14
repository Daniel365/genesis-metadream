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

<script setup lang="ts">
import { X } from 'lucide-vue-next';
import { cn } from '~/lib/utils';

const props = defineProps<{ modelValue: boolean; title?: string; description?: string; wide?: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [boolean] }>();
const widthClass = computed(() => (props.wide ? 'sm:max-w-[560px]' : 'sm:max-w-[420px]'));

const close = () => emit('update:modelValue', false);

const onKey = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && props.modelValue) close();
};
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>
