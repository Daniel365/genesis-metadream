<template>
  <section :class="cn('rounded-xl border border-border bg-card text-card-foreground', $attrs.class as string)">
    <div class="flex items-start gap-2 rounded-xl px-4 py-3 sm:px-5">
      <button
        type="button"
        class="flex min-w-0 flex-1 items-start justify-between gap-3 text-left"
        :aria-expanded="!collapsed"
        @click="collapsed = !collapsed"
      >
        <span class="grid min-w-0 gap-1">
          <span class="flex items-center gap-2">
            <span class="text-[15px] font-semibold leading-snug tracking-tight sm:text-[16px]">{{ title }}</span>
            <span v-if="badge" class="rounded-full bg-secondary px-2 py-0.5 font-mono text-[10.5px] text-muted-foreground">{{ badge }}</span>
          </span>
          <span v-if="description" class="text-[12.5px] leading-relaxed text-muted-foreground">{{ description }}</span>
          <slot name="meta" />
        </span>
        <ChevronDown
          class="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200"
          :class="collapsed ? '-rotate-90' : 'rotate-0'"
        />
      </button>
      <div v-if="$slots.actions" class="flex shrink-0 items-center gap-1.5" @click.stop>
        <slot name="actions" />
      </div>
    </div>

    <Transition
      enter-active-class="transition-all duration-200 overflow-hidden"
      enter-from-class="max-h-0 opacity-0"
      enter-to-class="max-h-[8000px] opacity-100"
      leave-active-class="transition-all duration-150 overflow-hidden"
      leave-from-class="max-h-[8000px] opacity-100"
      leave-to-class="max-h-0 opacity-0"
    >
      <div v-show="!collapsed" class="border-t border-border px-4 py-3.5 sm:px-5">
        <slot />
      </div>
    </Transition>
  </section>
</template>

<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next';
import { cn } from '~/lib/utils';

defineOptions({ inheritAttrs: false });
const props = withDefaults(
  defineProps<{ title: string; description?: string; badge?: string; defaultCollapsed?: boolean }>(),
  { defaultCollapsed: false },
);
const collapsed = ref(props.defaultCollapsed);
</script>
