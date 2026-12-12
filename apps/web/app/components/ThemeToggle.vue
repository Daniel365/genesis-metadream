<template>
  <div :class="cn('flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5', $attrs.class as string)" role="group" aria-label="外观">
    <button
      v-for="o in options"
      :key="o.key"
      type="button"
      :aria-pressed="mode === o.key"
      :title="o.label"
      :class="
        cn(
          'grid place-items-center rounded-md transition-colors',
          compact ? 'h-7 w-7' : 'h-7 w-[26px]',
          mode === o.key ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground',
        )
      "
      @click="setMode(o.key)"
    >
      <component :is="o.icon" class="h-3.5 w-3.5" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { Monitor, Moon, Sun } from 'lucide-vue-next';
import { cn } from '~/lib/utils';

withDefaults(defineProps<{ compact?: boolean }>(), { compact: false });
defineOptions({ inheritAttrs: false });

const { mode, setMode } = useTheme();
const options = [
  { key: 'light' as const, label: '浅色', icon: Sun },
  { key: 'dark' as const, label: '深色', icon: Moon },
  { key: 'system' as const, label: '跟随系统', icon: Monitor },
];
</script>
