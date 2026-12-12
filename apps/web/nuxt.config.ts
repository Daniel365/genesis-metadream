import tailwindcss from '@tailwindcss/vite';
import { BRAND_NAME, BRAND_TAGLINE } from './app/constants/brand';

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
      title: BRAND_NAME,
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
        { name: 'description', content: `${BRAND_NAME} ${BRAND_TAGLINE}` },
      ],
    },
  },
  runtimeConfig: {
    public: { apiBase: '/api' },
  },
  nitro: {
    devProxy: {
      '/api': { target: 'http://localhost:3101/api', changeOrigin: true },
    },
  },
  routeRules: {
    '/api/**': { proxy: 'http://localhost:3101/api/**' },
  },
  compatibilityDate: '2025-01-01',
})
