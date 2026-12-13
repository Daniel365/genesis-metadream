<template>
  <div class="rounded-xl border border-amber-500/50 bg-popover p-3 shadow-lg" data-layer="L2-confirm" data-confirm role="alertdialog" aria-label="确认执行卡" aria-modal="false">
    <div class="flex items-start gap-2.5">
      <div class="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-500">
        <ShieldAlert class="h-3.5 w-3.5" aria-hidden="true" />
      </div>
      <div class="grid min-w-0 flex-1 gap-0.5">
        <strong class="text-[12.5px]">{{ confirm.title }}</strong>
        <span class="text-[11.5px] leading-relaxed text-muted-foreground">{{ confirm.detail }}</span>
      </div>
    </div>
    <div class="mt-2.5 flex justify-end gap-2">
      <button
        type="button"
        class="inline-flex h-7 items-center rounded-md border border-border bg-background px-2.5 text-[11.5px] transition-colors hover:bg-secondary"
        @click="emit('decide', false)"
      >取消</button>
      <button
        type="button"
        class="inline-flex h-7 items-center rounded-md bg-primary px-2.5 text-[11.5px] font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        @click="emit('decide', true)"
      >确认执行</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ShieldAlert } from 'lucide-vue-next';
import type { PendingConfirm } from '~/composables/useAgenticCopilot';

defineProps<{ confirm: PendingConfirm }>();
const emit = defineEmits<{ (e: 'decide', ok: boolean): void }>();
</script>
