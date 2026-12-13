# 插件入口与资源区组织方式调研 & 落地方案

> 调研目的：解决「每新增一个插件，侧栏就多一个顶级菜单」的膨胀问题。
> 结论先行：**不新建顶级模块；把「插件中心」作为资源区唯一固定入口（打开统一 Drawer）；manifest 的 `uiSlots` 从「顶级菜单指令」降级为「Drawer 内分组语义」；侧栏不再按插件展开菜单项。**
> 调研日期：2026-12-13。相关旧文档：`docs/PLUGIN_BRIDGE_CENTER_RESEARCH.md`。

---

## 1. 背景与问题

当前 `apps/web/app/components/AppSidebar.vue` 侧栏四区：创作流程 / 工作室 / 资源 / 账户。

- 工作室区 = 固定项 + `pluginNav('studio')`（「本地 Agent 桥」）+ 固定「插件中心」入口（开 Drawer）。
- 资源区 = 固定项（素材库 / 技能管理 / IP 风格）+ `pluginNav('resources')`（「视频素材导入」）。
- 插件入口来自各 `plugins/<id>/manifest.json` 的 `uiSlots[].section`，由后端 `/plugins/ui-slots` 聚合成 `PluginSlot[]`，前端逐条渲染成菜单项。

**根因**：插件数量与导航项数量线性绑定。插件越多，侧栏越长；`studio` / `resources` 两个区都会被稀释，最终用户找不到固定项。

用户诉求原文要点：
> "本地agent桥，插件中心 放到资源模块……要不就整个新的模块？还是搞类似skill这种管理插件的，不然后续加插件，就会多很多菜单。"

即：入口收敛到资源侧、像 skill 一样统一管理、新增插件不再新增菜单、现有功能仍可到达、`/plugins` 路由保持兼容。

---

## 2. 主流平台怎么组织插件入口（对比表）

| 平台 | 插件入口的组织方式 | manifest 是否直接生成顶级导航 | 配置在哪改 | Overflow / 聚合手法 | 可借鉴点 |
|---|---|---|---|---|---|
| **VS Code** | `contributes` 贡献点：`commands` 进命令面板、`configuration` 由 Settings 编辑器统一渲染、`views`/`viewsContainers` 可挂活动栏、`submenus` 提供占位 | 否——插件只声明贡献点，宿主决定落位 | 统一 Settings 编辑器（`contributes.configuration` 自动生成 UI） | 命令面板（Ctrl+Shift+P）收纳全部命令；`submenus` 把多命令收进一个子菜单 | manifest 只描述「能力/贡献」，宿主统一渲染；配置面板不按插件新建 |
| **Cursor / Grok Build** | 侧栏统一 **Customize** 页管理 rules / skills / agents / commands / MCP / hooks，按 user/workspace/team scope 过滤 | 否——一律进 Customize，不在主导航按插件加项 | Customize 页内就地启停 / 配置 | Marketplace + Default Off/On/Required 三种安装模式 | 「统一 Customize = 本项目插件中心 Drawer」的直接对标 |
| **Figma** | 每个插件一个 `manifest.json`，`menu?: ManifestMenuItem[]` 可嵌套 submenu / separator / command；一插件多命令收进一个 submenu | 否——插件在 Plugins 面板统一入口，内部 submenu 展开 | 插件内自有 UI / 参数声明 | submenu 收纳多命令；`parameters`/`parameterOnly` 支持快捷操作 | 一个插件 = 一个聚合项，命令在内部展开而非平铺 |
| **Notion** | 连接（Integrations/Connections）统一在设置中授权与管理，页面内不按集成加导航项 | 否 | 设置中的连接管理页 | 连接作为能力附着在页面，不占导航 | 「能力附着、不占导航」的取向（官方帮助页本次返回 404，结论参考既有调研，标注为弱证据） |
| **Obsidian** | Settings → Community Plugins 统一管理启用/禁用与设置 | 否——插件不进主导航，绝大多数插件通过命令面板调用 | Settings → Community Plugins | 命令面板承载插件命令；设置面板用标题分组（官方指引建议插件设置最多二级标题，避免新增顶层 heading） | 插件能力与设置都收进「中心 + 命令面板」，不侵入主导航（本次官方页抓取为空，结论来自搜索摘要 + 既有调研，弱证据） |
| **Raycast** | manifest 按 command 或 extension 共享声明 preferences；`openExtensionPreferences()` / `openCommandPreferences()` 就地打开配置 | 否——所有命令进统一命令面板 | 命令内就地打开偏好面板 | 命令面板统一检索；必填偏好打开命令前强制填写 | 配置按需打开、必填前置校验；中心之外无需菜单 |
| **Chrome 扩展** | `browser.action` 图标默认收进工具栏的 **extensions menu（拼图图标）**，用户可手动 pin 到工具栏 | 否——默认进溢出菜单，不自动占主工具栏 | 扩展自有 popup / options 页 | 溢出菜单（拼图）收纳全部扩展，pin 只给高频项 | 「默认收纳进溢出区，pin 才上主栏」——正好对应本项目的「默认进 Drawer」 |
| **DSH（本项目宿主生态）** | 工具/MCP/技能统一管理，工具按需激活，不按工具加主导航 | 否 | 连接器/技能面板统一配置 | 渐进式发现 + 会话内按需启用 | 与本项目「插件中心统一管」同构（来自 `docs/PLUGIN_BRIDGE_CENTER_RESEARCH.md` 既有调研） |

**来源**（正文已抓取核对）：
- [VS Code Contribution Points](https://code.visualstudio.com/api/references/contribution-points/)
- [Cursor / Grok Build Plugins](https://docs.grok.com/build/agents-window/plugins)（原 `https://cursor.com/docs/plugins` 重定向至此，文档标注 2026-12-09 更新）
- [Figma Plugin Manifest](https://developers.figma.com/docs/plugins/manifest/)
- [Raycast Preferences](https://developers.raycast.com/api-reference/preferences)
- [Chrome `browser.action`](https://developer.chrome.com/docs/extensions/reference/api/action)
- [Obsidian Plugins UI](https://docs.obsidian.md/plugins/ui/settings)（本次抓取为空，弱证据）
- Notion 帮助页 `/help/integrations`、`/help/manage-connections` 本次返回 404（弱证据）

### 2.1 六条共性模式

1. **声明式贡献，而非命令式占位**：manifest 描述「我提供什么能力 / 属于哪个分组」，宿主决定如何呈现。
2. **宿主统一渲染配置**：配置由统一 Settings / Customize / Preferences 面板根据声明自动生成，插件不自带一套导航。
3. **单一中心入口**：所有插件在一个中心（扩展视图 / Customize / 插件中心 Drawer）里被发现和管理。
4. **就地打开配置**：配置按需从卡片打开，无需常驻菜单项。
5. **溢出收纳 + 手动置顶**：默认收进溢出区（Chrome 拼图菜单），只有高频项才被用户 pin 到主栏。
6. **安装 / 启用 / 配置三态分离**：市场发现、启停开关、参数配置是三个独立动作。

---

## 3. 候选方案对比

| 方案 | 做法 | 解决膨胀？ | 代价 | 评价 |
|---|---|---|---|---|
| A. 收敛到资源区，插件平铺进资源 | 把 studio 的插件项也搬进资源区，资源区统一列插件 | ❌ 只是把膨胀从两个区搬到一个区，插件继续增长仍会撑爆资源区 | 低 | 治标不治本 |
| B. 新建独立顶级模块（如「扩展」） | 新增一个导航分区专放插件 | ❌ 同样只是搬家，新模块自身会膨胀；多一个顶级分区挤占导航 | 中 | 治标不治本，还多一层 |
| C. **统一插件中心 Drawer + 资源区单一入口 + slot 降级为分组语义** | 侧栏资源区恒定一个「插件中心」入口；插件不生成顶级菜单；manifest slot 只在 Drawer 内决定分组；Drawer 内按分组列出可跳转/可配置的插件入口 | ✅ 导航项数量与插件数量彻底解耦，恒定 1 个 | 中 | **推荐** |

---

## 4. 推荐结论

**采用方案 C。不新建模块，也不把插件平铺进资源区。**

具体形态：

- **资源区**：在固定项（素材库 / 技能管理 / IP 风格）之后，只有一个「插件中心」入口（带插件数量 badge），点击打开 Drawer。工作室区不再有「插件中心」和插件菜单项。
- **插件中心 Drawer**（已存在，扩展之）分四个 Tab：
  1. **插件入口**（新增）：按 manifest `section` 分组（工作室 / 资源 / 创作流程），每组列出插件卡片，点击「打开」跳插件页。这就是「本地 Agent 桥」「视频素材导入」的新落点。
  2. **已安装**：启停 / 配置 / 卸载 / 跳详情。
  3. **插件市场**：manifest 扫描，安装即启用。
  4. **本地桥接**：`PluginBridgeConfig` 专用配置与探测。
- **manifest `uiSlots` 的新语义**：不再是「在侧栏加一个顶级菜单」，而是「在插件中心的『插件入口』Tab 里归入哪个分组」。新增插件即使声明 `section: "studio" | "resources" | "flow"`，也只会在 Drawer 对应分组出现，**侧栏恒定不变**。
- **路由兼容**：`/plugins` 与 `/plugins/<id>` 全部保留；`/plugins` 页仍可访问（也可由资源区入口在需要时改为跳转，本次保留打开 Drawer 的现行为）。

**为什么选 C**：
- 只有 C 把「插件数量」与「导航项数量」解耦——A/B 都只是搬家，插件一多照样膨胀。
- 与主流平台一致：VS Code 扩展视图、Cursor Customize、Chrome 拼图菜单、Raycast 命令面板，都是「单一中心 + 内部分组」，没有一家按插件在主导航加项。
- 复用已存在的 `usePluginCenter` / `PluginCenterDrawer` / `PluginBridgeConfig`，改造量可控，风险低。
- 用户希望「像 skill 一样统一管理」——skill 就是统一在技能管理页管理，插件照此收敛到插件中心。

---

## 5. 落地步骤（文件级）

1. **`apps/web/app/components/AppSidebar.vue`**
   - 删除 `pluginNav()` 与 `studio` 里的 `pluginNav('studio')`、固定「插件中心」入口。
   - 资源区 `resources` 改为 `[...resourcesBase, 插件中心入口]`；入口 `action` 打开 Drawer，`badge` 显示插件入口数。
   - 资源区模板补 badge 渲染（工作室区已有，资源区补齐）。
2. **`plugins/local-agent-bridge/manifest.json`**
   - `uiSlots[0].section` 从 `studio` 调整为 `resources`（用户诉求「本地 Agent 桥放到资源模块」），保留 `path` 与 `order`，路由不变。
3. **`plugins/video-importer/manifest.json`**
   - 已为 `resources`，保持不变（分组语义已在 C 方案中生效）。
4. **`apps/web/app/composables/usePluginCenter.ts`**
   - 引入 `usePluginSlots`；新增 `groupedSlots`（按 section 分组、映射插件实体）供 Drawer 的「插件入口」Tab 使用。
   - `openDrawer()` 时确保 slots 已加载。
   - `PluginCenterTab` 增加 `'entries'`。
5. **`apps/web/app/components/PluginCenterDrawer.vue`**
   - 新增「插件入口」Tab，按 `groupedSlots` 分组渲染插件入口，点击「打开」跳 `slot.path`。
   - 更新标题/描述文案。
6. **`apps/web/app/components/PluginCard.vue`**
   - 修正既有 `import type` 的名字笔误（`UIPluginSettingOption` / `UIUIPluginSetting` → `PluginSettingOption` / `UIPluginSetting`），消除潜在类型错误。

**不改动**：`library.vue`（另一代理并行处理）、`sources.vue`、`layouts/default.vue`、auth 相关、后端 API、`usePlugins.ts`、记忆库。

---

## 6. 风险与回滚

| 风险 | 表现 | 缓解 / 回滚 |
|---|---|---|
| 插件入口「藏深了」 | 用户找不到「本地 Agent 桥」 | Drawer 首屏即「插件入口」Tab 并置顶；入口带 badge；`/plugins` 路由仍直达 |
| slots 未加载导致分组为空 | 打开 Drawer 看不到插件入口 | `openDrawer()` 主动 `loadPluginSlots()`；空态给出提示与「重新扫描」 |
| 既有书签/文档指向旧菜单路径 | 用户习惯被打破 | 所有插件页 path 不变，`/plugins/<id>` 全部兼容 |
| 类型/构建错误 | build 失败 | 修正 `PluginCard.vue` 类型名；跑 `pnpm --filter @metadream/web build` 验证 |
| 并行改 `library.vue` 冲突 | 文件互相覆盖 | 本次写入作用域严格避开 library.vue 及其它禁改文件 |

**回滚**：全部改动集中在 5 个前端文件 + 1 个 manifest，均为可撤销的局部编辑；回滚即恢复 `AppSidebar.vue` 的 `pluginNav` 渲染、移除新增 Tab、还原 manifest `section`。无数据库迁移、无 API 变更、无路由删除。
