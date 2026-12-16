/**
 * 系统管理 → 系统配置 的 e2e：
 *   ① 侧栏有「系统管理」分组，含「系统配置」入口，点击能跳转
 *   ② 三个 tab：环境变量 / 自动采集 / 服务状态，tab 落 URL（?tab=）
 *   ③ 环境变量按组渲染（文本模型 / 采集服务 / 自动采集），密钥默认掩码
 *   ④ 自动采集显示周期、下次执行时间、参与采集的工作台（默认只跑 1 个主台）
 *   ⑤ 服务状态显示模型与采集通道真实状态
 *   ⑥ 改一项非密钥配置 → 保存 → 重新拉接口能读到新值 → 还原
 *
 * 跑法：ego-browser nodejs < e2e/system-settings-spec.mjs
 */
import { API, launch, gotoApp, makeRunner } from '/Applications/MyMedia/project/metadream-media/e2e/ego-harness.mjs';

const { run, done, shot } = makeRunner('system-settings');
const { browser, page } = await launch('system-settings');

const cfg = await (await fetch(`${API}/api/system/config`)).json();
const status = await (await fetch(`${API}/api/system/status`)).json();
const allItems = (cfg.groups ?? []).flatMap((g) => g.items ?? []);

// ── 接口层 ──────────────────────────────────────────────
await run('api-1', 'config 按组返回配置项', async () => {
  if (!Array.isArray(cfg.groups) || cfg.groups.length < 4) throw new Error(`groups=${cfg.groups?.length}`);
  if (allItems.length < 10) throw new Error(`items=${allItems.length}`);
});

await run('api-2', '密钥掩码、非密钥明文', async () => {
  const secrets = allItems.filter((i) => i.secret);
  if (!secrets.length) throw new Error('没有 secret 项');
  const bad = secrets.filter((i) => i.value && !/^\*+/.test(i.value));
  if (bad.length) throw new Error(`未掩码: ${bad.map((i) => i.key).join(',')}`);
  if (!allItems.some((i) => !i.secret && i.value)) throw new Error('非密钥项全为空');
});

await run('api-3', '周期 30 天', async () => {
  if (status.schedule?.interval_days !== 30) throw new Error(`interval_days=${status.schedule?.interval_days}`);
});

await run('api-4', '只跑 1 个主工作台', async () => {
  const ws = status.schedule?.workspaces ?? [];
  if (ws.length !== 1) throw new Error(`workspaces=${ws.map((w) => w.name).join(',')}`);
  if (ws[0].name !== 'AI自媒体工作台') throw new Error(`选中的是 ${ws[0].name}`);
});

// ── 侧栏 ────────────────────────────────────────────────
await gotoApp(page, '/');
await page.waitForTimeout(800);

await run('ui-1', '侧栏有「系统管理 → 系统配置」', async () => {
  const found = await page.evaluate(() => {
    const t = document.body.innerText;
    const btn = [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === '系统配置');
    return { hasGroup: t.includes('系统管理'), hasItem: !!btn };
  });
  if (!found.hasGroup) throw new Error('侧栏无「系统管理」分组');
  if (!found.hasItem) throw new Error('无「系统配置」按钮');
});

await run('ui-2', '点击侧栏进入系统配置页', async () => {
  await page.evaluate(() => {
    [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === '系统配置')?.click();
  });
  await page.waitForTimeout(1800);
  const url = await page.url();
  if (!String(url).includes('/system/settings')) throw new Error(`跳转到了 ${url}`);
  const t = await page.evaluate(() => document.body.innerText);
  if (!t.includes('系统配置')) throw new Error('页面标题缺失');
});

// ── 环境变量 tab ────────────────────────────────────────
await run('ui-3', '环境变量按组渲染', async () => {
  const t = await page.evaluate(() => document.body.innerText);
  const missing = ['文本模型', '采集服务', '自动采集'].filter((x) => !t.includes(x));
  if (missing.length) throw new Error(`缺分组 ${missing.join(',')}`);
});

await run('ui-4', '密钥以 password 框渲染、无明文泄漏', async () => {
  // 密钥项渲染成 type=password 的 input，innerText 读不到 value —— 这本身就是正确行为。
  // 断言：① 至少一个 password 框；② 它的 value 是掩码或空；③ 页面可见文本里没有真实密钥。
  const res = await page.evaluate(() => {
    const pw = [...document.querySelectorAll('input[type=password]')];
    return {
      count: pw.length,
      values: pw.map((i) => i.value),
      text: document.body.innerText,
    };
  });
  if (!res.count) throw new Error('没有 password 输入框');
  const bad = res.values.filter((v) => v && !/^\*+/.test(v));
  if (bad.length) throw new Error(`password 框里有非掩码值：${bad.map((v) => v.slice(0, 6)).join(',')}`);
  const leaked = allItems.filter((i) => i.secret && i.value && !/^\*+/.test(i.value) && i.value.length > 8 && res.text.includes(i.value));
  if (leaked.length) throw new Error(`可见文本泄漏 ${leaked.map((i) => i.key).join(',')}`);
});

await shot(page, 'env');

// ── 自动采集 tab ────────────────────────────────────────
const PAGE_URL = 'http://127.0.0.1:3100/system/settings';

await run('ui-5', '自动采集显示周期与工作台', async () => {
  await page.goto(`${PAGE_URL}?tab=schedule`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(2000);
  const t = await page.evaluate(() => document.body.innerText);
  // 周期是 number input 的 value，innerText 读不到，要单独取
  const interval = await page.evaluate(() => {
    const lab = [...document.querySelectorAll('label')].find((l) => l.innerText.includes('抓取周期'));
    return lab?.querySelector('input')?.value ?? null;
  });
  if (String(interval) !== '30') throw new Error(`周期输入框是 ${interval}`);
  if (!t.includes('AI自媒体工作台')) throw new Error('没显示参与采集的工作台');
  if (!/下次|上次|立即/.test(t)) throw new Error('没显示执行时间/触发按钮');
  if (!/1 个/.test(t)) throw new Error('没显示工作台数量');
});

await shot(page, 'schedule');

// ── 服务状态 tab ────────────────────────────────────────
await run('ui-6', '服务状态显示模型与采集通道', async () => {
  await page.goto(`${PAGE_URL}?tab=status`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(2000);
  const t = await page.evaluate(() => document.body.innerText);
  if (!t.includes('模型')) throw new Error('没显示模型信息');
  if (!/采集|Apify|apify/.test(t)) throw new Error('没显示采集通道');
  if (status.model?.model && !t.includes(status.model.model)) throw new Error(`没显示实际模型 ${status.model.model}`);
});

await shot(page, 'status');

// ── 保存链路 ────────────────────────────────────────────
await run('api-5', '改配置 → 读回 → 还原', async () => {
  const before = allItems.find((i) => i.key === 'SCHEDULE_MAX_ITEMS');
  if (!before) throw new Error('找不到 SCHEDULE_MAX_ITEMS');
  const orig = before.value;
  const put = await (await fetch(`${API}/api/system/config`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ SCHEDULE_MAX_ITEMS: '33' }),
  })).json();
  if (!put.ok && put.error) throw new Error(`保存失败 ${JSON.stringify(put)}`);
  const after = await (await fetch(`${API}/api/system/config`)).json();
  const now = (after.groups ?? []).flatMap((g) => g.items).find((i) => i.key === 'SCHEDULE_MAX_ITEMS');
  if (now.value !== '33') throw new Error(`读回是 ${now.value}`);
  if (now.source !== 'db') throw new Error(`source 是 ${now.source}，应为 db`);
  // 还原
  await fetch(`${API}/api/system/config/${'SCHEDULE_MAX_ITEMS'}/reset`, { method: 'POST' });
  const back = (await (await fetch(`${API}/api/system/config`)).json()).groups
    .flatMap((g) => g.items).find((i) => i.key === 'SCHEDULE_MAX_ITEMS');
  if (back.value !== orig) throw new Error(`还原后是 ${back.value}，原值 ${orig}`);
});

await run('api-6', '全失败不推进周期，只设 6 小时重试闸门', async () => {
  // 触发一次；当前 Apify 额度耗尽，三路必然全失败
  const r = await (await fetch(`${API}/api/system/schedule/run`, { method: 'POST' })).json();
  if (r.status !== 'error') throw new Error(`期望全失败，实际 status=${r.status} added=${r.added}`);
  const s = (await (await fetch(`${API}/api/system/status`)).json()).schedule;
  if (s.last_ok_at) throw new Error('全失败却记了 last_ok_at');
  if (!s.retry_at) throw new Error('没设重试闸门');
  const waitH = (new Date(s.retry_at).getTime() - Date.now()) / 3600e3;
  if (waitH < 5 || waitH > 7) throw new Error(`重试间隔 ${waitH.toFixed(1)}h，应约 6h`);
  if (s.due) throw new Error('闸门期内 due 应为 false');
  if (!s.last_run_at) throw new Error('last_run_at 应记录真实执行时间');
  // 下次执行时间不能被失败推后一个整月
  if (s.next_run_at !== s.retry_at) throw new Error(`next_run_at=${s.next_run_at} 应等于 retry_at`);
});

await done(browser);
