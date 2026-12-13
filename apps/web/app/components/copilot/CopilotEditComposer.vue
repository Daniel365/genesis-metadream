<template>
  <div class="w-full rounded-xl border border-primary/40 bg-background/80 p-1.5 shadow-sm" :data-edit-composer="messageId">
    <textarea
      ref="inputRef"
      v-model="draft"
      class="block min-h-[44px] w-full resize-y rounded-lg border border-border bg-background px-2.5 py-1.5 text-[13px] leading-relaxed text-foreground outline-none focus:border-primary"
      :aria-label="`编辑消息内容`"
      :placeholder="placeholder"
      @keydown.enter.exact.prevent="commit"
      @keydown.esc.stop.prevent="cancel"
    />
    <div class="mt-1 flex items-center justify-end gap-1.5">
      <button
        type="button"
        class="rounded-md px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        aria-label="取消编辑"
        @click="cancel"
      >取消</button>
      <button
        type="button"
        class="rounded-md bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40"
        aria-label="编辑并重新发送"
        :disabled="!draft.trim()"
        @click="commit"
      >发送</button>
    </div>
  </div>
</template>

<script setup lang="ts">
const props = withDefaults(defineProps<{
  messageId: string;
  initialText?: string;
  placeholder?: string;
}>(), { initialText: '', placeholder: '编辑消息后回车发送…' });

const emit = defineEmits<{
  (e: 'commit', text: string): void;
  (e: 'cancel'): void;
}>();

const draft = ref(props.initialText);
const inputRef = ref<HTMLTextAreaElement | null>(null);

onMounted(() => {
  nextTick(() => {
    inputRef.value?.focus();
    inputRef.value?.setSelectionRange(draft.value.length, draft.value.length);
  });
});

function commit() {
  const text = draft.value.trim();
  if (text) emit('commit', text);
}
function cancel() { emit('cancel'); }
</script>
