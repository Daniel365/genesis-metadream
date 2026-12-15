<template>
  <div :class="cn('flex flex-wrap gap-1.5', $attrs.class as string)" role="group" :aria-label="ariaLabel">
    <button
      v-for="o in options"
      :key="o.key"
      type="button"
      :aria-pressed="isActive(o.key)"
      :title="o.hint || undefined"
      :class="
        cn(
          'rounded-full border px-3 py-1 text-[12.5px] transition-colors',
          isActive(o.key)
            ? 'border-accent bg-selected font-semibold text-accent'
            : 'border-border text-muted hover:text-ink',
          o.disabled ? 'cursor-not-allowed opacity-50' : '',
        )
      "
      :disabled="o.disabled"
      @click="pick(o.key)"
    >
      {{ o.label }}
    </button>
    <span v-if="!options.length && emptyText" class="text-[12px] text-muted">{{ emptyText }}</span>
  </div>
</template>

<script setup lang="ts">
/**
 * 胶囊单选 / 多选。
 * 全站原先有 4 处手写同构胶囊（成稿「想怎么改」、复盘账号、成稿篇幅、技能筛选），
 * 样式都是 `rounded-full border px-3 py-1 text-[12.5px]` + `border-accent bg-selected font-semibold text-accent`，
 * 统一到这里，避免改一处漏三处。
 *
 * - 单选：modelValue 是 string，点击直接替换
 * - 多选：multiple + modelValue 是 string[]，点击切换该项
 * - 单选再点一次不会清空（胶囊语义是「必须选一个」），需要可清空时用 multiple
 */
import { cn } from '~/lib/utils';

defineOptions({ inheritAttrs: false });

export interface ChipOption {
  key: string;
  label: string;
  /** 悬停提示，例如技能描述 */
  hint?: string;
  disabled?: boolean;
}

const props = withDefaults(
  defineProps<{
    modelValue: string | string[];
    options: ChipOption[];
    multiple?: boolean;
    ariaLabel?: string;
    emptyText?: string;
  }>(),
  { multiple: false, ariaLabel: '', emptyText: '' },
);

const emit = defineEmits<{ 'update:modelValue': [string | string[]] }>();

const selected = computed<string[]>(() =>
  Array.isArray(props.modelValue) ? props.modelValue : props.modelValue ? [props.modelValue] : [],
);

const isActive = (key: string) => selected.value.includes(key);

const pick = (key: string) => {
  if (props.multiple) {
    const next = isActive(key) ? selected.value.filter((k) => k !== key) : [...selected.value, key];
    emit('update:modelValue', next);
    return;
  }
  if (props.modelValue === key) return;
  emit('update:modelValue', key);
};
</script>
