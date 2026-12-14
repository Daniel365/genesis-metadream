/** 顺序跑全部 e2e suite（全部 ego lite），汇总结果。新增 suite 放进 SUITES 即可。 */
import { spawnSync } from 'node:child_process';
const SUITES = [
  ['smoke.mjs', 'ego'],
  ['dock-interaction.mjs', 'ego'],
  ['filter-sidebar.mjs', 'ego'],
  ['one-shot-pipeline.mjs', 'ego'],
  ['voice-siri.mjs', 'ego'],
  ['voice-ptt-spec.mjs', 'ego'],
  ['voice-live-transcript-spec.mjs', 'ego'],
  ['voice-input-component-spec.mjs', 'ego'],
  ['offline-asr-spec.mjs', 'ego'],
];
let fail = 0;
for (const [s, runner] of SUITES) {
  console.log(`\n===== ${s} (${runner}) =====`);
  const cwd = new URL('..', import.meta.url).pathname;
  // 全部走 ego lite，不起 Chrome（用户硬要求）
  const fs = await import('node:fs');
  const r = spawnSync('ego-browser', ['nodejs'], { input: fs.readFileSync(`e2e/${s}`), stdio: ['pipe', 'inherit', 'inherit'], cwd });
  if (r.status !== 0) fail++;
}
console.log(`\n===== e2e suites failed: ${fail}/${SUITES.length} =====`);
process.exit(fail ? 1 : 0);
