/**
 * 模型中心验收（MODEL_HUB_PLAN.md §7）。
 *
 * 覆盖：CRUD、场景分流继承链、kind 隔离、polish 拒绝 bridge、明文不泄漏、引用冲突。
 * 直连 API，不依赖前端。用法：
 *   API_BASE=http://127.0.0.1:3199/api node e2e/model-hub-spec.mjs
 */
const BASE = (process.env.API_BASE || 'http://127.0.0.1:3101/api').replace(/\/$/, '');

let pass = 0;
let fail = 0;
const results = [];

const ok = (name, cond, detail = '') => {
  if (cond) {
    pass += 1;
    results.push(`  ✅ ${name}`);
  } else {
    fail += 1;
    results.push(`  ❌ ${name}${detail ? ` — ${detail}` : ''}`);
  }
};

async function req(method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* 非 JSON */
  }
  return { status: res.status, json, text };
}

const created = [];

/** 测试前的真实场景路由，收尾时原样还原（见 teardown） */
let routeSnapshot = [];

/**
 * 迁移行归属于具体工作台，`GET /models` 不带 workspace_id 时看不到，
 * 所以要遍历工作台逐个取。没有工作台（未登录）时返回空。
 */
async function legacyMigrated() {
  const ws = (await req('GET', '/workspaces')).json;
  if (!Array.isArray(ws)) return [];
  const out = [];
  for (const w of ws) {
    const list = (await req('GET', `/models?workspace_id=${encodeURIComponent(w.id)}`)).json?.models ?? [];
    out.push(...list.filter((m) => m.source === 'legacy-migrated'));
  }
  return out;
}

async function main() {
  console.log(`模型中心验收 → ${BASE}\n`);

  // ── 快照真实路由配置 ──
  // 这个脚本会改写真实场景路由。以前收尾只删模型不还原路由，且 .catch(()=>{}) 把
  // 「409 删不掉」一起吞了，结果往生产库里留了 3 个「验收 xxx」模型，其中一个
  // 还占着 global 路由，让所有环节都指向它。所以：先快照，结束前原样还原。
  // 只记「数据库里真配过」的路由：空的不记，env 兜底行（__env__）也不记——
  // 后者不是数据库记录，PUT 回去会被 400 拒绝，记了只会制造假报警。
  routeSnapshot = ((await req('GET', '/models/scene-routes')).json?.routes ?? [])
    .filter((r) => r.model_key && r.model_key !== '__env__' && r.resolvedFrom !== 'env')
    .map((r) => ({ surface: r.surface, kind: r.kind, model_key: r.model_key }));

  // ── 0. 基础：内置模型已入库 ──
  const list0 = await req('GET', '/models');
  const models0 = list0.json?.models ?? [];
  ok('内置模型已 seed（≥10）', models0.length >= 10, `实际 ${models0.length}`);
  ok('内置模型 mode=builtin', models0.filter((m) => m.mode === 'builtin').length >= 10);

  // ── 1. 明文永不泄漏 ──
  const SECRET = `sk-test-${Date.now()}`;
  const c1 = await req('POST', '/models', {
    key: `custom:spec-byok-${Date.now()}`,
    label: '验收 byok',
    mode: 'byok',
    kind: 'text',
    provider: 'openai',
    endpoint: 'http://127.0.0.1:9/v1',
    model_id: 'gpt-test',
    api_key: SECRET,
  });
  ok('创建 byok 模型成功', c1.status === 201 || c1.status === 200, `HTTP ${c1.status}`);
  const byok = c1.json;
  if (byok?.id) created.push(byok.id);

  const allText = (await req('GET', '/models')).text;
  ok('GET /models 不含明文 key', !allText.includes(SECRET));
  ok('只回末四位 hint', byok?.secret_hint === SECRET.slice(-4), `hint=${byok?.secret_hint}`);

  // ── 2. kind 隔离：同一环节文本 / 生图互不覆盖（§7-11） ──
  const mk = (key, kind, label) =>
    req('POST', '/models', {
      key,
      label,
      mode: 'builtin',
      kind,
      provider: 'test',
      model_id: key,
    });

  const imgKey = `custom:spec-img-${Date.now()}`;
  const r1 = await mk(imgKey, 'image', '验收生图');
  if (r1.json?.id) created.push(r1.json.id);

  await req('PUT', '/models/scene-routes', { surface: 'repurpose', kind: 'text', model_key: byok.key });
  await req('PUT', '/models/scene-routes', { surface: 'repurpose', kind: 'image', model_key: imgKey });

  const routes1 = (await req('GET', '/models/scene-routes')).json?.routes ?? [];
  const rText = routes1.find((r) => r.surface === 'repurpose' && r.kind === 'text');
  const rImg = routes1.find((r) => r.surface === 'repurpose' && r.kind === 'image');
  ok('repurpose/text 命中 byok 模型', rText?.model_key === byok.key, rText?.model_key);
  ok('repurpose/image 命中生图模型', rImg?.model_key === imgKey, rImg?.model_key);
  ok('两个 kind 互不覆盖', rText?.model_key !== rImg?.model_key);

  // ── 2b. 类别多选：一个模型可以同时是 text + image（也能挂进同一环节的两个格子） ──
  const both = await req('POST', '/models', {
    key: `custom:spec-multi-${Date.now()}`,
    label: '验收多类别',
    mode: 'builtin',
    kinds: ['text', 'image'],
    provider: 'test',
    model_id: 'multi',
  });
  if (both.json?.id) created.push(both.json.id);
  ok(
    '模型类别可多选（text + image）',
    Array.isArray(both.json?.kinds) && both.json.kinds.length === 2,
    JSON.stringify(both.json?.kinds),
  );
  const multiKey = both.json?.key;
  await req('PUT', '/models/scene-routes', { surface: 'repurpose', kind: 'text', model_key: multiKey });
  await req('PUT', '/models/scene-routes', { surface: 'repurpose', kind: 'image', model_key: multiKey });
  const routesM = (await req('GET', '/models/scene-routes')).json?.routes ?? [];
  ok(
    '多类别模型可同时挂同一环节的 text 与 image 格',
    routesM.find((r) => r.surface === 'repurpose' && r.kind === 'text')?.model_key === multiKey &&
      routesM.find((r) => r.surface === 'repurpose' && r.kind === 'image')?.model_key === multiKey,
  );
  const badVideo = await req('PUT', '/models/scene-routes', {
    surface: 'production',
    kind: 'video',
    model_key: multiKey,
  });
  ok('多类别模型不能挂到它不含的类别（video）', badVideo.status === 400, `HTTP ${badVideo.status}`);
  // 还原 repurpose 两格，后面的断言还要用
  await req('PUT', '/models/scene-routes', { surface: 'repurpose', kind: 'text', model_key: byok.key });
  await req('PUT', '/models/scene-routes', { surface: 'repurpose', kind: 'image', model_key: imgKey });

  // ── 3. 继承链：删掉环节配置自动回落到 global（§7-12） ──
  const globalKey = `custom:spec-global-${Date.now()}`;
  const g = await mk(globalKey, 'text', '验收全局');
  if (g.json?.id) created.push(g.json.id);
  await req('PUT', '/models/scene-routes', { surface: 'global', kind: 'text', model_key: globalKey });

  const writingKey = `custom:spec-writing-${Date.now()}`;
  const w = await mk(writingKey, 'text', '验收成稿');
  if (w.json?.id) created.push(w.json.id);
  await req('PUT', '/models/scene-routes', { surface: 'writing', kind: 'text', model_key: writingKey });

  let routes2 = (await req('GET', '/models/scene-routes')).json?.routes ?? [];
  let wRow = routes2.find((r) => r.surface === 'writing' && r.kind === 'text');
  let cRow = routes2.find((r) => r.surface === 'cover' && r.kind === 'text');
  ok('writing 用自己的模型', wRow?.model_key === writingKey && wRow?.inherited === false);
  ok('cover 未配置 → 继承 global', cRow?.model_key === globalKey && cRow?.inherited === true, `via=${cRow?.resolvedKey}`);

  // 删掉 writing 那行 → 自动回落 global，不改任何代码
  await req('DELETE', '/models/scene-routes/writing/text');
  routes2 = (await req('GET', '/models/scene-routes')).json?.routes ?? [];
  wRow = routes2.find((r) => r.surface === 'writing' && r.kind === 'text');
  ok('删除 writing 配置后回落到 global', wRow?.model_key === globalKey, wRow?.model_key);
  ok('回落被标记为 inherited', wRow?.inherited === true);

  // ── 3b. 矩阵完整性：每个 (环节, 类别) 都有一格，不留空白 ──
  const EXPECTED = {
    sources: ['text'], writing: ['text'], production: ['text', 'video'],
    cover: ['text', 'image'], repurpose: ['text', 'image'], publish: ['text'],
    copilot: ['text'], agentic: ['text'], polish: ['text'],
    global: ['text', 'image', 'video'],
  };
  const matrix = (await req('GET', '/models/scene-routes')).json?.routes ?? [];
  const missing = [];
  for (const [surface, kinds] of Object.entries(EXPECTED)) {
    for (const kind of kinds) {
      if (!matrix.some((r) => r.surface === surface && r.kind === kind)) missing.push(`${surface}/${kind}`);
    }
  }
  ok('矩阵覆盖全部环节 × 类别', missing.length === 0, `缺 ${missing.join('、')}`);
  ok('矩阵格数 = 15', matrix.length === 15, `实际 ${matrix.length}`);

  // polish 要求亚秒响应，本地 CLI 冷启动 ~8s，故禁止桥接
  ok('polish 标记 bridgeBlocked', matrix.find((r) => r.surface === 'polish')?.bridgeBlocked === true);

  // 词表自洽：ModelsService.onModuleInit 会调 routeKeyCoverageError()，非空直接抛错。
  // 所以「服务能起来」本身就等于这条断言通过；这里再正向确认矩阵里没有野键。
  const ALLOWED = new Set(Object.keys(EXPECTED));
  const strays = [...new Set(matrix.map((r) => r.surface))].filter((s) => !ALLOWED.has(s));
  ok('矩阵里没有未声明的路由键（野值清零）', strays.length === 0, `多出 ${strays.join('、')}`);

  // ── 4. polish 拒绝 bridge（§7-10） ──
  const bridgeKey = `custom:spec-bridge-${Date.now()}`;
  const b = await req('POST', '/models', {
    key: bridgeKey,
    label: '验收桥接',
    mode: 'bridge',
    kind: 'text',
    provider: 'opencode',
    endpoint: 'opencode',
    model_id: 'opencode/big-pickle',
  });
  if (b.json?.id) created.push(b.json.id);

  const polishBridge = await req('PUT', '/models/scene-routes', {
    surface: 'polish',
    kind: 'text',
    model_key: bridgeKey,
  });
  ok(
    'polish 配 bridge 被拒绝（后端硬拦）',
    polishBridge.status === 400,
    `HTTP ${polishBridge.status}`,
  );

  // ── 4b. 桥接失败策略：默认不降级，可显式开启回落 ──
  ok('bridge 默认 fallback=none（数据不出本机）', b.json?.fallback === 'none', `实际 ${b.json?.fallback}`);

  const fbOn = await req('PUT', `/models/${b.json?.id}`, { fallback: 'builtin' });
  ok('可切换为 fallback=builtin', fbOn.json?.fallback === 'builtin', `实际 ${fbOn.json?.fallback}`);

  const fbOff = await req('PUT', `/models/${b.json?.id}`, { fallback: 'none' });
  ok('可切回 fallback=none', fbOff.json?.fallback === 'none', `实际 ${fbOff.json?.fallback}`);

  const fbBogus = await req('PUT', `/models/${b.json?.id}`, { fallback: 'whatever' });
  ok('非法 fallback 值被归一化为 none', fbBogus.json?.fallback === 'none', `实际 ${fbBogus.json?.fallback}`);

  // 未显式传 fallback 时默认为 none，不因 mode 变化
  ok('未指定 fallback 时默认 none', g.json?.fallback === 'none', `实际 ${g.json?.fallback}`);

  // ── 4c. 旧数据迁移结果（§P1） ──
  // 迁移本身在 ModelsService.onModuleInit 里跑，脚本改不了启动时机；
  // 这里校验已迁入的行形态。迁移行为与幂等由 e2e/README 的手工步骤覆盖
  // （空库塞 generation_models → 启动 → 重启确认不重复插入）。
  const migrated = await legacyMigrated();
  if (migrated.length) {
    const migKeys = migrated.map((m) => `${m.workspace_id}::${m.key}`);
    ok('legacy-migrated 无重复 (工作台,key)（迁移幂等）', new Set(migKeys).size === migKeys.length, `共 ${migKeys.length} 条`);
    ok('legacy-migrated 一律 builtin 通道', migrated.every((m) => m.mode === 'builtin'));
    ok('legacy-migrated 的 kind 只可能是 image/video', migrated.every((m) => (m.kinds ?? []).every((k) => ['image', 'video'].includes(k))));
    ok('legacy-migrated 默认 fallback=none', migrated.every((m) => m.fallback === 'none'));
  } else {
    results.push('  ⏭ legacy-migrated 检查跳过：本库无旧 generation_models 数据');
  }

  // ── 4d. 停用模型 → 路由降级且可见（§7-9） ──
  // 前端靠 degraded + degradedReason 把「你配的模型没生效」说清楚，
  // 所以这两个字段必须真的被填上，不能只标 degraded 不给原因。
  const disKey = `custom:spec-disable-${Date.now()}`;
  const dis = await mk(disKey, 'text', '验收待停用');
  if (dis.json?.id) created.push(dis.json.id);
  await req('PUT', '/models/scene-routes', { surface: 'writing', kind: 'text', model_key: disKey });

  const beforeDisable = ((await req('GET', '/models/scene-routes')).json?.routes ?? [])
    .find((r) => r.surface === 'writing' && r.kind === 'text');
  ok('停用前 writing 命中自己的模型', beforeDisable?.model_key === disKey && beforeDisable?.degraded === false);

  await req('PUT', `/models/${dis.json?.id}`, { enabled: false });
  const afterDisable = ((await req('GET', '/models/scene-routes')).json?.routes ?? [])
    .find((r) => r.surface === 'writing' && r.kind === 'text');
  ok('停用后该行标记 degraded', afterDisable?.degraded === true);
  ok('停用后给出 degradedReason', /已停用/.test(afterDisable?.degradedReason ?? ''), afterDisable?.degradedReason);
  ok('停用后不再命中该模型', afterDisable?.model_key !== disKey, afterDisable?.model_key);

  // 停用是「不生效」不是「删除」，模型行必须还在
  const stillThere = (await req('GET', '/models')).json?.models ?? [];
  ok('停用不删除模型行', stillThere.some((m) => m.key === disKey));

  // 重新启用应恢复原状
  await req('PUT', `/models/${dis.json?.id}`, { enabled: true });
  const afterEnable = ((await req('GET', '/models/scene-routes')).json?.routes ?? [])
    .find((r) => r.surface === 'writing' && r.kind === 'text');
  ok('重新启用后恢复命中', afterEnable?.model_key === disKey && afterEnable?.degraded === false);

  await req('DELETE', '/models/scene-routes/writing/text');

  // ── 4e. copilot 环节可独立配置（原 'copilot-agent' 野值已修） ──
  // 修之前这个 surface 不在 SKILL_SURFACES 里，injectPreview 会静默降级到 global，
  // 配了也不生效且没人报错。这里确认它能被正常写入并解析回来。
  const copKey = `custom:spec-copilot-${Date.now()}`;
  const cop = await mk(copKey, 'text', '验收副驾');
  if (cop.json?.id) created.push(cop.json.id);
  await req('PUT', '/models/scene-routes', { surface: 'copilot', kind: 'text', model_key: copKey });
  const copRow = ((await req('GET', '/models/scene-routes')).json?.routes ?? [])
    .find((r) => r.surface === 'copilot' && r.kind === 'text');
  ok('copilot 环节可独立配置', copRow?.model_key === copKey, copRow?.model_key);
  ok('copilot 命中为本人配置而非继承', copRow?.inherited === false);
  await req('DELETE', '/models/scene-routes/copilot/text');

  // ── 5. 引用审计 / 删除冲突 ──
  const usage = await req('GET', `/models/${w.json?.id}/usage`);
  ok('引用审计接口可用', usage.status === 200 || usage.status === 404, `HTTP ${usage.status}`);

  await req('PUT', '/models/scene-routes', { surface: 'sources', kind: 'text', model_key: w.json?.key });
  const delUsed = await req('DELETE', `/models/${w.json?.id}`);
  ok('删除被引用的模型 → 409', delUsed.status === 409, `HTTP ${delUsed.status}`);

  await req('DELETE', '/models/scene-routes/sources/text');
  const delOk = await req('DELETE', `/models/${w.json?.id}`);
  ok('解除引用后可删除', delOk.status === 200 || delOk.status === 201, `HTTP ${delOk.status}`);
  if (delOk.status < 300) {
    const i = created.indexOf(w.json?.id);
    if (i >= 0) created.splice(i, 1);
  }

  // ── 6. kind 不匹配的模型不能挂到不需要它的环节 ──
  const badKind = await req('PUT', '/models/scene-routes', {
    surface: 'writing',
    kind: 'image',
    model_key: imgKey,
  });
  ok('writing 不接受 image 模型', badKind.status === 400, `HTTP ${badKind.status}`);

  // ── 7. 计费倍率：自带模型不扣平台积分（§4.3） ──
  const WS = process.env.WORKSPACE_ID || 'f4a0b135053e435cbc28156140a8c8a2';
  const qBase = await req('POST', `/workspaces/${WS}/writing/quote`, { mode: 'original' });
  const baseCredits = qBase.json?.credits ?? 0;

  await req('PUT', '/models/scene-routes', { surface: 'writing', kind: 'text', model_key: bridgeKey });
  const qBridge = await req('POST', `/workspaces/${WS}/writing/quote`, { mode: 'original' });
  ok('bridge 模型下写稿报价为 0 积分', qBridge.json?.credits === 0, `实际 ${qBridge.json?.credits}（基线 ${baseCredits}）`);
  ok(
    '0 积分时明细标注原因',
    (qBridge.json?.breakdown ?? []).some((l) => /本机 Agent/.test(l.label)),
    JSON.stringify(qBridge.json?.breakdown),
  );

  // byok 同样为 0
  await req('PUT', '/models/scene-routes', { surface: 'writing', kind: 'text', model_key: byok.key });
  const qByok = await req('POST', `/workspaces/${WS}/writing/quote`, { mode: 'original' });
  ok('byok 模型下写稿报价为 0 积分', qByok.json?.credits === 0, `实际 ${qByok.json?.credits}`);

  // 内置模型恢复原价（倍率 1）
  await req('DELETE', '/models/scene-routes/writing/text');
  const qRestored = await req('POST', `/workspaces/${WS}/writing/quote`, { mode: 'original' });
  ok(
    '解除路由后恢复基线报价',
    qRestored.json?.credits === baseCredits,
    `实际 ${qRestored.json?.credits}，基线 ${baseCredits}`,
  );

  // ── 收尾 ──
  // 必须先解除所有路由引用，否则 DELETE 会被 409 挡住，而 .catch(()=>{}) 会把
  // 「没删掉」这件事一起吞掉——上一轮就是这样往库里留了 3 个「验收 xxx」模型，
  // 其中一个还占着 global 路由，导致所有环节都指向它。
  // 脚本改过 repurpose/text、repurpose/image、global/text、writing/text、
  // copilot/text、sources/text、polish/text 七条路由。全部清掉再按快照还原，
  // 清理在 finally 里做（见 main 的调用处），这里只打印结果
  console.log(results.join('\n'));
  console.log(`\n${pass} 通过 / ${fail} 失败`);
  // 不直接 process.exit：那会跳过 finally 里的 teardown，脏数据就留下了
  process.exitCode = fail === 0 ? 0 : 1;
}

/**
 * 收尾：还原路由快照 → 删掉本脚本创建的模型。
 *
 * 三条硬要求，都是踩过坑的：
 * 1. 先还原路由再删模型。顺序反了会被 409 挡住。
 * 2. 删不掉不能静默吞——以前 `.catch(()=>{})` 把「409 没删掉」一起吞了，
 *    结果每次跑完都往库里留垃圾模型，其中一个还占着 global 路由。
 * 3. 跑在 finally 里，脚本中途崩了也要还原，别留半截状态。
 */
async function teardown(routeSnapshot, created) {
  const problems = [];

  // 1. 先清掉脚本写过的路由（清完才不会被 409 挡住）
  for (const surface of ['repurpose', 'global', 'writing', 'copilot', 'sources', 'polish']) {
    for (const kind of ['text', 'image', 'video']) {
      await req('DELETE', `/models/scene-routes/${surface}/${kind}`).catch(() => {});
    }
  }

  // 2. 还原快照里的真实路由。非 2xx 要报，不能当成功
  let restored = 0;
  for (const r of routeSnapshot) {
    const res = await req('PUT', '/models/scene-routes', r).catch((e) => ({ status: 0, err: e }));
    if (res.status >= 200 && res.status < 300) restored += 1;
    else problems.push(`还原路由 ${r.surface}/${r.kind} 失败（HTTP ${res.status}）`);
  }

  // 删模型：非 2xx 一律记录，绝不静默吞
  let removed = 0;
  for (const id of created) {
    const r = await req('DELETE', `/models/${id}`).catch((e) => ({ status: 0, err: e }));
    if (r.status >= 200 && r.status < 300) removed += 1;
    else problems.push(`删除模型 ${id} 失败（HTTP ${r.status}）`);
  }

  if (problems.length) {
    console.error(`\n⚠️  收尾有问题（${problems.length} 项）：`);
    for (const p of problems) console.error(`   · ${p}`);
    console.error('   库可能处于半还原状态，请手动核对 /models 与 /models/scene-routes');
  } else {
    console.log(`\n收尾完成：还原 ${restored} 条路由，删除 ${removed} 个测试模型，无残留`);
  }
}

// 用 finally 保证还原：脚本中途崩了也不能把真实路由留在测试状态
main()
  .catch((e) => {
    console.error('验收脚本异常：', e);
    process.exitCode = 1;
  })
  .finally(() => teardown(routeSnapshot, created));
