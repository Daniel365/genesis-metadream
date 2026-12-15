/**
 * 后端契约回归（宿主机直跑，不经过 ego 沙箱 —— ego 的 nodejs 运行时对 127.0.0.1 的
 * fetch/http 会被挂住，因此契约层断言全部放在这里）。
 *
 * 用法：node e2e/api-contract.mjs
 */
const API = (process.env.API_BASE || 'http://127.0.0.1:3101').replace(/\/$/, '');
const WS = 'f4a0b135053e435cbc28156140a8c8a2';
const ONE_SHOT = 'deepseek flash 4.1 1214 它来了，听说媲美 gemini 4 neon，最强黑马，帮我做成视频';

const results = [];
async function run(id, title, fn) {
  try {
    await fn();
    console.log(`  [PASS] ${id} ${title}`);
    results.push({ id, title, status: 'PASS' });
  } catch (e) {
    console.log(`  [FAIL] ${id} ${title} :: ${e?.message ?? e}`);
    results.push({ id, title, status: 'FAIL', detail: String(e?.message ?? e) });
  }
}
const post = async (path, body) => {
  const r = await fetch(`${API}${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  let json = null;
  try { json = await r.json(); } catch { /* 非 JSON */ }
  return { status: r.status, body: json };
};
const fnName = (c) => c?.function?.name ?? c?.name ?? '';
const fnArgs = (c) => {
  const a = c?.function?.arguments ?? c?.params ?? {};
  if (typeof a === 'string') { try { return JSON.parse(a); } catch { return {}; } }
  return a ?? {};
};

await run('B3-1', '一句话成片命中确定性路由，不再回固定话术', async () => {
  const r = await post('/api/copilot/agent/run', { message: ONE_SHOT, route: '/today', workspaceId: WS });
  if (r.status !== 201) throw new Error(`http=${r.status}`);
  const d = r.body;
  if (d.intent !== 'composite_video') throw new Error(`intent=${d.intent}`);
  if (d.planSource !== 'rule-one-shot') throw new Error(`planSource=${d.planSource}`);
  const names = (d.tool_calls ?? []).map(fnName);
  if (names.join(',') !== 'generateDraft,produceVideo') throw new Error(`calls=${names.join(',')}`);
  const text = String(d.assistantText ?? '');
  if (text.includes('我可以带你去选题页')) throw new Error('仍在输出旧的固定话术');
  if (!/出片|口播稿/.test(text)) throw new Error(`助手文案不像在成片：${text.slice(0, 80)}`);
  const pv = (d.tool_calls ?? []).find((c) => fnName(c) === 'produceVideo');
  const pvArgs = fnArgs(pv);
  if (!String(pvArgs.script ?? '').includes('{{')) throw new Error(`produceVideo.script 不是占位符：${JSON.stringify(pvArgs.script)}`);
  console.log(`     intent=${d.intent} planSource=${d.planSource} calls=${names.join(',')}`);
  console.log(`     script=${JSON.stringify(pvArgs.script)}`);
});

await run('B3-2', '咨询语气不误吞成成片指令', async () => {
  const r = await post('/api/copilot/agent/run', { message: '怎么做成视频？我还没想好', route: '/today', workspaceId: WS });
  const d = r.body;
  if (d?.planSource === 'rule-one-shot') throw new Error('把疑问句当成下单了，会误触发渲染');
  console.log(`     intent=${d?.intent} planSource=${d?.planSource}`);
});

await run('B3-3', '两步确认：占位符回填成真实口播稿，且不重复追加步骤', async () => {
  const run1 = await post('/api/copilot/agent/run', { message: ONE_SHOT, route: '/today', workspaceId: WS });
  if (run1.status !== 201) throw new Error(`run http=${run1.status}`);
  const planId = run1.body.planId;
  const firstId = (run1.body.tool_calls ?? [])[0]?.id;
  if (!firstId) throw new Error('run 没返回首个 tool_call id');

  const body = '这是真实口播稿正文，足够长足够长足够长。';
  const r1 = await post(`/api/copilot/agent/${planId}/result`, {
    results: [{ tool_call_id: firstId, content: JSON.stringify({ ok: true, data: { body, contentId: 'c1' } }), ok: true }],
    confirm: { tool_call_id: firstId, approved: true },
  });
  if (r1.status !== 201) throw new Error(`result#1 http=${r1.status} ${JSON.stringify(r1.body).slice(0, 200)}`);
  const calls1 = r1.body.tool_calls ?? [];
  const pv = calls1.find((c) => fnName(c) === 'produceVideo');
  if (!pv) throw new Error(`确认后没有下发 produceVideo（calls=${calls1.map(fnName).join(',')}）`);
  const script = String(fnArgs(pv).script ?? '');
  if (!script.includes('足够长')) throw new Error(`produceVideo.script 未回填：${JSON.stringify(script)}`);
  if (script.includes('{{')) throw new Error(`produceVideo.script 仍是占位符：${JSON.stringify(script)}`);
  // 步骤形状是 {id,type,params,confirmRequired,compensation}，没有 actionType/action 字段。
  // 这里必须按 s.type 过滤，否则 filter 恒为空 → 重复追加检查静默失效。
  const steps = r1.body.plan?.steps ?? [];
  const pvCount = steps.filter((s) => s.type === 'produceVideo').length;
  if (!steps.length) throw new Error('确认后 plan.steps 为空，断言无从校验');
  if (pvCount !== 1) throw new Error(`produceVideo 步骤数=${pvCount}，应为 1（重复追加或多路覆盖）`);
  console.log(`     script=${JSON.stringify(script.slice(0, 24))} steps=${steps.length} produceVideo=${pvCount}`);

  const r2 = await post(`/api/copilot/agent/${planId}/result`, {
    results: [{ tool_call_id: pv.id, content: JSON.stringify({ ok: true, data: { jobId: 'job_x' } }), ok: true }],
    confirm: { tool_call_id: pv.id, approved: true },
  });
  if (r2.status !== 201) throw new Error(`result#2 http=${r2.status}`);

  // 这里只断言确定的东西：produceVideo 不再挂起等待确认、也没有被重复追加。
  // 不用断言 plan.status === 'completed' —— 模型拿到 jobId 后仍可能二次规划追加
  // 「发布/复盘」之类下一步，那是合法行为，把它写成硬断言会让用例偶发红。
  //
  // plan.steps 的元素形状是 {id,type,params,confirmRequired,compensation}，
  // **步骤状态不在 steps 上**，而在 plan.history[] 里按 stepId 记录。
  // 早先我按 s.action?.type / s.status 取，两个字段都不存在 → 过滤结果恒为空，
  // 断言看似通过实际是空转（假绿）。所以这里按真实结构取，并显式校验取到了东西。
  const steps2 = r2.body.plan?.steps ?? [];
  const history2 = r2.body.plan?.history ?? [];
  const pvSteps = steps2.filter((s) => s.type === 'produceVideo');
  if (!steps2.length) throw new Error('二次确认后 plan.steps 为空，断言无从校验（先确认 run 是否正常返回计划）');
  if (pvSteps.length !== 1) throw new Error(`produceVideo 步骤数=${pvSteps.length}，应为 1（重复追加或多路覆盖）`);
  const pvId = pvSteps[0].id;
  const pvHistory = history2.filter((h) => h.stepId === pvId);
  if (!pvHistory.length) throw new Error(`produceVideo(${pvId}) 在 history 里没有状态记录，断言无从校验`);
  const pvLast = pvHistory[pvHistory.length - 1];
  if (pvLast.status === 'awaiting_confirm') {
    throw new Error('二次确认后 produceVideo 仍停在 awaiting_confirm（确认语义没被后端接收）');
  }
  if (pvLast.status === 'failed') {
    throw new Error(`二次确认后 produceVideo 失败：${pvLast.message ?? '(无 message)'}`);
  }
  const pvParams = pvSteps[0].params ?? {};
  if (String(pvParams.script ?? '').includes('{{')) {
    throw new Error(`produceVideo 的 script 仍是未回填占位符：${JSON.stringify(pvParams.script)}`);
  }
  const nextInteraction = r2.body.interaction;
  if (nextInteraction?.type === 'confirm') {
    const nextAction = nextInteraction.params?.script;
    if (nextAction && String(nextAction).includes('{{')) {
      throw new Error(`后续步骤参数里仍带未回填占位符：${JSON.stringify(nextAction).slice(0, 80)}`);
    }
  }
  console.log(`     plan.status=${r2.body.plan?.status} produceVideo=${pvLast.status} scriptLen=${String(pvParams.script ?? '').length}`);
});

await run('B2-1', '提取原文不再打崩 API，降级交付文案并说明原因、且自动退分', async () => {
  const WS2 = 'f4a0b135053e435cbc28156140a8c8a2';
  const SRC = 'db73e70aa175488a8eb137945f4886b2';
  const bal = async () => (await fetch(`${API}/api/billing`).then((r) => r.json()).catch(() => ({})))?.balance;
  const before = await bal();
  const r = await post(`/api/workspaces/${WS2}/sources/${SRC}/extract`, { seconds: 600 });
  if (r.status !== 201 && r.status !== 200) throw new Error(`extract http=${r.status} ${JSON.stringify(r.body).slice(0, 150)}`);
  const jobId = r.body.job_id;
  if (!jobId) throw new Error('没有返回 job_id');
  let done = null;
  for (let i = 0; i < 40; i++) {
    const j = await fetch(`${API}/api/workspaces/${WS2}/jobs/${jobId}`).then((x) => x.json()).catch(() => null);
    if (j && (j.status === 'success' || j.status === 'failed')) { done = j; break; }
    await new Promise((s) => setTimeout(s, 1000));
  }
  if (!done) throw new Error('任务超时未结束');
  if (done.status !== 'success') throw new Error(`任务失败：${JSON.stringify(done).slice(0, 200)}`);
  const res = done.result ?? {};
  if (!res.partial) throw new Error(`没有标记 partial：${JSON.stringify(res).slice(0, 200)}`);
  if (!res.reason) throw new Error('降级时没有给出原因');
  if (!String(res.fulltext ?? '').includes('原链接：')) throw new Error('降级文案里没有原链接');
  if (done.refunded !== true) throw new Error(`降级交付没有退分（refunded=${done.refunded}）`);
  const after = await bal();
  if (before == null || after == null) throw new Error(`读不到余额快照：${before} → ${after}`);
  if (before !== after) throw new Error(`余额未退回：${before} → ${after}`);
  console.log(`     partial=${res.partial} chars=${res.chars} refunded=${done.refunded} balance=${before}→${after}`);
});

await run('B2-2', '降级结果不会挡住第二次重试', async () => {
  const WS2 = 'f4a0b135053e435cbc28156140a8c8a2';
  const SRC = 'db73e70aa175488a8eb137945f4886b2';
  const r = await post(`/api/workspaces/${WS2}/sources/${SRC}/extract`, { seconds: 600 });
  const jobId = r.body.job_id;
  if (!jobId) throw new Error(`第二次提取没有返回 job_id：${JSON.stringify(r.body).slice(0, 150)}`);
  let done = null;
  for (let i = 0; i < 40; i++) {
    const j = await fetch(`${API}/api/workspaces/${WS2}/jobs/${jobId}`).then((x) => x.json()).catch(() => null);
    if (j && (j.status === 'success' || j.status === 'failed')) { done = j; break; }
    await new Promise((s) => setTimeout(s, 1000));
  }
  if (!done) throw new Error('任务超时未结束');
  if (done.status !== 'success') throw new Error(`第二次提取失败：${JSON.stringify(done).slice(0, 200)}`);
  console.log(`     第二次重试 status=${done.status}`);
});

const pass = results.filter((r) => r.status === 'PASS').length;
console.log(`\n== api-contract: ${pass}/${results.length} PASS ==`);
process.exitCode = pass === results.length ? 0 : 1;
