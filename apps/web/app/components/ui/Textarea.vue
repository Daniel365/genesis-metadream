<template>
  <textarea
    :value="modelValue"
    :class="
      cn(
        'w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-[13px] leading-6 text-foreground transition-shadow placeholder:text-muted-foreground/80 focus:border-ring focus:outline-none focus:ring-[3px] focus:ring-ring/20',
        $attrs.class as string,
      )
    "
    v-bind="$attrs"
    @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
  />
</template>

<script setup lang="ts">
import { cn } from '~/lib/utils';
defineOptions({ inheritAttrs: false });
withDefaults(defineProps<{ modelValue?: string }>(), { modelValue: '' });
const emit = defineEmits<{ 'update:modelValue': [string] }>();
</script>
