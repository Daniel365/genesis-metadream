/**
 * 命令面板接入提示插件（client-only）。
 *
 * Nuxt 插件在 app 创建前运行，拿不到可挂载的布局组件树，因此不在插件里
 * 自动渲染 Provider。这里仅显式注册插件、把已就绪的标记写到 window，
 * 方便主代理在浏览器控制台确认插件已加载，并保留一处给出最小接入提示。
 *
 * 主代理仍需在 layouts/default.vue（或 app.vue）加一行：
 *   <CommandPaletteProvider />
 *
 * 若日后要改成免改布局的自动挂载，可在这里用 `app.vue:render` 钩子注入，
 * 但那会侵入 Nuxt 根组件渲染，当前版本刻意不这么做。
 */
export default defineNuxtPlugin(() => {
  if (typeof window !== 'undefined') {
    (window as unknown as { __metadreamCommandPalettePlugin?: boolean }).__metadreamCommandPalettePlugin = true;
  }
  return {
    provide: {
      commandPaletteHint: '在 layouts/default.vue 或 app.vue 挂载 <CommandPaletteProvider /> 以启用全局 ⌘K 命令面板',
    },
  };
});
