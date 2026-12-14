<template>
  <span
    class="inline-flex items-center gap-0.5"
    :class="position === 'textarea' ? 'absolute bottom-1.5 right-1.5' : 'absolute right-1 top-1/2 -translate-y-1/2'"
    @pointerdown.stop
  >
    <!-- 语音输入：点击开始 / 再点结束，回填到本输入框，绝不自动发送 -->
    <button
      type="button"
      class="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted transition-colors hover:bg-selected hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      :class="recordingHere ? 'bg-selected text-accent' : ''"
      :aria-label="recordingHere ? '停止语音输入' : '语音输入'"
      :title="recordingHere ? '停止语音输入' : '语音输入：点一下开始，再点一下结束；文字回填到输入框'"
      :aria-pressed="recordingHere"
      @click.stop="onVoice"
    >
      <Loader2 v-if="recordingHere" class="h-3.5 w-3.5 animate-spin" />
      <Mic v-else class="h-3.5 w-3.5" />
    </button>

    <!-- AI 文案优化：有选区优化选区，无选区优化全文；可撤销 -->
    <button
      v-if="supportsAi"
      type="button"
      class="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted transition-colors hover:bg-selected hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50"
      :aria-label="`AI 优化文案${busy ? '，处理中' : ''}`"
      :title="`AI 优化文案${busy ? '（处理中）' : ''}`"
      :aria-busy="busy"
      :disabled="busy"
      @click.stop="onPolish"
    >
      <Loader2 v-if="busy" class="h-3.5 w-3.5 animate-spin" />
      <Sparkles v-else class="h-3.5 w-3.5" />
    </button>

    <span v-if="recordingHere" class="sr-only" role="status" aria-live="polite">正在语音输入，再点一下麦克风结束</span>
  </span>

  <!-- 优化完成后的撤销条：浮在工具条下方 -->
  <span
    v-if="undoAvailable && supportsAi"
    class="absolute z-20 flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] shadow-sm"
    :class="position === 'textarea' ? 'bottom-9 right-1.5' : 'right-1 top-9'"
    role="status"
  >
    <span>{{ undoNote }}</span>
    <button type="button" class="inline-flex items-center gap-0.5 font-semibold text-accent hover:underline" @click.stop="onUndo">
      <Undo2 class="h-3 w-3" />撤销
    </button>
  </span>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { Loader2, Mic, Sparkles, Undo2 } from 'lucide-vue-next';
import { useVoiceAssistant } from '~/composables/useVoiceAssistant';
import { getActiveSmartInputId, getSmartInput, setActiveSmartInput } from '~/composables/useSmartInputTargets';
import type { PolishMode } from '~/composables/useSmartInputTargets';
import { notify, useWorkspace } from '~/composables/useSession';

const props = withDefaults(
  defineProps<{
    targetId: string;
    supportsAi?: boolean;
    aiMode?: PolishMode;
    fieldHint?: string;
    position?: 'input' | 'textarea';
  }>(),
  { supportsAi: true, aiMode: 'polish', position: 'input' },
);

const voice = useVoiceAssistant();
const busy = ref(false);
const undoAvailable = ref(false);
const undoNote = ref('已优化文案');
let undoStack: Array<{ value: string; start: number; end: number }> = [];
let undoTimer: ReturnType<typeof setTimeout> | null = null;

const recordingHere = computed(() => voice.isActive.value && getActiveSmartInputId() === props.targetId);

function focusTarget(): HTMLElement | null {
  const t = getSmartInput(props.targetId);
  if (!t) return null;
  setActiveSmartInput(props.targetId);
  const el = t.el;
  if (el instanceof HTMLElement) {
    try { el.focus({ preventScroll: true }); } catch { el.focus(); }
  }
  return el;
}

async function onVoice() {
  focusTarget();
  await voice.toggle('button');
}

function getEl(): HTMLInputElement | HTMLTextAreaElement | null {
  const t = getSmartInput(props.targetId);
  if (!t) return null;
  const el = t.el as HTMLInputElement | HTMLTextAreaElement;
  if (!el || !('value' in el)) return null;
  return el;
}

async function onPolish() {
  const el = getEl();
  const target = getSmartInput(props.targetId);
  if (!el || !target) return;
  const hasSel = typeof el.selectionStart === 'number' && el.selectionStart !== el.selectionEnd;
  const start = hasSel ? el.selectionStart! : 0;
  const end = hasSel ? el.selectionEnd! : el.value.length;
  const original = el.value.slice(start, end);
  if (!original.trim()) { notify('请先输入内容或选中要优化的文字'); return; }

  busy.value = true;
  undoAvailable.value = false;
  try {
    const config = useRuntimeConfig();
    const res = await fetch(`${config.public.apiBase}/copilot/polish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        text: original,
        mode: props.aiMode,
        fieldHint: props.fieldHint,
        workspace_id: useWorkspace()?.value?.id ?? '',
      }),
    }).then(async (r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<{ text: string; source: string; mode: string }>;
    });
    const out = String(res?.text ?? '').trim();
    if (out && out !== original) {
      undoStack.push({ value: el.value, start, end });
      if (undoStack.length > 10) undoStack.shift();
      el.focus({ preventScroll: true });
      el.setSelectionRange(start, end);
      el.setRangeText(out, start, end, 'end');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      undoNote.value = res?.source === 'fallback' ? '已做基础清理' : '已优化文案';
      undoAvailable.value = true;
      if (undoTimer) clearTimeout(undoTimer);
      undoTimer = setTimeout(() => { undoAvailable.value = false; }, 4000);
    } else {
      notify('文案无需优化或 AI 暂不可用');
    }
  } catch {
    notify('AI 优化失败，原文已保留');
  } finally {
    busy.value = false;
  }
}

function onUndo() {
  const el = getEl();
  const snap = undoStack.pop();
  if (!el || !snap) { undoAvailable.value = false; return; }
  el.value = snap.value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  requestAnimationFrame(() => {
    el.focus({ preventScroll: true });
    el.setSelectionRange(snap.start, snap.end);
  });
  undoAvailable.value = false;
}

onBeforeUnmount(() => { if (undoTimer) clearTimeout(undoTimer); });
</script>
