<template>
  <article :class="cn('group relative grid gap-2 overflow-hidden rounded-[12px] border border-border bg-paper text-left transition-colors hover:border-ring/60', className)">
    <button
      type="button"
      :class="cn('relative block w-full overflow-hidden bg-selected text-left', ratioClass)"
      :aria-label="`预览 ${title || '视频'}`"
      @click="onCoverClick"
    >
      <img
        v-if="cover && !imageFailed"
        :src="cover"
        :alt="title"
        class="absolute inset-0 h-full w-full object-cover"
        loading="lazy"
        referrerpolicy="no-referrer"
        @error="imageFailed = true"
      />
      <div v-else class="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-selected via-secondary to-accent/10 text-muted-foreground/50">
        <Play class="h-7 w-7" />
      </div>
      <div v-if="$slots.badge || badge" class="absolute left-2 top-2 flex max-w-[80%] flex-wrap gap-1">
        <slot name="badge">
          <span class="rounded-md bg-black/55 px-1.5 py-0.5 text-[10.5px] font-medium text-white backdrop-blur-sm">{{ badge }}</span>
        </slot>
      </div>
      <div v-if="$slots.overlay" class="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-black/60 to-transparent p-2 pt-6 text-white">
        <slot name="overlay" />
      </div>
      <div class="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        <span class="flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm"><Play class="ml-0.5 h-5 w-5 fill-current" /></span>
      </div>
    </button>
    <div v-if="$slots.default || $slots.meta || $slots.actions || title || meta" class="grid gap-1.5 px-3.5 pb-3.5">
      <slot>
        <h3 v-if="title" class="line-clamp-2 text-[13px] font-semibold leading-snug">{{ title }}</h3>
      </slot>
      <div v-if="$slots.meta || meta" class="text-[11px] text-muted">
        <slot name="meta">{{ meta }}</slot>
      </div>
      <div v-if="$slots.actions" class="mt-auto flex flex-wrap gap-1.5 pt-1">
        <slot name="actions" />
      </div>
    </div>
    <div v-if="loading" aria-hidden="true" class="absolute inset-0 z-10 grid grid-rows-[1fr_auto] gap-2 bg-paper">
      <Skeleton class="h-full w-full rounded-none" />
      <div class="grid gap-1.5 px-3.5 pb-3.5"><Skeleton variant="text" class="w-full" /><Skeleton variant="text" class="w-2/3" /></div>
    </div>
  </article>
</template>

<script setup lang="ts">
import { Play } from 'lucide-vue-next';
import { cn } from '~/lib/utils';

const props = withDefaults(
  defineProps<{
    cover?: string;
    title?: string;
    ratio?: '9:16' | '4:5' | '16:9';
    badge?: string;
    meta?: string;
    loading?: boolean;
    className?: string;
  }>(),
  { ratio: '9:16' },
);

const emit = defineEmits<{ open: [] }>();
const imageFailed = ref(false);
watch(() => props.cover, () => { imageFailed.value = false; });
const ratioClass = computed(() => ({ '9:16': 'aspect-[9/16]', '4:5': 'aspect-[4/5]', '16:9': 'aspect-video' })[props.ratio]);
const onCoverClick = () => emit('open');
</script>
