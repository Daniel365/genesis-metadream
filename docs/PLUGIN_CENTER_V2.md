# PLUGIN_CENTER_V2 · 插件中心组件化与单一配置来源

> 结论先行：插件相关的一切（入口、已安装、市场、本地桥接、单插件配置）收敛到**一个侧栏入口 + 一个 Drawer + 一个详情页**。
> 表单只有一个实现，schema 只有一个来源（`manifest.settings`），类型只有一个文件（`apps/web/app/types/plugin.ts`）。

## 1. 为什么不再新增菜单

侧栏菜单是**导航**，插件是**能力**。插件数量增长时若每个插件生成一个顶级菜单，侧栏会被撑爆且顺序不可控。
因此 `AppSidebar.vue` 的 resources 组末尾恒定一个「插件中心」入口（badge = uiSlots 总数），
所有插件入口在 Drawer 的 `entries` tab 内按 `section` 分组收纳 —— **新增插件只增加分组内的行，不增加菜单**。

## 2. 组件结构（文字树）

```
components/
├─ PluginCenterDrawer.vue        # 唯一插件抽屉（Sheet + Tabs）
│  ├─ entries    → 按 section 分组的 uiSlots 行（点击 navigateTo）
│  ├─ installed  → PluginCard 列表
│  ├─ market     → PluginCard(mode=market) 列表 + 重新扫描
│  └─ bridge     → 按插件分组（bridgeGroups），每组一个 PluginBridgeConfig
├─ PluginCard.vue                # 卡片：name/description/version/capabilities/开关/配置/详情
│  └─ plugin/PluginSettingsForm.vue   # ← 内嵌展开，就地编辑
├─ PluginBridgeConfig.vue        # 桥接端点 + 状态条 + 插件配置 + 日志摘要
│  └─ plugin/PluginSettingsForm.vue   # ← 端点字段与 settings 都走同一表单
└─ plugin/
   └─ PluginSettingsForm.vue     # 全项目唯一的配置表单实现

pages/plugins/
├─ index.vue                     # /plugins 列表页（保留，网格 + 开关 + 详情链接）
└─ [id].vue                      # 三段式详情：左 240px 信息卡+锚点，右 概览/配置/桥接与探测
   ├─ 概览               → page.title/description + uiSlots(section/label/path/order + 打开)
   ├─ 配置               → PluginSettingsForm + 恢复默认 / 保存 + inline 成功失败
   └─ 桥接与探测         → PluginBridgeConfig（需桥接时）或灰字「该插件不需要桥接」+ 最近事件

types/plugin.ts                  # 类型 + 纯函数（normalize/getDefault/isPassword/needsBridge）
composables/usePluginCenter.ts   # 全局单例状态与 API（唯一数据入口）
composables/usePlugins.ts        # 仅 uiSlots 拉取
```

## 3. settings 类型表

| type | 渲染 | 校验 | 说明 |
|---|---|---|---|
| `string` | `ui/Input` | required 非空 | 默认 |
| `text` | `ui/Textarea`（`rows` 可配，默认 3） | required 非空 | 多行 |
| `number` | `ui/Input type=number` | 有限性 + `min` / `max` | 空串不强制给 0 |
| `boolean` | 自绘 `role=switch` 开关 | 无（required 不参与） | 缺省 `false` |
| `select` | `ui/Select` + `<option>` | 必须命中 `options` 之一 | `options` 支持 `string[]` 与 `{label,value}[]` |
| `password` | `ui/Input type=password` + 「显示/隐藏」 | required 非空 | `sensitive: true` 等价 |
| `path` | `ui/Input` + `font-mono` | 不含空白字符 | 固定提示「本机绝对路径」 |
| `url` | `ui/Input inputmode=url` | `/^https?:\/\//i` | 非法时下方红字 |
| 其它 | 只读 `div`（`font-mono`） | 无 | 一行 `text-[11px]` 灰字「该类型暂不支持编辑」 |

样式约定：label 左 + required 红星；`help` 在输入下方 `11.5px text-muted-foreground`；错误行 `12px text-destructive`。
组件受控：不改 `props.modelValue`，内部 `reactive` 副本，改动即 `emit('update:modelValue', next)`；
另 `emit('validity', hasError)` 供父组件禁用保存按钮。`layout` 支持 `stack`（单列）/ `grid`（≥sm 两列）。

## 4. 配置读写链路

```
plugins/<id>/manifest.json  ──(scan)──►  PluginService.manifests
        │ settings[]                              │
        │                                         ├─ GET  /plugins            → list（含 settings + config + enabled）
        ▼                                         ├─ GET  /plugins/:id        → { plugin }
   POST /plugins/:id/settings                     ├─ POST /plugins/:id/settings → { plugin, errors[] }
   body { settings: {...} }                       ├─ POST /plugins/:id/config   → { plugin }（非 schema 字段，如 host/port）
        │                                         ├─ POST /plugins/:id/probe    → { probe }
        ▼                                         ├─ GET  /plugins/:id/events   → { events[] }
   saveSettings(): 按 schema 校验/归一化            └─ POST /plugins/:id/toggle   → { plugin }
        │  未知键丢弃 · number→数字 · boolean→布尔
        │  select 白名单 · url 正则 · path 禁空格 · required 校验
        ▼
   sqlite `plugins.config`（复用 plugin 表原字段，不新建表）
        │
        ▼
   usePluginCenter.saveSettings() → 更新 plugins 状态 + 拉 events
        │
        ▼
   PluginSettingsForm（Drawer 卡片内嵌 / 详情页 section#plugin-settings / 桥接面板）
```

要点：schema 由后端从 manifest 透传，前端**不硬编码任何字段名**；表单值来自 `plugin.config`；
`config` 里比 schema 多出的键（如桥接 `host` / `port`）由 `saveConfig` 单独保存，两者互不覆盖。

## 5. 桥接探测流程

```
UI（重新探测 / 详情页 onMounted）
  └─ usePluginCenter.probe(id)  →  POST /plugins/:id/probe
       └─ PluginService.probe(id)
            ├─ needBridge(manifest)?  否 → { ok:true, detail:'该插件不需要桥接' }
            ├─ 读 config.host / config.port（默认 127.0.0.1:18472）
            ├─ fetch http://host:port/v1/models 与 http://127.0.0.1:port/v1/models（1.5s 超时）
            ├─ 并行 which/where codex、opencode（execFile，3s 超时，失败 resolve(null)）
            └─ 组合：HTTP 通 → ok:true + url；仅可执行存在 → ok:true + agents；都无 → ok:false + detail
       └─ 返回 { ok, online, latencyMs, detail, url?, agents?, observedAt }，**失败也返回对象，不抛 5xx**
  └─ 结果写 probes[id]，并 record() 进内存事件环（最多 60 条，重启清空）
```

前端只做展示：状态条、`latencyMs`、`agents` 路径、日志摘要；没有记录时显示空态文案，**不伪造历史**。
`bridgeGroups` 让每个声明桥接能力的插件各占一组，多插件的探测状态互不覆盖。

## 6. 与 `/plugins` 路由的关系

- `/plugins` 与 `/plugins/:id` 保留：可直达、可分享、可被 uiSlots 的 `path` 引用。
- Drawer 是**快捷入口**：`openDrawer(id, tab)` 打开同一份全局状态，不复制数据；
  卡片上的「详情 →」关闭 Drawer 并 `navigateTo('/plugins/<id>')`，所以两处看到的永远是同一份 `plugins`。
- 侧栏不新增菜单项：入口、市场、桥接都能在 Drawer 内完成，详情页只做深阅读与完整配置。
