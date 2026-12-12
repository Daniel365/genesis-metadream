<template>
  <div class="relative w-full">
    <select
      :value="modelValue"
      :class="
        cn(
          'h-9 w-full cursor-pointer appearance-none rounded-lg border border-input bg-background pl-3 pr-8 text-[13px] text-foreground transition-shadow focus:border-ring focus:outline-none focus:ring-[3px] focus:ring-ring/20 disabled:opacity-60',
          $attrs.class as string,
        )
      "
      v-bind="$attrs"
      @change="emit('update:modelValue', ($event.target as HTMLSelectElement).value)"
    >
      <slot />
    </select>
    <ChevronDown class="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
  </div>
</template>

<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next';
import { cn } from '~/lib/utils';
defineOptions({ inheritAttrs: false });
withDefaults(defineProps<{ modelValue?: string | number }>(), { modelValue: '' });
const emit = defineEmits<{ 'update:modelValue': [string] }>();
</script>
