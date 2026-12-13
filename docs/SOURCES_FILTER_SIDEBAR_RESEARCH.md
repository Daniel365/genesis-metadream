# 选题页筛选逻辑收拢到右侧侧边栏（Sheet/Drawer）调研

> 目标：把 `apps/web/app/pages/sources.vue` 的筛选类控件收拢到右侧侧栏，主区只保留决策层内容（RisingTopicCard 决策卡 + 选题看板结果）。
> 性质：调研 + 设计 spec，本次不含代码实现。所有现状结论均带 `文件:行号` 取证；平台结论均带来源链接与证据强度标注。

---

## 0 结论先行

1. **现状是"筛选散落三处 + 主区混杂决策"**：`sources.vue` 的筛选控件分布在结果条（低粉爆款/排序）、`SourceFilterBar`（搜索/平台/角度/详细筛选/采集）、左侧 `SourceTaxonomyTree`（分类树二次过滤）三个位置；而真正该占据主区的决策卡 `RisingTopicCard` 与这些工具行平铺混排（`sources.vue:68–175`）。收拢方向正确：把三处筛选控件收进一个右侧 Drawer，主区只留 `RisingTopicCard` + 结果条 + 看板卡片。

2. **副驾 `setFilter` bridge 是柔性写入口，迁移时只要保住"单一状态源 + 副作用"契约就不会断**：`copilotFilterBridge`（`sources.vue:494–500`）用 `Object.assign(filters.value, patch)` 直接写 `useSourcesFilter` 的 `filters` ref，并强制 `tab='radar'`、`view='board'`。侧栏只要继续读写同一个 `filters` ref、保留这两个副作用，AI 一句话改筛选仍能驱动侧栏高亮与列表刷新——**这是 P0 红线，不能有第二份筛选状态**。

3. **平台共识支持"右上单一入口 + 主区实时更新 + URL 可分享 + 多选 + 一键清除 + 折叠收纳"**：Linear 官方文档明确"筛选后列表实时更新、筛选写入 URL 可复制分享（仅主筛选入 URL，视图选项/快捷筛选不入）、支持 F 快捷键、AI 自然语言筛选、多选算符"（强证据）；Notion 官方明确"筛选集中在右上角 View settings 菜单、Side peek 右侧打开且左侧保持交互、Copy link to view"（强证据）；Airtable 官方明确"has any of 多选算符 + 重复参数表达多选 + `filterConjunction=or` + URL 筛选可被用户移除，故不能当权限层"（强证据）。这些正好覆盖用户提的"可收起来"。

4. **URL 状态目前是缺口**：当前只有 `?q=`（搜索回显，`sources.vue:335–341`）和 `?view=`（仅初始化读入 `sources.vue:316`，切换不回写）。平台多选/角度/时间/排序都不在 URL，AI 改筛选也不回写 URL。建议 P1 补齐可分享 URL 模型（与副驾共用同一归一化层，见 §4.2）。

5. **前后端筛选参数不同名，别在迁移中"顺手统一"**：后端 `SourcesService.list` 收 `platform/type/days(number)/keyword`（`sources.service.ts:63–83`），前端 `SourcesFilterState` 用 `platforms/angle/days(中文串)/keyword`（`useSourcesFilter.ts:4–15`）；当前前端筛选基本本地计算（`useSourcesFilter.ts:142–177`），仅 `?q=` 与后端 keyword 有对应。侧栏迁移保持"前端本地筛选"现状，后端契约差异记为未取证/后续项。

---

## 1 现状取证（文件:行号）

### 1.1 三层递进布局（现状）
`sources.vue` 已改为三层递进结构，迁移必须保留这个信息层级：

| 层 | 内容 | 行号 |
|---|---|---|
| ① 来源层 | SOURCE 来源胶囊导航（radar/accounts/import/library 四卡，`sourceCards` + `onSourceCard`） | `sources.vue:20–39`，`onSourceCard` `:390–394` |
| ② 视图层 | tab==='radar' 时 views 胶囊（board「热点与采集结果」/ topics「今日选题推荐」），`@click="view = v.key"` | `sources.vue:41–55`，`views` `:445–448` |
| ③ 决策/结果层 | board 视图下：RisingTopicCard → SourceFilterBar → 结果条 → CollapsibleModule(看板) | `sources.vue:68–175` |

### 1.2 筛选控件全景清单（要收拢的对象）

| # | 控件 | 位置（行号） | 绑定状态变量 | 写回方式 | URL 参数 |
|---|---|---|---|---|---|
| 1 | 搜索输入框「搜索标题、作者、关键词（含历史）」 | `SourceFilterBar.vue:68–76` | `filters.keyword` | `@update:model-value` → `setField('keyword', …)` → `emit('update:filters')` | 无（另有顶部 `?q=` 独立镜像，`sources.vue:335–341`） |
| 2 | 统一看板下拉（all/douyin/xiaohongshu/wechat/saved） | `SourceFilterBar.vue:78–91` | `filters.platforms`（`boardScope` computed 取单值） | `setScope()` → `platforms=[key]` 或 `[]` | 无 |
| 3 | 「关键词与规则」抽屉开关 | `SourceFilterBar.vue:93–96` | 本地 ref `openRules` | 组件内 toggle，与 `openAngle` 互斥 | 无 |
| 4 | 采集关键词输入 | `SourceFilterBar.vue:112–120` | `filters.keywords` | `setField('keywords', …)` | 无 |
| 5 | 每平台条数（1–50） | `SourceFilterBar.vue:121–131` | `filters.limit` | `setField('limit', clamp)` | 无 |
| 6 | 平台胶囊多选（全部 + 7 平台，带计数） | `SourceFilterBar.vue:136–153` | `filters.platforms` | `togglePlatform()` 多选增删 / `'all'`→`[]` | 无 |
| 7 | 「选题角度」抽屉开关 | `SourceFilterBar.vue:97–99` | 本地 ref `openAngle` | 组件内 toggle，与 `openRules` 互斥 | 无 |
| 8 | 角度胶囊（全部/低粉爆款/上升热点/今日热搜） | `SourceFilterBar.vue:158–167` | `filters.angle` | `setField('angle', opt)` | 无 |
| 9 | 「详细筛选」折叠开关 | `SourceFilterBar.vue:168–170` | 本地 ref `showAdvanced` | 组件内 toggle | 无 |
| 10 | 内容来源下拉（全部/已采榜单/我的收藏） | `SourceFilterBar.vue:172–182` | `filters.source` | `setField('source', …)` | 无 |
| 11 | 类型下拉（全部/视频/图文） | `SourceFilterBar.vue:183–192` | `filters.kind` | `setField('kind', …)` | 无 |
| 12 | 发布时间下拉（全部/近24h/近7天/近30天） | `SourceFilterBar.vue:193–202` | `filters.days` | `setField('days', …)` | 无 |
| 13 | 已选条件 chips + 无筛选提示 | `SourceFilterBar.vue:204–207` | `activeFilters` / `activeCount`（computed） | 只读回显 | 无 |
| 14 | 「重置筛选」/「重置」 | `SourceFilterBar.vue:58–61,132–134,207` | `resetFilters()` | `emit('reset')` → `sources.vue:90` | 无 |
| 15 | 「热点采集」「按规则采集」动作 | `SourceFilterBar.vue:100–105` | 无（触发 `collect('hot'/'rules')`） | `emit('collect', mode)` → `sources.vue:89` | 无 |
| 16 | 「低粉爆款」快捷胶囊 | `sources.vue:96–104` | `filters.angle`（`toggleLowFans()` `:466–468`） | 直接写 `filters.value.angle` | 无 |
| 17 | 排序胶囊（互动热度/赞粉比/最新发布） | `sources.vue:105–115` | `filters.sort` | `@click="filters.sort = opt.key"` | 无 |
| 18 | 左侧分类树（topic/source/kind 三组，可折叠） | `sources.vue:133–134` + `SourceTaxonomyTree.vue:1–71` | `taxonomySelected`（`sources.vue:397–400`） | `pickTaxonomy()` 切换单选 | 无 |
| 19 | 顶部「清除搜索」 | `sources.vue:13,337–341` | `searchQuery` | 清 `?q=` 并 navigateTo | `?q=` |

> 结论：#1–#15 在 `SourceFilterBar`，#16–#17 散在结果条，#18 在左侧分类树，#19 在标题区——**共 19 个筛选相关触点**，迁移目标是让它们收敛为一个右侧 Drawer（动作类 #15 可保留"采集"按钮在侧栏底部，避免主区出现工具动作）。

### 1.3 状态模型与计算链

- `SourcesFilterState`（`useSourcesFilter.ts:4–15`）：`platforms:string[]`（空数组=全部）、`keyword`、`angle`、`source`、`kind`、`days`、`sort:'heat'|'ratio'|'new'`、`keywords`（采集关键词）、`limit`（每平台条数）。
- 平台常量 `SOURCE_PLATFORMS`（`useSourcesFilter.ts:17–25`）：douyin/xiaohongshu/wechat/x/youtube/other/saved；选项常量 `ANGLE_OPTIONS`/`SOURCE_OPTIONS`/`KIND_OPTIONS`/`DAYS_OPTIONS`（`:27–30`）。
- 默认值 `createSourcesFilters()`（`useSourcesFilter.ts:32–42`）：platforms=[]、各枚举='全部'、sort='heat'、keywords='AI 写作, 自媒体'、limit=10。
- 主计算链：`useSourcesFilter(items)` 解构于 `sources.vue:456` → `filtered`（`useSourcesFilter.ts:142–177`，依次跑 platforms/angle/source/kind/days/keyword + 排序）→ `boardItems`（`sources.vue:459–464`，再叠加 taxonomy 二次过滤）→ 看板卡片 `v-for`（`sources.vue:146–160`）。
- `activeFilters`/`activeCount`（`useSourcesFilter.ts:179–190`）已现成可做侧栏回显 chips，无需重造。

### 1.4 副驾 setFilter bridge 耦合点（红线区）

| 环节 | 取证 |
|---|---|
| tool schema 定义 | `apps/api/src/agentic/tools.registry.ts:83–102`：`setFilter` required `['platforms']`，`properties` 含 platforms(array, enum `PLATFORM_KEYS`)/keyword/days/angle/sort；`compensation` 复位为 `{platforms:[],days:'全部',angle:'全部',sort:'heat'}` |
| agent 编排 | `apps/api/src/agentic/agentic.service.ts:377–390`：若 q 不含 `/sources` 先 push `navigate(/sources)`，再 push `setFilter arguments=JSON.stringify(filter)`；`:60` 注释写明"找+平台+关键词+最近+角度 → navigate+setFilter" |
| 前端注册/注销 | `sources.vue:727–732`：`onMounted registerSourcesFilterBridge(copilotFilterBridge)`、`onBeforeUnmount unregisterSourcesFilterBridge(copilotFilterBridge)` |
| bridge 单例 | `useSourcesFilter.ts:55–69`：`register/unregister/applySourcesFilterFromCopilot`，未注册返回 false |
| 参数归一化 | `useSourcesFilter.ts:75–127`：`normalizeSourcesFilterPatch` 处理平台中文别名、days 别名（最近/7→近7天，今天/24→近24h，30→近30天）、angle 别名、sort 别名，未知值忽略 |
| 页内写入 + 副作用 | `sources.vue:494–500`：`Object.assign(filters.value, patch)`；`if(patch.platforms) tab='radar'`；`if(platforms‖angle‖days‖keyword‖sort) view='board'` |
| 异步等待 | `apps/web/app/composables/copilotActions.ts:184–202`：`setFilter.run` 未注册时短轮询 20×50ms=1s 等 bridge 注册，仍失败返回 `ok:false` |
| 链路总览 | `apps/api/src/agentic/schema.ts:5`（AgentActionType 含 `setFilter`）；`useAgenticCopilot.ts:208/462/581/619`（navigate 后继续跑完 tool_calls） |

**兼容性判定**：bridge 写入的是 `filters.value` 这个 ref 本身，侧栏若通过 `props.filters` + `emit('update:filters')` 读写同一 ref，无需改 bridge；但两点必须显式保住——(a) 侧栏内部若有自己的 draft 副本，需要在 `watch(filters)` 上同步回显，否则 AI 改筛选侧栏不亮；(b) `tab/view` 的强制切换副作用要保留，否则 AI 说完筛选跳回雷达却停在 topics 视图。

### 1.5 前后端参数契约差异（迁移禁区）

- 前端本地筛选：`useSourcesFilter.ts:142–177`（全部在浏览器内计算，`sources.lua` 注释 `:455` 明确"不改后端"）。
- 后端 `GET /workspaces/:id/sources`：`sources.controller.ts:14–18`（`list(@Query() q)` → `svc.list(id,q)`）；`sources.service.ts:63–83` 收 `{platform?, type?, days?:number, keyword?}`，其中 `type=low_fans→isLowFans`、`type=hot→kind==='hot'`，days 用 `published_at >= now - days*864e5`。
- 前端仅 `?q=` → `filters.keyword`（`sources.vue:546–550`），且注释点明"后端 keyword 仅覆盖 title/author/fulltext；历史关键词由本地筛选兜底"。
- 结论：侧栏迁移期间**不要**把前端 `platforms/angle/days中文串` 直接透传后端，否则 days、angle 语义错位。

---

## 2 平台对比表（带链接+证据强度）

**证据强度定义**：**强**=官方文档全文实抓（scrapling 拿到正文）；**中**=官方页面存在但正文未取到 / 官方功能被可信第三方完整描述；**弱**=仅搜索摘要或聚合站描述，需二次核对。

| 平台 | 筛选入口位置 | 承载形态 | 可分享 URL 状态 | 多选/算符 | 快捷筛选 | 已选回显 | 一键清除 | 折叠/收纳 | 来源 | 强度 |
|---|---|---|---|---|---|---|---|---|---|---|
| **Linear** | 顶部 filter 菜单，快捷键 `F` | 菜单 + 高级构建器（AND/OR 嵌套组） | ✅ 主筛选写入浏览器 URL，复制链接即复现；视图选项/快捷筛选/Insights 不入 URL | ✅ `is either of`/`includes any/all/neither` 等算符；quick filter 直接键名 | ✅ Quick search filters（团队/状态/负责人/优先级/标签…直接键入） | ✅ 已应用筛选显示在视图 | ✅ 文档有清除路径 | 高级筛选器按需展开 | [Linear Docs: Filters](https://linear.app/docs/filters) | **强** |
| **Linear（AI 筛选）** | 同 filter 菜单 | 自然语言输入 | 同上 | — | — | — | — | — | [Linear Docs: Filter with AI](https://linear.app/docs/filters#filter-with-ai)（"Show me issues assigned to me" 等） | **强** |
| **Notion** | database 顶部右上角 settings menu → View settings → Filter | 菜单 + advanced filter（AND/OR，最多嵌 3 层） | ✅ `Copy link to view` 直接链接到当前视图 | ✅ advanced filter 支持 AND/OR 组合；multi-select 属性可筛 | ✅ 顶部 🔍 搜索（≥3 页） | ✅ Filter 菜单内可见条件；`•••` 编辑/删除 | ✅ `••• → Delete filter` | ✅ **Side peek**：右侧开页面、左侧 database 保持交互（Table/Board/List/Timeline 默认 side peek）；View settings 集中收纳 Filter/Sort/Group | [Notion Help: Views, filters, sorts & groups](https://www.notion.com/help/views-filters-and-sorts) | **强** |
| **Airtable** | 视图 Filter 按钮 → 条件菜单 | 条件行（Field + Operator + Value）+ 条件组 | ✅ Shared view URL filters：`?filter_Category=Brand%20identity`；重复同名参数=单 filter 多值；`filterConjunction=or` 改跨字段组合 | ✅ `has any of`/`has all of`/`has none of`/`is any of`；最多 49 条件、嵌 3 层 | 以视图/共享链接做快捷入口 | ✅ 条件菜单内列出并可拖动重排 | ✅ 条件旁 trash 图标删除 | 条件组按需添加 | [Airtable: Filtering records using conditions](https://support.airtable.com/articles/9290731839-filtering-records-using-conditions)；[Airtable: Shared view URL filters](https://support.airtable.com/articles/3784973334-Shared-view-URL-filters) | **强** |
| **YouTube Studio** | 左侧菜单 Content / Analytics；Content 页顶部筛选，Analytics 高级模式左侧 Filters 面板 | 内容筛选条 + 左侧 Filters box | ⚠️ 未取到正文佐证 | 多维（日期/时长/状态等，来自搜索摘要） | 搜索栏 | ⚠️ 未取证 | ⚠️ 未取证 | 左侧 Filters box 可视为面板化 | [YouTube Help: Studio 界面](https://support.google.com/youtube/answer/7548152)（正文实抓到左侧菜单结构）；[Content Manager](https://support.google.com/youtube/answer/10947284)；[Advanced Mode Filters](https://support.google.com/youtube/answer/9717005)（搜索摘要） | **中/弱** |
| **TikTok Creative Center** | 各榜单元数据栏（region/industry/objective/period 等） | 内联筛选栏 + 顶部搜索 + 排序选择 | ⚠️ 未见官方 URL 状态说明 | ✅ 多维度（地区/行业/目标/周期/语言/格式/点赞/粉丝区间）；按 For You/Reach/CTR 排序 | ✅ 顶部品牌/关键词搜索 | ⚠️ 未取证 | ⚠️ 未取证 | 榜单切换代替折叠 | [Metricool: TikTok Creative Center 指南](https://metricool.com/tiktok-creative-center/)（第三方全文，引用官方截图）；官方入口 [ads.tiktok.com/business/creativecenter](https://ads.tiktok.com/business/creativecenter/pc/en) | **中** |
| **剪映（CapCut）** | 素材库「素材」选项卡 | 顶部分类（特效/字幕/贴图…）+ 关键词搜索 | ❌ 桌面工具无 URL 概念 | 分类切换 | ✅ 关键词搜索 | ⚠️ 未取证 | ⚠️ 未取证 | 分类面板可视为左侧收纳 | [剪映官网](https://www.capcut.cn/)（官方入口）；分类/搜索来自[搜狐第三方文章](https://www.sohu.com/a/816630942_122057015)、[非凡软件站](https://www.crsky.com/zixun/1017454.html) | **弱** |
| **小红书创作者中心** | 笔记列表页（发布/状态/时间） | 列表 + 搜索 | ⚠️ 未取证 | 按主题/发布时间检索（第三方描述） | ✅ 搜索 | 状态列显示（已发布/审核中/仅自己可见） | ⚠️ 未取证 | ⚠️ 未取证 | [小红书创作服务平台（官方）](https://creator.xiaohongshu.com/)（入口页）；状态/搜索来自[第三方功能介绍](https://m.online-view-xiaohongshu.com.cn/cat/%E5%B0%8F%E7%BA%A2%E4%B9%A6/%E5%B0%8F%E7%BA%A2%E4%B9%A6%E5%88%9B%E4%BD%9C%E6%9C%8D%E5%8A%A1%E5%B9%B3%E5%8F%B0%E5%8A%9F%E8%83%BD%E4%BB%8B%E7%BB%8D%E4%BB%8E%E5%86%85%E5%AE%B9%E7%AE%A1%E7%90%86%E5%88%B0%E6%8E%A5%E5%8D%95%E5%8F%98%E7%8E%B0.html) | **弱** |
| **Secureframe（补充佐证）** | 顶栏 filter 图标 | 打开**右侧 Filters panel** | ⚠️ 未取证 | 多条件 | — | panel 内可见 | ✅ `Clear all filters` | 点图标展开/收起 | [Secureframe Help: Filtering in the app](https://support.secureframe.com/en/articles/15111101-filtering-in-the-secureframe-app)（搜索摘要） | **弱** |

### 2.1 提炼：筛选放右侧的规则

1. **单一入口 + 面板化收纳**：Linear 用 `F` 快捷键/顶部 filter 菜单，Notion 把 Filter/Sort/Group 收进右上角 View settings，Airtable 用条件菜单，Secureframe 直接是右侧 Filters panel。共同点是"主区保持结果、筛选在一处可开合"——**这正是 Drawer 形态的设计依据**，也覆盖用户"可收起来"的诉求。
2. **主区与筛选区可同时可见/交互**：Notion 的 Side peek 明确"右侧开、左侧 database 继续可交互"，Table/Board/List/Timeline 默认侧开。对应到我们：Drawer 打开时看板仍可见并实时更新，而非全屏遮罩。
3. **URL 是"可分享的决策态"，不是权限层**：Linear"复制浏览器地址分享筛选视图"、Notion"Copy link to view"、Airtable"`?filter_*=` 且官方提醒"URL 筛选可被移除，不能用来隐藏私有数据"。我们应照此把 URL 当作筛选快照分享，不承担数据安全职责。
4. **只把主筛选入 URL，UI 细节不入**：Linear 明确"view options、quick filters、Insights filters 不进 URL"。对应我们：`platforms/keyword/angle/source/kind/days/sort` 入 URL，而 Drawer 开合、`openRules/showAdvanced`、taxonomy 树折叠态等 UI 状态不入。
5. **多选要有明确算符与回显**：Airtable 的 `has any of`/重复参数表达多选，Linear 的 `is either of`，Notion 的 advanced filter AND/OR——我们平台多选是"任一命中"（`useSourcesFilter.ts:146–148` 用 `some`），应明确为"OR"并在 chips 中回显。
6. **一键清除是标配**：Secureframe `Clear all filters`、Notion `Delete filter`、Airtable trash 图标、Linear 清除路径。侧栏底部放"重置全部"。
7. **AI 自然语言筛选已有成熟范式**：Linear 官方 "Filter with AI" 与本项目 `setFilter` bridge 同构，说明"AI 一改筛选 → 主区/侧栏同步"是可落地的产品模式，不是我们独有的特殊链路。

---

## 3 目标交互与组件拆分

### 3.1 主区（只留决策层）
保留 `sources.vue` 的三层递进骨架：来源胶囊（①）、视图胶囊（②），board 视图下主区只保留：

- `RisingTopicCard`（`sources.vue:70–75`）——决策卡，含自带折叠（`RisingTopicCard.vue:37–45`）。
- 精简结果条：`共 N 条选题` + 一个「筛选」入口按钮（带 `activeCount` 角标）+ 可选保留排序胶囊（决策相关）。
- `CollapsibleModule` 看板卡片区（`sources.vue:120–175`）——结果层，保留 `#actions` 刷新。
- 左侧 `SourceTaxonomyTree`（`sources.vue:133–134`）：**决策取舍**——它是"分类导航"而非"条件筛选"，可暂留主区左侧；若要彻底"筛选全收拢"，P1 把它作为侧栏一个分组迁入（见 §6）。

### 3.2 侧栏（承载全部筛选）
新增右侧 Drawer（项目已有 Sheet/Dialog 体系，复用即可），内容自上而下：

1. **头部**：标题「筛选选题」+ 关闭按钮；活跃条件数角标。
2. **搜索**：`filters.keyword`（迁入 #1）。
3. **平台多选**：胶囊 + 计数（迁入 #2/#6，统一为一组，删掉"统一看板下拉"与"平台胶囊"两套表达，避免双源）。
4. **选题角度**：胶囊（迁入 #8）+ 结果条的低粉爆款快捷（迁入 #16）。
5. **详细筛选**（可折叠）：source / kind / days 三个下拉（迁入 #10–#12）。
6. **采集规则**（可折叠）：keywords / limit（迁入 #4/#5）。
7. **分类树**（P1 可选迁入 #18）：topic/source/kind 三分组。
8. **已选条件回显**：`activeFilters` chips（迁入 #13），支持点单 chip 移除。
9. **底部动作**：「重置全部筛选」（迁入 #14）+「热点采集 / 按规则采集」（迁入 #15）。

### 3.3 组件拆分建议

| 组件 | 职责 | 关键接口 |
|---|---|---|
| `SourcesFilterDrawer.vue`（新） | 侧栏容器：开合、分组折叠、chips 回显、底部动作 | `v-model:open`、`filters`（v-model）、`activeFilters`、`activeCount`、`countByPlatform`、`platformLabel`、`collecting`；events：`update:filters`、`reset`、`collect`、`close` |
| `SourcesFilterPanel.vue`（新，可选） | 纯筛选表单体，从 Drawer 抽出便于复用/测试 | `v-model:filters` + 各选项常量 props；emit `update:filters` |
| `SourceFilterBar.vue`（改造） | 退化为"主区筛选入口按钮"（显示 activeCount），或整体废弃由 Drawer 取代 | 仅保留 `open` 触发 + 角标 |
| `useSourcesFilter.ts`（保留） | 唯一状态源 + 计算 + 归一化 + bridge 单例，**不拆不改语义** | 既有导出全部保留 |
| `RisingTopicCard.vue` / `CollapsibleModule.vue`（不动） | 决策卡 / 看板折叠 | 既有接口不变 |

> 拆分原则：**状态不搬家，只搬 UI**。所有写入仍走 `useSourcesFilter` 的 `filters` ref，Drawer 只是新的展示外壳。

---

## 4 详细 spec

### 4.1 状态模型（单一状态源）

- 唯一源：`useSourcesFilter(items)` 的 `filters: Ref<SourcesFilterState>`（`useSourcesFilter.ts:132`）。Drawer 与主区**共享同一 ref**，禁止在 Drawer 内 `ref({...props.filters})` 造副本后只在保存时 emit——那会破坏副驾 bridge 的实时回显（§1.4）。
- 若因表单体验需要 draft：必须 `watch(() => props.filters, v => draft.value = structuredClone(v), { deep: true })`，使 AI/URL 写入即时反映到侧栏。
- 写回协议：所有控件经统一 `patch(partial)` 生成新对象 emit `update:filters`，父层 `filters = $event`（沿用 `sources.vue:87` 现有写法），保持引用替换以触发 computed。
- 派生状态沿用现有 computed：`filtered`（`useSourcesFilter.ts:142–177`）、`activeFilters/activeCount`（`:179–190`）、`boardItems`（`sources.vue:459–464`）。
- UI 本地态（不入 URL、不影响筛选结果）：Drawer `open`、分组 `openRules/openAngle/showAdvanced`、分类树折叠——Drawer 关闭不清空筛选。

### 4.2 URL 参数模型（P1，可分享筛选态）

沿用现有 `?q=`/`?view=` 命名风格，建议新增（全部省略默认值以缩短链接）：

| 参数 | 对应字段 | 编码 | 默认省略 |
|---|---|---|---|
| `q` | `filters.keyword`（与现有 `searchQuery` 合并为同一源） | 字符串 | 空串 |
| `view` | `view`（board/topics） | 枚举 | board |
| `platforms` | `filters.platforms` | 逗号分隔 key（复用 `SOURCE_PLATFORMS` key） | 空数组 |
| `angle` | `filters.angle` | 枚举串 | '全部' |
| `source` | `filters.source` | 枚举串 | '全部' |
| `kind` | `filters.kind` | 枚举串 | '全部' |
| `days` | `filters.days` | 枚举串 | '全部' |
| `sort` | `filters.sort` | heat/ratio/new | heat |

规则：
- **双向同步**：`watch(filters, v => router.replace({query: serialize(v)}), {deep:true})`（去抖 200ms）；`watch(route.query, q => applyFromQuery(q))`（复用 `normalizeSourcesFilterPatch` 的别名逻辑，避免两套解析）。
- **不入 URL**：`keywords`/`limit`（采集规则属后端执行参数）、Drawer 开合、分类树折叠——对齐 Linear"只主筛选入 URL"。
- **AI 改筛选也要回写**：bridge 写入 `filters` 后由同一 watch 触发 URL 更新，保证"AI 说完 → 链接可分享"。
- **防止循环**：序列化/反序列化对比规范化后的查询串，相同则不 `replace`。
- 证据依据：Linear 可分享筛选 URL（`strong`）、Airtable 重复参数表达多选 + `filterConjunction=or`（`strong`）。

### 4.3 组件 props / events

`SourcesFilterDrawer.vue`：

```ts
defineProps<{
  open: boolean;
  filters: SourcesFilterState;          // v-model，共享同一 ref
  activeFilters: string[];
  activeCount: number;
  countByPlatform: (key: string) => number;
  platformLabel: (key: string) => string;
  collecting?: boolean;
  taxonomyGroups?: TaxonomyGroup[];     // P1 分类树迁入时使用
  taxonomySelected?: Record<string,string>;
}>()

defineEmits<{
  'update:open': [value: boolean];
  'update:filters': [value: SourcesFilterState];
  'update:taxonomySelected': [value: Record<string,string>];
  reset: [];
  collect: [mode: 'rules' | 'hot'];
  close: [];
}>()
```

- 写入统一走 `patch(field, value)` → `emit('update:filters', {...filters, [field]: value})`；平台多选 `togglePlatform` 复用 `SourceFilterBar.vue:41–49` 逻辑（`'all'`→`[]`，否则 some/toggle）。
- chips：`v-for="a in activeFilters"`，点击 chip 依据 `a` 反查字段移除（建议改为 `{field,label}` 结构以增强可移除性，属 P1 增强；P0 保留只读 chips + 底部重置）。
- 折叠：用现有 `CollapsibleModule.vue`（`defaultCollapsed` prop + `:53` 的 `collapsed` ref）承载"详细筛选/采集规则/分类树"分组，复用其整行点击折叠与 `#actions` 插槽。
- 无障碍：Drawer 用 `role="dialog" aria-modal="false"`（主区仍交互，对齐 Notion Side peek），焦点管理与 Esc 关闭交给底层 Sheet。

### 4.4 与 copilot bridge 契约（P0 红线）

1. **不得新建第二份筛选状态**；bridge 仍 `Object.assign(filters.value, patch)`（`sources.vue:497`）。
2. **副作用保留**：`if(patch.platforms) tab='radar'`、`if(platforms‖angle‖days‖keyword‖sort) view='board'`（`sources.vue:498–499`）。
3. **回显路径**：Drawer 读 `props.filters`（即同一 ref）；若采用 draft，`watch(filters)` 必须同步；AI 改筛选后侧栏对应胶囊/下拉/chips 必须高亮，列表 `boardItems` 必须刷新。
4. **注册时机不变**：bridge 在 `onMounted` 注册、`onBeforeUnmount` 注销（`sources.vue:727–732`）；Drawer 是 sources 页子组件，随页挂载，不影响注册。`setFilter.run` 的 20×50ms 轮询（`copilotActions.ts:189–196`）不要改。
5. **归一化不要动**：`normalizeSourcesFilterPatch`（`useSourcesFilter.ts:75–127`）的中文别名与枚举映射是 AI 参数入口，保持原样；侧栏展示值（中文标签）与 bridge 写入值（key/枚举）必须一致——用 `SOURCE_PLATFORMS`/`*_OPTIONS` 常量做单一映射源。
6. **URL 联动**：bridge 写入后由 §4.2 的 watch 回写 URL（P1）。
7. **回归断言**：AI 调用 `setFilter({platforms:['douyin'],angle:'低粉爆款',days:'最近7天'})` 后，断言：`filters` 命中值、`view==='board'`、`tab==='radar'`、Drawer 内抖音胶囊与低粉爆款胶囊与近7天下拉高亮、列表条目数变化、（P1）URL 含对应参数。

---

## 5 e2e 验收清单（≥10 条可操作步骤）

> 前置：进入选题页 `/sources`，处于 radar / board 视图，有素材数据。

1. **入口收拢**：打开 `/sources`，主区不再出现搜索框/平台胶囊/角度胶囊/详细下拉/采集按钮；只出现一个带角标的「筛选」入口按钮；点击后右侧 Drawer 滑出，看板卡片仍可见。
2. **Drawer 开合不丢状态**：设置 angle=低粉爆款后关闭 Drawer 再打开，低粉爆款仍高亮，列表仍为筛选结果。
3. **平台多选**：在 Drawer 勾选抖音 + 小红书，列表只显示这两个平台；点「全部」清空多选，列表恢复。
4. **快捷筛选迁移**：点侧栏「低粉爆款」胶囊，`filters.angle` 生效、列表刷新；再点取消恢复。
5. **详细筛选折叠**：展开"详细筛选"，选 source=我的收藏 + kind=视频 + days=近7天，列表按 `useSourcesFilter.ts:154–162` 逻辑收窄；折叠分组不影响结果。
6. **chips 回显**：设置平台=抖音、angle=低粉爆款、keyword=AI 后，Drawer 的已选条件区显示对应 chips（对齐 `activeFilters`，`useSourcesFilter.ts:179–188`）。
7. **一键重置**：点「重置全部筛选」，所有控件回到默认（platforms=[]、各枚举=全部、sort=heat），列表恢复全量，URL（P1）筛选参数清空。
8. **采集动作保留**：在 Drawer 底部点「按规则采集」，触发 `collect('rules')` 且按钮进入 collecting 禁用态（`SourceFilterBar.vue:100–105` 行为一致）。
9. **分类树（若 P1 迁入）**：在 Drawer 分类组选某 topic，列表按 `boardItems`（`sources.vue:459–464`）二次过滤；折叠分类组不影响结果。
10. **AI 副驾一句话改筛选 → 侧栏回显 → 列表刷新（核心）**：在副驾输入「只看抖音最近7天的低粉爆款」，应看到 (a) 触发 `navigate(/sources)` + `setFilter`（`agentic.service.ts:377–390`）；(b) 侧栏抖音胶囊、近7天下拉、低粉爆款胶囊同时高亮；(c) 列表条目按新条件刷新；(d) 页面处于 radar/board。
11. **AI 强制视图切换**：先在 topics 视图，让副驾改筛选，验证自动切回 board（`sources.vue:499` 副作用保留）。
12. **URL 可分享（P1）**：设置一组筛选后复制地址，新标签打开该地址，侧栏高亮与列表结果与源页一致；确认 Drawer 开合/分类树折叠不写入 URL。
13. **URL 别名兼容（P1）**：手工把 URL 改成 `platforms=douyin,xiaohongshu&angle=低粉爆款&days=近7天`，页面正确回填。
14. **bridge 未注册降级**：在副驾先单独调用 setFilter 且未打开 sources 页，返回 `ok:false` 提示（不改 `copilotActions.ts:197–199`）；打开 sources 页后同一句生效。
15. **折叠能力（用户诉求）**：Drawer 内"详细筛选/采集规则/分类树"分组均可整行点击折叠（复用 `CollapsibleModule`），折叠态不写入 URL、不影响筛选。
16. **无筛选空态**：设置不可能条件后，看板显示 `Empty`（`sources.vue:162`「暂时没有符合筛选的选题」），提示调整筛选或采集。

---

## 6 P0 / P1 / P2 分期

### P0（必做，保功能不回归）
- 新增 `SourcesFilterDrawer.vue`，把 §1.2 中 #1–#14、#16–#17 控件迁入右侧 Drawer；主区只留决策卡 + 精简结果条 + 看板。
- 保持 `useSourcesFilter` 为唯一状态源，Drawer 与主区共享 `filters` ref。
- **保住副驾 `setFilter` bridge 全部契约**（§4.4）：写入副作用、注册时机、归一化、回显；完成验收 #10/#11。
- 采集动作（#15）随 Drawer 迁入底部；重置（#14）保留。
- 折叠分组用现成 `CollapsibleModule` 实现，满足"可收起来"。
- 回归验收 #1–#8、#10、#11、#14–#16。

### P1（体验与可分享）
- URL 参数模型落地（§4.2）：`platforms/angle/source/kind/days/sort` + 现有 `q/view` 双向同步、去抖、防循环；AI 改筛选回写 URL。
- 平台多选与"统一看板下拉"双源合并为单一多选组（消除 `SourceFilterBar.vue:52–56` 与 `:136–153` 的重复表达）。
- `SourceTaxonomyTree` 迁入 Drawer 作为分类分组（验收 #9）。
- chips 升级为可逐项移除（`{field,label}` 结构）。
- 完成验收 #9、#12、#13、#15。

### P2（进阶，对齐平台高阶能力）
- 高级筛选构建器（AND/OR 嵌套组），参考 Notion advanced filter / Airtable 条件组（当前前端筛选是"各维度 AND、平台内 OR"，扩展需改 `filtered` 计算，属较大改动）。
- 快捷筛选条（保存常用筛选组合为"视图"，参考 Linear quick filters / Notion view）。
- Drawer"仅保存给当前视图/全员"的可见性分层（参考 Notion `Save for everyone`）。
- 侧栏内嵌 AI 筛选输入框（参考 Linear Filter with AI），直接复用 `setFilter` schema。

---

## 7 未取证项

1. **YouTube Studio Content 页筛选面板的具体形态与 URL 状态**：帮助页正文经抓取只拿到左侧菜单结构（`support.google.com/youtube/answer/7548152`），过滤细节来自搜索摘要（`answer/10947284`、`answer/9717005`），未取得官方正文截图级佐证。
2. **剪映 / 小红书创作者中心的筛选面板是否"右侧 / 折叠 / 可分享"**：两者官方页面无筛选文档，结论基于第三方文章与入口页，证据弱；不应作为强设计依据，仅作"创作工具普遍采用分类+搜索"的背景。
3. **TikTok Creative Center 是否把筛选写进 URL**：第三方指南确认筛选项与排序维度，但未见官方 URL 状态说明。
4. **项目现有 Drawer/Sheet 组件的具体 API**：本次只做调研未读组件实现（如 `components/ui/sheet*` 或 shadcn-vue Drawer），§4.3 的 `role="dialog" aria-modal="false"` 与 `v-model:open` 需在实现前对照现有组件校准。
5. **`SourceTaxonomyTree` 的 `TaxonomyGroup` 精确类型**：`buildTaxonomyCounts` 返回值结构来自 `sources.vue:402`，未逐字段取证；P1 迁入前需读其定义确认 props 形状。
6. **后端筛选参数与前端统一的可行性**：后端 `platform/type/days(number)` 与前端 `platforms/angle/days(中文)` 差异（`sources.service.ts:63–83` vs `useSourcesFilter.ts:4–15`），是否需要在后续版本打通"服务端筛选"，本次未评估性能/数据量。
7. **AI `setFilter` 是否允许清空筛选**：tool compensation 用 `platforms:[]`，但 `required:['platforms']` 且 `minItems:1`（`tools.registry.ts:87–93`），实际"清空全部筛选"的语义与侧栏重置按钮是否一致，需在联调时确认。
