# 本地引擎模型分组方案（LOCAL_AGENT_MODEL_GROUP_PLAN）

> 状态：已实现（P0 + P1，2026-12-17）；实现落点见文末 §16「实现对照」。
> 关联：`docs/MODEL_HUB_PLAN.md` · `apps/api/src/models/` · `apps/api/src/plugins/` · `plugins/local-agent-bridge/manifest.json`
> 背景：上一轮把桥接模型改成了「`GET /models` 时自动同步 + 平铺入库（`source='bridge-auto'`）+ 模型管理页里放本机 agent 检测卡片」。按本文档改成：**插件中心本地桥接负责检测/配置引擎 → 模型管理一键接入 → 该引擎的全部模型归入一个分组 → 本地 agent 模式去掉时整组移除**。

---

## 1. 一句话

**插件中心（本地桥接）管「引擎」，模型管理管「分组」。**

用户在模型管理里做的不是「检测本机装了什么、逐个填模型」，而是：选一个已在插件中心配好的引擎 → 接入 → 它的**所有**模型作为一个**分组**一次性进来；本地 agent 模式去掉，这个分组连同组内模型一起消失。

---

## 2. 用户定的三条规则

| # | 原话 | 落成的规则 |
|---|---|---|
| R1 | 本机 agent 那些东西配置都在插件中心的本地那边去配引擎；模型这里不需要检测这个东西 | 本机 agent 的**检测、版本、路径、安装引导、启停、host/port、首选引擎**全部归「插件中心 → 本地桥接」。模型管理的页面与接口**不做 PATH 探测**、不出现 agent 卡片、不给安装命令。 |
| R2 | 通过本地 agent 去新增模型，它带来的模型是有多个的……直接桥接过来，直接把所有的先给加进去了……给他了一个分组，它属于这个分组里面的 | 「新增本地模型」的单位是**引擎**，不是单个模型。接入一个引擎 = 一次把它的全部模型建好 = 它们属于同一个**分组**（`Codex CLI` / `OpenCode` / `Pi` …）。 |
| R3 | 当这个本地 agent 的模式去掉后，他就会把这个分组给去掉 | 分组的生命周期绑定「本地 agent 模式」（`local-agent-bridge` 插件的启停）。模式关闭 / 手动移除分组 → 分组行 + 组内模型行一起删除；路由按「模型已不存在」降级。 |

---

## 3. 现状与差距（已核对代码）

| 现在有什么 | 位置 | 和本方案的差距 |
|---|---|---|
| 插件中心「本地桥接」：`probe()` 探测 `codex`/`opencode` 可执行 + HTTP `127.0.0.1:18472/v1/models`，页面配 host/port、启停、日志 | `apps/api/src/plugins/plugin.service.ts` `probe()` · `apps/web/app/components/PluginBridgeConfig.vue` · `plugins/local-agent-bridge/manifest.json`（已有 `settings.agent` 首选引擎） | 只认 2 个 agent；`probe.agents` 只有 `{name,path}`，没有版本、可用模型、接入入口 |
| 模型侧自己检测本机 agent：`BRIDGE_AGENTS` 10 个（claude/codex/gemini/grok/opencode/openclaw/hermes/pi/mcode/agy），`detectBridgeAgents()` PATH 扫描 + `--version`，15s 缓存 | `apps/api/src/models/bridge-agents.ts` · `GET /models/bridge-agents` | **重复造了一套检测**，且放在模型域（违反 R1） |
| `GET /models` 读时自动同步：把已装且可调用的 agent 的模型目录平铺写进 `llm_models`（`source='bridge-auto'`），卸载自动删 | `apps/api/src/models/models.service.ts` `syncBridgeModels()` · `models.controller.ts` | 读接口带副作用（spawn CLI + 写库）；15 个模型平铺无归属（违反 R2）；没有「一组」的增/删/同步入口 |
| 模型管理「新增模型」抽屉里嵌了本机 agent 卡片网格：已装/未装、版本、复制安装命令、官网、重新检测 | `apps/web/app/components/ModelHubPanel.vue` | 检测/安装引导不该在模型管理（违反 R1） |
| `llm_models`：id/key/label/mode/kind(多选逗号)/provider/endpoint/model_id/capabilities/enabled/fallback/workspace_id/sort_order/source | `apps/api/src/storage/storage.service.ts` · `models.entity.ts` | **没有分组**：不知道哪些模型属于同一个引擎 |
| `BridgeAdapter.listModels()`：opencode `opencode models`、codex 读 cc-switch catalog、pi `pi --list-models` | `apps/api/src/models/adapters/bridge.adapter.ts` | 能力可复用；但调用方要从「模型同步」改为「接入引擎」 |
| `llm_scene_routes.model_key → llm_models.key`，模型不存在/停用 → degraded 并沿 parent 链回落 | `apps/api/src/models/registry.service.ts` | 已有降级语义，分组删除可直接复用 |

---

## 4. 职责边界（谁管什么）

| 事项 | 归属 | 落点 |
|---|---|---|
| 引擎清单（支持哪些 agent）、装没装、版本、路径 | 插件中心 · 本地桥接 | `apps/api/src/plugins/local-engines.ts`（原 `models/bridge-agents.ts` 平移）+ `GET /plugins/:id/engines` |
| 引擎的安装引导（安装命令 / 官网 / 重新检测） | 插件中心 · 本地桥接页 | `PluginBridgeConfig.vue` / 本地桥接页（**从 ModelHubPanel 整块搬过来**） |
| 引擎启停（「本地 agent 模式」开关）、host/port、首选引擎 | 插件中心（`plugin.enabled` / `plugin.config`） | 已有 |
| 引擎可用模型目录（发现） | 引擎适配层（被插件中心/模型接入复用） | `BridgeAdapter.listModels()` 原样保留 |
| 分组的建 / 同步 / 移除、组内模型的启停与失败策略、类别（kinds） | 模型管理 | `llm_model_groups` + `llm_models.group_key` |
| 哪个环节用哪个模型 | 系统配置 · 模型路由 | `llm_scene_routes`（不变） |

**判断标准**：插件中心回答「引擎在不在、能不能用、怎么装」；模型管理回答「把哪个引擎的模型接进来、归哪个组、挂哪个环节」。

---

## 5. 数据模型

### 5.1 新表 `llm_model_groups`

```sql
-- 模型分组：一个引擎接入后形成的组（Codex CLI / OpenCode / Pi …）。
-- 组是生命周期单元：建组、同步、移除、停用都是对整组一个动作。
CREATE TABLE IF NOT EXISTS llm_model_groups (
  id           TEXT PRIMARY KEY,
  key          TEXT NOT NULL,                      -- 稳定标识：'engine:codex' / 'engine:opencode'
  label        TEXT NOT NULL,                      -- 展示名：'Codex CLI'
  source       TEXT NOT NULL DEFAULT 'local-engine', -- 分组来源；目前只有本地引擎
  provider     TEXT NOT NULL DEFAULT '',           -- 引擎 id（bridge adapter 用的 provider）：codex / opencode / pi …
  plugin_id    TEXT NOT NULL DEFAULT '',           -- 由哪个插件产生：'local-agent-bridge'（模式关闭时按它删组）
  workspace_id TEXT NOT NULL DEFAULT '',           -- '' = 全局（P0 只做全局，字段预留）
  sort_order   INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT,
  updated_at   TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_llm_model_groups_key ON llm_model_groups(workspace_id, key);
```

### 5.2 `llm_models` 增列

```sql
ALTER TABLE llm_models ADD COLUMN group_key TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_llm_models_group ON llm_models(group_key);
```

- `group_key = ''`：预置（builtin-seed）/ 手建（manual）/ BYOK —— 未分组。
- 组内模型：`group_key = 'engine:codex'`、`mode='bridge'`、`provider=endpoint=引擎 id`、`model_id=厂商模型 id`、`source='engine-group'`、`kind='text'`（可组内改多选）、`fallback='none'`、`credit_multiplier` 不参与计费（bridge 一律 0 倍率）。
- **模型 key 保持 `bridge:<engine>:<modelId>` 不变**。这是「移除后重新接入，路由自动恢复」的关键（见 §8.3）。

### 5.3 为什么是「表 + 列」而不是只加一列

- 分组本身有状态和元数据：组名、来源、引擎 id、由哪个插件产生、排序。挂在任何一个模型上都不合适。
- 「组」需要独立存在（例如接入失败时的空组、要移除的组），没有表行就没有落点。
- 未来其它来源（如「某个 BYOK 账号的一组模型」）可复用同一结构。

### 5.4 关系

```
llm_model_groups (1) ──── (N) llm_models          group_key = group.key
llm_scene_routes.model_key ───► llm_models.key     （路由不存 group，删除后自然悬空 → 降级）
```

---

## 6. 引擎从哪来：插件中心提供引擎清单

把 `apps/api/src/models/bridge-agents.ts` 整份**平移**到 `apps/api/src/plugins/local-engines.ts`（纯 TS 模块，无 Nest 依赖，谁都能 import）：

- `BRIDGE_AGENTS`（10 个 agent：id / label / vendor / bin / install / docs / chat 配方）原样保留。
- `detectBridgeAgents(force?)` 原样保留（PATH 扫描 + `--version`，15s 缓存，返回 `installed/path/version/chat`）。
- 这是**唯一一份**检测实现：插件中心、模型管理都调它，不再有两套清单。

插件中心新增引擎接口：

```
GET /plugins/:id/engines        // 目前只有 local-agent-bridge 实现；其它插件返回 404
→ { engines: [
    { id:'codex', label:'Codex CLI', vendor:'OpenAI', installed:true, path:'…', version:'codex-cli 0.177.1', chat:true },
    { id:'opencode', label:'OpenCode', vendor:'OpenCode', installed:true, path:'…', version:'opencode v2.5.1', chat:true },
    …
  ] }
```

- `PluginService.probe()` 的 `agents` 字段复用同一份检测（不再自己 `whichBin('codex'|'opencode')` 两行）。
- **插件中心的「本地桥接」页**承载完整的引擎配置/检测 UI：把上一轮做在 `ModelHubPanel.vue` 里的 agent 卡片（已装/未装、版本、安装命令 + 复制、官网、重新检测）搬到这里（`PluginBridgeConfig.vue` 或新组件 `LocalEnginesPanel.vue`），并支持在插件配置里选「首选引擎」（manifest 已有 `settings.agent`）。
- 模型管理侧删除：`GET /models/bridge-agents` 端点、`models/bridge-agents.ts`、`useModels.bridgeAgents()`、`ModelHubPanel` 的 agents 状态与模板。
- 「本地 agent 模式」的口径 = `local-agent-bridge` 插件的 `enabled`（插件中心「启动桥接 / 停止桥接」开关）。

---

## 7. 「新增是怎么加的」——接入一个引擎的完整流程

### 7.1 用户视角（模型管理页）

1. 模型管理页头部：「新增模型」旁边多一个 **「接入本地引擎」**（`Plug` 图标）。
2. 点开抽屉：列出插件中心给的引擎清单（只读，来自 `GET /plugins/local-agent-bridge/engines`）：

   | 引擎 | 状态 | 操作 |
   |---|---|---|
   | Codex CLI · OpenAI · codex-cli 0.177.1 | 已安装 | **[ 接入 ]** |
   | OpenCode · OpenCode · v2.5.1 | 已安装 | **[ 接入 ]** |
   | Pi · Earendil · 1.9.1 | 已安装 | **[ 接入 ]** |
   | Claude Code · Anthropic | 未安装 | 「去插件中心配置 →」（链接到 `/plugins/local-agent-bridge`，**这里不给安装命令**） |

   - 如果不显示「未安装」列表更好：只列 `installed && chat` 的引擎；没装任何引擎时给一句话 + 「去插件中心配置 →」链接。两种都行，推荐后者（更干净，符合 R1）。
   - 已接入过的引擎：按钮变 **「同步」**（或直接显示「已接入」+ 禁用），不重复建组。
3. 点「接入」→ 请求成功 → 清单顶部/底部出现一个分组：

   ```
   ▾ Codex CLI   [已安装 · codex-cli 0.177.1]   [2 个模型]   [同步]  [移除]
       Codex CLI · deepseek-flash     [本机桥接] [文本]     [失败不降级] [停用]
       Codex CLI · deepseek-v4-pro    [本机桥接] [文本]     [失败不降级] [停用]
   ```

4. 组头的「同步」= 重新拉目录做增量；「移除」= 删整组；组内模型仍可 停用 / 失败策略 / 编辑类别 / 铺满。
5. 再点「接入本地引擎」时，已接入的引擎显示「已接入 · 同步」。

### 7.2 接口

```
GET    /plugins/local-agent-bridge/engines     → 引擎清单（插件中心，见 §6）

GET    /models/groups                          → 分组列表（含引擎实时状态）
POST   /models/groups   { engine:'codex' }     → 接入引擎并建组（幂等：已接入 = 同步）
POST   /models/groups/:key/sync                → 重新拉目录，增量同步
DELETE /models/groups/:key                     → 移除分组（组内模型一起删）
GET    /models                                 → 每个模型多带 group_key（前端分区用）；**回到纯读，无副作用**
```

### 7.3 服务端「接入」一次发生了什么（时序）

```
模型管理页                 API(Models)                 engines(插件域)        BridgeAdapter
   │ GET …/engines ───────────────────────────────────► detectBridgeAgents()
   │ ◄── [{id:'codex', installed:true, version}] ────────
   │ 点「接入」
   │ POST /models/groups {engine:'codex'}
   │ ─────────────────────►│
   │                       │ 1) 校验 engine ∈ 引擎清单且 installed（否则 400）
   │                       │ 2) listModels(fakeRow(codex), force=true) ──────────►
   │                       │ ◄── [{modelId:'deepseek-flash'}, {modelId:'deepseek-v4-pro'}]
   │                       │ 3) 事务：upsert 组 → insert/跳过 模型 → 删消失的模型
   │ ◄── { group, added:2, removed:0, models:[…] }
   │ 清单出现「Codex CLI」分组
```

### 7.4 事务里具体写什么（伪代码）

```ts
async attachEngine(engineId: string, workspaceId = '') {
  const engine = engineOf(engineId);                       // 来自 local-engines.ts 清单
  if (!engine) throw BadRequest(`未知引擎：${engineId}`);
  if (!engine.installed) throw BadRequest(`引擎 ${engine.label} 未安装，请先到插件中心 → 本地桥接配置`);

  const models = await bridge.listModels(probeRow(engineId), undefined, /* force */ true);
  // 没有目录发现接口的引擎（claude / gemini / grok / mcode …）→ 一条「（默认模型）」，modelId=''
  const desired = models.length ? models : [{ modelId: '', label: `${engine.label}（默认模型）` }];

  const groupKey = `engine:${engineId}`;
  return this.db.tx(() => {
    upsertGroup({ key: groupKey, label: engine.label, source: 'local-engine',
                  provider: engineId, plugin_id: 'local-agent-bridge', workspace_id: workspaceId });

    let added = 0;
    for (const m of desired) {
      const key = `bridge:${engineId}:${m.modelId}`;
      const cur = findModelRow(key);
      if (cur) {
        if (cur.group_key && cur.group_key !== groupKey) continue;   // key 已被别的组/手建占用 → 跳过
        if (!cur.group_key) this.db.run('UPDATE llm_models SET group_key=? WHERE id=?', groupKey, cur.id);
        continue;                                                     // 已存在：不动 enabled/fallback/kinds
      }
      insertModel({ key, label: `${engine.label} · ${shortLabel(m)}`, mode:'bridge', kind:'text',
                    provider: engineId, endpoint: engineId, model_id: m.modelId,
                    capabilities: JSON.stringify(caps(m)), fallback:'none', enabled:1,
                    workspace_id: workspaceId, sort_order: 300, source:'engine-group', group_key: groupKey });
      added += 1;
    }

    const removed = 删除「group_key=groupKey 且 key 不在 desired 里」的行; // 目录里消失的模型
    return { group: getGroup(groupKey), added, removed, models: listByGroup(groupKey) };
  });
}
```

要点：

- **一次事务**：不会出现「组建了但模型只进一半」。
- **幂等**：重复调 = 同步（差的补、多的删、已有的不动）。
- **全量、不弹多选**：默认把目录里的模型全部加进来（用户原话「直接把所有的先给加进去了」）；想只用其中几个 → 组内把不要的**停用**即可，反悔成本低。
- **已有行的用户设置不冲掉**：enabled / fallback / kinds / 改过的 label 保留（同步只看 key 存不存在）。
- **key 冲突**：同 key 已有手建模型或别组模型 → 以已有为准，不覆盖。

---

## 8. 分组生命周期

| 触发 | 分组 | 组内模型 | 路由（引用这些 key 的格子） |
|---|---|---|---|
| 模型管理「接入本地引擎」 | upsert `engine:<id>` | 目录全量写入 | 新 key 可被选中；已有的同 key 路由自动命中 |
| 组头「同步」/ 重复「接入」 | 保持 | 新增补、消失删、已有不动 | 同上 |
| 模型管理「移除分组」 | 删除行 | 全部删除 | 悬空 → `resolveRoute` 走 degraded：`路由指向的模型 bridge:codex:xxx 已不存在`，沿 parent 链回落 |
| **插件中心停用 `local-agent-bridge`（本地 agent 模式关闭）** | **自动删除该 plugin 建的所有组** | 全部删除 | 同上 |
| 插件被卸载 / 插件目录被删 | 同上（`removeGroupsByPlugin`） | 全部删除 | 同上 |
| 引擎在线但 agent 未安装（PATH 找不到） | **不删组**，组头标「未安装」+「去插件中心配置 →」 | 保留（调用会因为 CLI 不存在返回空 → 走既有 fallback 策略） | 不变 |
| 插件重新启用 | **不自动建组**（避免「一开插件冒出一堆模型」）；用户再点一次「接入」即恢复 | 同左 | 因 key 稳定，**同一批 key 回来 → 原路由自动恢复命中**（无需重配） |

### 8.1 为什么删组时连模型一起删

用户原话：「当这个本地 agent 的模式去掉后，他就会把这个分组给去掉」。分组和组内模型是绑定关系，留一个空组或一堆「已停用」的模型没有意义；下次接入会按当前目录重新建（且 key 稳定）。

### 8.2 路由不静默改写

删组**不改** `llm_scene_routes`：悬空的 `model_key` 让矩阵显式显示「已降级 / 模型已不存在」，而不是悄悄把用户配的环节改掉。

- 「移除分组」确认框要说清楚：`移除「Codex CLI」分组？组内 2 个模型会一起移除；当前有 1 个环节引用它，会标记已降级。`
- （可选）确认框给一个复选「同时清空这些环节的引用（改回继承）」，默认不勾。

### 8.3 key 稳定性 = 免费的重连

模型 key = `bridge:<engine>:<modelId>`，不含时间戳/随机数。移除后重新接入同一引擎，key 一模一样：

```
移除组 → 路由 degraded（模型已不存在）
重新接入 → INSERT 同 key → 下次 resolveRoute findModel 命中 → 路由自动恢复生效
```

e2e 要覆盖这一点。

### 8.4 依赖方向

- 引擎检测（`local-engines.ts`）是**纯 TS 模块**（无 Nest 注入），`PluginService` 与 `ModelsService` 都直接 import，不需要互相注入。
- 「停用插件 → 删组」：`PluginController.toggle()` 里在 `svc.toggle(id,false)` 之后调 `ModelsService.removeGroupsByPlugin(id)`（`ModelsModule` 是 `@Global`，`ModelsService` 可直接注入到 PluginController）。不要在 `PluginService` 里反向依赖模型域。
- `ModelsService.attachEngine` 校验引擎时直接调 `detectBridgeAgents()`（同一份实现，不是第二套检测）。

---

## 9. 模型管理的 UI 变化

### 9.1 模型清单（`ModelHubPanel.vue`）

按分组分区渲染（数据来自 `models[].group_key` + `GET /models/groups`）：

```
┌ 预置 ─────────────────────────────────── 10 个 ─┐
│  Seedance 2.5 Flash  [内置][生视频][预置]  …    │
│  Seedream 5.5        [内置][生图][预置]    …    │
└────────────────────────────────────────────────┘
┌ Codex CLI  [已安装 · codex-cli 0.177.1]  2 个  [同步][移除] ┐
│  Codex CLI · deepseek-flash   [本机桥接][文本]  [失败不降级][停用] │
│  Codex CLI · deepseek-v4-pro  [本机桥接][文本]  [失败不降级][停用] │
└──────────────────────────────────────────────────────────────┘
┌ OpenCode … 11 个 [同步][移除] ┐
┌ 手动添加 ─────────────────────┐   ← group_key='' 的 manual/byok 模型
└───────────────────────────────┘
```

- 组头：引擎名 + 状态徽标（`已安装 · 版本` / `未安装` / `离线`）+ 模型数 + 「同步」「移除」。
- 组内模型行沿用现在的样式（mode/kind/预置 徽标、失败策略、探测、铺满、停用）；**不再有**「自动同步」徽标（归属由分组直接表达）。
- 组内模型的「编辑」可以保留（改类别/失败策略/label），但同步不会覆盖；「删除」按钮去掉（要删就移除整组或停用单个模型）。

### 9.2 「接入本地引擎」抽屉

- 列表来自 `GET /plugins/local-agent-bridge/engines`，只列 `installed && chat` 的引擎；空态：`还没有可接入的引擎，去插件中心 → 本地桥接 配置`（链接 `/plugins/local-agent-bridge`）。
- 每行：`引擎名 · vendor · 版本` + `[接入]` / `[已接入 → 同步]`。
- 抽屉说明一句话：`引擎在插件中心统一配置与检测；这里选择接入后，它的全部模型会作为一个分组加入清单。`

### 9.3 「新增模型」抽屉

- 「来源」只剩 **内置 / 自带 Key**；**「本机桥接」这一项拿掉**（桥接模型一律由「接入本地引擎」产生；不再手填 provider/endpoint/model_id 去凑一个桥接模型）。
- 删掉本机 agent 卡片网格、`loadAgents` / `pickAgent` / `copyInstall` / `agents*` 状态、`discover('bridge')` 相关调用（BYOK 的「拉取可用模型」保留）。
- 若确需「高级手填桥接模型」，放 P2（比如折叠的「高级」区），P0 不做。

### 9.4 模型路由矩阵（`ModelRouteMatrix.vue`）

- 下拉按组用 `<optgroup label="Codex CLI">` 分组（未分组/内置在前）。
- 「一键全用桥接」→ 改成「一键全用某个引擎」：选择组后把该组第一个可用模型铺到允许的环节（或保留原按钮用第一个 bridge 模型，二选一；推荐按组选，语义更清楚）。

---

## 10. 与 kind 多选 / 计费 / 降级的关系

- **kind 多选**（上一轮已做）：组内模型默认 `kind='text'`，可在组内编辑改成 `text,image` 等；同步不改已有行，所以用户改的 kinds 保留。路由矩阵按 kind 过滤（`modelsOfKind` 用 `kinds.includes(kind)`）照常工作。
- **计费**：`mode='bridge'` 一律 0 倍率（`Registry.multiplierFor` 现状），分组不影响。
- **降级**：`resolveRoute` 对「模型不存在 / 停用 / polish 禁桥接」的降级语义不变；分组删除后路由悬空 → 走同一条 degraded 路径。
- **workspace**：P0 分组全局（`workspace_id=''`）；`llm_model_groups.workspace_id` 字段预留，将来可做工作台私有组。

---

## 11. 迁移：从上一轮的「平铺自动同步」到「分组」

上一轮（未提交）实现需要按本文调整：

| 上一轮的东西 | 处理 |
|---|---|
| `apps/api/src/models/bridge-agents.ts`（BRIDGE_AGENTS + detectBridgeAgents） | **平移**到 `apps/api/src/plugins/local-engines.ts`（改 import 路径即可） |
| `GET /models/bridge-agents`（`models.controller.ts`） | 删除；改为 `GET /plugins/:id/engines`（`PluginController`） |
| `ModelsService.syncBridgeModels()` + `models.controller.ts` 里 `GET /models`、`/models/scene-routes` 的 `await sync` | 删除读时同步，`GET /models` 回到纯读；新逻辑在 `ModelsService.attachEngine / syncGroup / removeGroup / groups` |
| `llm_models` 里 `source='bridge-auto'` 的行（本机现有 15 条：codex 2 / opencode 11 / pi 2） | 启动迁移：按 `provider` 归组 —— 建 `llm_model_groups`（`engine:<provider>`），`UPDATE llm_models SET group_key='engine:'||provider, source='engine-group' WHERE source='bridge-auto'`。幂等 |
| `ModelsService` 里 `BRIDGE_AUTO_SOURCE / BRIDGE_AUTO_SORT / BRIDGE_SYNC_TTL_MS / bridgeSyncInFlight / lastBridgeSyncAt / bridgeSyncProbe` | 删除（被分组逻辑替代） |
| `useModels.ts`：`bridgeAgents()`、`load` 的 `refresh` 参数、`modelsOfKind` | 删 `bridgeAgents`；`load` 不再需要 `refresh`（接入/同步在组接口上显式触发）；新增 `groups()` / `attachEngine()` / `syncGroup()` / `removeGroup()`；`ModelView` 加 `group_key` |
| `ModelHubPanel.vue`：agents 卡片网格、`pickAgent`、`copyInstall`、`loadAgents`、`agents*`、`isAuto`、`刷新` 的 refresh 参数、「自动同步」徽标、bridge 来源手动表单 | 删除；新增分组清单 + 「接入本地引擎」抽屉 |
| `ModelHubPanel` / `ModelRouteMatrix` 的 `bridgeModels[0]` 一键铺满 | 改成按组铺（见 §9.4） |
| `e2e/model-hub-spec.mjs`（上一轮已加多类别断言） | 保留；再加分组相关断言或新建 `e2e/local-engine-group-spec.mjs` |

`storage.service.ts` 的 `migrate()` 增加两件事（幂等，同现有 ALTER 模式）：
1. `CREATE TABLE IF NOT EXISTS llm_model_groups`（已含在 SCHEMA 里即可）；
2. `ALTER TABLE llm_models ADD COLUMN group_key TEXT NOT NULL DEFAULT ''` + 一次性回填 `bridge-auto` 行。

---

## 12. 接口契约（详细 JSON）

### `GET /plugins/local-agent-bridge/engines`

```json
{
  "engines": [
    { "id": "codex", "label": "Codex CLI", "vendor": "OpenAI", "bin": "codex", "chat": true,
      "installed": true, "path": "/Users/…/.nvm/versions/node/v24.13.0/bin/codex", "version": "codex-cli 0.177.1",
      "install": "npm i -g @openai/codex@latest", "docs": "https://chatgpt.com/codex" },
    { "id": "claude", "label": "Claude Code", "vendor": "Anthropic", "bin": "claude", "chat": true,
      "installed": false, "install": "npm i -g @anthropic-ai/claude-code@latest", "docs": "https://www.anthropic.com/claude-code" }
  ],
  "observedAt": "2026-12-17T04:00:00.000Z"
}
```
（模型管理只把 `installed && chat` 的列出来接入；未安装的引擎只显示「未安装」+ 链接到插件中心。）

### `GET /models/groups`

```json
{
  "groups": [
    { "key": "engine:codex", "label": "Codex CLI", "source": "local-engine", "provider": "codex",
      "plugin_id": "local-agent-bridge", "workspace_id": "", "sort_order": 0,
      "installed": true, "version": "codex-cli 0.177.1", "model_count": 2,
      "created_at": "…", "updated_at": "…" }
  ]
}
```

### `POST /models/groups`

```jsonc
// body
{ "engine": "codex", "workspace_id": "" }

// 201
{ "group": { "key": "engine:codex", "label": "Codex CLI", "provider": "codex", "model_count": 2 /* … */ },
  "added": 2, "removed": 0,
  "models": [ /* 同 GET /models 的模型视图，带 group_key */ ] }
```

错误：`400 未知引擎：xxx`、`400 引擎 Claude Code 未安装，请先到插件中心 → 本地桥接配置`。

### `POST /models/groups/:key/sync`

```json
{ "group": { … }, "added": 1, "removed": 2, "models": [ … ] }
```
（`:key` 形如 `engine:codex`，URL 里 `encodeURIComponent`。）

### `DELETE /models/groups/:key`

```json
{ "deleted": "engine:codex", "removed_models": 2, "affected_routes": 1 }
```
`affected_routes` = 删掉的模型 key 被多少条路由引用（给 UI 提示用；不删路由）。

### `GET /models`（变更点）

模型视图新增字段：

```json
{ "key": "bridge:codex:deepseek-flash", "group_key": "engine:codex", "source": "engine-group", "kinds": ["text"], … }
```

---

## 13. 边界情况清单

| # | 情况 | 行为 |
|---|---|---|
| 1 | 引擎没有目录发现接口（claude / gemini / grok / mcode …） | 接入后建组 + 1 条「XX（默认模型）」（`modelId=''`，走 CLI 默认模型） |
| 2 | 引擎在线但 `listModels` 抛错/超时 | 返回 502/400 带原因；**不建空组** |
| 3 | 引擎未安装 | `POST /models/groups` 400；抽屉里不列（或灰掉） |
| 4 | 重复接入 | 幂等 = 同步；返回 `added:0, removed:0` 等 |
| 5 | 目录里某个模型 key 已被手建模型占用 | 跳过这一条，不覆盖手建 |
| 6 | 组内模型被路由引用时删组 / 停用插件 | 允许；路由悬空 → 矩阵「已降级：模型已不存在」；确认框提示引用数 |
| 7 | 移除组后重新接入同一引擎 | 同 key 回来 → 原路由自动恢复命中（e2e 覆盖） |
| 8 | 用户停用了组内某个模型 | 同步不会把它重新启用（已存在行不动） |
| 9 | 用户改了组内模型 kinds（`text,image`） | 同步不覆盖 |
| 10 | 插件停用（本地 agent 模式关闭） | 删除 `plugin_id='local-agent-bridge'` 的所有组（+ 组内模型）；插件重新启用后**不自动**建组，需再点接入 |
| 11 | 引擎在插件中心被停用但 PATH 里还有 | 插件停用就是模式关闭 → 删组（以插件开关为准） |
| 12 | 多引擎并存（codex + opencode + pi） | 各自独立分组；可同时接入 |
| 13 | 同一引擎的组已存在但 `label` 变了（品牌改名） | 同步时更新 `label` 与组内模型 label 前缀？—— **不做**（已存在行不动），只更新 `llm_model_groups.label` |
| 14 | 工作台视角（`workspace_id` 非空） | P0 组全局，工作台可见全部组；字段预留 |

---

## 14. 落地拆解

### P0（核心）

1. **`apps/api/src/storage/storage.service.ts`**：SCHEMA 加 `llm_model_groups`；`migrate()` 加 `llm_models.group_key` 列 + `bridge-auto` 行归组回填。
2. **`apps/api/src/plugins/local-engines.ts`**：从 `models/bridge-agents.ts` 平移 `BRIDGE_AGENTS` / `detectBridgeAgents`；删除原文件。
3. **`apps/api/src/plugins/plugin.controller.ts`**：`GET /plugins/:id/engines`；`toggle` 关插件时调 `ModelsService.removeGroupsByPlugin(id)`。
4. **`apps/api/src/models/models.service.ts`**：删 `syncBridgeModels` 及配套状态；新增
   `groups(workspaceId)` / `attachEngine(engine, workspaceId)` / `syncGroup(key)` / `removeGroup(key)` / `removeGroupsByPlugin(pluginId)`；`toView` 加 `group_key`。
5. **`apps/api/src/models/models.controller.ts`**：删 `bridge-agents` 端点与 `GET /models`、`scene-routes` 的 `sync` 等待；加 `GET/POST /models/groups`、`POST /models/groups/:key/sync`、`DELETE /models/groups/:key`。
6. **`apps/web/app/composables/useModels.ts`**：`ModelView.group_key`；`groups/attachEngine/syncGroup/removeGroup`；删 `bridgeAgents`。
7. **`apps/web/app/components/ModelHubPanel.vue`**：分组渲染 + 组头（同步/移除）+ 「接入本地引擎」抽屉；删 agent 卡片网格/`pickAgent`/`copyInstall`/`loadAgents`/bridge 手动来源。
8. **`apps/web/app/components/PluginBridgeConfig.vue`（或新 `LocalEnginesPanel.vue`）**：接收从 ModelHubPanel 搬来的引擎卡片（已装/未装、版本、安装命令复制、官网、重新检测）。

### P1（体验）

- 组头实时状态（已安装版本 / 未安装 / 离线）+ 「去插件中心配置 →」链接。
- 移除分组确认框带 `affected_routes` 提示。
- 路由矩阵 `<optgroup>` 分组、「一键全用某引擎」。
- e2e：`e2e/local-engine-group-spec.mjs`。

### P2（以后）

- 定时/探测后自动同步组内目录（目前手动「同步」）。
- 组级停用（整组 enabled=0）而不是移除。
- 其它来源的分组（BYOK 账号组）。
- 工作台私有组。

---

## 15. 验收（e2e 场景）

1. 模型管理页不再请求 `/models/bridge-agents`，页面里没有「本机 agent」卡片 / 安装命令 / 重新检测（R1）。
2. `POST /models/groups {engine:'codex'}` → 返回 `group.key='engine:codex'`、`added=2`；`GET /models` 里这 2 个模型 `group_key='engine:codex'`、`mode='bridge'`、`provider='codex'`；`GET /models/groups` 有 1 个组、`model_count=2`（R2）。
3. 重复 `POST /models/groups {engine:'codex'}` → 幂等（不重复插，`added=0`）。
4. `POST /models/groups/:key/sync` → 新增/消失按目录 diff；已存在模型的 enabled/fallback/kinds 不被冲掉。
5. 组内模型可设到 `writing/text` 并正常解析（`degraded=false`）。
6. `DELETE /models/groups/engine:codex` → 组没了、模型没了、`affected_routes=1`；矩阵里对应格子 `degraded=true`、原因含「已不存在」；再 `POST /models/groups {engine:'codex'}` 后同一路由恢复命中（`degraded=false`）。
7. 插件中心停用 `local-agent-bridge` → 该插件的组全部消失（`GET /models/groups` 为空，组内模型也没了）。
8. 手动「新增模型」里来源没有「本机桥接」；内置/BYOK 仍可创建并保留 `group_key=''`。
9. `POST /models/groups {engine:'claude'}`（未安装）→ 400，消息提示去插件中心配置。
10. 旧数据迁移：`source='bridge-auto'` 的 15 条行 → 归入 `engine:codex`(2) / `engine:opencode`(11) / `engine:pi`(2) 三个组，无重复、可重复启动幂等。

---

## 16. 实现对照（2026-12-17）

| 文档条目 | 落点 |
|---|---|
| 引擎清单唯一实现（§6） | `apps/api/src/plugins/local-engines.ts`（原 `models/bridge-agents.ts` 平移），`LOCAL_ENGINE_PLUGIN_ID` 也在这里 |
| 引擎接口（§6） | `GET /plugins/:id/engines`（`plugin.controller.ts` → `PluginService.engines`）；`probe()` 的 `agents` 复用同一份检测 |
| 分组表 + 列（§5） | `storage.service.ts`：`llm_model_groups` 表；`llm_models.group_key`（老库 `migrate()` 补列 + 建索引） |
| 旧数据归组（§11） | `ModelsService.migrateBridgeAutoGroups()`：`source='bridge-auto'` → `group_key='engine:<provider>'` + `source='engine-group'` |
| 分组 API（§12） | `models.controller.ts`：`GET/POST /models/groups`、`POST /models/groups/:key/sync`、`DELETE /models/groups/:key`；删掉 `GET /models/bridge-agents` 与 `GET /models` 的读时同步 |
| 接入 / 同步 / 移除 / 按插件删组（§7、§8） | `ModelsService.attachEngine / syncGroup / applyEngineModels / removeGroup / removeGroupsByPlugin / groups` |
| 停用插件删组（§8） | `PluginController.toggle()` → `ModelsService.removeGroupsByPlugin(id)`（`ModelsService` 由 `@Global` 的 ModelsModule 导出，可直接注入） |
| 模型管理 UI（§9.1–9.3） | `ModelHubPanel.vue`：分区清单（预置 / 引擎分组 / 手动添加）+ 组头（已安装·版本 / 同步 / 移除）+ 「接入本地引擎」抽屉；删掉本机 agent 卡片、bridge 手动来源、「自动同步」徽标 |
| 引擎卡片（安装引导）搬到插件中心（§6） | `PluginBridgeConfig.vue` 新增「本地引擎」清单（重新检测 / 复制安装命令 / 官网） |
| 路由矩阵（§9.4） | `ModelRouteMatrix.vue`：下拉按组 `<optgroup>`；「一键全用」改为按引擎分组选 |
| e2e（§15） | `e2e/local-engine-group-spec.mjs`（30 条；含停用插件 → 删组；收尾按快照还原路由/分组/模型字段）；已登记进 `e2e/run-all.mjs`；`model-hub-spec.mjs` 41 条复跑通过 |

实测（本机）：迁移后 `engine:codex`(2) / `engine:opencode`(11) / `engine:pi`(2) 三个组共 15 个模型；`GET /models` 共 25 个（10 预置 + 15 组）；停用 `local-agent-bridge` 删 3 组 15 模型；移除组后路由 `degraded=true`（「模型已不存在」），重新接入后同 key 命中恢复。

---

## 17. 应用侧：接入的引擎模型在成片怎么用（2026-12-17 追加）

### 17.1 成片 / 封面 / 图卡的模型下拉

- `WorkspacesService.getCustomModels(id)` 改成「工作台自建 + llm_models 里 enabled 的 BYOK / 引擎模型」；
  `effectiveScene`、`listGenerationModels` 都走它（以前只有 `listGenerationModels` 合了 llm_models，
  后端校验 `effectiveScene` 还只读工作台自建 → 下拉能选、提交 400）。
- 引擎分组模型（`group_key` 非空）是**文本模型**：`CustomModelDef.usage = 'text'`，`allowedModelsForScene`
  对 video / image / cover 三个场景都放行 `text`。成片下拉里出现「自定义与桥接」分组，选项带来源 provider
  （`Codex CLI · deepseek-flash（codex）`）。
- `modelAllowsResolutionFor` 对自定义模型（capabilities 为空）改为**有 scene 就按场景全集**，
  不再用 `usage` 推视频/图片——否则 `usage='text'` 会落到图片清晰度上，成片提交报「不支持清晰度 480p」。

### 17.2 成片任务真的调用选中的模型

- `ProductionService.runJob`：所选模型 `kind` 含 `text`（本地引擎分组模型 / BYOK 文本模型）时，
  先调它把口播稿拆成**字幕短句**（每句一行、12~22 字，只断句不改字）。
  - 校验：去掉空白与标点后必须与原文逐字相同、1~60 段，否则放弃模型结果、回落本地 `split_script`。
  - 断好的 `segments` 传给 `production_render.py`（有 `job.segments` 就用它，没有用 `split_script`）。
  - 成功：`result.model_use = { key, label, latencyMs, segments }`；失败/回落：`result.warnings` 追加原因。
  - 内置视频模型（Seedance）不调用模型，保持原本地断句（任务照旧几秒完成）。
- 任务卡：模型显示 `label`（不再裸 `bridge:xxx` key）；成功结果下多一行「字幕断句由「OpenCode · big-pickle」生成（N 段 · Nms）」。

### 17.3 实测（本机，2026-12-17）

| 选中的引擎模型 | 结果 |
|---|---|
| `bridge:opencode:opencode/big-pickle` | ✅ 任务成功，`model_use` 出现，字幕被模型拆成 3~6 段（单次调用 33~75s） |
| `bridge:codex:deepseek-flash` | ⚠️ 回落本地断句：codex CLI 报 ChatGPT 账户额度用尽 / 该模型不支持 ChatGPT 账户 → `warnings` 记录，任务仍成功 |
| `bridge:pi:deepseek/deepseek-flash` | ⚠️ 同样回落：pi 的 deepseek 余额不足（CLI 直接报 insufficient_balance） |
| `seedance-2-5`（内置） | ✅ 原行为：不调模型，约 4s 完成 |

e2e：`e2e/local-engine-group-spec.mjs` 加了两条断言（生成模型清单包含已接入引擎模型且 `usage='text'`；移除分组后不再包含），32 通过 / 0 失败。

### 17.4 追加（2026-12-17 下午）

- **模型下拉按引擎分组**：`CustomModelDef` 加 `group?: string`（引擎分组展示名），`getCustomModels` 对引擎分组模型带上它；
  web `constants/catalog.ts` 新增 `modelOptionGroups(keys, custom)`：内置 → 各引擎一组（Codex CLI / OpenCode / Pi / CodeBuddy Code …）→ 自定义。
  成片 / 封面 / 图卡 / 工作台规则的「默认模型」下拉都改用它，不再有「自定义与桥接」大杂烩分组。
- **检测机制补漏**：
  - 引擎清单原样照搬 CC Switch 的 10 个，漏了本机已装的 **CodeBuddy Code**（`codebuddy`，brew 装，`-p` 非交互，`--model` 可选）→ 加进 `plugins/local-engines.ts`；
    模型发现：`codebuddy --help` 的 `--model` 说明里有 `Currently supported: (...)` 列表，`BridgeAdapter.codebuddyModels()` 解析它。
  - `GET /plugins/:id/engines` 加 `?refresh=1` → `detectBridgeAgents(true)`；插件中心「重新检测」按钮传 refresh，不再被 15s 探测缓存挡着（刚装完点重新检测还是未安装的问题）。
  - 实测：codebuddy 检测到 `2.188.1`；接入得 18 个模型；`bridge:codebuddy:hy4flash-free` 在成片任务里成功拆 4 段字幕（27.8s）。
- 插件中心引擎卡的安装命令块：`bg-muted` → `bg-primary/10 text-primary`（主色浅色底）。
- **Claude Desktop 引擎**：`BRIDGE_AGENTS` 加 `claude-desktop`（`app: 'Claude'` → 按 `/Applications/Claude.app` / `~/Applications/Claude.app` 探测，版本读 Info.plist 的 CFBundleShortVersionString；桌面应用无 `-p` 非交互调用，`chat=false`，只做检测/安装引导）。本机实测：已安装 · `19.28495.1` · 暂未接入调用。
- **「首选本地引擎」动态选项**：`PluginSetting` 加 `optionsFrom`；`local-agent-bridge` 的 `agent` 设置去掉写死的 `options: ["codex","opencode"]`，改 `optionsFrom: "installed-engines"`。
  `PluginService.decorate()`（改 async）把 `detectBridgeAgents()` 里 `installed && chat` 的引擎解析成 `options`（`Codex CLI（codex）` 等）；
  已保存值不在列表里时补一项 `<id>（未安装）`；`saveSettings` 的 select 校验也按动态候选（且放行原已保存的旧值）。插件中心「重新检测」若已装集合有变化，顺手 `fetchDetail` 刷新该选项。

### 17.5 打磨（2026-12-17 傍晚）

- **Claude Desktop 为什么在模型管理看不到**：`ModelHubPanel` 的「接入本地引擎」抽屉只列 `installed && chat !== false` 的引擎，Claude Desktop 是桌面应用 `chat=false`（无 `-p` 非交互调用），被过滤掉了。→ 新「本地引擎」管理面板列出**所有已安装引擎**，chat=false 的显示「暂未接入调用」（不可开放，带 title 说明）。
- **本地引擎管理（不是一股脑全部导入）**：模型管理页顶部新增「本地引擎」Panel：列出已安装引擎（版本、已开放 x/y 个模型）→ 每引擎一个开关「开放 / 关闭」；开放时先 `POST /models/discover` 拉该引擎目录（不落库）→ 弹勾选抽屉（全选/全不选）→ 确认后 `POST /models/groups {engine, models:[...]}` 只把勾选的 enabled=1（其余进组但停用，之后可随时在展开的模型列表里用 checkbox 开关）。后端 `attachEngine(engineId, workspaceId, enabledModelIds?)` 支持该参数（不传 = 全开放，兼容旧调用/e2e）。引擎行还有 管理模型（展开模型开关）/ 同步 / 关闭。
- **全局进度中心（顶栏右上角）**：`ProgressCenter.vue` 原来只看 `/library/tasks`（内存导入任务）。现在聚合三处：`/library/tasks` + `/workspaces/:id/jobs`（成稿/三版/长文/封面等 jobs 表任务，无细粒度进度 → 不确定态进度条 `…`）+ `/workspaces/:id/production/jobs`（成片渲染，带 progress）。每 3s 轮询（document.hidden 时暂停），角标=进行中数量，不点开也能看到；取消按钮按来源走不同接口（成片无取消接口 → 不显示）。实测：成片任务跑的时候顶栏角标出现「1」，面板里显示「进度中心联调测试 · 成片渲染 · 进行中 · 39%」，结束后变 0、状态已完成 100%。
- **成稿走异步任务**：成稿本来就是 `jobs.enqueue` 异步 + 页面轮询，但轮询窗口只有 14s（350ms×40），改写多 / 走本地引擎时必超时报「生成超时」。改成 800ms×750（约 10 分钟），提交成功即把 jobId 落 localStorage（刷新回来可 `resumeRunningJob` 续上），超时提示改为「任务仍在后台进行，可在右上角『进度』查看」；生成中加一行提示可离开本页看进度。成稿任务现在也会出现在全局进度中心的「成稿 / 三版」分组里。
