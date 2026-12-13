/**
 * 元造梦媒 e2e 底座（零框架版，playwright-core 直连本机 Chrome）
 * 用法: node e2e/<suite>.mjs
 * 服务: web 3100 / api 3101（需提前启动）
 */
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const BASE = process.env.E2E_BASE || 'http://127.0.0.1:3100';
export const EVIDENCE = resolve(process.env.E2E_EVIDENCE || '/tmp/metadream-e2e');
mkdirSync(EVIDENCE, { recursive: true });

export async function launch() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: process.env.E2E_HEADLESS === '1' ? true : false, // 默认真机可见；smoke 可设 E2E_HEADLESS=1
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  return { browser, ctx, page };
}

export function makeRunner(name) {
  const results = [];
  let current = null;
  const run = async (id, title, fn) => {
    current = { id, title, status: 'PASS', detail: '' };
    try {
      await fn();
      console.log(`  [PASS] ${id} ${title}`);
    } catch (e) {
      current.status = 'FAIL';
      current.detail = e?.message || String(e);
      console.log(`  [FAIL] ${id} ${title} :: ${current.detail}`);
    }
    results.push(current);
  };
  const done = async (browser) => {
    const report = { suite: name, at: new Date().toISOString(), total: results.length, pass: results.filter((r) => r.status === 'PASS').length, results };
    writeFileSync(resolve(EVIDENCE, `${name}.json`), JSON.stringify(report, null, 2));
    await browser?.close();
    console.log(`\n== ${name}: ${report.pass}/${report.total} PASS ==`);
    process.exitCode = report.pass === report.total ? 0 : 1;
    return report;
  };
  const shot = async (page, tag) => page.screenshot({ path: resolve(EVIDENCE, `${name}-${tag}.png`), fullPage: true });
  return { run, done, shot, results };
}

/** 调 API 建真实登录态 sid cookie（演示账号），避免被 auth.global 门禁踢走 */
export async function ensureLogin(page) {
  const apiBase = process.env.E2E_API || 'http://127.0.0.1:3101';
  const ctx = page.context();
  const r = await ctx.request.post(`${apiBase}/api/auth/login`, { data: { email: 'demo@metadream.local' } });
  const body = await r.json().catch(() => ({}));
  const setCookie = r.headers()['set-cookie'] || '';
  const sid = body.sid || /sid=([^;]+)/.exec(setCookie)?.[1];
  if (!sid) throw new Error(`demo login 未拿到 sid: status=${r.status()} body=${JSON.stringify(body)} cookie=${setCookie}`);
  const url = new URL(BASE);
  await ctx.addCookies([{ name: 'sid', value: sid, domain: url.hostname, path: '/', httpOnly: true, sameSite: 'Lax' }]);
  return sid;
}

export async function gotoApp(page, route = '') {
  // 先确保有登录态再进页面：Nuxt middleware 在客户端 hydration 后会二次校验，
  // 若靠「跳到 login 再补 cookie」的方式，hydration 已完成、不会重新放行，故改为前置注入。
  // 路由是 history 模式：真实路径是 /sources，不是 /#sources（后者会被重定向到 /today）。
  const path = String(route).replace(/^#/, '').replace(/^\/+/, '');
  await ensureLogin(page);
  await page.goto(`${BASE}/${path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(1200);
  if (page.url().includes('/login')) {
    // 极端情况：cookie 被 middleware 的 logout 清掉，重试一次
    await ensureLogin(page);
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(1200);
  }
}
