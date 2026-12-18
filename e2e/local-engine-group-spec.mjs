/**
 * 本地引擎模型分组验收（docs/LOCAL_AGENT_MODEL_GROUP_PLAN.md §15）。
 *
 * 覆盖：引擎清单来自插件中心、接入引擎 = 一次建一个分组 + N 个模型、幂等、同步、
 * 移除分组（组内模型一起删）、路由降级并在重新接入后自动恢复、
 * 本地 agent 模式（local-agent-bridge 插件）关闭 → 分组自动消失且重新启用不自动建组。
 *
 * 直连 API，不依赖前端。用法：
 *   API_BASE=http://127.0.0.1:3102/api node e2e/local-engine-group-spec.mjs
 *
 * 会改写真实数据（分组与路由），所以先快照、finally 里原样还原：
 *   - 快照所有分组 + 组内模型的用户可调字段（enabled / kinds / fallback / label）
 *   - 快照显式配置过的场景路由
 */
const BASE = (process.env.API_BASE || 'http://127.0.0.1:3101/api').replace(/\/$/, '');
const PLUGIN_ID = 'local-agent-bridge';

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
const skip = (name, why = '') => results.push(`  ⏭ ${name}${why ? `（${why}）` : ''}`);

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

const enc = encodeURIComponent;

/** 快照：分组 + 组内模型的可调字段 + 显式路由 + 插件启停状态 */
async function snapshot() {
  const groups = (await req('GET', '/models/groups')).json?.groups ?? [];
  const models = (await req('GET', '/models')).json?.models ?? [];
  const routes = ((await req('GET', '/models/scene-routes')).json?.routes ?? [])
    .filter((r) => r.model_key && r.model_key !== '__env__' && r.resolvedFrom !== 'env')
    .map((r) => ({ surface: r.surface, kind: r.kind, model_key: r.model_key }));
  const plugin = (await req('GET', `/plugins/${PLUGIN_ID}`)).json?.plugin;
  return {
    groups: groups.map((g) => ({ key: g.key, provider: g.provider, plugin_id: g.plugin_id })),
    tweaks: models
      .filter((m) => m.group_key)
      .map((m) => ({ id: m.id, key: m.key, enabled: m.enabled, kinds: m.kinds, fallback: m.fallback, label: m.label })),
    routes,
    pluginEnabled: plugin ? !!plugin.enabled : null,
  };
}

let snap = null;

async function main() {
  console.log(`本地引擎模型分组验收 → ${BASE}\n`);

  snap = await snapshot();
  const pluginBefore = snap.pluginEnabled;

  // ── 0. 引擎清单来自插件中心 ──
  const engRes = await req('GET', `/plugins/${PLUGIN_ID}/engines`);
  const engines = engRes.json?.engines ?? [];
  ok('插件中心提供引擎清单（GET /plugins/:id/engines）', engRes.status === 200 && engines.length >= 1, `HTTP ${engRes.status}`);
  ok('引擎详情带 installed / version 字段', engines.every((e) => typeof e.installed === 'boolean'));
  const missingPlugin = await req('GET', '/plugins/__nope__/engines');
  ok('不存在的插件引擎清单 → 404', missingPlugin.status === 404, `HTTP ${missingPlugin.status}`);

  // 模型侧检测端点已删除（GET /models/bridge-agents 落进 :id → 404）
  const gone = await req('GET', '/models/bridge-agents');
  ok('模型侧 /models/bridge-agents 已删除（404）', gone.status === 404, `HTTP ${gone.status}`);

  const engine = engines.find((e) => e.installed && e.chat && e.id === 'codex')
    ?? engines.find((e) => e.installed && e.chat);
  if (!engine) {
    skip('接入引擎 / 分组全流程', '本机没有已安装且已接入调用的引擎');
    console.log(results.join('\n'));
    console.log(`\n${pass} 通过 / ${fail} 失败`);
    process.exitCode = fail === 0 ? 0 : 1;
    return;
  }
  const gkey = `engine:${engine.id}`;

  // 把该引擎的分组先删掉（可能已存在；收尾会按快照还原），从「未接入」开始验证
  await req('DELETE', `/models/groups/${enc(gkey)}`);

  // ── 1. 接入引擎 = 一次建一个分组 + N 个模型 ──
  const attach = await req('POST', '/models/groups', { engine: engine.id });
  const g1 = attach.json;
  ok('POST /models/groups 接入引擎成功', attach.status === 201 || attach.status === 200, `HTTP ${attach.status}`);
  ok('返回分组 key = engine:<id>', g1?.group?.key === gkey, g1?.group?.key);
  ok('一次带出多个模型（added ≥ 1 且 models 数量一致）', (g1?.added ?? 0) >= 1 && g1?.models?.length === g1?.added, `added=${g1?.added} models=${g1?.models?.length}`);
  ok('组内模型 group_key 指向该组', (g1?.models ?? []).every((m) => m.group_key === gkey));
  ok('组内模型 mode=bridge', (g1?.models ?? []).every((m) => m.mode === 'bridge'));

  // ── 2. 模型清单与分组列表 ──
  const list1 = (await req('GET', '/models')).json?.models ?? [];
  ok('GET /models 里能看到组内模型（带 group_key）', list1.filter((m) => m.group_key === gkey).length === g1?.added);
  const groups1 = (await req('GET', '/models/groups')).json?.groups ?? [];
  const gv = groups1.find((g) => g.key === gkey);
  ok('GET /models/groups 有该分组且 model_count 一致', gv?.model_count === g1?.added && gv?.installed === true, JSON.stringify(gv && { c: gv.model_count, installed: gv.installed }));

  // 成片 / 封面 / 图卡的模型下拉读这个接口：已接入的引擎模型必须以 usage='text' 出现（见 allowedModelsForScene）
  const wsList = (await req('GET', '/workspaces')).json;
  const wid = Array.isArray(wsList) ? wsList[0]?.id : '';
  if (wid) {
    const genCustom = (await req('GET', `/workspaces/${wid}/models`)).json?.custom ?? [];
    const engineCms = genCustom.filter((m) => m.key === g1?.models?.[0]?.key);
    ok(
      '生成模型清单包含已接入引擎模型（usage=text）',
      engineCms.length === 1 && engineCms[0].usage === 'text',
      JSON.stringify(engineCms[0] ?? null),
    );
  } else {
    skip('生成模型清单包含已接入引擎模型', '没有工作台');
  }

  // ── 3. 幂等：重复接入 = 同步 ──
  const again = await req('POST', '/models/groups', { engine: engine.id });
  ok('重复接入幂等（added=0 removed=0）', again.json?.added === 0 && again.json?.removed === 0, `added=${again.json?.added} removed=${again.json?.removed}`);
  const modelsAfterAgain = (await req('GET', '/models')).json?.models ?? [];
  ok('重复接入不重复插模型', modelsAfterAgain.filter((m) => m.group_key === gkey).length === g1?.added);

  // ── 4. 同步接口 ──
  const sync = await req('POST', `/models/groups/${enc(gkey)}/sync`);
  ok('POST /models/groups/:key/sync 成功', sync.status === 201 || sync.status === 200, `HTTP ${sync.status}`);
  ok('目录未变时同步 added=0 removed=0', sync.json?.added === 0 && sync.json?.removed === 0);
  const sync404 = await req('POST', `/models/groups/${enc('engine:__nope__')}/sync`);
  ok('同步不存在的分组 → 404', sync404.status === 404, `HTTP ${sync404.status}`);
  const badEngine = await req('POST', '/models/groups', { engine: '__nope__' });
  ok('未知引擎 → 400', badEngine.status === 400, `HTTP ${badEngine.status}`);
  const uninstalled = engines.find((e) => !e.installed);
  if (uninstalled) {
    const r = await req('POST', '/models/groups', { engine: uninstalled.id });
    ok('未安装引擎 → 400 且提示去插件中心', r.status === 400 && /插件中心/.test(r.json?.message ?? ''), `${r.status} ${r.json?.message}`);
  } else {
    skip('未安装引擎 → 400', '本机所有引擎都已安装');
  }

  // ── 5. 组内模型可挂路由；移除分组 → 降级；重新接入 → 自动恢复 ──
  const modelKey = g1?.models?.[0]?.key;
  await req('PUT', '/models/scene-routes', { surface: 'writing', kind: 'text', model_key: modelKey });
  let row = ((await req('GET', '/models/scene-routes')).json?.routes ?? []).find(
    (r) => r.surface === 'writing' && r.kind === 'text',
  );
  ok('组内模型可设为 writing/text 且命中不降级', row?.model_key === modelKey && row?.degraded === false, row?.model_key);

  const del = await req('DELETE', `/models/groups/${enc(gkey)}`);
  ok('DELETE /models/groups/:key 成功', del.status === 200 || del.status === 201, `HTTP ${del.status}`);
  ok('移除分组返回删除的模型数与受影响的段路由数', del.json?.removed_models === g1?.added && (del.json?.affected_routes ?? 0) >= 1, JSON.stringify(del.json));
  ok('分组消失', !((await req('GET', '/models/groups')).json?.groups ?? []).some((g) => g.key === gkey));
  ok('组内模型一起删除', !((await req('GET', '/models')).json?.models ?? []).some((m) => m.group_key === gkey));
  if (wid) {
    const genAfter = (await req('GET', `/workspaces/${wid}/models`)).json?.custom ?? [];
    ok('移除分组后生成模型清单不再含该引擎模型', !genAfter.some((m) => m.key === g1?.models?.[0]?.key));
  }

  row = ((await req('GET', '/models/scene-routes')).json?.routes ?? []).find(
    (r) => r.surface === 'writing' && r.kind === 'text',
  );
  ok('路由变悬空 → degraded 且原因含「已不存在」', row?.degraded === true && /已不存在/.test(row?.degradedReason ?? ''), `${row?.degraded} ${row?.degradedReason}`);

  const reattach = await req('POST', '/models/groups', { engine: engine.id });
  ok('重新接入：同 key 的模型回来', reattach.json?.added === g1?.added, `added=${reattach.json?.added}`);
  row = ((await req('GET', '/models/scene-routes')).json?.routes ?? []).find(
    (r) => r.surface === 'writing' && r.kind === 'text',
  );
  ok('重新接入后原路由自动恢复命中（不降级）', row?.model_key === modelKey && row?.degraded === false && row?.inherited === false, `${row?.model_key} degraded=${row?.degraded}`);

  // ── 6. 本地 agent 模式关闭（插件停用）→ 分组自动消失；重新启用不自动建组 ──
  if (pluginBefore === null) {
    skip('本地 agent 模式关闭 → 分组消失', '读不到插件状态');
  } else {
    // 保证插件先处于启用态，再关
    if (!pluginBefore) await req('POST', `/plugins/${PLUGIN_ID}/toggle`, { enabled: true });
    const off = await req('POST', `/plugins/${PLUGIN_ID}/toggle`, { enabled: false });
    ok('停用 local-agent-bridge 返回 removed_groups', (off.json?.removed_groups ?? 0) >= 1, JSON.stringify({ g: off.json?.removed_groups, m: off.json?.removed_models }));
    ok('停用后分组全部消失', ((await req('GET', '/models/groups')).json?.groups ?? []).length === 0);
    ok('停用后组内模型全部消失', !((await req('GET', '/models')).json?.models ?? []).some((m) => m.group_key));

    await req('POST', `/plugins/${PLUGIN_ID}/toggle`, { enabled: true });
    ok('重新启用插件不自动建组（需重新点接入）', ((await req('GET', '/models/groups')).json?.groups ?? []).length === 0);
  }

  console.log(results.join('\n'));
  console.log(`\n${pass} 通过 / ${fail} 失败`);
  process.exitCode = fail === 0 ? 0 : 1;
}

/**
 * 收尾：还原插件启停 → 清掉测试路由并还原路由快照 → 按快照重建分组并还原组内模型的可调字段。
 */
async function teardown(snap, ran) {
  if (!ran) return;
  const problems = [];

  // 1. 插件启停回到快照状态
  if (snap.pluginEnabled !== null) {
    const cur = (await req('GET', `/plugins/${PLUGIN_ID}`)).json?.plugin;
    if (cur && !!cur.enabled !== snap.pluginEnabled) {
      await req('POST', `/plugins/${PLUGIN_ID}/toggle`, { enabled: snap.pluginEnabled }).catch(() => {});
    }
  }

  // 2. 场景路由：清掉脚本写过的格子，再恢复快照
  await req('DELETE', '/models/scene-routes/writing/text').catch(() => {});
  for (const r of snap.routes) {
    const res = await req('PUT', '/models/scene-routes', r).catch(() => ({ status: 0 }));
    if (!(res.status >= 200 && res.status < 300)) problems.push(`还原路由 ${r.surface}/${r.kind} 失败（HTTP ${res.status}）`);
  }

  // 3. 分组：按快照重新接入（同 key 回来），删掉快照外的组，还原模型的可调字段
  const curGroups = (await req('GET', '/models/groups')).json?.groups ?? [];
  for (const g of curGroups) {
    if (!snap.groups.some((s) => s.key === g.key)) {
      await req('DELETE', `/models/groups/${enc(g.key)}`).catch(() => {});
    }
  }
  const nowGroups = (await req('GET', '/models/groups')).json?.groups ?? [];
  for (const s of snap.groups) {
    if (!nowGroups.some((g) => g.key === s.key)) {
      const r = await req('POST', '/models/groups', { engine: s.provider });
      if (r.status >= 300) problems.push(`重建分组 ${s.key} 失败（HTTP ${r.status}）`);
    }
  }
  const models = (await req('GET', '/models')).json?.models ?? [];
  for (const t of snap.tweaks) {
    const m = models.find((x) => x.key === t.key);
    if (!m) {
      problems.push(`还原模型 ${t.key} 失败：不存在`);
      continue;
    }
    const patch = {};
    if (m.enabled !== t.enabled) patch.enabled = t.enabled;
    if (JSON.stringify(m.kinds) !== JSON.stringify(t.kinds)) patch.kinds = t.kinds;
    if (m.fallback !== t.fallback) patch.fallback = t.fallback;
    if (m.label !== t.label) patch.label = t.label;
    if (Object.keys(patch).length) {
      const r = await req('PUT', `/models/${m.id}`, patch);
      if (r.status >= 300) problems.push(`还原模型 ${t.key} 字段失败（HTTP ${r.status}）`);
    }
  }

  if (problems.length) {
    console.error(`\n⚠️  收尾有问题（${problems.length} 项）：`);
    for (const p of problems) console.error(`   · ${p}`);
  } else {
    console.log('\n收尾完成：路由/分组/模型字段已按快照还原，无残留');
  }
}

(async () => {
  await main();
})()
  .catch((e) => {
    console.error('验收脚本异常：', e);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (snap) await teardown(snap, true);
  });
