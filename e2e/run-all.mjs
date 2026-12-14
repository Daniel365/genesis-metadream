/** 顺序跑全部 e2e suite，汇总结果。新增 suite 只需放进 SUITES。 */
import { spawnSync } from 'node:child_process';
const SUITES = [
  'dock-interaction.mjs',
  'filter-sidebar.mjs',
  'one-shot-pipeline.mjs',
  'voice-siri.mjs',
  'offline-asr-spec.mjs',
];
let fail = 0;
for (const s of SUITES) {
  console.log(`\n===== ${s} =====`);
  const r = spawnSync(process.execPath, [`e2e/${s}`], { stdio: 'inherit', cwd: new URL('..', import.meta.url).pathname });
  if (r.status !== 0) fail++;
}
console.log(`\n===== e2e suites failed: ${fail}/${SUITES.length} =====`);
process.exit(fail ? 1 : 0);
