<template>
  <input
    :value="modelValue"
    :class="
      cn(
        'w-full rounded-lg border border-input bg-background px-3 text-[13px] text-foreground transition-shadow placeholder:text-muted-foreground/80 focus:border-ring focus:outline-none focus:ring-[3px] focus:ring-ring/20 disabled:opacity-60 read-only:bg-secondary/60',
        sizeClass,
        $attrs.class as string,
      )
    "
    v-bind="$attrs"
    @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
  />
</template>

<script setup lang="ts">
import { cn } from '~/lib/utils';

const props = withDefaults(defineProps<{ modelValue?: string | number; size?: 'sm' | 'md' | 'lg' }>(), { modelValue: '', size: 'md' });
const emit = defineEmits<{ 'update:modelValue': [string] }>();
defineOptions({ inheritAttrs: false });

const sizeClass = computed(() => ({ sm: 'h-8', md: 'h-9', lg: 'h-10' })[props.size]);
</script>
