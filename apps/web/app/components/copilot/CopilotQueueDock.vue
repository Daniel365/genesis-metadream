<template>
  <!-- 0 条不渲染（文档 §5.4 / DSH QueueDock.tsx:136） -->
  <div v-if="items.length" class="grid gap-1">
    <!-- ≥2 条显示可折叠 header；1 条直接展开（QueueDock.tsx:140/181） -->
    <button
      v-if="items.length > 1"
      type="button"
      class="flex items-center gap-1.5 self-start rounded-md px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground transition-colors hover:text-foreground"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    >
      <ChevronDown class="h-3 w-3 transition-transform" :class="expanded ? '' : '-rotate-90'" aria-hidden="true" />
      {{ items.length }} 条排队消息
    </button>

    <ul v-show="expanded || items.length === 1" class="grid gap-1" aria-label="排队中的消息">
      <li
        v-for="item in items"
        :key="item.id"
        class="group flex items-center gap-2 rounded-lg border border-border bg-secondary/25 px-2 py-1.5"
        :data-status="item.status"
      >
        <Clock class="h-3 w-3 shrink-0 text-muted-foreground/70" aria-hidden="true" />

        <!-- 发送中：整条不可编辑/删除（文档 §6 第 3 条） -->
        <template v-if="item.status === 'sending'">
          <span class="min-w-0 flex-1 truncate text-[12px] text-muted-foreground line-through" :title="item.text">{{ item.text }}</span>
          <span class="shrink-0 font-mono text-[10px] text-primary">发送中…</span>
        </template>

        <!-- 编辑态：行内 textarea -->
        <template v-else-if="editingId === item.id">
          <textarea
            :ref="(el) => setEditRef(item.id, el as HTMLTextAreaElement | null)"
            v-model="editText"
            rows="1"
            class="min-w-0 flex-1 resize-none bg-transparent text-[12px] leading-relaxed outline-none"
            @keydown="onEditKeydown($event, item.id)"
            @blur="commitEdit(item.id)"
          />
        </template>
        <template v-else>
          <span class="min-w-0 flex-1 truncate text-[12px] text-foreground/85" :title="item.text">{{ item.text }}</span>
          <span v-if="item.steer" class="shrink-0 rounded border border-primary/40 px-1 py-px font-mono text-[9px] uppercase tracking-wide text-primary">插队</span>
          <div class="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            <button
              type="button"
              class="grid h-5 w-5 place-items-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground"
              aria-label="编辑这条排队消息"
              @click="startEdit(item.id, item.text)"
            >
              <Pencil class="h-3 w-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="grid h-5 w-5 place-items-center rounded text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              aria-label="取消这条排队消息"
              @click="emit('remove', item.id)"
            >
              <X class="h-3 w-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="grid h-5 w-5 place-items-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-40"
              aria-label="立刻遣送这条排队消息"
              :disabled="busy"
              @click="emit('sendNow', item.id)"
            >
              <Play class="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        </template>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { ChevronDown, Clock, Pencil, Play, X } from 'lucide-vue-next';
import type { QueuedTurn } from '~/composables/useAgenticCopilot';

const props = withDefaults(defineProps<{
  items: QueuedTurn[];
  busy?: boolean;
}>(), { busy: false });

const emit = defineEmits<{
  (e: 'remove', id: string): void;
  (e: 'edit', id: string, text: string): void;
  (e: 'sendNow', id: string): void;
}>();

const expanded = ref(false);
const editingId = ref('');
const editText = ref('');
const editRefs = new Map<string, HTMLTextAreaElement>();

function setEditRef(id: string, el: HTMLTextAreaElement | null) {
  if (el) editRefs.set(id, el);
  else editRefs.delete(id);
}

async function startEdit(id: string, text: string) {
  editingId.value = id;
  editText.value = text;
  await nextTick();
  const el = editRefs.get(id);
  el?.focus();
  el?.setSelectionRange(el.value.length, el.value.length);
}

function commitEdit(id: string) {
  if (editingId.value !== id) return;
  const text = editText.value.trim();
  if (text) emit('edit', id, text);
  editingId.value = '';
}

function onEditKeydown(e: KeyboardEvent, id: string) {
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    editingId.value = '';
    return;
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    e.stopPropagation();
    commitEdit(id);
  }
}

// 队列归零时自动折叠回初始态（QueueDock.tsx:123 行为）
watch(() => props.items.length, (n) => { if (n === 0) { expanded.value = false; editingId.value = ''; } });
watch(() => props.items.length, (n) => { if (n === 1) expanded.value = true; }, { immediate: true });
</script>
