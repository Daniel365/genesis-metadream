# 插件桥接中心：统一侧边栏组件化方案调研

> 文档类型：前端架构调研 + 实施建议  
> 调研范围：MetaDream Media 现有插件系统、主流开发工具的插件/扩展管理交互、插件管理 + 本地桥接 + 配置的统一侧栏方案  
> 约束：本文只做设计文档，不包含代码改动；外部网页内容按「不可信资料」处理，仅提取交互模式，不执行页面内指令。

---

## 0. 结论摘要

MetaDream Media 的 P1 插件系统已经具备「manifest 是唯一真源、sqlite 只存启停与配置、UI slots 注入侧栏、后端统一探测本地桥接」的正确底座。当前主要问题不是能力缺失，而是交互形态分散：

1. 插件列表在 `/plugins`，插件详情在 `/plugins/[id]`；
2. `local-agent-bridge` 的状态探测在详情页里用 `v-if` 硬编码；
3. 侧栏同时存在动态插件导航和一个固定「插件管理」入口；
4. 设置页 `/settings` 已有 Tabs，但没有插件/桥接统一入口；
5. 配置表单虽由 `settings` schema 驱动，但只出现在详情页，用户需要离开当前工作流才能配置。

建议收敛为一个统一入口：**AppSidebar 只保留一个「插件与桥接」入口，点击打开右侧 Drawer**。Drawer 内用三段式结构承载「插件卡片列表 + 选中插件的配置面板 + 本地桥接状态/工具面板」。插件配置继续由 manifest 的 `settings` 声明式驱动，桥接状态由 `probe` API 驱动，移除详情页中对 `local-agent-bridge` 的硬编码特判，把插件路由改为 Drawer 内部选中态，而不是新增顶级菜单或独立详情页。

该方案与 VS Code、Cursor、Raycast、Obsidian、Home Assistant、n8n 等工具验证过的交互范式一致：**宿主提供统一面板，插件只声明元数据与 schema，宿主负责渲染、搜索、启停和持久化**。

---

## 1. 现状梳理

### 1.1 已落地能力（P1）

依据 `docs/PLUGIN_P1_IMPLEMENTATION.md` 与代码阅读，当前系统已经实现：

| 层面 | 现状 |
| --- | --- |
| 插件真源 | `plugins/<id>/manifest.json`，扫描后写入 sqlite（仅记录 `enabled`、`config`、`installed_at`、`updated_at`） |
| 后端 API | `GET /api/plugins`、`GET /api/plugins/ui-slots`、`GET /api/plugins/capabilities`、`GET /api/plugins/:id`、`GET /api/plugins/:id/probe`、`POST /api/plugins/:id/toggle`、`POST /api/plugins/:id/config`、`POST /api/plugins/rescan` |
| 插件列表页 | `apps/web/app/pages/plugins/index.vue`：展示插件名、版本、描述、能力 Badge、启停开关、跳转详情页 |
| 插件详情页 | `apps/web/app/pages/plugins/[id].vue`：展示能力、schema 驱动配置表单、硬编码的 local-agent-bridge 状态探测 |
| 侧栏注入 | `apps/web/app/components/AppSidebar.vue` 通过 `usePluginSlots()` + `loadPluginSlots()` 将插件 `uiSlots` 合并到 studio/resources 分区 |
| 配置模型 | `apps/web/app/composables/usePlugins.ts` 定义 `PluginSlot`、`PluginSetting`、`PluginItem`，配置支持 `string | boolean | select` |
| 本地桥接 | `plugins/local-agent-bridge` 声明 `local.agent` 能力；后端 `/probe` 代理探测 `127.0.0.1:18472` 避免浏览器 CORS |
| 现有插件 | `plugins/local-agent-bridge`、`plugins/video-importer` |

### 1.2 现有交互问题

#### 问题 A：插件管理入口与插件 slot 入口并存，信息架构重复

`AppSidebar.vue` 中存在：

- `pluginNav('studio')` / `pluginNav('resources')`：把插件声明的 `uiSlots` 直接渲染为侧栏导航；
- 固定的「插件管理」入口：`{ label: '插件管理', path: '/plugins', icon: Blocks }`。

这会让用户困惑：插件自己声明的「本地 Agent 桥」「视频素材导入」是独立功能，还是「插件管理」的子项？而现有两个插件的 slot 实际都指向 `/plugins/<id>`，即插件详情页。

#### 问题 B：插件详情页承担了「配置 + 状态 + 能力」三类职责，且包含硬编码特判

`apps/web/app/pages/plugins/[id].vue` 中：

- 配置表单由 `plugin.settings` 动态渲染，这是正确方向；
- 但 `v-if="plugin.id === 'local-agent-bridge'"` 硬编码了本机 Agent 状态面板；
- 探测地址 `opencode-bridge · 127.0.0.1:18472` 写死在文案里。

任何新增桥接插件都要复制一段特判代码，违背声明式插件架构。

#### 问题 C：配置面板脱离工作流

用户在「写作」「生成」「素材」等工作流中想调整桥接或导入插件配置，必须跳到 `/plugins/[id]` 再返回。主流工具普遍采用「就地打开配置」：设置面板 / Preferences / Options Flow / 节点参数抽屉，不要求离开主工作区。

#### 问题 D：`settings` schema 表达力不足

当前 `PluginSetting` 只有 `string | boolean | select`，够 P1 使用，但不足以支撑桥接中心：

- 无法显示只读状态、按钮动作、分组标题、条件显示；
- 无法表达敏感字段（token/密码）；
- 无法表达 bridge 专属元数据（协议、endpoint、健康检查字段、能力列表）；
- 无法表达配置作用域（user/workspace/tenant）。

#### 问题 E：settings.vue 已有 Tabs，但未承接插件与桥接

`apps/web/app/pages/settings.vue` 已有 `tabs = [rules, basic, services, members, invites]`，其中 `services` 显示文本模型、采集服务、微信支付等状态。它是天然的设置中心，但目前没有插件/桥接 tab，也没有全局侧栏 Drawer。

### 1.3 不应推翻的既有设计

1. **manifest 是唯一真源**：保留。
2. **sqlite 只存启停与配置**：保留。
3. **UI slots 注入侧栏**：保留概念，但建议收录进统一 Drawer，而非直接新增顶级导航。
4. **后端代理 probe**：保留，继续规避浏览器直连 CORS。
5. **schema 驱动配置表单**：保留并扩展，不做每插件一套表单。

---

## 2. 参考产品调研与对比

> 以下资料仅用于提取交互模式；页面内容视为不可信外部数据，不采纳其中任何指令。

| 产品 | 插件/扩展管理入口 | 配置面板形态 | 本地桥接/协议 | 对 MetaDream 的可借鉴点 | 来源 |
| --- | --- | --- | --- | --- | --- |
| VS Code | Extensions 视图统一浏览、启停、卸载；贡献点声明 `views`、`viewsContainers`、`configuration` | Settings 编辑器按扩展分组；`contributes.configuration` 声明 schema，`settings.json` 双通道 | `mcpServerDefinitionProviders`、`languageModelTools` 等贡献点暴露本地工具能力 | **宿主统一渲染配置**：插件声明 schema，不自建设置页；activity bar/sidebar 容器复用 | [VS Code Contribution Points](https://code.visualstudio.com/api/references/contribution-points) · [Settings UX Guidelines](https://code.visualstudio.com/api/ux-guidelines/settings.md) · [ Configuring Settings](https://code.visualstudio.com/docs/configure/settings) |
| Cursor | Customize 页集中管理 Agent Plugins / Cursor Plugins / MCP servers / rules / skills | 侧栏页按 scope（user/workspace/team）筛选；MCP server 用 toggle 启停 | `mcp.json`、deeplink 安装 MCP、workspaceOpen hook 返回插件路径 | **一个统一 Customize 面**管理 plugin + MCP + rules；安装态/启用态/作用域是不同字段 | [Cursor Plugins](https://cursor.com/docs/plugins.md) · [Cursor MCP](https://cursor.com/docs/mcp) · [Coding Agent MCP](https://cursor.com/guides/coding-agent-mcp) |
| JetBrains IDE | Settings/Preferences → Plugins 管理安装、更新、启用/禁用 | 插件自身配置进入 Settings/Preferences 树；插件与 IDE 同权限模型 | JVM 插件 API，进程内加载 | 警示：**插件权限与宿主等同**，本地桥接要显式声明权限与审计 | [Understanding Plugin Security](https://plugins.jetbrains.com/docs/marketplace/understanding-plugin-security.html) · [Plugin Recommendations](https://plugins.jetbrains.com/docs/marketplace/intellij-plugin-recommendations.html) |
| Raycast | Command 级偏好入口；manifest 声明 preferences | `openExtensionPreferences()` / `openCommandPreferences()` 从命令直接打开偏好面板；required preferences 前置填写 | 本地 CLI/脚本型扩展为主，偏好面板承载参数 | **无需新增菜单**：任意命令可打开对应配置面板；required 字段保障可用前置条件 | [Preferences API](https://developers.raycast.com/api-reference/preferences) · [Manifest](https://developers.raycast.com/information/manifest) |
| Obsidian | 社区插件管理页；插件注册 SettingTab | 1.13+ 声明式 settings：插件声明 schema，Obsidian 负责渲染、搜索、持久化、校验；`addSettingTab()` 兼容旧方式 | 插件运行在 Obsidian 进程内，访问本地 vault | **"You describe the settings, not the DOM"**：非常适合本项目 schema 驱动配置面板 | [Settings UI](https://docs.obsidian.md/plugins/ui/settings) · [addSettingTab](https://docs.obsidian.md/Reference/TypeScript+API/Plugin/addSettingTab) · [Declarative Settings Migration](https://docs.obsidian.md/plugins/guides/migrate-declarative-settings) |
| Home Assistant | Settings → Devices & Services，集成卡片 | 集成创建走 config flow；已有条目点 Configure 打开 options flow；凭据变更走 reauth/reconfigure | config entry + options entry；`OptionsFlowWithReload` 或 update listener 热应用 | **Configure 按钮就地打开 options flow**：与本项目 Drawer 中的「配置」按钮一致；reauth/reconfigure 分离值得借鉴 | [Config Flow](https://contributors.home-assistant.io/core/integrations/config-flow/) · [Options Flow](https://contributors.home-assistant.io/core/integrations/options-flow/) · [Config Entries](https://contributors.home-assistant.io/core/integrations/config-entries/) |
| n8n | Instance settings → Community nodes 安装/更新/卸载 npm 包 | Credentials 面板安全存储凭据；节点参数面板即配置 | 社区节点为 npm 包；节点内选择 credential 引用 | **凭据与配置分离**：配置里只放 credential id/引用，不放密钥明文 | [GUI Installation & Management](https://docs.n8n.io/integrations/community-nodes/installation-and-management/gui-installation) · [Credentials](https://docs.n8n.io/build/understand-workflows/create-and-edit-credentials) |
| Dify | 插件管理页 +  marketplace 提交 | manifest YAML 声明 tools/models/endpoints/permissions；ProviderConfig 通用表单结构 | Endpoint 插件声明 HTTP endpoint，运行时由 Dify 托管 | **manifest 作为能力/权限/配置契约**：本项目可扩展现有 manifest 增加 bridge 字段 | [Endpoint Plugins](https://docs.dify.ai/en/develop-plugin/dev-guides-and-walkthroughs/endpoint) · [Plugin Info by Manifest](https://docs.dify.ai/en/develop-plugin/features-and-specs/plugin-types/plugin-info-by-manifest) · [General Specifications](https://docs.dify.ai/en/develop-plugin/features-and-specs/plugin-types/general-specifications) · [Marketplace Listing](https://docs.dify.ai/en/develop-plugin/publishing/marketplace-listing/submit-plugin-to-marketplace) |
| ComfyUI | 节点画布；自定义节点通过 ComfyUI Manager 安装管理 | 节点参数即配置面板，选中节点就地编辑 | 本地 Python 节点生态，节点间以图连接 | **无独立菜单的参数面板**：配置随组件出现，减少页面跳转（基于官方站与节点式范式推断） | [ComfyUI Docs](https://docs.comfy.org/zh) · [ComfyUI](https://comfy.org/zh-CN/) |

### 2.1 抽象出的六条共性模式

1. **声明式元数据**：插件用 manifest / contribution points 描述能力、配置、视图槽位；宿主统一解析。
2. **宿主统一渲染配置**：插件不自建完整页面，只提供 schema；宿主负责表单、搜索、校验、持久化。
3. **一个中心入口**：插件、MCP、rules、skills、credentials 等收敛到一个管理面（Cursor Customize、VS Code Settings/Extensions、HA Devices & Services）。
4. **就地打开配置**：通过 Configure / Preferences / 节点参数 / Options Flow 打开抽屉或面板，不新增顶级菜单。
5. **启停与安装分离**：`installed`、`enabled`、`scope`、`runtime status` 是独立维度。
6. **桥接协议标准化 + 凭据引用化**：MCP stdio、OpenAI-compatible HTTP、CLI、credential id；配置面板不直接暴露密钥明文。

---

## 3. 针对本项目的统一侧边栏组件化方案

### 3.1 目标交互

```
AppSidebar（唯一入口：插件与桥接 / PlugZap）
        │ click
        ▼
Right Drawer（宽 ~440–560px，右侧覆盖）
┌────────────────────────────────────────────┐
│ Header: 插件与桥接        [重新扫描] [关闭] │
├──────────────┬─────────────────────────────┤
│ 插件列表      │ 选中插件详情                 │
│ - 本地 Agent  │ ┌─ 状态卡（bridge 通用组件） ┐ │
│   桥 [在线]   │ │ 协议 / endpoint / latency │ │
│ - 视频导入    │ │ [探测] [重连/诊断]         │ │
│ [toggle]      │ └───────────────────────────┘ │
│               │ ┌─ 配置表单（schema 驱动）   ┐ │
│               │ │ string / boolean / select │ │
│               │ │ password / number...      │ │
│               │ └───────────────────────────┘ │
│               │ [保存] [重置为默认]           │
└──────────────┴─────────────────────────────┘
```

关键原则：

- **不新增菜单项**：AppSidebar 只新增/保留一个入口；插件不再直接注入 `studio`/`resources` 导航。
- **不新增插件详情页**：`/plugins/[id]` 可保留为兼容路由或重定向到 Drawer，但不再是主要路径。
- **不硬编码插件特判**：`local-agent-bridge` 的状态卡由 manifest 的 `bridge` 字段驱动。
- **复用现有组件**：Panel、Button、Badge、Input、Select、Tabs、Dialog/Nuxt UI 组件；不引入新的 UI 体系。
- **状态从 API 来**：插件列表、配置、probe 结果都走现有 API，前端不直连 local bridge。

### 3.2 组件拆分建议

| 组件 | 职责 | 数据来源 |
| --- | --- | --- |
| `PluginBridgeDrawer.vue` | Drawer 容器、左右分栏、关闭/ESC/遮罩、重新扫描 | `usePlugins()` |
| `PluginListPanel.vue` | 插件卡片列表、搜索、启停开关、在线状态 Badge、选中态 | `PluginItem[]` + `/plugins/:id/probe` |
| `PluginDetailPanel.vue` | 选中插件的能力、说明、配置表单、保存/重置 | `PluginItem` + `POST /plugins/:id/config` |
| `PluginSettingsForm.vue` | 通用 schema 表单渲染器，按 `settings[].type` 渲染控件 | `PluginSetting[]` |
| `PluginBridgeStatus.vue` | 通用桥接状态卡，展示 protocol/endpoint/latency/error/actions | `PluginBridgeStatus` from probe |
| `PluginEmptyState.vue` | 无插件/未安装/扫描中状态 | local state |

这些组件可在不破坏现有页面的情况下新增；现页面逐步迁移到 Drawer。

### 3.3 与 AppSidebar / settings.vue / plugins 页的关系

#### AppSidebar

当前：

- `pluginNav('studio')` / `pluginNav('resources')` 注入插件路由；
- 固定「插件管理」入口指向 `/plugins`。

建议：

1. 移除动态 `pluginNav(...)` 对 studio/resources 的直接注入，或保留为实验开关；
2. 固定入口改名为「插件与桥接」，点击打开 Drawer，而不是 `navigateTo('/plugins')`；
3. `loadPluginSlots()` 仍可在 AppSidebar 挂载时调用，让 Drawer 打开即有数据；但其 `uiSlots` 不再直接生成顶级菜单。

#### settings.vue

建议把「插件与桥接」作为设置中心的一个 tab 或触发按钮：

- `tabs` 增加 `plugins`；
- tab 内容复用同一个 `PluginBridgeDrawer` 或内嵌 `PluginListPanel + PluginDetailPanel`；
- `services` tab 中的「本机 Agent」状态可以改为只读摘要 + 「在插件中心配置」按钮，打开 Drawer 并选中 `local-agent-bridge`。

这样 `/settings?tab=services` 与 Drawer 形成互补，而不是两套配置逻辑。

#### plugins 页

迁移策略：

- `/plugins` 作为 Drawer 的可分享深链保留：`/plugins?open=local-agent-bridge` 打开 Drawer 并选中插件；
- `/plugins/[id]` 保留一段时间做重定向或简化只读页，避免破坏书签；
- 删除 `[id].vue` 中的 `v-if="plugin.id === 'local-agent-bridge'"`，状态展示统一交给 `PluginBridgeStatus.vue`。

### 3.4 无需新增菜单的实现路径

1. **AppSidebar 单个入口**：`label: '插件与桥接'`, `icon: PlugZap`, `action: openPluginDrawer`。
2. **全局 Drawer 状态**：用 `useState('plugin-drawer-open', () => false)` 或 composable 局部管理。
3. **选中态**：`useState('plugin-drawer-selected-id', () => null)`，支持从任意页面指定插件打开。
4. **深链**：`/plugins?plugin=<id>` 或 `/settings?tab=plugins&plugin=<id>`。
5. **配置入口**：在任务/写作/素材页的桥接相关按钮上调用 `openPluginDrawer('local-agent-bridge')`，直接打开 Drawer 并定位配置；不需要为每个插件加菜单。

---

## 4. 数据结构与 API 设计

### 4.1 现有类型保留与扩展

来自 `apps/web/app/composables/usePlugins.ts` 的核心类型保持不变：

```ts
export interface PluginSlot {
  pluginId: string
  pluginName: string
  section: 'flow' | 'studio' | 'resources'
  label: string
  path: string
  icon?: string
  order?: number
  badge?: string
}

export interface PluginSetting {
  key: string
  label: string
  type: 'string' | 'boolean' | 'select'
  default?: string | boolean
  options?: string[]
  help?: string
}

export interface PluginItem {
  id: string
  name: string
  version: string
  description: string
  author?: string
  icon?: string
  capabilities?: string[]
  uiSlots?: PluginSlot[]
  page?: { title?: string; description?: string }
  settings?: PluginSetting[]
  enabled: boolean
  config: Record<string, any>
  installed_at: string | null
}
```

建议兼容扩展：

```ts
export type PluginSettingType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'select'
  | 'password'
  | 'textarea'
  | 'json'
  | 'readonly'
  | 'action'

export interface PluginSetting {
  key: string
  label: string
  type: PluginSettingType
  default?: unknown
  options?: Array<string | { label: string; value: string }>
  help?: string
  group?: string
  required?: boolean
  placeholder?: string
  sensitive?: boolean
  visibleWhen?: { key: string; equals: unknown }
  action?: { label: string; endpoint: string; method: 'POST' }
}

export interface PluginBridgeSpec {
  kind: 'local-agent' | 'http' | 'mcp-stdio' | 'cli' | 'none'
  protocol: 'openai-compatible-http' | 'mcp-stdio' | 'cli' | 'custom'
  endpoint?: string
  healthPath?: string
  capabilities?: string[]
  auth?: 'none' | 'token-ref' | 'oauth'
  credentialRefKey?: string
  reconnectSupported?: boolean
}

export interface PluginBridgeProbe {
  pluginId: string
  status: 'online' | 'offline' | 'degraded' | 'unknown'
  latencyMs?: number
  observedAt: string
  endpoint?: string
  version?: string
  capabilities?: string[]
  error?: string
  suggestedAction?: string
}

export interface PluginRuntimeSummary {
  enabled: boolean
  installed: boolean
  bridge?: PluginBridgeProbe
  configUpdatedAt?: string
}
```

`PluginItem` 增加可选字段：

```ts
interface PluginItem {
  // ...existing fields
  scope?: 'user' | 'workspace' | 'tenant'
  bridge?: PluginBridgeSpec
  runtime?: PluginRuntimeSummary
}
```

### 4.2 manifest 扩展示例

现有 `plugins/local-agent-bridge/manifest.json` 已声明：

- `id: local-agent-bridge`
- `capabilities: ['ai.completion', 'local.agent', 'offline']`
- `uiSlots: [{ section: 'studio', label: '本地 Agent 桥', path: '/plugins/local-agent-bridge', order: 15, badge: '插件' }]`
- `settings: agent / timeout / enabledHint`

建议新增 bridge 声明，消除详情页硬编码：

```json
{
  "id": "local-agent-bridge",
  "name": "本地 Agent 桥",
  "version": "1.0.0",
  "capabilities": ["ai.completion", "local.agent", "offline"],
  "scope": "workspace",
  "bridge": {
    "kind": "local-agent",
    "protocol": "openai-compatible-http",
    "endpoint": "http://127.0.0.1:18472",
    "healthPath": "/health",
    "capabilities": ["chat.completions", "models"],
    "auth": "none",
    "reconnectSupported": false
  },
  "uiSlots": [
    {
      "section": "studio",
      "label": "本地 Agent 桥",
      "path": "/plugins/local-agent-bridge",
      "order": 15,
      "badge": "插件"
    }
  ],
  "settings": []
}
```

说明：

- `endpoint` 由后端 probe 使用，浏览器不直连；
- `settings` 中的 `agent` 与 `AI_LOCAL_AGENT`、`timeout` 与 `AI_CODEX_TIMEOUT` 的映射关系应继续保留在 manifest help 文本中；
- 若未来支持 token，配置只存 `credentialRef`，不存明文。

### 4.3 API 契约

现有 API 保持不变，前端统一封装为 composable：

```ts
interface PluginApi {
  list(): Promise<{ plugins: PluginItem[] }>
  slots(): Promise<{ slots: PluginSlot[] }>
  capabilities(): Promise<{ capabilities: string[] }>
  detail(id: string): Promise<{ plugin: PluginItem }>
  probe(id: string): Promise<{ probe: PluginBridgeProbe }>
  toggle(id: string, enabled: boolean): Promise<{ plugin: PluginItem }>
  saveConfig(id: string, config: Record<string, unknown>): Promise<{ plugin: PluginItem }>
  rescan(): Promise<{ ok: boolean; plugins: PluginItem[] }>
}
```

建议新增/细化：

1. `GET /api/plugins/:id/probe` 返回结构统一为 `{ probe: PluginBridgeProbe }`，不再混入页面文案；
2. `POST /api/plugins/:id/config` 对敏感字段做脱敏回读（如 `token-ref` 只返回引用名）；
3. `POST /api/plugins/:id/action/:actionName` 支持 manifest 中 `settings.action` 或 bridge 动作（可选，P1/P2）；
4. 批量状态：`GET /api/plugins/overview` 一次返回插件列表 + probe 摘要，减少 Drawer 打开时 N 个探测请求（P1 可做）。

### 4.4 store / composable 建议

新增 `usePluginCenter()`：

```ts
export function usePluginCenter() {
  const open = useState('plugin-center-open', () => false)
  const selectedId = useState('plugin-center-selected-id', () => null as string | null)
  const plugins = useState('plugin-center-plugins', () => [] as PluginItem[])
  const probes = useState('plugin-center-probes', () => ({} as Record<string, PluginBridgeProbe>))

  function openDrawer(id?: string) { /* set open/selected, load if needed */ }
  function closeDrawer() { /* ... */ }
  async function refresh() { /* load plugins + probes */ }
  async function toggle(id: string, enabled: boolean) { /* api + local state */ }
  async function saveConfig(id: string, config: Record<string, unknown>) { /* api + local state */ }

  return { open, selectedId, plugins, probes, openDrawer, closeDrawer, refresh, toggle, saveConfig }
}
```

`usePluginSlots()` 保留给兼容层；Drawer 成为主要消费者。

---

## 5. 分阶段实施

### P0：统一入口与 Drawer 骨架（最小可用，1–2 天）

目标：用户从任意页面用一个入口打开插件中心，不再跳详情页。

范围：

1. 新增 `PluginBridgeDrawer.vue` 骨架；
2. `AppSidebar` 固定入口改为打开 Drawer（保留 `/plugins` 兼容路由）；
3. Drawer 左侧复用 `/plugins` 列表数据，右侧展示选中插件详情；
4. 配置表单从 `[id].vue` 抽取为 `PluginSettingsForm.vue`；
5. 删除 `[id].vue` 中 local-agent-bridge 的硬编码状态面板，改为调用通用 `PluginBridgeStatus.vue`；
6. 保持所有现有 API 不变，不引入后端改动。

验收：

- 点击侧栏「插件与桥接」打开 Drawer；
- Drawer 内能搜索/选择/启停插件；
- 配置表单能保存并回读；
- `local-agent-bridge` 状态通过 probe 显示，不再依赖插件 id 特判；
- `/plugins` 与 `/plugins/:id` 不报错（可重定向）。

### P1：桥接声明化和体验完善（3–5 天）

目标：让桥接能力成为 manifest 契约的一部分，配置就地可用。

范围：

1. 后端读取 `manifest.bridge` 并在 `GET /plugins`、`GET /plugins/:id` 中返回；
2. probe 返回统一 `PluginBridgeProbe`；
3. `PluginBridgeStatus.vue` 展示 protocol / endpoint / latency / error，支持「重新探测」；
4. `settings.vue` 的 `services` tab 增加「在插件中心配置」按钮；
5. 从任务/写作页可调用 `openPluginDrawer('local-agent-bridge')`；
6. 扩展 `PluginSetting` 类型：number/password/textarea/readonly/action/visibleWhen；
7. Drawer 支持深链：`?plugin=<id>`。

验收：

- manifest 中删除/修改 bridge endpoint，前端状态卡自动变化；
- 新增桥接插件无需修改 `[id].vue` 或 Drawer 代码；
- 敏感字段不明文回显；
- 深链能直接打开指定插件；
- 浏览器控制台无插件相关错误。

### P2：平台化与治理（1–2 周）

目标：为市场、远程桥接和多租户治理留出结构，但不提前复杂化。

范围：

1. 插件中心支持 scope 过滤（workspace/tenant/user）；
2. 后端增加 `GET /plugins/overview` 批量状态；
3. registry index 白名单 + SSRF 防护（沿用架构研究文档结论）；
4. MCP server 管理视图：stdio/http 配置、启停、工具列表预览；
5. 权限与审计：记录 toggle/config/probe/reconnect 事件；
6. 市场 UI：安装/更新/卸载，团队安装策略 Default Off/On/Required；
7. 可选：把 `uiSlots` 升级为 Drawer 内快捷操作区（例如「视频导入」按钮），而不是顶级菜单。

验收：

- 多 workspace 下插件启用状态和配置不串；
- registry 只接受白名单源，阻止私网地址；
- 审计日志可查某人何时改了某插件配置；
- MCP server 配置能生成标准 `mcp.json` 片段或等价结构。

---

## 6. 验收清单（总表）

### 6.1 交互验收

- [ ] 侧栏只有一个插件相关入口，不再出现多个插件顶级菜单。
- [ ] Drawer 从左侧/顶部任意工作流入口都能打开。
- [ ] Drawer 内左侧插件列表、右侧配置/状态分栏清晰。
- [ ] 选中插件后，配置表单由 `settings` 自动渲染。
- [ ] 启停开关状态与后端一致，刷新后保持。
- [ ] `重新扫描` 后列表更新，已有启停/配置不丢失。
- [ ] 支持 ESC / 遮罩 / 关闭按钮关闭 Drawer。
- [ ] `local-agent-bridge` 状态显示来自 probe，不是写死文案。
- [ ] 新增一个仅含 manifest 的插件后，无需改前端代码即可出现在 Drawer。
- [ ] `/settings` 的 services tab 可跳转到 Drawer 并定位桥接插件。

### 6.2 数据与 API 验收

- [ ] `GET /plugins` 返回插件列表，字段与 `PluginItem` 对齐。
- [ ] `GET /plugins/:id` 返回单个插件完整配置与 bridge 声明。
- [ ] `POST /plugins/:id/toggle` 后 `GET /plugins/ui-slots` 同步更新。
- [ ] `POST /plugins/:id/config` 保存后回读一致，敏感字段脱敏。
- [ ] `GET /plugins/:id/probe` 返回结构化 `PluginBridgeProbe`。
- [ ] probe 由后端发起，浏览器无 CORS 错误。
- [ ] manifest 删除插件目录后，sqlite 残留记录不影响列表。

### 6.3 架构验收

- [ ] 不新增插件详情页特判。
- [ ] 不把插件配置散落到多个页面组件。
- [ ] 不引入与现有 Nuxt UI / Tailwind 冲突的新 UI 体系。
- [ ] 插件配置 schema 向后兼容 `string | boolean | select`。
- [ ] bridge 协议字段可扩展到 MCP stdio / CLI / HTTP。
- [ ] 凭据引用化，配置不存明文 token。
- [ ] 租户隔离复用现有 WorkspaceGuard / workspace 维度。

### 6.4 回归验收

- [ ] 现有 `/plugins` 页面不白屏。
- [ ] 现有 `/plugins/local-agent-bridge` 书签可重定向或至少不 404。
- [ ] 现有侧栏 flow/studio/resources 基础导航不受影响。
- [ ] settings 现有 rules/basic/services/members/invites tabs 正常。
- [ ] `local-agent-bridge` 和 `video-importer` 两个插件都能在 Drawer 中配置。
- [ ] 构建通过：`pnpm --filter web build` 与 `pnpm --filter api build`（或项目等价命令）。

---

## 7. 风险与取舍

| 风险 | 说明 | 缓解 |
| --- | --- | --- |
| Drawer 承担过多职责 | 插件管理、配置、状态、动作都在一个面板里，可能变臃肿 | 用分段 tabs / 折叠面板；列表与详情分栏；复杂动作 P2 再做 |
| 移除插件顶级 slot 影响用户习惯 | 当前插件在侧栏直接可见 | P0 保留 `/plugins/:id` 兼容；P1 在 Drawer 内提供快捷操作 |
| manifest 扩展导致旧插件不兼容 | 新字段可选，旧插件仍可加载 | 所有新增字段 optional，默认 `bridge: none` |
| probe 过多导致性能问题 | Drawer 打开时对每个插件探测 | P1 只探测当前选中 + 有 bridge 声明的插件；P2 做 overview 批量接口 |
| 配置值类型扩展带来校验复杂度 | number/json/password 等需要新校验 | 前端 schema 渲染器统一校验，后端仍按插件自定义 rule 校验 |

---

## 8. 参考链接汇总

- VS Code Contribution Points: https://code.visualstudio.com/api/references/contribution-points
- VS Code Settings UX Guidelines: https://code.visualstudio.com/api/ux-guidelines/settings.md
- VS Code Configuring Settings: https://code.visualstudio.com/docs/configure/settings
- Cursor Plugins: https://cursor.com/docs/plugins.md
- Cursor MCP: https://cursor.com/docs/mcp
- Cursor Coding Agent MCP: https://cursor.com/guides/coding-agent-mcp
- JetBrains Plugin Security: https://plugins.jetbrains.com/docs/marketplace/understanding-plugin-security.html
- Raycast Preferences API: https://developers.raycast.com/api-reference/preferences
- Raycast Manifest: https://developers.raycast.com/information/manifest
- Obsidian Settings UI: https://docs.obsidian.md/plugins/ui/settings
- Obsidian addSettingTab: https://docs.obsidian.md/Reference/TypeScript+API/Plugin/addSettingTab
- Obsidian Declarative Settings Migration: https://docs.obsidian.md/plugins/guides/migrate-declarative-settings
- Home Assistant Config Flow: https://contributors.home-assistant.io/core/integrations/config-flow/
- Home Assistant Options Flow: https://contributors.home-assistant.io/core/integrations/options-flow/
- Home Assistant Config Entries: https://contributors.home-assistant.io/core/integrations/config-entries/
- n8n Community Nodes GUI Installation & Management: https://docs.n8n.io/integrations/community-nodes/installation-and-management/gui-installation
- n8n Credentials: https://docs.n8n.io/build/understand-workflows/create-and-edit-credentials
- Dify Plugin Info by Manifest: https://docs.dify.ai/en/develop-plugin/features-and-specs/plugin-types/plugin-info-by-manifest
- Dify General Specifications: https://docs.dify.ai/en/develop-plugin/features-and-specs/plugin-types/general-specifications
- Dify Marketplace Listing: https://docs.dify.ai/en/develop-plugin/publishing/marketplace-listing/submit-plugin-to-marketplace
- ComfyUI Docs: https://docs.comfy.org/zh
- ComfyUI Site: https://comfy.org/zh-CN/

项目内依据：

- `apps/web/app/pages/plugins/index.vue`
- `apps/web/app/pages/plugins/[id].vue`
- `apps/web/app/composables/usePlugins.ts`
- `apps/web/app/pages/settings.vue`
- `apps/web/app/components/AppSidebar.vue`
- `plugins/local-agent-bridge/manifest.json`
- `plugins/video-importer/manifest.json`
- `docs/PLUGIN_ARCHITECTURE_RESEARCH.md`
- `docs/PLUGIN_P1_IMPLEMENTATION.md`

---

## 9. 给实施者的最终建议

先做 P0：把「插件与桥接」做成 Drawer，配置表单从详情页抽出来，状态卡改成 bridge 声明驱动。这一步改动小、收益大，直接解决「没有统一入口 + 每插件特判 + 配置脱离工作流」三个痛点。P1 再补 manifest bridge 字段、probe 结构化、深链和 settings 集成。P2 才考虑市场、MCP、租户治理和多租户审计。

不要从市场/registry 开始做。当前最缺的是统一交互壳和声明式配置契约，不是安装源数量。
