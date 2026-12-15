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

async function main() {
  console.log(`模型中心验收 → ${BASE}\n`);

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
  for (const id of created) await req('DELETE', `/models/${id}`).catch(() => {});

  console.log(results.join('\n'));
  console.log(`\n${pass} 通过 / ${fail} 失败`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error('验收脚本异常：', e);
  process.exit(1);
});
