<template>
  <span
    :class="
      cn(
        'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] leading-tight',
        scopeClass,
      )
    "
    :title="tooltip"
  >
    <component :is="icon" class="h-3 w-3" />
    <slot>{{ label }}</slot>
  </span>
</template>

<script setup lang="ts">
import { Building2, UserRound, Globe2 } from 'lucide-vue-next';
import { cn } from '~/lib/utils';

/**
 * 配置作用域徽标：明确告诉用户「这条配置属于谁」。
 * - workspace：只影响当前工作台（默认，绝大多数规则）
 * - account：账号级，所有工作台共享（余额、会员、身份）
 * - inherited：继承自全局默认，本工作台未覆盖
 */
const props = withDefaults(defineProps<{
  scope?: 'workspace' | 'account' | 'inherited';
  label?: string;
}>(), { scope: 'workspace' });

const workspace = useWorkspace();
const defaults = {
  workspace: { icon: Building2, label: '本工作台', cls: 'border-primary/25 bg-primary/8 text-primary', tip: () => `仅影响「${workspace.value?.name ?? '当前工作台'}」，其他工作台不受影响` },
  account: { icon: UserRound, label: '账号级', cls: 'border-amber-500/25 bg-amber-500/8 text-amber-700 dark:text-amber-400', tip: () => '账号级配置，所有工作台共享' },
  inherited: { icon: Globe2, label: '继承默认', cls: 'border-border bg-secondary/60 text-muted-foreground', tip: () => '沿用全局默认，未在本工作台单独设置' },
};
const cfg = computed(() => defaults[props.scope]);
const icon = computed(() => cfg.value.icon);
const label = computed(() => props.label ?? cfg.value.label);
const scopeClass = computed(() => cfg.value.cls);
const tooltip = computed(() => cfg.value.tip());
</script>
