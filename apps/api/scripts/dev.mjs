/**
 * API 开发态热重载：tsc 增量编译 + 编译成功后重启 node。
 *
 * 为什么不用 tsx 直跑 src/main.ts：
 *   tsx 基于 esbuild，不支持 emitDecoratorMetadata，Nest 依赖注入会拿到 undefined。
 *   所以必须走 tsc 编译产物，只是把「一次性 tsc && node」换成常驻 watch。
 *
 * 为什么不用 `node --watch dist/main.js`：
 *   tsc 一次编译会写几十个 .js，node --watch 监听整个 dist，容易在一次编译里
 *   触发多次重启（实测 14 次编译 → 9 次重启，其中有中间态产物），
 *   而且编译报错时也会用旧的/半新半旧的 dist 跑起来。
 *   改成解析 tsc --watch 的输出：只有出现「Found 0 errors」才重启，一次编译一次重启。
 *
 * 用法：pnpm --filter @metadream/api dev
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const apiRoot = resolve(here, '..');

const env = {
  ...process.env,
  NODE_EXTRA_CA_CERTS: process.env.NODE_EXTRA_CA_CERTS || '/etc/ssl/cert.pem',
  // tsc 增量信息固定落在 node_modules/.cache，避免污染仓库
  TS_NODE_PROJECT: resolve(apiRoot, 'tsconfig.json'),
};

const c = {
  cyan: (s) => `\x1b[36m${s}\x1b[0m`,
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
  red: (s) => `\x1b[31m${s}\x1b[0m`,
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
};
const log = (m) => console.log(`${c.cyan('[api:dev]')} ${m}`);

let tsc = null;
let app = null;
let shuttingDown = false;
/** 防抖：一次编译可能分多批输出，最后一次 "Found 0 errors" 后短暂等待再重启 */
let restartTimer = null;

function stopApp() {
  if (app && app.exitCode === null) {
    app.kill('SIGTERM');
    // 给 Nest 一点时间关连接；3s 后还在就强杀
    const p = app;
    setTimeout(() => {
      if (p.exitCode === null) p.kill('SIGKILL');
    }, 3000).unref();
  }
  app = null;
}

function startApp() {
  stopApp();
  const t0 = Date.now();
  app = spawn(process.execPath, ['dist/main.js'], {
    cwd: apiRoot,
    env,
    stdio: 'inherit',
  });
  app.on('exit', (code, signal) => {
    if (shuttingDown) return;
    if (signal) return; // 被我们主动 kill 的
    if (code && code !== 0) {
      log(c.red(`进程异常退出 code=${code}，等待下一次编译成功后重启`));
    }
  });
  log(c.green(`已启动 dist/main.js`) + c.dim(` (${Date.now() - t0}ms)`));
}

function scheduleRestart(reason) {
  if (restartTimer) clearTimeout(restartTimer);
  restartTimer = setTimeout(() => {
    restartTimer = null;
    log(`重启：${reason}`);
    startApp();
  }, 120);
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (restartTimer) clearTimeout(restartTimer);
  stopApp();
  if (tsc && tsc.exitCode === null) tsc.kill('SIGTERM');
  process.exit(code);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

// ---- 1) 启动 tsc --watch，按输出决定是否重启 ----
// 直接跑本地 tsc 二进制，不经 npx：npx 会多出一层 npm 进程，
// 而 pnpm 12 给每个 workspace 脚本套的 `sh -c 'trap ... INT $$'` 包装把 npx/tsc 拉进
// 同一个进程组，组内任何 SIGINT 都会连带杀掉 tsc（实测 code=null）。
// 因此 tsc 被外部信号杀掉时自动重拉，而不是让整个 dev 退出。
const tscBin = resolve(apiRoot, 'node_modules', 'typescript', 'bin', 'tsc');
/** tsc 被信号杀掉后的重拉次数上限，防止真正的启动失败无限循环 */
let tscRestarts = 0;

function startTsc() {
  log('启动 tsc --watch…');
  buf = '';
  tsc = spawn(process.execPath, [tscBin, '-p', 'tsconfig.json', '--watch', '--preserveWatchOutput'], {
    cwd: apiRoot,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  tsc.stdout.on('data', (d) => {
    buf += d.toString();
    const parts = buf.split('\n');
    buf = parts.pop() ?? '';
    for (const p of parts) if (p.trim()) handleLine(p);
  });
  tsc.stderr.on('data', (d) => process.stderr.write(d));
  tsc.on('exit', (code, signal) => {
    if (shuttingDown) return;
    // code=null 且带 signal 说明被外部杀掉（进程组信号），重拉即可；
    // 正常退出码或非信号退出才算真的挂了。
    if (signal && tscRestarts < 10) {
      tscRestarts += 1;
      log(c.yellow(`tsc 被信号 ${signal} 中断，${c.dim('500ms')} 后重拉（第 ${tscRestarts} 次）`));
      setTimeout(() => {
        if (!shuttingDown) startTsc();
      }, 500);
      return;
    }
    log(c.red(`tsc --watch 退出 code=${code} signal=${signal ?? '-'}，整个 dev 结束`));
    shutdown(code || 1);
  });
}

let started = false;
let buf = '';
startTsc();

function handleLine(line) {
  // tsc --watch 的关键输出（实测格式）：
  //   "11:19:13 PM - File change detected. Starting incremental compilation..."
  //   "11:19:13 PM - Found 0 errors. Watching for file changes."
  //   "Found 3 errors. Watching for file changes."   （出错时不重启）
  //   "error TS2345: ..."                            （直接透传给人看）
  if (/Found \d+ error/.test(line)) {
    const n = Number((line.match(/Found (\d+) error/) || [])[1] ?? '0');
    if (n === 0) {
      if (!started) {
        started = true;
        log('首次编译通过，启动服务');
        scheduleRestart('首次编译完成');
      } else {
        scheduleRestart('编译通过');
      }
    } else {
      console.log(c.red(line));
      log(c.yellow(`${n} 个类型错误，跳过重启（改好保存会自动再来）`));
    }
    return;
  }
  if (/error TS\d+/.test(line)) {
    console.log(c.red(line));
    return;
  }
  if (/File change detected/.test(line)) {
    console.log(c.dim(line));
    return;
  }
  console.log(c.dim(line));
}
