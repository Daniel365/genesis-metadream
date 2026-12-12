/** 兼容线上 hash 深链：#/writing → /writing */
export default defineNuxtPlugin(() => {
  const router = useRouter();
  const hash = window.location.hash.replace(/^#\/?/, '');
  if (hash && !window.location.pathname.replace(/^\//, '').startsWith(hash.split('?')[0])) {
    router.replace(`/${hash}`);
  }
});
