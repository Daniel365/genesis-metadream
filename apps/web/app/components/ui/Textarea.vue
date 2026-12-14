<template>
  <div class="relative">
    <textarea
      ref="el"
      :value="modelValue"
      :class="
        cn(
          'w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-[13px] leading-6 text-foreground transition-shadow placeholder:text-muted-foreground/80 focus:border-ring focus:outline-none focus:ring-[3px] focus:ring-ring/20',
          ($attrs.class as string) ?? '',
          smart && 'pb-8',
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
      position="textarea"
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
    modelValue?: string;
    smart?: boolean;
    targetId?: string;
    supportsAi?: boolean;
    aiMode?: PolishMode;
    fieldHint?: string;
  }>(),
  { modelValue: '', smart: false, supportsAi: true, aiMode: 'polish' },
);
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const attrs = useAttrs();
const el = useTemplateRef<HTMLTextAreaElement>('el');
const autoId = useId();
const effectiveTargetId = computed(() => props.targetId || `smart-textarea-${autoId}`);
const inputAttrs = computed(() => {
  const { class: _class, ...rest } = attrs;
  return rest;
});

function onInput(ev: Event) {
  emit('update:modelValue', (ev.target as HTMLTextAreaElement).value);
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
      if (mode === 'append') { from = input.value.length; to = input.value.length; insertText = (input.value ? '\n' : '') + text; }
      if (mode === 'at-cursor' && start === end && start > 0 && !/[\s\n]$/.test(input.value.slice(0, start)) && !/^[\s\n]/.test(text)) insertText = ' ' + text;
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
</script>
