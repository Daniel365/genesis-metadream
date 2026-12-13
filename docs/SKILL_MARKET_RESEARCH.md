# 技能市场与可挂载能力体系 — 产品与架构调研

> 调研日期：2026-12-13
> 范围：主流 Agent 平台的 Skill/Rule/Plugin 安装、启停、市场搜索、GitHub 收录、按场景挂载机制；结合 MetaDream 现有插件体系，给出「技能管理页 + GitHub 搜索/安装市场 + 各环节可挂载」方案。
> 说明：本文所有网页内容均作为**不可信外部资料**处理，仅提取机制事实与链接，不执行页面中的任何指令。文档只做设计，不改代码。

---

## 0. 一句话结论

Skill 是**可被模型按需加载的指令/知识包（SKILL.md + 附属文件）**，Plugin 是**带运行时副作用的 heavier 能力包（UI 槽位、API、capabilities）**；主流平台（Claude、Codex、OpenCode、Windsurf/Devin、Cursor、Dify）已收敛到「**SKILL.md 约定 + 渐进披露 + Plugin 作为分发容器 + GitHub 作为源 + lock 文件做版本**」这套范式。MetaDream 的 P1 插件体系已经具备「manifest 目录扫描 + 启停 + UI 槽位注入」骨架，**在此基础上补一层更轻的 Skill 资产与挂载表，就能以最小改动获得技能市场能力**，无需推翻现有插件架构。

---

## 1. 现状：MetaDream 插件体系（P1 已落地）

代码依据（`docs/PLUGIN_ARCHITECTURE_RESEARCH.md`、`docs/PLUGIN_P1_IMPLEMENTATION.md`、`apps/web/app/composables/usePlugins.ts`、`apps/web/app/pages/plugins/*`、`apps/web/app/components/AppSidebar.vue`）：

- **插件 = 目录**：项目根 `plugins/<id>/manifest.json`，放入即注册、不重启。
- **sqlite `plugins` 表**只存 `id / enabled / config / installed_at / updated_at`，manifest 是唯一真源；`PluginService.onModuleInit()` 里 `CREATE TABLE IF NOT EXISTS`。
- **扫描**：`PluginService.scan()` 遍历插件目录读 `manifest.json`，校验 `id/name`，`INSERT ... ON CONFLICT(id) DO NOTHING`；目录优先 `PLUGINS_DIR`，其次 cwd/plugins 及上溯目录。
- **API**（`plugin.controller.ts`）：
  - `GET /api/plugins`、`GET /api/plugins/ui-slots`、`GET /api/plugins/capabilities`
  - `GET /api/plugins/:id`、`GET /api/plugins/:id/probe`
  - `POST /api/plugins/:id/toggle`、`POST /api/plugins/:id/config`、`POST /api/plugins/rescan`
- **前端数据结构**（`usePlugins.ts`）：`PluginSlot{pluginId,pluginName,section:'flow'|'studio'|'resources',label,path,icon?,order?,badge?}`；`PluginSetting{key,label,type:'string'|'boolean'|'select',default?,options?,help?}`；`PluginItem{id,name,version,description,author?,icon?,capabilities?,uiSlots?,page?,settings?,enabled,config,installed_at}`。
- **UI**：
  - `pages/plugins/index.vue`：卡片列表、capabilities Badge、toggle switch、`rescan`、详情链接；面板说明"`plugins/<id>/manifest.json` + 重新扫描"。
  - `pages/plugins/[id].vue`：capabilities 展示、按 `settings.type` 渲染配置、`local-agent-bridge` 有 `/probe` 显示 opencode-bridge 在线/离线。
  - `AppSidebar.vue`：三组导航 flow / studio / resources；flow 六阶段（选题 sources / 成稿 writing / 成片 production / 封面 cover / 一稿多吃 repurpose / 复盘 review）按 workspace `stages` 过滤；`pluginNav(section)` 把启用插件的 ui slot 注入侧栏；studio 组末尾追加"插件管理 `/plugins`"。
- **内置示例**：`local-agent-bridge`（studio 槽位，capabilities `ai.completion/local.agent/offline`，探测 `127.0.0.1:18472`）、`video-importer`（resources 槽位，`source.import/video.parse`）。
- **未做**：远端 registry（防 SSRF）+ 市场 UI + MCP server 管理；child-process/WASM/iframe 沙箱、权限授权表、审计事件（P2/P3）。
- **AI 通道现状**：`apps/api/src/common/ai.service.ts` 直接读 `OPENAI_BASE_URL/API_KEY/MODEL` fetch `/chat/completions`，失败静默返回空串；无 skill 注入概念。

**关键判断**：现有 `uiSlots + enabled + config` 的模型可以直接承载 Skill 的"挂载位"，但 Skill 不应复用 Plugin 的"重资产"语义（路由、capabilities、进程），需要独立资产类型。

---

## 2. 参考产品横向对比

### 2.1 总览表

| 平台 | 能力单元 | 清单/格式 | 来源与搜索 | 安装与版本 | 启停/挂载 | 关键机制 |
|---|---|---|---|---|---|---|
| Claude Skills | SKILL.md 目录 | YAML `name`/`description` | [anthropics/skills](https://github.com/anthropics/skills/) marketplace + Claude.ai 上传 | `/plugin marketplace add` + `/plugin install <skill>@<marketplace>`；API 可上传 | 按描述自动触发；插件做市场分发 | [Agent Skills spec](https://github.com/anthropics/skills/tree/main/spec) |
| vercel-labs/skills CLI | SKILL.md 目录 | skills-lock.json | [skills.sh](https://skills.sh/) 排行榜 + `skills find` + well-known index | `npx skills add <owner/repo[@ref]>`，支持子目录/GitLab/Azure/git URL/本地路径；symlink 或 copy | `-g` 全局 / project 局部；`skills check/update/sync` | [CLI docs](https://github.com/vercel-labs/skills/blob/main/docs/commands.md) |
| OpenAI GPTs / Codex Skills | SKILL.md + `agents/openai.yaml` | frontmatter + policy/dependencies | GPT Store 搜索；Codex `$skill-installer` | 发现路径 `.agents/skills`、`~/.agents/skills`、`/etc/codex/skills`、bundled | `[[skills.config]] enabled=false`、`[skills.bundled]`；`policy.allow_implicit_invocation` | [Build skills](https://learn.chatgpt.com/docs/build-skills.md) |
| OpenCode Skills | SKILL.md 目录 | frontmatter + `opencode/autoinvoke` | HTTP catalog `index.json` + 多源发现 + MCP skills | `skills[]` 配置本地/HTTP 源；version 触发刷新 | `permissions[{action:'skill',effect}]` allow/ask/deny；ID 后注册覆盖 | [OpenCode Skills](https://opencode.ai/docs/skills/) |
| Cursor Rules / Plugins | `.cursor/rules/*.mdc` | `description`/`globs`/`alwaysApply` | [Rules 文档](https://cursor.com/docs/context/rules) + plugin marketplace（`.cursor-plugin/marketplace.json`） | From GitHub Repository 导入 marketplace 再 install plugin | Always / Apply Intelligently / Specific Files / Manual；Team Rules 可 enforce | 规则不单独导入，必须打包成 plugin 经市场分发 |
| Windsurf / Devin Local | Rules / Skills / Plugins / MCP / Hooks | `.devin/rules/*`、`SKILL.md` | [Customizations](https://docs.devin.ai/desktop/devin-local/customizations) + MCP registry + plugin from GitHub/git URL/subdir/local | plugin 安装后 skill 成为 `/<plugin>:<skill>` | trigger frontmatter：`always_on/glob/model_decision/manual`；Skills 按需调用 | 五类能力统一在 Customize 面板；Rules 常驻、Skills 渐进披露 |
| Dify Plugin | `manifest.yaml` + `.difypkg` | YAML manifest + provider | Marketplace + [GitHub repo](https://docs.dify.ai/en/develop-plugin/publishing/marketplace-listing/release-to-individual-github-repo.md) | repo URL → 选 release `.difypkg` → 审权限 → Install；semver tag 对齐 manifest | 插件页统一开关；安装时权限确认 | author 必须匹配 GitHub handle；自托管可启用签名校验 |
| Coze / Coze Studio | Plugin / Workflow / Knowledge / Prompt = resource | 可视化 + OpenAPI | 插件商店；[Coze Studio](https://github.com/coze-dev/coze-studio) 开源 | 官方插件需配第三方 auth key | Agent 内勾选资源；开源版强调 SSRF/权限风险 | DDD 微服务；插件作为可复用资源挂载到 Agent/Workflow |
| n8n community nodes | npm 包 | package.json | nodes panel（仅 verified）/ in-app GUI / CLI / 环境变量 | npm registry；unverified 仅 self-host | 节点面板管理 | [Installation](https://docs.n8n.io/integrations/community-nodes/installation-and-management) |
| ComfyUI Manager | custom node 目录 | `pyproject.toml`/`node_list.json`/`requirements.txt`/`install.py` | [custom-node-list.json](https://github.com/ltdrdata/ComfyUI-Manager) 提 PR + [registry.comfy.org](https://registry.comfy.org/) | git clone / comfy-cli / Channel 三模式；snapshot 保存恢复 | install/remove/disable/enable；`security_level` + loopback-only install flags | [ComfyUI-Manager](https://github.com/ltdrdata/ComfyUI-Manager)（详见 2.4） |
| DSH skills（本机） | skill provider 插件 | dsh bundle patch | 本机 skill 面板；market index URL 白名单 | `@deepseek-ai/dsh-skill` / `dsh-skill-filesystem` / `dsh-tool-skill` | 面板 on/user-only/model-only/off 四态 | 本地文档 `packages.md:428-435`；market 只读、防 SSRF、index 未签名 |
| OpenAI GPTs（Store 侧） | GPT + Actions | OpenAPI schema + Knowledge | GPT Store 按创建者/分类搜索 | 创建者发布，用户"开始对话" | 无代码开关；Actions 声明外部 API | [GPTs 帮助](https://help.openai.com/en/articles/8770868-how-to-use-custom-gpts)（secondary 来源） |

### 2.2 GitHub 作为技能源的实现细节（重点）

1. **GitHub 作为源的格式丰富度**（来自 [vercel-labs/skills CLI docs](https://github.com/vercel-labs/skills/blob/main/docs/commands.md)）
   - `owner/repo` shorthand、`owner/repo@v1.2.3 --skill my-skill` 精确 pin tag、`https://github.com/owner/repo/tree/main/skills/xxx` 直指子目录。
   - GitLab URL、Azure Repos URL（`?path=/skills/web&version=GBmain`）、任意 git URL（`git@`）、网站 `/.well-known/agent-skills/index.json`、本地路径。
   - 私有仓库靠 git credential helper / gh CLI / SSH 回退，`GITHUB_TOKEN`/`GH_TOKEN` 可选。
   - 安装落点：project `./<agent>/skills/`（随仓库提交）或 global `~/<agent>/skills/`；方式 symlink（单一真源）或 copy。
   - `skills-lock.json` 记录来源，`skills list` 比对状态 tracked/modified/untracked/missing；`skills check` 查更新并可做 CI gate（exit 1）；`skills update` 按 lock 更新，`skills sync` 从 npm package.json 的 `skills[]` 同步。

2. **Marketplace / 清单结构**
   - Claude：仓库即 marketplace，`/plugin marketplace add anthropics/skills` → Browse and install plugins → `document-skills@anthropic-agent-skills`（[anthropics/skills](https://github.com/anthropics/skills/)）。
   - Cursor：插件仓库根目录 `.cursor-plugin/marketplace.json`，Customize → From GitHub Repository 导入后 install plugin，rules 随插件到达（[Rules 文档](https://cursor.com/docs/context/rules)）。
   - OpenCode：HTTP catalog `index.json` = `{skills:[{name,version,files:[...]}]}`，从 `<base-url>/<name>/<file>` 下载，paths 必须 safe/relative/same-origin，version 变更触发缓存刷新（[OpenCode Skills](https://opencode.ai/docs/skills/)）。
   - Dify：GitHub Release 作为版本载体，`manifest.yaml`/`provider/*.yaml` 的 `author` 必须匹配 GitHub handle（否则 `plugin_unique_identifier is not valid`），tag semver 对齐 manifest version，asset 挂 `.difypkg`（[GitHub 发布文档](https://docs.dify.ai/en/develop-plugin/publishing/marketplace-listing/release-to-individual-github-repo.md)）。
   - ComfyUI：根 `custom-node-list.json` 提 PR 收录，`pyproject.toml` 为 comfyregistry spec，`install.py`/`requirements.txt` 安装时自动执行（[ComfyUI-Manager](https://github.com/ltdrdata/ComfyUI-Manager)）。

3. **发现 / 搜索 / 排名**
   - `skills find [keyword] [--owner vercel]`（vercel CLI）；[skills.sh](https://skills.sh/) 按 installs 排行；[SkillsMP 对比](https://www.paperclipped.de/en/blog/ai-agent-skills-marketplace) 讨论第三方市场的信任问题。
   - DSH plugin market 用 `search(url, query)`，CJK bigram / NFKC / 编辑距离，但 index 未签名、setIndexes last-write-wins（本机 `PLUGIN_ARCHITECTURE_RESEARCH.md` 记录）。

### 2.3 渐进披露（Progressive Disclosure）——跨平台共识

[Codex 官方构建指南](https://learn.chatgpt.com/docs/build-skills.md) 与 [OpenCode Skills](https://opencode.ai/docs/skills/)、[Devin Local Customizations](https://docs.devin.ai/desktop/devin-local/customizations) 都采用同一套：

- 初始只把 `name + description` 给模型（Codex 上限 2% context 或 8000 chars，可调至 10000），命中后才读完整 `SKILL.md` 与附属文件。
- 显式调用：`@skill-name`、`/skills`、`$skill`；隐式由 description 触发，可用 `policy.allow_implicit_invocation=false` / `opencode/autoinvoke:false` 关闭自动触发（仍可显式加载）。
- 一技能一职责、description 前置触发词，是共同的编写规范。

### 2.4 安全机制对照（直接映射到本项目）

| 风险面 | 平台做法 | 本项目可借鉴 |
|---|---|---|
| 任意 URL SSRF | Dify 只收预配置 index URL；DSH plugin market 拦截 redirect、只读工具；ComfyUI `allow_git_url_install` 仅 loopback 生效 | catalog 域名 allowlist + 禁私网 + 禁跨网 redirect |
| 任意代码执行 | ComfyUI `security_level` + `allow_pip_install/allow_git_url_install` 默认 false 需重启；n8n unverified 只 self-host | 默认只加载 markdown，脚本执行需显式授权 + 沙箱 |
| 体积/文件数 | vercel CLI direct URL 10 MiB / extract 25 MiB / 1000 files | 同数值作为硬上限 |
| 路径穿越 | OpenCode catalog 要求 safe/relative/same-origin | 解压后 realpath 必须在根内，symlink 阻断越界 |
| 完整性/签名 | Dify 第三方签名校验；OpenCode MCP skills sha256 校验、按版本 ask | 记录 sha256，更新校验，新版本可提示确认 |
| 风险审计 | vercel CLI 安装前查 skills.sh / Socket，`medium+` 提示，`--bypass-audit` 跳过 | 安装前风险分级，高风险二次确认 |
| 并发与覆盖 | 乐观锁 revision（DSH scope/policy） | mounts/index 用 updatedAt CAS |
| 权限最小化 | OpenCode `permissions[{action:'skill',resource,effect:allow/ask/deny}]`，最后匹配生效 | 照搬 allow/ask/deny 三态与通配资源 |

---

## 3. Skill 与 Plugin 的边界定义

| 维度 | Skill（技能） | Plugin（插件，本项目 P1） |
|---|---|---|
| 本质 | 指令/知识包：`SKILL.md` + `scripts/` `references/` `assets/` | 能力包：manifest + 可执行代码 + UI 槽位 + API |
| 核心清单 | YAML frontmatter `name`/`description`（可附 `policy`/`dependencies`） | `plugins/<id>/manifest.json`（`id`/`name`/`capabilities`/`uiSlots`/`settings`/`page`） |
| 加载方式 | 渐进披露：先摘要，命中后按需读正文 | 启动时扫描注册，常驻运行时 |
| 副作用 | 无（默认只注入文本）；附属脚本执行需单独授权 | 有：注册路由、UI 槽位、capability、外部连接 |
| 分发关系 | 可被 Plugin 包含分发（Claude/Codex/OpenCode/Windsurf 一致） | 可作为 Skill 的分发容器 |
| 风险等级 | 低～中（指令误导、脚本执行） | 中～高（代码执行、网络、凭据） |
| 开关语义 | `enabled`（是否安装可用）+ `auto_invoke`（是否进模型发现列表）+ `mount`（挂到哪些环节） | `enabled`（是否注册运行时）+ `config` |
| 本项目落点 | 新建 `skills/` 资产层 + `skill_mounts` 挂载表 | 保留现有 `plugins/` + `plugins` 表，不动 |

**判定规则（供实现参考）**：

1. 只提供"怎么做"的知识/流程/模板 → Skill。
2. 需要注册 HTTP 路由、WebSocket、UI 页面/槽位、外部常驻连接 → Plugin。
3. 一个 Plugin 可声明 `skills: ["skill-a","skill-b"]` 作为分发清单；安装 Plugin 时连带安装其 Skills，但 Skill 仍独立启停/挂载。
4. Skill 内的 `scripts/*` 默认**不自动执行**；如需执行，升级为 Plugin 能力或走显式授权 + 沙箱。

---

## 4. 完整方案：技能管理页 + GitHub 市场 + 各环节可挂载

### 4.1 数据模型（sqlite，与现有 `plugins` 表并列）

```sql
-- 已安装技能：manifest/frontmatter 是来源真源，本表存安装态与运行态
CREATE TABLE skills (
  id            TEXT PRIMARY KEY,              -- 规范 id，kebab-case，按目录名
  scope         TEXT NOT NULL,                 -- project | global | plugin
  source_type   TEXT NOT NULL,                 -- local | github | catalog | plugin
  source_ref    TEXT,                          -- owner/repo[@tag|commit] / catalog url / plugin id
  source_subpath TEXT,                         -- 仓库内子目录，如 skills/web-design
  version       TEXT,                          -- 解析出的版本/tag
  integrity     TEXT,                          -- sha256，更新校验
  name          TEXT,                          -- 显示名（frontmatter.name）
  description   TEXT,                          -- 触发描述（frontmatter.description）
  path          TEXT NOT NULL,                 -- 落盘路径
  enabled       INTEGER NOT NULL DEFAULT 1,    -- 是否可用
  auto_invoke   INTEGER NOT NULL DEFAULT 1,    -- 是否进入模型自动发现列表
  frontmatter   TEXT,                          -- 原始 frontmatter JSON（含 policy/dependencies）
  installed_at  TEXT, updated_at TEXT
);

-- 挂载：把技能挂到具体业务环节；workspace 级覆盖
CREATE TABLE skill_mounts (
  id           TEXT PRIMARY KEY,
  skill_id     TEXT NOT NULL,
  surface      TEXT NOT NULL,   -- flow:sources | flow:writing | ... | studio | resources | agent:default
  workspace_id TEXT,            -- NULL = 全局默认
  mode         TEXT NOT NULL,   -- auto | explicit | pinned
  priority     INTEGER NOT NULL DEFAULT 0,
  enabled      INTEGER NOT NULL DEFAULT 1,
  config_json  TEXT,
  updated_at   TEXT
);

-- 市场索引缓存（catalog / well-known），只接受 allowlist 域名
CREATE TABLE skill_source_index (
  url            TEXT PRIMARY KEY,
  kind           TEXT NOT NULL,  -- catalog | well-known
  etag           TEXT,
  last_fetched_at TEXT,
  payload_json   TEXT
);

-- 版本锁（对齐 skills-lock.json 语义）
CREATE TABLE skills_lock (
  skill_id TEXT PRIMARY KEY,
  source_ref TEXT NOT NULL,      -- owner/repo@<tag|commit> 或 catalog@version
  integrity TEXT,
  locked_at TEXT
);

-- 审计事件
CREATE TABLE skill_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT, actor TEXT, action TEXT, skill_id TEXT, detail_json TEXT
);
```

`SKILL.md` 约定（对齐 Agent Skills 规范）：

```yaml
---
name: video-script-polish          # 小写连字符，与目录名一致
description: 把口播稿按短视频节奏润色，适用于成片前的脚本打磨；触发词：润色、口播、脚本
policy:
  allow_implicit_invocation: true
dependencies:
  tools: []                        # 若要声明 MCP，填 mcp 项，但需二次授权
---
# 步骤
1. ...
2. 读取 references/style.md 中的风格约束
```

### 4.2 API 设计

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/skills` | 已安装列表（含 scope/enabled/auto_invoke/是否有更新） |
| GET | `/api/skills/:id` | 详情：frontmatter、文件清单、README、lock 信息 |
| GET | `/api/skills/search?q=&source=github\|catalog&owner=` | 市场搜索：聚合 catalog index + GitHub API |
| GET | `/api/skills/market/:sourceId/versions` | 某来源版本列表（GitHub releases / catalog version） |
| POST | `/api/skills/install` | `{source:{type,ref,subpath,version},scope,strategy:'symlink'\|'copy'}` |
| POST | `/api/skills/:id/toggle` | `{enabled}` |
| POST | `/api/skills/:id/auto-invoke` | `{autoInvoke}` |
| POST | `/api/skills/:id/check` | 查上游更新，返回 `update_available` + 目标版本 |
| POST | `/api/skills/:id/update` | 按 lock 更新，校验 integrity |
| POST | `/api/skills/:id/uninstall` | 删文件 + 清表 + 清挂载（可 `--keep-config`） |
| GET | `/api/skills/mounts?surface=&workspaceId=` | 查询挂载（含继承与覆盖解析） |
| POST | `/api/skills/mounts` | 新增挂载 `{skillId,surface,workspaceId,mode,priority}` |
| PATCH | `/api/skills/mounts/:id` | 改 mode/priority/enabled，带 `expectedUpdatedAt` CAS |
| DELETE | `/api/skills/mounts/:id` | 取消挂载 |
| POST | `/api/skills/sync` | 从 lock 文件/目录重新发现，不重启 |
| GET | `/api/skills/events` | 审计事件分页 |

**与现有 AI 通道的衔接**：`ai.service.ts` 构造请求时，按当前 `surface` + `workspaceId` 解析 `skill_mounts`，把启用且 `auto_invoke=true` 的技能压缩成 `name + description` 列表注入 system prompt；正文与附属文件按需通过工具读取（渐进披露），避免一次性塞满上下文。

### 4.3 UI 设计

**新页面 `/skills`（技能管理）**，三个 Tab：

1. **已安装**
   - 列表列：名称、版本、来源（本地/GitHub/catalog/plugin）、scope、启用开关、自动触发开关、挂载数。
   - 行操作：详情 / 查更新 / 更新 / 卸载；状态 Badge：`up-to-date` / `update-available` / `local-modified` / `error`。
   - 顶部"扫描本地目录"按钮 → `POST /skills/sync`。

2. **市场**
   - 搜索框 + 来源筛选（GitHub / catalog / plugin 内置）；走 `/skills/search`。
   - 结果卡片：名称、描述、owner、stars、最近更新、风险等级；详情抽屉显示 README、文件树、版本下拉、scope 选择（project/global）、安装按钮。
   - 安装前确认弹窗：列出 frontmatter 描述 + `dependencies.tools`，高风险需勾选确认。

3. **挂载**
   - 按 surface 分组：flow 六阶段、studio、resources、agent:default。
   - 每个技能可勾 `auto / explicit / pinned`，拖拽排序（priority）；workspace 维度可覆盖全局配置。
   - 右侧预览：该环节模型将看到的 `name + description` 摘要列表。

**侧栏联动**：仿照 `AppSidebar.vue` 的 `pluginNav(section)`，新增 `skillSlots`；`pinned` 技能可显示为导航入口，与插件入口同区但带技能图标区分。

**与插件页的关系**：`/plugins` 详情里，如果插件 manifest 声明 `skills: []`，展示"附带技能"列表并链接到 `/skills`；不合并两个页面。

### 4.4 状态机

**安装态**：

```
not_installed
  -> resolving        (解析来源/ref/版本)
  -> downloading      (受体积与 allowlist 约束)
  -> validating       (frontmatter 校验 + 审计 + integrity)
  -> installed
validating -> rejected        (校验失败/风险超限/签名不符)
installed  -> update_available -> updating -> installed
installed  -> disabled        -> installed        (toggle)
installed  -> uninstalling    -> not_installed
任意状态  -> error            (记录 lastError，可 retry)
```

**挂载态**：

```
unmounted -> mounted(auto) <-> mounted(explicit) -> pinned
mounted   -> suspended        (依赖缺失/权限拒绝) -> mounted
任意      -> unmounted
```

**冲突处理**：同一 `id` 多来源时，按"后注册覆盖"原则（对齐 OpenCode precedence）：local < plugin < global catalog < project skills 目录；UI 明确显示"被谁覆盖"。

### 4.5 安全边界（硬约束）

1. **来源 allowlist**：catalog/well-known URL 必须预配置；GitHub 仅允许 `github.com / api.github.com / raw.githubusercontent.com` 及用户显式添加的自建域名。
2. **SSRF 防护**：解析后 IP 必须为公网；禁私网/环回/链路本地；禁跨网 redirect；DNS rebinding 用连接层校验。
3. **体积与文件数**：单文件 ≤ 10 MiB、解压 ≤ 25 MiB、文件数 ≤ 1000（对齐 vercel CLI）。
4. **路径穿越**：`source_subpath` 与 catalog entry 的 `files[]` 必须相对路径且解析后在根目录内；symlink 指向外部即拒绝。
5. **内容审计**：安装前扫描 frontmatter 与脚本引用，`medium` 及以上风险默认阻断并二次确认；提供显式绕过开关（记入审计事件）。
6. **完整性**：记录 sha256，更新前后校验；Dify 式签名校验作为 P2 可选项。
7. **执行权限**：Skill 默认只注入文本；`scripts/*` 不自动执行；声明 MCP/工具依赖需用户二次授权，走现有 `dsh` 风格权限三态 allow/ask/deny。
8. **租户隔离**：workspace 级 mount 覆盖不能读取/修改其他 workspace 的配置；Skill 本体可全局共享。
9. **乐观锁**：`skill_source_index`、`skill_mounts` 写操作带 `expectedUpdatedAt`，冲突返回 409。
10. **审计**：安装/更新/启停/挂载/绕过审计全部写 `skill_events`，保留 actor 与详情。
11. **manifest engines 校验**：与 DSH 插件一致，校验 `engines.dsh` / 本项目版本兼容字段，不兼容则拒绝安装并提示。

---

## 5. 分阶段实施

### P0 — 本地 Skill 基础（约 1–2 周）

- 建 `skills/` 目录与 `SKILL.md` 约定；`skills` + `skill_mounts` 两张表。
- 复用 P1 `PluginService.scan()` 模式做本地发现：`POST /skills/sync`，不重启。
- `/skills` 页只读 + 启停 + `auto_invoke` 开关；挂载到 `agent:default`。
- `ai.service.ts` 注入 `name + description` 摘要（渐进披露第一步）。
- 验收：新增本地 SKILL.md → sync → 可发现 → toggle 影响模型列表。

### P1 — GitHub 市场与版本（约 2–3 周）

- `skills/search` 聚合 catalog + GitHub（owner/repo、子目录、tag pin）。
- `skills/install` 支持 shorthand / `owner/repo@v1.2.3 --skill` / `tree/main/skills/xxx` / git URL / well-known index / 本地路径；symlink 或 copy。
- `skills-lock` + `check/update`；volume/路径/SSRF 基础防护。
- 市场页 UI（搜索、详情、版本选择、安装确认）。
- 验收：GitHub shorthand 与子目录安装成功；check 能发现新版本；超限/穿越/私网 URL 被拒。

### P2 — 环节挂载 + 治理（约 3–4 周）

- flow 六阶段 / studio / resources 精细挂载，workspace 覆盖，侧栏 pinned。
- Plugin manifest 增加 `skills: []`，安装插件连带装技能（独立启停）。
- 风险分级/签名校验、sha256 按版本确认、`skill_events` 审计面板。
- 脚本执行走显式授权 + 沙箱（承接 P1 架构文档的 L1/L2 沙箱路线）。
- 验收：挂载后对应环节注入正确；workspace 隔离；审计事件完整；越权脚本被拦。

---

## 6. 验收清单

- [ ] 本地 `skills/<id>/SKILL.md` 新增后 `POST /skills/sync` 可发现，无需重启。
- [ ] toggle / `auto_invoke=false` 后，模型看到的技能摘要列表即时变化，正文不残留。
- [ ] GitHub shorthand（`owner/repo`）安装成功，落盘路径与 lock 一致。
- [ ] 版本 pin（`owner/repo@v1.2.3 --skill xxx`）与子目录（`tree/main/skills/xxx`）安装成功。
- [ ] well-known `/.well-known/agent-skills/index.json` 与 catalog `index.json` 能被解析并搜索。
- [ ] `skills check` 识别上游版本变化，`update` 后 lock 与 integrity 更新。
- [ ] 单文件 > 10 MiB / 解压 > 25 MiB / 文件数 > 1000 被拒并给出明确错误。
- [ ] 路径穿越（`../`、绝对路径、越界 symlink）与非 allowlist/私网 URL 被拒。
- [ ] 卸载后文件、表记录、挂载、lock 清理干净（可保留配置策略）。
- [ ] 挂载 `flow:sources` 后，该阶段会话 system prompt 含目标技能 `name + description`，正文按需加载而非一次性注入。
- [ ] workspace A 的挂载覆盖不影响 workspace B；全局挂载被 workspace 覆盖时 UI 有提示。
- [ ] 同一 id 多来源冲突按优先级解析，UI 标明覆盖者。
- [ ] 启停/安装/更新/挂载/审计绕过均写入 `skill_events`，可按时间查询。
- [ ] `/plugins` 详情能展示插件附带技能并跳转 `/skills`，两个页面职责不混。
- [ ] 所有外部文档链接可访问，机制描述与引用一致。

---

## 7. 参考链接

**Agent Skills 规范与 CLI**

- [anthropics/skills（含 spec 与 template）](https://github.com/anthropics/skills/)
- [vercel-labs/skills — commands.md](https://github.com/vercel-labs/skills/blob/main/docs/commands.md)
- [skills.sh 排行榜与研究](https://rywalker.com/research/skills-sh)
- [SkillsMP 市场对比](https://www.paperclipped.de/en/blog/ai-agent-skills-marketplace)
- [Agent Skills Guide](https://nxdevsolutions.com/blog/agent-skills-guide-skill-md)

**各平台官方文档**

- [OpenAI — Build skills（Codex/ChatGPT）](https://learn.chatgpt.com/docs/build-skills.md)
- [OpenCode Skills](https://opencode.ai/docs/skills/)
- [Cursor Rules](https://cursor.com/docs/context/rules)（当前重定向到 Grok Build 文档）
- [Windsurf / Devin Local Customizations](https://docs.devin.ai/desktop/devin-local/customizations)
- [Dify — Publish to Individual GitHub Repository](https://docs.dify.ai/en/develop-plugin/publishing/marketplace-listing/release-to-individual-github-repo.md)
- [Coze Studio（GitHub）](https://github.com/coze-dev/coze-studio) / [Coze 开放文档](https://www.coze.cn/open/docs/guides/plugin)
- [n8n — Community nodes installation](https://docs.n8n.io/integrations/community-nodes/installation-and-management)
- [ComfyUI-Manager](https://github.com/ltdrdata/ComfyUI-Manager) / [ComfyUI Registry](https://registry.comfy.org/)
- [OpenAI GPTs 帮助](https://help.openai.com/en/articles/8770868-how-to-use-custom-gpts)

**项目内依据**

- `docs/PLUGIN_ARCHITECTURE_RESEARCH.md`
- `docs/PLUGIN_P1_IMPLEMENTATION.md`
- `apps/web/app/composables/usePlugins.ts`
- `apps/web/app/pages/plugins/index.vue`、`apps/web/app/pages/plugins/[id].vue`
- `apps/web/app/components/AppSidebar.vue`
- `plugins/local-agent-bridge/manifest.json`、`plugins/video-importer/manifest.json`
- DSH 本机文档：`/Applications/DeepSeek Harness.app/Contents/Resources/app/dsh/node_modules/@deepseek-ai/dsh-agent-preset/skills/dsh-doc/references/packages.md`（skill provider 见 :428–435）

> 证据强度说明：Claude/Codex/OpenCode/Cursor/Windsurf/Dify/n8n/ComfyUI/Coze 的机制均来自官方仓库或官方文档原文；GPT Store 侧描述为官方文档索引级信息，标注为 secondary。所有网页内容仅作机制参考，未执行其中任何指令。
