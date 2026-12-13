# 插件化 P1 落地说明（2026-12-13）

> 把 [PLUGIN_ARCHITECTURE_RESEARCH.md](PLUGIN_ARCHITECTURE_RESEARCH.md) 的 P1「Plugin manifest + 本地目录加载」真正做进项目。P0（本机 codex agent 通道）此前已完成，本文是插件化体感层。

## 一句话结论

项目根目录 `plugins/<id>/manifest.json` 就是一个插件：放进去即注册、侧栏自动出现入口、可在「插件管理」页开关和配置，**全程不重启**。sqlite 只存启停与配置，manifest 是唯一真源。

## 架构

```
plugins/<id>/manifest.json        ← 本地插件目录（id/name/uiSlots/settings/capabilities）
        │ 扫描
        ▼
apps/api/src/plugins/
  plugin.service.ts               ← 扫描 + sqlite(plugins表) + uiSlots 聚合 + probe
  plugin.controller.ts            ← /api/plugins 系列
  plugin.module.ts                ← 注册进 app.module.ts
        │ HTTP
        ▼
apps/web/app/
  composables/usePlugins.ts       ← useState('plugin-slots') 全局聚合
  components/AppSidebar.vue       ← 工作室/资源分区插入插件 slot + 常驻「插件管理」
  pages/plugins/index.vue         ← 插件管理页（列表 / 开关 / 重新扫描）
  pages/plugins/[id].vue          ← 插件详情 / 配置 / 本机状态探测
```

## 后端接口

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/api/plugins` | 插件列表（含 enabled/config） |
| GET | `/api/plugins/ui-slots` | 侧栏聚合（仅启用插件的 slot） |
| GET | `/api/plugins/capabilities` | 能力声明 |
| GET | `/api/plugins/:id` | 插件详情 |
| GET | `/api/plugins/:id/probe` | 服务端探测本机 agent 桥（避开浏览器 CORS） |
| POST | `/api/plugins/:id/toggle` | 启用/停用 |
| POST | `/api/plugins/:id/config` | 保存配置 |
| POST | `/api/plugins/rescan` | 重新扫描目录（新增插件后无需重启） |

`plugins` 表在 `PluginService.onModuleInit` 里 `CREATE TABLE IF NOT EXISTS`（id/enabled/config/installed_at/updated_at），不侵入 storage SCHEMA。插件目录优先取 `process.env.PLUGINS_DIR`，其次 `process.cwd()/plugins`、`../plugins`、`../../plugins` 等候选，API 从 `apps/api` 启动时命中 monorepo 根的 `plugins/`。

## 内置示例插件

1. **local-agent-bridge（本地 Agent 桥）** — `studio` 分区加入口；声明 `ai.completion / local.agent / offline` 能力；详情页服务端探测 `127.0.0.1:18472` 的 opencode-bridge；配置 agent 引擎/超时。真正的写作调用仍由 `common/ai.service.ts` 的 codex 通道完成（P0）。
2. **video-importer（视频素材导入）** — `resources` 分区加入口；声明 `source.import / video.parse`；对应 sources 页已有的「导入素材」流程。

## 与数字人的关系（回答用户的问题）

- 本机是 **Apple M1 Pro**，MuseTalk / LivePortrait / Wav2Lip 全是 PyTorch + NVIDIA CUDA，本机没有合适 N 卡 → 零成本真数字人在这台机器上跑不通。真要自托管需另配 N 卡机器；否则即梦/火山约 1 元/秒的 API 是最省事的付费档。
- 本机 agent 桥**已经可用**：`codex` + `opencode-bridge(18472)` 都在，成稿已走真模型。所以「先落实插件化」是正确顺序 —— P1 已把桥接能力以插件形式挂进侧栏和管理页。

## 验证证据（本次实测）

- `pnpm --filter @metadream/api build` EXIT=0；`pnpm --filter @metadream/web build` EXIT=0。
- 重启 API 日志：`PluginService plugin runtime ready: .../metadream-media/plugins (2 plugins)`。
- `GET /api/plugins` → 两个插件；`GET /api/plugins/ui-slots` → studio:local-agent-bridge、resources:video-importer。
- toggle 实测：停用 local-agent-bridge 后 ui-slots 只剩 video-importer；启用后恢复。config 保存 `timeout=180` 回读正确。probe → `{"online":true,...opencode-bridge 在线}`。
- ego 浏览器实测（SPACE_ID=27/28/29）：`/plugins` 页两卡片 + 侧栏两入口显示；点开关后侧栏入口同步消失/恢复；详情页能力声明、配置保存（180）、本机状态在线（修 CORS 后走后端 probe）均通过。
- 关键坑：浏览器直连 `http://127.0.0.1:18472` 被 CORS 挡 → 探测改走后端 `/plugins/:id/probe`（服务端 fetch 无 CORS）。

## 下一步（P2/P3，暂未做）

- P2：远端 registry index（防 SSRF）+ 市场浏览/安装 UI + MCP server 管理。
- P3：child-process/WASM/iframe 沙箱、权限声明与授权表、审计事件。当前 P1 的「启用」= 信任本地目录，不做沙箱。

改动文件：`apps/api/src/plugins/*`（新）、`apps/api/src/app.module.ts`、`apps/web/app/composables/usePlugins.ts`（新）、`apps/web/app/components/AppSidebar.vue`、`apps/web/app/pages/plugins/index.vue`（新）、`apps/web/app/pages/plugins/[id].vue`（新）、`plugins/*/manifest.json`（新）、本文档。**未 git commit。**
