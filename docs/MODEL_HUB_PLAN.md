# 模型中心（Model Hub）规划：三模式统一 CRUD

> 状态：规划稿，未实现
> 参照：DeepSeek Harness（DSH）的 `ctx.llm.registerAdapter(providers, adapter)` 模型路由机制
> 关联：`apps/api/src/common/catalog/catalog.ts`、`apps/api/src/common/ai.service.ts`、`plugins/local-agent-bridge/`

---

## 1. 一句话目标

把现在散落在三处的模型来源——**环境变量里的云端 provider**、**workspace_settings.generation_models 里的自定义生图模型**、**本机 codex/opencode 桥接**——收敛成**一张模型表 + 一套 CRUD + 一个统一调用入口**，用户在设置页可以按工作台增删改，系统按 `mode` 字段决定「谁付费、谁出 key、走哪条通道」。

**两个正交维度**，别混在一起：

- **`mode`（水平方向）**：这个模型是谁的、谁付钱 → `builtin` / `byok` / `bridge`
- **`surface`（垂直方向）**：哪个创作环节用它 → `sources` / `writing` / `production` / `cover` / `repurpose` / `publish` / `global`

一个模型（比如 `custom:my-deepseek`）在水平方向是 `byok`，在垂直方向可以同时被「写稿」和「选题」两个环节引用。设置页因此是**一个矩阵**：**行是路由键（10 个）**，列是该键需要的模型类别（文本 / 生图，多数环节只有文本列），每个格子从对应 `kind` 的模型里选一个。`mode` 是所选模型自身的属性，显示在格子里作为角标，不是矩阵的维度。

三种模式（用户原话）：

| 模式 | key | 谁付 token | 谁持有凭据 | 典型场景 |
|---|---|---|---|---|
| 内置 | `builtin` | 平台，按积分计费 | 服务端 `.env` | 开箱即用，不折腾 |
| 自备 Key | `byok` | 用户自己的厂商账户 | 用户填、加密落库 | 用户已有 DeepSeek/OpenAI/月之暗面 账号 |
| 桥接 | `bridge` | 本机 agent 自带的额度 | 本机 CLI 自己的登录态 | 数据不出本机、免 key、用订阅额度 |

这三条正好对应 DSH 的三条 provider 注册路径：`dsh-llm-deepseek-account`（内置额度）、`dsh-llm-deepseek-api-key`（BYOK）、`dsh-connect-*`（桥接第三方 agent 额度）。抄它的结构，不抄它的代码。

---

## 2. 现状盘点（已核实）

### 2.1 文本模型：全局环境变量，无 CRUD

[ai.service.ts:47-56](apps/api/src/common/ai.service.ts#L47-L56)

```ts
private cfg() {
  return {
    base:  process.env.OPENAI_BASE_URL || '',
    key:   process.env.OPENAI_API_KEY  || '',
    model: process.env.OPENAI_MODEL    || 'doubao-seed-2-1-pro-260915',
    localAgent: process.env.AI_LOCAL_AGENT || '',   // 'codex' 时走本机 CLI
    codexBin:   process.env.AI_CODEX_BIN || 'codex',
    codexTimeout: Number(process.env.AI_CODEX_TIMEOUT || 90_000),
  };
}
```

- **一处配置管所有场景**：写稿、润色、拆解、封面标题、agentic 规划全部吃同一份 env。
- **有降级链，但没得选**：`codex → 云端 → 模板兜底`，写死在 `chat()` 里，用户改不了顺序。
- **`workspace_settings.model_config`** 只是存了 `base/key/model` 三件套给前端展示（[workspaces.service.ts:517-550](apps/api/src/workspaces/workspaces.service.ts#L517-L550)），**后端 `AiService` 根本不读它**，是半截实现。
- **key 明文落 sqlite**，`api_key_set` 只对前端做遮罩，库里是裸的。

### 2.2 生成模型（生图/生视频）：已有局部 CRUD，但只是「名字 + 能力声明」

[workspaces.controller.ts:71-86](apps/api/src/workspaces/workspaces.controller.ts#L71-L86)

```
GET    /workspaces/:id/models          → { builtin: MODELS, custom: CustomModelDef[] }
POST   /workspaces/:id/models          → 新增（key 必须以 custom: 开头）
PUT    /workspaces/:id/models/:key     → 改 label / provider / capabilities
DELETE /workspaces/:id/models/:key     → 删（被场景引用时 409）
```

[workspaces.service.ts:550-645](apps/api/src/workspaces/workspaces.service.ts#L550-L645)

这套 CRUD **只解决了「下拉框里多一个选项」**：`CustomModelDef` 没有 endpoint、没有 key、没有计费口径，真正出图仍然由即梦固定通道完成（`repurpose.service.ts` 里 `resolveImageOptions` 只做校验）。所以它是「**能力清单**」，不是「**模型接入**」。

> 这套结构本身是对的——`usage / capabilities / builtin` 三个字段设计得不错，**保留它，往上加 mode**，不要推倒重来。

### 2.3 桥接：只有探测，没有取模型列表

[plugins/local-agent-bridge/manifest.json](plugins/local-agent-bridge/manifest.json) + [plugin.service.ts:369-430](apps/api/src/plugins/plugin.service.ts#L369-L430)

- `POST /plugins/local-agent-bridge/probe` 能探到本机 `codex` / `opencode` 可执行，返回 `{ online, agents[], latencyMs }`。
- 但**不知道它支持哪些模型**——现在只能靠 `.env` 里的 `AI_CODEX_BIN` 猜。
- `codexComplete()` 用 spawn + stdin ignore 调 CLI，把 prompt 整段塞进去，拿 stdout。没有模型选择、没有流式、没有 tool_calls。
- `dsh-connect-opencode-free` 那种「桥接第三方 agent 额度、拉取模型目录」的能力，本项目**完全没有**。

### 2.4 消费侧现状

| 模块 | 取模型的方式 | 问题 |
|---|---|---|
| `writing.service` | `AiService.chat()` → env | 无法按工作台切模型 |
| `agentic.service` | `AiService.chat()` → env，失败降级 Python harness | 同上，且 Python 侧 `apps/agent/app/config.py` 又是一份独立的 `OPENAI_*` env |
| `repurpose.service` | `workspaces.getCustomModels()` + `effectiveScene()` | 只对生图有效，生文仍走 env |
| `cover` | 同 repurpose | 同上 |

**核心痛点**：`AiService` 是单例、读进程级 env，**任何按工作台 / 按用户 / 按通道的差异化都做不到**。

---

## 3. 从 DSH 抄什么、不抄什么

### 3.1 DSH 的实际结构（已读源码）

`@deepseek-ai/dsh-llm` 里 `LlmAdapter` 的契约：

```js
ctx.llm.registerAdapter(providers, adapter)   // providers: string[] 路由名
```

`adapter` 要实现的方法（都有默认实现，按需覆盖）：

| 方法 | 作用 | 本项目对应 |
|---|---|---|
| `providerInfo(provider)` | 返回 `{ id, name }` 展示元数据 | 模型卡片标题 |
| `listModels(provider)` | 拉该路由下可用模型列表 | **桥接拉取模型列表**，关键 |
| `resolveModel(provider, model, signal)` | 拿单个模型的 contextWindow / maxTokens / reasoning | 能力声明，对应现有 `capabilities` |
| `prepareCall(provider, model, signal)` | 返回 `{ model, stream }`，绑定到某一代 | **防止设置变更导致能力与端点错配** |
| `stream(options)` | 真正发请求、吐增量 | `chat()` / `codexComplete()` |
| `providerRetryPolicy(provider)` | 重试策略 | 现有降级链 |
| `imageRequestPricing()` | 图像请求计价 | 生图计费 |

DSH 的 profile 配置（`cordis.patch.yml`）长这样：

```yaml
- id: dsh-connect-workbuddy
  config:
    regions:
      cn:
        enabled: true
        showCreditsInMainUi: true        # 主界面显示额度
        lastCatalog:                      # 缓存的模型目录
          - id: fast-model
            name: 快速
            contextWindow: 300000
            creditMultiplier: 0.15        # 计费倍率 ← 我们最需要抄的
            supportsImages: true
            reasoning: { supportedEfforts: [low, medium, high], defaultEffort: medium }
- id: agent-default-model
  config: { provider: workbuddy, model: hy4flash-free }   # 全局默认
```

### 3.2 抄这三个设计

1. **`registerAdapter(providers[], adapter)` 的路由表**——provider 是字符串路由名，adapter 是行为。三模式就是三个 adapter，共用一套路由。**不要**写 `if (mode === 'byok') {...} else if (mode === 'bridge') {...}` 散落在业务里。

2. **`lastCatalog` 缓存 + `creditMultiplier` 倍率**——桥接侧模型列表不能每次都实时拉（CLI 冷启动 3-8 秒），必须缓存；每个模型带自己的计费倍率，因为「内置 2 积分/篇」和「桥接 0 积分」的差异要靠倍率表达，**不要**在业务代码里写死积分。

3. **`agent-default-model` 这个默认解析机制**——DSH 用它解决「用户没显式选时用谁」，配置就是一个 `{ provider, model }`。本项目要在此基础上**再叠一层场景维度**：不是「一个全局默认」，而是「每个环节各有一个默认」。现有代码是 `OPENAI_MODEL || 'doubao-...'` 一刀切硬编码，升级成 §4.1 的五级解析链。

### 3.3 不抄的

- **Cordis 的 `!!js` 表达式和 YAML patch 层**——那是插件运行时体系，本项目是 NestJS + sqlite，硬套只会拧巴。用 sqlite 表 + REST 即可。
- **`dsh-connect-*` 那一堆账号池 / 自动签到**——那是刷额度的灰色地带，本项目不做。
- **桥接走 opencode 的 bridge 端口模式**（起一个本地 opencode server 再 HTTP 打进去）——本项目已有 spawn CLI 的路子，先留着，见 §6 风险表里「桥接 CLI 冷启动」那一行。

---

## 4. 目标架构

### 4.0 文本场景键：一个词表 + 类型驱动取数

好消息：**分流用的键已经存在了**。`chat()` 的第三个参数就是 `surface`：

```ts
// ai.service.ts:113
async chat(prompt, system, surface: SkillSurface | string = 'writing', picked = [])
```

现网 6 个文本调用点：

| 调用点 | 当前传值 | 状态 |
|---|---|---|
| `writing.service.ts:213` → `ai.write()` | `'writing'` | ✅ 正确 |
| `ai.longArticle()` / `ai.platformArticle()` | `'repurpose'` | ✅ 正确 |
| `video-intel.service.ts:381,391` | `'sources'` | ✅ 正确 |
| `ai.controller.ts:59` → `POST /copilot/chat` | `'copilot'` | ⚠️ 野值 |
| `agentic.service.ts:499` | `'copilot-agent'` | ⚠️ 野值 |
| `ai.controller.ts:28` → `ai.polish()` | 不传 | 走 `'writing'` 默认 |

**野值的后果**：`injectPreview()` 写的是 `isSkillSurface(surface) ? surface : 'global'`（[skill.service.ts:413](apps/api/src/skills/skill.service.ts#L413)），所以这两个调用**静默降级到 `global`**——不报错，但也意味着副驾和 agentic 的技能注入、模型分流从来没生效过。

#### 决策：方案 a —— 把两个野值收编进词表

`copilot` 和 `agentic` 不是错别字，是**两个真实存在的调用类型**，而且对模型的要求和创作环节明显不同：

- `agentic`：拼了 `SYSTEM_PROTOCOL` + 「现在输出严格 JSON」，外套 20s 超时和 rule fallback（[agentic.service.ts:494-500](apps/api/src/agentic/agentic.service.ts#L494)）→ 要**结构化输出能力**
- `copilot`：自然语言问答，回答里嵌「建议操作：[命令ID]」软约定 → 要**对话能力**

拿同一个模型硬顶，必有一边受损。所以正式收编，不留隐式别名。顺带把 `'copilot-agent'` 改名为 `'agentic'`，跟模块目录 `apps/api/src/agentic/` 对齐。

```ts
// 技能挂载词表：9 个（原 7 个 + copilot + agentic）
export const SKILL_SURFACES = [
  'sources', 'writing', 'production', 'cover', 'repurpose', 'publish',
  'copilot', 'agentic',
  'global',
] as const;
export type SkillSurface = (typeof SKILL_SURFACES)[number];

// 模型路由词表 = 技能词表 + polish（唯一不注入技能的键）
export type TextRouteKey = SkillSurface | 'polish';
```

**`polish` 为什么不进 `SkillSurface`**：它是输入框润色，高频、要亚秒级响应，注入技能纯属浪费 token 且拖慢延迟。`AiService` 里已明确注释「绝不走 codex CLI（冷启动 ~8s）」（[ai.service.ts:175-178](apps/api/src/common/ai.service.ts#L175-L178)）。所以它需要一个**独立的可配置档位**，但不需要技能。

#### 类型即配置：每个路由键自带能力声明

不做「一堆散落的 `if (key === 'polish')`」，而是让**类型自己携带语义**，运行时按类型取数：

```ts
interface RouteKeySpec {
  /** 设置页矩阵里的展示名 */
  label: string;
  /** 是否向模型注入该环节的技能 */
  skillInjected: boolean;
  /** 是否允许 bridge 模式（CLI 冷启动慢的场合禁止） */
  allowsBridge: boolean;
  /** 继承父键：本键未配置时向上取。global 是根，无父 */
  parent: TextRouteKey | null;
}

export const ROUTE_KEY_SPEC: Record<TextRouteKey, RouteKeySpec> = {
  sources:    { label: '选题',       skillInjected: true,  allowsBridge: true,  parent: 'global' },
  writing:    { label: '成稿',       skillInjected: true,  allowsBridge: true,  parent: 'global' },
  production: { label: '成片',       skillInjected: true,  allowsBridge: true,  parent: 'global' },
  cover:      { label: '封面',       skillInjected: true,  allowsBridge: true,  parent: 'global' },
  repurpose:  { label: '一稿多吃',   skillInjected: true,  allowsBridge: true,  parent: 'global' },
  publish:    { label: '发布复盘',   skillInjected: true,  allowsBridge: true,  parent: 'global' },
  copilot:    { label: '副驾',       skillInjected: true,  allowsBridge: true,  parent: 'global' },
  agentic:    { label: '智能体规划', skillInjected: true,  allowsBridge: true,  parent: 'global' },
  polish:     { label: '输入润色',   skillInjected: false, allowsBridge: false, parent: 'global' },
  global:     { label: '全局兜底',   skillInjected: true,  allowsBridge: true,  parent: null },
};
```

这样带来三件事：

1. **`polish` 拒绝 bridge 是数据，不是 if 分支**——`allowsBridge: false` 在解析时被读取，配了 bridge 就跳过该行往父键走。UI 置灰也是读同一个字段，前后端不可能漂移。
2. **技能注入是数据**——`chat()` 里一行 `if (spec.skillInjected) system += this.skillSystem(...)`，以后想给 `polish` 开技能只改一个布尔值。
3. **继承链是数据**——`parent` 决定回落到哪，不用写死 `'global'`。

#### `global` 是一行数据库记录，不是硬编码常量

这是本节最重要的修正。`global` **不该**是「谁都配不上时的硬编码兜底」，而应该是：

- **路由表里一行普通的记录**，用户可以显式指定它的模型；
- **继承链的根**，其他所有键的 `parent` 都指向它；
- **可被禁用**——用户把 `global` 也关掉，才会落到 env / 模板兜底。

语义和技能系统完全对齐：[skill.service.ts:754](apps/api/src/skills/skill.service.ts#L754) 的注释就写着「global 对所有环节生效」，`context()` 里的判断是 `m.surface !== surface && m.surface !== 'global'`（[skill.service.ts:760](apps/api/src/skills/skill.service.ts#L760)）——**global 就是继承根**，技能侧早就是这么设计的，模型侧照抄即可。

于是「配置某个环节的模型」和「配置全局默认模型」变成**同一个操作**：往 `llm_scene_routes` 写一行，只是 `surface` 字段不同。设置页矩阵里 `global` 就是普通的一行，不是特殊区域。

### 4.1 数据模型：一张 `llm_models` 表取代散落配置

```sql
CREATE TABLE llm_models (
  id              TEXT PRIMARY KEY,           -- 内部 id
  key             TEXT NOT NULL,              -- 对外 key，内置沿用现有（如 'seedream-5-5'），自定义 'custom:<slug>'
  label           TEXT NOT NULL,              -- 展示名
  mode            TEXT NOT NULL,              -- 'builtin' | 'byok' | 'bridge'
  kind            TEXT NOT NULL,              -- 'text' | 'image' | 'video'
  provider        TEXT NOT NULL,              -- 'jimeng' | 'openai' | 'deepseek' | 'codex' | 'opencode' ...
  endpoint        TEXT NOT NULL DEFAULT '',   -- byok 用：base_url；bridge 用：CLI 路径或 bridge 端口
  model_id        TEXT NOT NULL DEFAULT '',   -- 厂商侧模型 id（区别于我们的 key）
  secret_ref      TEXT NOT NULL DEFAULT '',   -- byok：指向 llm_secrets.id；builtin：空（读 env）
  capabilities    TEXT NOT NULL DEFAULT '{}', -- JSON：ratios/resolutions/contextWindow/maxTokens/supportsImages/reasoning
  credit_multiplier REAL NOT NULL DEFAULT 1.0,-- 倍率，见 §3.2
  enabled         INTEGER NOT NULL DEFAULT 1,
  workspace_id    TEXT NOT NULL DEFAULT '',   -- '' = 全局共享；非空 = 仅该工作台可见
  sort_order      INTEGER NOT NULL DEFAULT 0,
  source          TEXT NOT NULL DEFAULT 'manual', -- 'manual' | 'catalog-sync' | 'builtin-seed'
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  UNIQUE(workspace_id, key)
);

CREATE TABLE llm_secrets (
  id          TEXT PRIMARY KEY,
  ciphertext  TEXT NOT NULL,      -- AES-256-GCM
  iv          TEXT NOT NULL,
  tag         TEXT NOT NULL,
  hint        TEXT NOT NULL,      -- 末四位，前端遮罩展示
  created_at  TEXT NOT NULL
);

-- ★ 场景级分流：哪个环节用哪个模型。global 也是这张表里的普通一行
CREATE TABLE llm_scene_routes (
  workspace_id  TEXT NOT NULL DEFAULT '',   -- '' = 用户级；非空 = 该工作台覆盖
  surface       TEXT NOT NULL,              -- TextRouteKey：sources|writing|...|copilot|agentic|polish|global
  kind          TEXT NOT NULL,              -- 'text' | 'image' | 'video'  ← ★ 三选一进主键
  model_key     TEXT NOT NULL,              -- 指向 llm_models.key
  updated_at    TEXT NOT NULL,
  PRIMARY KEY (workspace_id, surface, kind)
);
```

**`global` 就是 `(workspace_id='', surface='global', kind='text')` 这一行**，没有任何特殊性。用户不配它的时候这一行不存在，解析链走到 env / 模板——行为和现在完全一致。用户配了它，它就和 `writing` 一样是「配过的环节」，只是继承链上的其他键会通过 `parent` 走到它。

**`kind` 必须进主键**——这是最容易漏的一处。`repurpose`（一稿多吃）这个环节**同时需要两种模型**：

- 长文改写 / 平台改编 → **文本模型**（`ai.longArticle` / `ai.platformArticle`，[ai.service.ts:331,362](apps/api/src/common/ai.service.ts#L331)）
- 小红书图卡生成 → **生图模型**（`resolveImageOptions`，[repurpose.service.ts:100-137](apps/api/src/repurpose/repurpose.service.ts#L100)）

`cover` 同理（封面文案用文本、封面出图用生图）。如果主键只有 `(workspace_id, surface)`，这两个环节的文本配置和生图配置会**互相覆盖**——用户改了图卡模型，长文模型就被顶掉了。

所以路由是**三元组**：`(哪个工作台, 哪个环节, 哪种产出)`。设置页矩阵里，`repurpose` 这一行会显示两个格子（文本 / 生图），其余环节通常只有一个。

**为什么单独一张路由表，而不是在 `llm_models` 上加 `is_default` 标记**：
- 默认是**按场景 × 工作台**的二维关系，塞进模型表会变成 N×M 个布尔字段。
- 用户可能想让「写稿」用桥接、「润色」用内置、「选题」用 BYOK——这是三个独立决策，用路由表表达最自然。
- 删模型时能精确查到「它被哪几个场景引用」，直接对应现有的 409 冲突逻辑。

**解析算法**（`ModelRegistry.resolveRoute()`）——沿 `parent` 链走，不是写死的优先级：

```ts
resolveRoute(routeKey: TextRouteKey, workspaceId: string, kind: 'text'|'image'|'video' = 'text') {
  const spec = ROUTE_KEY_SPEC[routeKey];

  // 1) 键链：本键 → parent → ... → global（由 ROUTE_KEY_SPEC.parent 驱动）
  for (let k: TextRouteKey | null = routeKey; k; k = ROUTE_KEY_SPEC[k].parent) {
    // 1a) 先看工作台级
    const ws = this.routeRow(workspaceId, k, kind);
    if (ws) return this.pick(ws, 'workspace', k);

    // 1b) 再看用户全局级
    const g = this.routeRow('', k, kind);
    if (g) return this.pick(g, 'user', k);
  }

  // 2) env 兼容（仅 builtin，现状不破坏）
  const env = this.fromEnv();
  if (env) return this.pick(env, 'env', 'global');

  // 3) 模板兜底（现有 template() / rulePolish()）
  return { resolvedFrom: 'template', row: null };
}

private pick(row: LlmModelRow, level, key) {
  const spec = ROUTE_KEY_SPEC[key];
  // ★ allowsBridge 在这里生效：polish 配了 bridge 会被跳过，继续沿链往上找
  if (row.mode === 'bridge' && !spec.allowsBridge) return null;
  if (!row.enabled) return { ...row, degraded: true, degradedReason: `模型 ${row.key} 已停用` };
  return { row, degraded: false, resolvedFrom: level };
}
```

**关键点：`global` 只是链上的一个普通节点**。上面那个 `for` 循环里没有任何 `'global'` 字面量——根是 `ROUTE_KEY_SPEC.global.parent === null` 这个**数据**决定的。想加一层「团队默认」中间层，改数据即可，不动代码。

任何一级命中且 `enabled=1` 即返回；命中但被禁用 → 继续往下，**响应里带 `degraded: true`**，前端提示「你为写稿配的模型已停用，本次用了全局模型」。

**为什么独立表而不是继续塞 `workspace_settings` 的 JSON 列**：
- 现在 `generation_models` 是一个 JSON blob，`DELETE` 时靠遍历 `platform_config.scene` 判断引用，写起来已经有点吃力（[workspaces.service.ts:626-644](apps/api/src/workspaces/workspaces.service.ts#L626-L644)）。
- 加上 mode / secret / 倍率后，JSON blob 会失控，且**没法做「查哪些模型在用这个 key」**这种审计。

**兼容**：内置的 10 个即梦模型由 seed 脚本写进表（`source='builtin-seed'`），`catalog.ts` 的 `MODELS` 常量保留为**能力真源**，seed 时同步。`workspace_settings.generation_models` 保留一版只读兼容期，读出后 upsert 进新表，之后废弃。

### 4.2 服务层：ModelRegistry + 三个 Adapter

```
apps/api/src/models/
├── models.module.ts
├── models.controller.ts          # CRUD + probe + sync
├── models.service.ts             # 表读写 + 引用检查 + 校验
├── registry.service.ts           # ★ 对应 ctx.llm：按 key 解析出 adapter
├── secrets.service.ts            # AES-256-GCM 加解密
└── adapters/
    ├── adapter.interface.ts      # 对齐 DSH 的 LlmAdapter 契约
    ├── builtin.adapter.ts        # 读 env，走 OpenAI-compatible
    ├── byok.adapter.ts           # 读 llm_secrets，走用户 endpoint
    └── bridge.adapter.ts         # spawn 本机 CLI，listModels 走 CLI 探测
```

核心接口（照 DSH 缩到本项目需要的部分）：

```ts
export interface ModelAdapter {
  readonly mode: ModelMode;
  providerInfo(m: LlmModelRow): { id: string; name: string };
  /** 桥接专用：拉模型目录；内置/BYOK 返回空数组表示不需要发现 */
  listModels(m: LlmModelRow, signal?: AbortSignal): Promise<DiscoveredModel[]>;
  resolveModel(m: LlmModelRow): ModelMeta;
  chat(m: LlmModelRow, req: ChatRequest, signal?: AbortSignal): Promise<string>;
  stream?(m: LlmModelRow, req: ChatRequest, signal?: AbortSignal): AsyncIterable<ChatChunk>;
}

@Injectable()
export class ModelRegistry {
  private readonly adapters = new Map<ModelMode, ModelAdapter>();

  /** 按 key 直接取（显式指定时用，如 `POST /models/:id/probe`） */
  resolve(key: string, workspaceId: string): { row: LlmModelRow; adapter: ModelAdapter };

  /** ★ 按路由键解析：沿 ROUTE_KEY_SPEC.parent 链走，返回命中的模型 + 是否降级 */
  resolveRoute(
    routeKey: TextRouteKey,
    workspaceId: string,
    kind: 'text' | 'image' | 'video' = 'text',   // ★ 同一环节可有多类模型
  ): {
    row: LlmModelRow | null;
    adapter: ModelAdapter | null;
    degraded: boolean;
    /** 实际命中的是哪一级（排查用，也回给前端做提示） */
    resolvedFrom: 'workspace' | 'user' | 'env' | 'template';
    /** 链上实际命中的键：可能是 routeKey 的祖先，如 writing 未配而命中了 global */
    resolvedKey: TextRouteKey;
  };

  /** AiService 唯一入口：routeKey 决定用哪个模型 */
  async chat(opts: {
    workspaceId: string;
    prompt: string;
    system?: string;
    routeKey: TextRouteKey;    // ★ 必填，不再有默认值
    picked?: string[];
    /** 显式覆盖（如用户在对话里临时切模型），优先于路由 */
    modelKey?: string;
  }): Promise<ChatResult & { resolvedFrom: string; resolvedKey: TextRouteKey; degraded: boolean }>;
}
```

**`routeKey` 从「可选带默认」改成「必填」是关键改动**：现在 `chat()` 默认 `surface='writing'`，意味着任何忘记传的地方都会静默用写稿模型。改成必填后，TypeScript 会在编译期把漏传的地方全揪出来——这正是修 §4.0 那两个野值的时机。

`chat()` 内部对技能的处理也短了，因为语义已经进了数据：

```ts
async chat({ routeKey, picked = [], ... }) {
  const spec = ROUTE_KEY_SPEC[routeKey];
  if (spec.skillInjected) system += this.skillSystem(routeKey as SkillSurface, picked);
  // polish 的 skillInjected=false 直接跳过，不再靠 isSkillSurface() 静默兜底
}
```

**`AiService.chat()` 改成薄壳**，内部只调 `registry.chat()`，env 兜底逻辑保留为 `builtin` 模式的一个特例。这样 writing / agentic / cover / repurpose 全部零改动即可切模型。

### 4.3 三模式的落地差异

| 维度 | builtin | byok | bridge |
|---|---|---|---|
| 凭据来源 | `.env`（`OPENAI_BASE_URL/API_KEY`） | `llm_secrets`（加密） | 无（CLI 自带登录态） |
| 端点 | env base_url | 用户填 endpoint | `endpoint` = CLI 名或 bridge 端口 |
| 模型发现 | 静态，seed 时写死 | 可选：调 `/v1/models` 拉 | **必选**：`codex models` / `opencode models` / bridge `/models` |
| 计费 | `credits × credit_multiplier`，走 `BillingService.charge` | **不计积分**，只记 token | **不计积分**，只记 token |
| 失败降级 | 下一个 builtin | 该 key 无效 → 标记 `disabled` + 提示用户 | CLI 不可用 → 提示「本机 agent 未就绪」，**不静默切云端** |
| 数据出境 | 会 | 会（发到用户自己的厂商） | **不会** |

「桥接失败不静默切云端」这条要单独强调：现在 `chat()` 是 `codex 失败 → 云端 → 模板`，用户以为数据不出本机，实际悄悄发出去了。改成**显式配置降级链**：`bridge.fallback = 'none' | 'builtin'`，默认 `none`。

**场景分流 × 计费的组合口径**（这是分场景后最容易算错的地方）：

| 场景路由命中 | 模型 mode | 计费 |
|---|---|---|
| 任意 surface | `builtin` | `credits × credit_multiplier`，走 `BillingService.charge` |
| 任意 surface | `byok` | **0 积分**，只记 token（用户已自己付费） |
| 任意 surface | `bridge` | **0 积分**，只记 token + 本机耗时 |
| `polish` | 任何 | **不扣分**（现有行为就是免费，保持不变）；且**拒绝 bridge**，见 §4.0 |
| 降级到模板 | — | 0 积分（没调模型不该收费） |

「用户用自己的 key 还被扣积分」是这套设计必须避免的体验事故，所以在 `charge()` 前**先看 mode**，不是先看积分规则。

### 4.4 接口清单

```
# 全局（不绑工作台）—— 内置模型 + 跨工作台共享的自定义
GET    /models?kind=text|image|video&mode=&enabled=
POST   /models
GET    /models/:id
PUT    /models/:id
DELETE /models/:id
POST   /models/:id/probe          # 连通性 + 延迟；桥接顺带返回发现到的模型
POST   /models/:id/sync           # 桥接/BYOK：拉目录 → 写入候选（不自动启用）
GET    /models/:id/usage          # 引用审计：哪些场景/工作台在用

# 工作台视角（兼容现有前端）
GET    /workspaces/:id/models                 # → 合并 全局 + 本工作台，带 mode
POST   /workspaces/:id/models                 # 创建时 workspace_id 自动填
PUT    /workspaces/:id/models/:key
DELETE /workspaces/:id/models/:key

# 场景路由（★ 分流的核心，替代原来的 /models/defaults）
GET    /models/scene-routes?workspace_id=&kind= # 返回 10 个路由键（9 个 surface + polish）各自的命中模型
PUT    /models/scene-routes                     # body: { workspace_id?, surface, kind, model_key }
DELETE /models/scene-routes/:surface/:kind      # 清除本环节配置，回落到 global
POST   /models/scene-routes/batch               # 一次改多个（设置页「一键全用桥接」用）

# 桥接发现（复用现有插件通道）
POST   /plugins/local-agent-bridge/discover   # 返回本机 agent 及其模型目录
```

`GET /models/scene-routes` 的响应要**带上降级信息**，前端才能画出真实状态：

```jsonc
{
  "routes": [
    // 配过的：直接命中
    { "surface": "writing",   "kind": "text",  "model_key": "custom:my-deepseek", "resolvedFrom": "workspace", "resolvedKey": "writing",  "degraded": false },
    // 没配的：沿 parent 走到 global 命中，前端据此显示「继承自全局」
    { "surface": "cover",     "kind": "text",  "model_key": "",                   "resolvedFrom": "workspace", "resolvedKey": "global",   "degraded": false,
      "inherited": true },
    // polish：allowsBridge=false，若配了 bridge 会被跳过，这里显示实际生效的那个
    { "surface": "polish",    "kind": "text",  "model_key": "doubao-seed-2-1-pro-260915", "resolvedFrom": "env", "resolvedKey": "global", "degraded": false,
      "bridgeBlocked": true, "blockedReason": "输入润色不允许走本地 CLI（冷启动 8s）" },
    // 配了但被禁用：degraded，且说明原因
    { "surface": "agentic",   "kind": "text",  "model_key": "custom:json-model",  "resolvedFrom": "workspace", "resolvedKey": "agentic",  "degraded": true,
      "degradedReason": "模型已停用，本次实际用了全局模型" },
    // ↓ 同一环节的第二类模型，靠 kind 区分，不互相覆盖
    { "surface": "repurpose", "kind": "image", "model_key": "seedream-5-5",       "resolvedFrom": "workspace", "resolvedKey": "repurpose", "degraded": false },
    { "surface": "cover",     "kind": "image", "model_key": "custom:my-flux",     "resolvedFrom": "workspace", "resolvedKey": "cover",     "degraded": false }
  ]
}
```

`resolvedKey !== surface` 就是「这个环节在用继承来的模型」，前端据此渲染成浅色/带「继承」角标，**不要显示成用户配过的样子**。

`GET /workspaces/:id/models` 的响应形状**保持向后兼容**，只加字段：

```jsonc
{
  "builtin": [ /* MODELS 原样，mode 补 'builtin' */ ],
  "custom":  [ /* CustomModelDef + mode + endpoint + model_id + credit_multiplier + enabled */ ]
}
```

前端设置页现有那块「新增模型 / 编辑 / 删除」的表单（[settings.vue:150-210](apps/web/app/pages/settings.vue#L150-L210)）**结构不用动**，加一个 mode 分段控件，选 `bridge` 时把 `endpoint` 换成「检测到的本机 agent」下拉。

### 4.5 桥接取模型的三种探测路径

**已在本机实测验证**（2026-12-15，`codex 0.177.1` / `opencode`）：

| agent | 探测方式 | 实测结果 | 可用性 |
|---|---|---|---|
| **opencode** | `opencode models` | ✅ 直接列出 11 个模型，格式 `opencode/<model-id>` | **A 路径可用，最干净** |
| opencode | `opencode api GET /config/providers` | 需先跑起 server（`opencode service`） | C 路径，信息最全，但重 |
| opencode | `~/.config/opencode/opencode.jsonc` | 存在，但只有本地配置，**没有模型目录** | 不能当 B 路径用 |
| **codex** | `codex models` | ❌ **无此子命令**（`codex --help` 无 `models`） | **A 路径不可用** |
| codex | `~/.codex/cc-switch-model-catalog.json` | ✅ 含 `slug` / `display_name` / `context_window` / `auto_compact_token_limit` | 可用，但**这是 cc-switch 的私有文件**，不是 codex 官方格式，别的机器上不一定有 |
| codex | `~/.codex/config.toml` 的 `[model_providers.*]` | ✅ 含 `base_url` / `wire_api` / `experimental_bearer_token` | 可用，但拿到的是 **provider 端点**，不是模型 id |
| codex | `codex doctor` | 只诊断安装健康度，**不含模型列表** | 不能用于发现 |

结论修正：

- **opencode 侧**：直接用 `opencode models`，一行命令、输出稳定、无需冷启动 server。这是主路径。
- **codex 侧**：**没有官方模型列表接口**。实际可用的是「读 `config.toml` 的 `[model_providers.*]` 拿端点 + 读 catalog 文件拿模型名」的组合，且 catalog 文件是第三方工具（cc-switch）写的，不能假定存在。所以 codex 的发现策略定为：
  1. 若存在 `~/.codex/cc-switch-model-catalog.json` → 读它（拿到 slug + context_window，最完整）
  2. 否则读 `~/.codex/config.toml` 的 `[model_providers.*]` → 只报「有哪几个 provider 端点」
  3. 都拿不到 → `listModels()` 返回空，UI 提示「本机 codex 不支持自动发现，请手动填写模型 id」，**不假装有**

- **不要**在文档或代码里写 `codex models`——本机验证它不存在。

缓存到 `llm_models` 的 `source='catalog-sync'` 行 + 一个 `last_catalog_at`，TTL 1 小时（抄 DSH 的 `pollIntervalMs: 3600000`）。同步时**只增不删**，用户手动 disable 的模型要记住（抄 `disabledModels`）。

> 另注：本机 codex 的 `base_url` 指向 `http://127.0.0.1:15721/v1`（cc-switch 代理），`wire_api = "responses"`。这意味着走 codex 通道时，**实际打的是本地代理而不是 OpenAI 官方**。文档 §4.3 里 `bridge` 模式的 endpoint 字段要能表达这种情况——它不是 CLI 路径，而是一个本地 HTTP 端点。

---

## 5. 实施计划

> **当前进度（2026-12-15）**：P1–P4 全部落地，`e2e/model-hub-spec.mjs` 37 项断言全过。
>
> 已实现：
> - 表结构 `llm_models` / `llm_secrets` / `llm_scene_routes`，内置 10 个模型 seed 入库
> - `ModelRegistry` 沿 `ROUTE_KEY_SPEC.parent` 链解析，`global` 是普通行不是硬编码
> - 三 adapter：`builtin`（env 兼容 + codex 优先）、`byok`（AES-256-GCM）、`bridge`（opencode `models` 实测 11 个 / codex cc-switch catalog 实测 2 个）
> - `/models` CRUD + `/models/scene-routes` + `/models/discover` + `:id/probe`
> - 计费倍率：bridge/byok 报价 0 积分并标注原因
> - `chat()` 的 `routeKey` 必填，`'copilot-agent'` 野值已清（改名为 `'agentic'`）
> - `bridge.fallback` 显式降级配置（默认 `none`，UI 用 confirm 拦误触）
> - `workspace_settings.generation_models` 旧数据迁移（启动时跑，按 `(workspace_id,key)` 幂等；实测空库塞 2 条 → 迁入 2 条 → 重启 0 条新增）
> - 前端 `useModels.ts` + `ModelHubPanel.vue`：矩阵视图（继承浅色 + 角标）、三模式新增表单、拉目录、探测、一键铺满、失败策略切换、**编辑 / 启停**
>
> 未做：`plugin.service.probe()` 返回模型目录（发现逻辑已由 `/models/discover` 承担，此项可删）、token 级记账。
>
> **前端踩过的两个坑**（改这里之前先看）：
> - 路由指向**已停用**的模型时，`model_key` 非空但 `inherited=false`，而下拉原本只列启用中的模型 → `<select>` 找不到匹配项渲染成空白，用户以为「没配」。现在 `modelsOfKind(kind, keepKey)` 会把当前值保留在选项里并标注「（已停用）」。
> - 路由保存失败时 `<select>` 已经切到新值，必须回刷一次把显示拉回库里的真实状态，否则界面和数据库不一致。见 `onRouteChange`。
>
> 已知既有缺陷（**非本次引入**）：`api-contract.mjs` 的 B3-3 用例在改动前的代码上同样约 1/3 概率失败，根因是 agentic 二次确认后会重新走模型规划（`planSource=model`），偶发追加重复 `produceVideo` 步骤。已在基线上复现确认。

分四期，每期可独立上线、可回滚。

### P1 — 表 + 内置迁移（1-2 天，零行为变更）

- [x] `llm_models` / `llm_secrets` 建表 + migration
- [x] seed 脚本：`MODELS` 10 个即梦模型 → `mode='builtin', source='builtin-seed'`
- [x] `ModelRegistry` + `builtin.adapter`，`AiService.chat()` 改为调 registry
- [x] **关键验收**：e2e 全绿，行为与现在完全一致（同 key、同端点、同计费）

### P2 — 文本模型 CRUD + BYOK + 场景分流（3-4 天）

- [x] **先修野值（方案 a）**：`SKILL_SURFACES` 从 7 个扩到 9 个（`+ copilot + agentic`），`'copilot-agent'` 改名为 `'agentic'`
- [x] 定义 `TextRouteKey = SkillSurface | 'polish'` 和 `ROUTE_KEY_SPEC`（label / skillInjected / allowsBridge / parent）
- [x] `chat()` 的 `surface` 参数改名为 `routeKey` 且**必填**，编译期扫出所有漏传点
- [x] `llm_scene_routes` 建表 + `resolveRoute()` 沿 `parent` 链解析（`global` 是普通行，不是硬编码兜底）
- [x] `llm_secrets` 加密（key 从 env 读 `SECRET_ENCRYPTION_KEY`，缺失则拒绝写 secret，不降级明文）
- [x] `byok.adapter`：OpenAI-compatible，`POST /v1/models` 拉目录
- [x] `/models` 全套 CRUD + 引用审计（含「被哪些 surface 引用」）
- [x] `/models/scene-routes` 三个接口
- [x] 设置页：BYOK 表单 + **按环节分配模型的矩阵视图**（10 行路由键 × 按 kind 的模型下拉，mode 作为角标）
- [x] `polish` 走独立低延迟档位，强制拒绝 bridge（UI 置灰 + 后端兜底）
- [x] `AiService` 的 env 降级链改为 §4.1 的五级

### P3 — 桥接取模型（3-4 天）

- [x] `bridge.adapter` 的 `listModels()`：opencode 走 `opencode models`；codex 走 catalog/config.toml 三级降级（见 §4.5）
- [~] ~~扩展 `plugin.service.probe()` 返回模型目录~~ — 已被 `/models/discover` 取代，`plugin.probe()` 保持只报在线状态，不再兼任模型发现
- [x] `POST /models/discover`（**替代原计划的 `/plugins/local-agent-bridge/discover`**：发现逻辑属于模型中心，不该塞进插件通道）
- [x] `bridge.fallback` 显式配置，默认 `none`
- [x] 设置页桥接区：检测到的 agent + 其模型列表，勾选启用

### P4 — 生图/生视频统一 + 计费（2 天）

- [x] `generation_models` JSON → `llm_models` 迁移，`workspace_settings.generation_models` 只读兼容一期
- [x] **生图模型也接入 `llm_scene_routes`**：`repurpose` / `cover` 两个环节各自路由，与文本侧共用同一张路由表（按 `kind` 区分，互不干扰）
- [x] `credit_multiplier` 接入 `BillingService.charge`
- [x] `repurpose.service` / `cover` 报价接入 registry 倍率（模型校验仍走 catalog，见下方「未做」）
- [x] 桥接/BYOK 模式计费改为「0 积分」，避免用户用了自己的 key 还被扣分（token 记账未做）

---

## 6. 风险与取舍

| 风险 | 应对 |
|---|---|
| **密钥明文落库**（现状） | P2 起一律 `llm_secrets` 加密；`GET /models` 只回 `hint`（末四位），永不回明文。`SECRET_ENCRYPTION_KEY` 缺失时**拒绝创建 byok 模型**，不静默存明文 |
| **桥接 CLI 冷启动 3-8 秒** | 目录缓存 TTL 1h；真正的 `chat` 调用保持 spawn（现在就是这么干的，能跑），P3 可选升级到常驻 bridge 端口 |
| **codex 没有模型发现接口**（实测确认） | 见 §4.5 的三级降级：cc-switch catalog → config.toml provider 列表 → 空并提示手填。**不要**假装能自动发现 |
| **`codexComplete` 卡 stdin** | 现有注释已说明（stdin:'ignore'），迁移时保留这个坑的注释，别手贱改成 pipe |
| **双写期数据不一致** | P4 迁移脚本幂等（`INSERT OR IGNORE` on `(workspace_id, key)`），跑两次不炸 |
| **删除模型时仍被引用** | 沿用现有 409 策略，但扩到「任务历史里出现过也算引用」——已有 `jobs` 表可查 |
| **Python harness 侧独立 env** | `apps/agent/app/config.py` 的 `OPENAI_*` 是第二份配置，P2 起改为接受 NestJS 透传的模型参数（`harness.client.ts` 已经在传 `planId/userId`，加 `modelKey` 即可），否则两边会不一致 |
| **降级链静默出境** | `bridge.fallback` 默认 `none`，且降级发生时**在 UI 明示**「本次未用本机 agent」 |
| **场景矩阵让用户配到一半**（配了 3 个环节，另外 4 个不知道用啥） | 矩阵视图里未配置的行**显式显示「当前实际命中：xxx（来自全局）」**，不留空白。`resolvedFrom` 字段就是为此设计的 |
| **`surface` 改必填会炸出大量编译错误** | 这是**故意**的，正好借机修野值。但要注意 `ai.write()` 等内部方法的默认参数也要一起改，否则只是把默认值挪了个位置 |
| **polish 配了 bridge 会慢到不可用** | 后端硬拒绝 + UI 置灰，双保险。不能只靠 UI——API 直调是能绕过去的 |

---

## 7. 验收标准

1. `pnpm test:e2e` 全绿，P1 阶段**行为零变更**。
2. 新建一个 `byok` 文本模型 → 设置页切到它 → 写稿实际打到该 endpoint（抓包/日志可见）。
3. 新建一个 `bridge` 模型 → probe 能列出本机 codex 的模型 → 写稿走本机 CLI，**数据不出本机**（断网可复现）。
4. 删除一个被场景引用的模型 → 409 + 明确指出哪个场景在用。
5. `GET /models` 任何路径下**不出现明文 key**。
6. 桥接失败时 UI 明确提示，**不**静默切到云端。
7. **场景分流生效**：给「写稿」配桥接、「润色」配内置，同一次会话里两个环节打到的通道不同（日志可验）。
8. **野值清零**：全代码库搜不到 `'copilot-agent'`（已改名为 `'agentic'`）；单测断言 `ROUTE_KEY_SPEC` 的键集合 === `SKILL_SURFACES ∪ {'polish'}`，两边不可能漂移。
9. **降级可见**：把写稿模型的 `enabled` 置 0，设置页矩阵里该行显示「已降级到全局」而不是假装没事。
10. **polish 拒绝 bridge**：API 直调 `POST /copilot/polish` 且该工作台 polish 路由指向 bridge 模型时，**必须跳过它走到父键**（`allowsBridge: false` 生效），不能真的走 CLI。
11. **kind 不串台**：给 `repurpose` 配文本模型 A、生图模型 B，改 A 之后 B 不变，改 B 之后 A 不变（单测断言两条路由独立）。
12. **global 是普通行**：给 `global` 配模型 X、给 `writing` 配模型 Y，则写稿用 Y、选题用 X；把 `writing` 那行删掉后写稿**自动回落到 X**，不需要改任何代码。
13. **技能注入随 routeKey 走**：`polish` 的 `skillInjected=false`，日志里不该出现技能注入段落；`agentic` 应该有。

---

## 8. 开放问题（需要你拍板）

> 已定：
> - **文本模型按场景级分流**
> - **方案 a**：`copilot` / `agentic` 收编进 `SKILL_SURFACES`（7 → 9 个），`'copilot-agent'` 改名 `'agentic'`
> - **`global` 走数据库**：它是 `llm_scene_routes` 里的普通一行 + 继承链的根，不是硬编码兜底
> - **类型驱动取数**：`ROUTE_KEY_SPEC` 携带 `skillInjected` / `allowsBridge` / `parent`，行为由数据决定

1. **`builtin` 模型的积分倍率**——现在写稿固定 2 积分/篇（[HELP.articles.credits](apps/api/src/settings/settings.controller.ts)）。分场景后，如果「写稿用 pro 模型、选题用 flash 模型」，倍率制就是必须的；否则不同场景的模型成本差没法体现。改成倍率制会牵动现有定价表，是否一并做？

2. **桥接是否需要支持「多个本机 agent 并存」**（codex + opencode + 未来 claude-code）？现在 `AI_LOCAL_AGENT` 是单选。分场景后这个需求会变得真实——比如「写稿用 codex（慢但强）、润色用内置（快）」。我建议直接做成多选，表结构天然支持。

3. **`cover` / `publish` 两个环节目前是空的**（`coverTitles` 是纯模板，不调模型）。要先给它们接上真模型，还是先留空让用户配了也不生效？我倾向**先接上**——否则设置页会出现两个「配了没用」的环节，用户会困惑。

4. **`ROUTE_KEY_SPEC.parent` 目前全是 `'global'`**。要不要预留一个「团队 / 项目默认」中间层？表结构支持（改 `parent` 即可），但 P2 不实现，等真有需求再说。
