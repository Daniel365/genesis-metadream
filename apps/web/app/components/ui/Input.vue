<template>
  <div class="relative">
    <input
      ref="el"
      :value="modelValue"
      :class="
        cn(
          'w-full rounded-lg border border-input bg-background px-3 text-[13px] text-foreground transition-shadow placeholder:text-muted-foreground/80 focus:border-ring focus:outline-none focus:ring-[3px] focus:ring-ring/20 disabled:opacity-60 read-only:bg-secondary/60',
          sizeClass,
          ($attrs.class as string) ?? '',
          smart && 'pr-9',
        )
      "
      v-bind="inputAttrs"
      @input="onInput"
    />
    <InputActions
      v-if="smart && effectiveTargetId"
      :target-id="effectiveTargetId"
      :supports-ai="supportsAi"
      :ai-mode="aiMode"
      :field-hint="fieldHint"
      position="input"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, useAttrs, useId, useTemplateRef, watch } from 'vue';
import { cn } from '~/lib/utils';
import { registerSmartInput } from '~/composables/useSmartInputTargets';
import type { PolishMode } from '~/composables/useSmartInputTargets';
import InputActions from './InputActions.vue';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    modelValue?: string | number;
    size?: 'sm' | 'md' | 'lg';
    smart?: boolean;
    targetId?: string;
    supportsAi?: boolean;
    aiMode?: PolishMode;
    fieldHint?: string;
  }>(),
  { modelValue: '', size: 'md', smart: false, supportsAi: true, aiMode: 'polish' },
);
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const attrs = useAttrs();
const el = useTemplateRef<HTMLInputElement>('el');
const autoId = useId();
const effectiveTargetId = computed(() => props.targetId || `smart-input-${autoId}`);
const sizeClass = computed(() => ({ sm: 'h-8', md: 'h-9', lg: 'h-10' })[props.size] ?? 'h-9');
const inputAttrs = computed(() => {
  const { class: _class, ...rest } = attrs;
  return rest;
});

function onInput(ev: Event) {
  emit('update:modelValue', (ev.target as HTMLInputElement).value);
}

let unregister: (() => void) | null = null;
function doRegister() {
  if (!props.smart || !el.value) return;
  unregister?.();
  const input = el.value;
  unregister = registerSmartInput({
    id: effectiveTargetId.value,
    el: input,
    getValue: () => input.value,
    insert: (text, mode = 'at-cursor') => {
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? start;
      let from = start;
      let to = end;
      let insertText = text;
      if (mode === 'replace' || mode === 'replace-selection') { from = 0; to = input.value.length; }
      if (mode === 'append') { from = input.value.length; to = input.value.length; insertText = (input.value ? ' ' : '') + text; }
      if (mode === 'at-cursor' && start === end && start > 0 && !/\s$/.test(input.value.slice(0, start)) && !/^\s/.test(text)) insertText = ' ' + text;
      input.setRangeText(insertText, from, to, 'end');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    },
    supportsAi: props.supportsAi,
    aiMode: props.aiMode,
    fieldHint: props.fieldHint,
  });
}
onMounted(doRegister);
watch(() => [props.smart, effectiveTargetId.value], () => {
  if (!props.smart) { unregister?.(); unregister = null; }
  else doRegister();
});
onBeforeUnmount(() => { unregister?.(); unregister = null; });

// 让模板 ref 能直接聚焦内部原生 input（命令面板等需要程序化 focus 的场景）
defineExpose({ focus: () => el.value?.focus() });
</script>
