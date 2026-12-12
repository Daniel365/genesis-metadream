<template>
  <section :class="cn('rounded-xl border border-border bg-card text-card-foreground', padded && 'p-4 sm:p-5', $attrs.class as string)">
    <header v-if="title || $slots.header" class="mb-3.5 flex flex-wrap items-start justify-between gap-3">
      <div class="grid min-w-0 gap-1">
        <slot name="header" />
        <h2 v-if="title" class="text-[15px] font-semibold leading-snug tracking-tight sm:text-[16px]">{{ title }}</h2>
        <p v-if="description" class="text-[12.5px] leading-relaxed text-muted-foreground">{{ description }}</p>
      </div>
      <div v-if="$slots.actions" class="flex flex-wrap items-center gap-1.5"><slot name="actions" /></div>
    </header>
    <slot />
    <footer v-if="$slots.footer" class="mt-3.5 border-t border-border pt-3.5"><slot name="footer" /></footer>
  </section>
</template>

<script setup lang="ts">
import { cn } from '~/lib/utils';
defineOptions({ inheritAttrs: false });
withDefaults(defineProps<{ title?: string; description?: string; padded?: boolean }>(), { padded: true });
</script>
