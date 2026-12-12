import type { RouterOptions } from 'vue-router';
import { createWebHistory } from 'vue-router';

export default {
  history: (base: string) => createWebHistory(base),
  scrollBehavior: () => ({ top: 0 }),
} as unknown as RouterOptions;
