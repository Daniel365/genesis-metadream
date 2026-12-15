/**
 * dev 启动前置检查：防止「端口被生产包占着 → 改了源码页面不动」这个坑复发。
 *
 * 典型症状：3100 上跑的是 `node .output/server/index.mjs`（上次 pnpm start 或手起的生产包），
 * 于是 `pnpm dev` 要么报端口占用、要么 Nuxt 悄悄换了端口，你浏览器里看到的永远是旧产物。
 *
 * 策略：只警告 + 给出可执行命令，不自动 kill（可能误杀别人的进程）。
 * 设 MD_DEV_GUARD=strict 时遇到生产包占用直接退出 1。
 */
import { execSync } from 'node:child_process';

/** 默认守 3100/3101；测试时可用 MD_DEV_PORTS="3200:web,3201:api" 覆盖。 */
const PORTS = (process.env.MD_DEV_PORTS || '3100:web,3101:api')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
  .map((s) => {
    const [port, name = 'app'] = s.split(':');
    return { port: Number(port), name };
  });

const strict = process.env.MD_DEV_GUARD === 'strict';

function listeners(port) {
  try {
    const out = execSync(`lsof -nP -iTCP:${port} -sTCP:LISTEN -Fpc 2>/dev/null`, {
      encoding: 'utf8',
    });
    const pids = [...out.matchAll(/^p(\d+)$/gm)].map((m) => Number(m[1]));
    return [...new Set(pids)];
  } catch {
    return [];
  }
}

function cmdline(pid) {
  try {
    return execSync(`ps -o command= -p ${pid}`, { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

const problems = [];

for (const { port, name } of PORTS) {
  for (const pid of listeners(port)) {
    const cmd = cmdline(pid);
    if (!cmd) continue;

    // 真实 cmdline 形态（已实测）：
    //   web dev : node .../node_modules/nuxt/bin/nuxt.mjs dev --port 3100 --host 127.0.0.1
    //   api dev : node --watch --watch-preserve-output dist/main.js   （带 --watch 标志）
    //   web prod: node .output/server/index.mjs
    //   api prod: node dist/main.js                                   （无 --watch）
    const isDevWeb = /nuxt[^\s]*\s+dev\b|nuxt\s+dev\b/.test(cmd);
    const isDevApi = /--watch/.test(cmd);
    const isProdWeb = /\.output\/server\/index\.mjs/.test(cmd);
    const isProdApi = /(^|\s)dist\/main\.js/.test(cmd) && !isDevApi;

    if (isDevWeb || isDevApi) continue; // 已经是 dev 进程，交给 pnpm --parallel 自己处理端口冲突
    if (isProdWeb || isProdApi) {
      problems.push({ port, name, pid, cmd, kind: '生产包' });
    } else {
      problems.push({ port, name, pid, cmd, kind: '未知进程' });
    }
  }
}

if (problems.length === 0) process.exit(0);

console.warn('\n\x1b[33m[dev-guard] 端口被非 dev 进程占用，热更新会失效：\x1b[0m');
for (const p of problems) {
  console.warn(`  :${p.port} (${p.name}) pid=${p.pid} [${p.kind}]`);
  console.warn(`    ${p.cmd.slice(0, 120)}`);
}
console.warn('\n  处置：kill ' + problems.map((p) => p.pid).join(' ') + '   然后重跑 pnpm dev');
console.warn('  （生产包只在 pnpm build && pnpm start 时用，开发态不需要）\n');

if (strict) process.exit(1);
