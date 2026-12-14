<template>
  <Teleport to="body">
    <div
      v-if="visible"
      class="voice-overlay pointer-events-none fixed inset-x-0 bottom-6 z-[9999] flex justify-center px-4"
      data-testid="voice-overlay"
      :data-phase="phase"
      role="status"
      aria-live="polite"
    >
      <div
        class="pointer-events-auto relative flex w-full max-w-md flex-col items-center gap-3 rounded-2xl border border-border bg-background/95 px-5 py-4 shadow-2xl backdrop-blur-xl"
        @pointerdown="onPointerDown"
        @pointerup="onPointerUp"
        @pointerleave="onPointerLeave"
      >
        <!-- 波纹 / 电平：抽象同心圆，不复用 Siri 视觉资产 -->
        <div class="relative grid h-16 w-16 place-items-center" aria-hidden="true">
          <span
            v-for="i in 3"
            :key="i"
            class="voice-wave absolute rounded-full border border-primary/50"
            :style="{ animationDelay: `${(i - 1) * 0.35}s` }"
          />
          <span class="relative z-10 grid h-9 w-9 place-items-center rounded-full bg-primary/12 text-primary">
            <Mic class="h-4 w-4" />
          </span>
        </div>

        <div class="min-h-[36px] w-full text-center">
          <template v-if="phase === 'listening' || phase === 'waking'">
            <p class="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{{ phase === 'waking' ? '准备中' : pushToTalk ? '按住中…松手发送' : '正在听' }}</p>
            <p class="mt-0.5 text-[13.5px] leading-snug text-foreground" data-testid="voice-interim">
              {{ interim || '说点什么…' }}
              <span v-if="interim" class="ml-0.5 inline-block animate-pulse text-primary">▍</span>
            </p>
          </template>
          <template v-else-if="phase === 'transcribing'">
            <p class="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">识别完成 · 请确认</p>
            <p class="mt-0.5 text-[13.5px] leading-snug text-foreground" data-testid="voice-final">{{ finalText || interim || '处理中…' }}</p>
            <p v-if="finalText && interim && finalText !== interim" class="mt-1 text-[11px] leading-snug text-muted-foreground" data-testid="voice-partial-hint">刚才听到：{{ interim }}</p>
          </template>
          <template v-else-if="phase === 'submitted' || phase === 'speaking'">
            <p class="text-[13.5px] leading-snug text-foreground">已发送给副驾</p>
          </template>
        </div>

        <div v-if="phase === 'listening' || phase === 'transcribing'" class="flex items-center gap-2">
          <button
            v-if="phase === 'transcribing'"
            type="button"
            class="voice-confirm rounded-lg bg-primary px-3.5 py-1.5 text-[12.5px] font-medium text-primary-foreground transition-opacity hover:opacity-90"
            data-testid="voice-confirm"
            @pointerdown.stop
            @mousedown.stop
            @click.stop="emit('confirm')"
          >确认发送</button>
          <button
            v-if="phase === 'listening'"
            type="button"
            class="voice-stop rounded-lg bg-primary px-3.5 py-1.5 text-[12.5px] font-medium text-primary-foreground transition-opacity hover:opacity-90"
            data-testid="voice-stop"
            @pointerdown.stop.prevent="emit('confirm')"
            @mousedown.stop.prevent="emit('confirm')"
            @click.stop.prevent
          >{{ pushToTalk ? '按住说话 · 松手发送' : '说完，发送' }}</button>
          <button
            v-if="phase === 'transcribing'"
            type="button"
            class="rounded-lg border border-border px-3 py-1.5 text-[12.5px] text-muted-foreground transition-colors hover:text-foreground"
            data-testid="voice-retry"
            @pointerdown.stop
            @mousedown.stop
            @click.stop="emit('retry')"
          >重说</button>
          <button
            type="button"
            class="voice-cancel rounded-lg border border-border px-3 py-1.5 text-[12.5px] text-muted-foreground transition-colors hover:text-foreground"
            data-testid="voice-cancel"
            @pointerdown.stop.prevent="emit('cancel')"
            @mousedown.stop.prevent="emit('cancel')"
            @click.stop.prevent
          >取消 <span class="ml-1 font-mono text-[10px] opacity-60">Esc / 拖出</span></button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { Mic } from 'lucide-vue-next';

defineProps<{
  visible: boolean;
  phase: string;
  interim: string;
  finalText: string;
  pushToTalk?: boolean;
}>();
const emit = defineEmits<{ confirm: []; retry: []; cancel: []; release: []; press: [] }>();

/** 按住说话：浮层内松手即发送；拖出浮层取消 */
const onPointerDown = () => emit('press');
const onPointerUp = () => emit('release');
const onPointerLeave = () => emit('cancel');
</script>

<style scoped>
.voice-wave {
  width: 44px;
  height: 44px;
  animation: voice-ripple 1.4s ease-out infinite;
}
.voice-wave:nth-child(2) { animation-delay: 0.35s; }
.voice-wave:nth-child(3) { animation-delay: 0.7s; }
@keyframes voice-ripple {
  0% { transform: scale(0.55); opacity: 0.75; }
  100% { transform: scale(1.45); opacity: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .voice-wave { animation-duration: 0.001s; }
}
</style>
