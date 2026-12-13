<template>
  <div
    class="copilot-message-actions pointer-events-auto flex shrink-0 items-center gap-0.5 rounded-lg border border-border bg-popover/95 p-0.5 shadow-sm backdrop-blur"
    :data-message-id="messageId"
    data-message-actions
    role="toolbar"
    aria-label="消息操作"
    @click.stop
    @mousedown.stop
  >
    <button
      type="button"
      class="grid h-6 w-6 place-items-center rounded text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
      :aria-label="`复制${labelSuffix}`"
      title="复制"
      @click.stop="emit('copy')"
    >
      <Copy class="h-3.5 w-3.5" aria-hidden="true" />
    </button>
    <button
      v-if="showEdit"
      type="button"
      class="grid h-6 w-6 place-items-center rounded text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
      :aria-label="`编辑${labelSuffix}`"
      title="编辑"
      @click.stop="emit('edit')"
    >
      <Pencil class="h-3.5 w-3.5" aria-hidden="true" />
    </button>
    <button
      type="button"
      class="grid h-6 w-6 place-items-center rounded text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
      :aria-label="`重新发送${labelSuffix}`"
      title="重新发送"
      @click.stop="emit('resend')"
    >
      <Send class="h-3.5 w-3.5" aria-hidden="true" />
    </button>
    <button
      v-if="showRegenerate"
      type="button"
      class="grid h-6 w-6 place-items-center rounded text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
      :aria-label="`重新生成${labelSuffix}`"
      title="重新生成"
      @click.stop="emit('regenerate')"
    >
      <RefreshCw class="h-3.5 w-3.5" aria-hidden="true" />
    </button>
    <button
      type="button"
      class="grid h-6 w-6 shrink-0 place-items-center rounded text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
      aria-label="删除消息"
      title="删除"
      @click.stop="emit('delete')"
    >
      <Trash2 class="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { Copy, Pencil, RefreshCw, Send, Trash2 } from 'lucide-vue-next';

const props = withDefaults(defineProps<{
  messageId: string;
  variant?: 'user' | 'assistant';
  showRegenerate?: boolean;
  labelSuffix?: string;
}>(), { variant: 'user', showRegenerate: false, labelSuffix: '' });

const emit = defineEmits<{
  (e: 'copy'): void;
  (e: 'delete'): void;
  (e: 'edit'): void;
  (e: 'resend'): void;
  (e: 'regenerate'): void;
}>();

const showEdit = computed(() => props.variant === 'user');
</script>
