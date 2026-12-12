import tailwindcss from '@tailwindcss/vite';

export default defineNuxtConfig({
  ssr: false,
  devtools: { enabled: false },
  css: ['~/assets/css/main.css'],
  components: [{ path: '~/components', pathPrefix: false }],
  vite: {
    plugins: [tailwindcss()],
  },
  app: {
    head: {
      title: 'MetaDream Media · 元造梦媒',
      htmlAttrs: { lang: 'zh-CN' },
      script: [
        {
          innerHTML: `(function(){try{var m=localStorage.getItem('metadream-color-mode')||'system';var d=m==='dark'||(m==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);var r=document.documentElement;r.classList.toggle('dark',d);r.style.colorScheme=d?'dark':'light';r.dataset.colorMode=d?'dark':'light';var p=localStorage.getItem('metadream-palette');if(p)r.dataset.projectTheme=p;}catch(e){}})();`,
          tagPosition: 'head',
        },
      ],
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'description', content: 'MetaDream Media · 元造梦媒内容工作室：从选题到成稿、封面、一稿多吃与复盘的一体化创作工作台。' },
      ],
    },
  },
  runtimeConfig: {
    public: { apiBase: '/api' },
  },
  nitro: {
    devProxy: {
      '/api': { target: 'http://localhost:3001/api', changeOrigin: true },
    },
  },
  routeRules: {
    '/api/**': { proxy: 'http://localhost:3001/api/**' },
  },
  compatibilityDate: '2025-01-01',
})
