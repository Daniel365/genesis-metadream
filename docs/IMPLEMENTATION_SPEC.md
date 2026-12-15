# 一句话成片全链路 · 7 项需求统一落地 Spec

> 状态：调研完成 → 实现阶段入口文档（2026-12-15）
> 目标链路：**选题 → 成稿 → 成片（异步任务）→ 封面图（对话框问关键信息 + 异步任务）**
> 证据来源（三份调研文档，含逐条文件:行号取证）：
> - [UNIFIED_PLATFORM_RATIO_RESEARCH.md](research/UNIFIED_PLATFORM_RATIO_RESEARCH.md)（需求 3/5）
> - [COMPLIANCE_HIGHLIGHT_ASYNC_RESEARCH.md](research/COMPLIANCE_HIGHLIGHT_ASYNC_RESEARCH.md)（需求 2/4）
> - [PRODUCTION_COVER_FLOW_RESEARCH.md](research/PRODUCTION_COVER_FLOW_RESEARCH.md)（需求 1/6/7）

## 决策总表

| # | 需求 | 决策 | 性质 |
|---|---|---|---|
| 1 | 技能管理从右侧侧边栏打开 | 抽 `SkillManagerPanel`（复用 skills/index.vue 内容区）+ `SkillManagerDrawer`（复用 `ui/Sheet.vue`），`SkillQuickPicker` 加 `manage` 事件；writing/production 挂入口；`/skills` 保留为薄壳 | 前端重构 |
| 2 | 违禁词高亮 / 直接改 / 改写异步 | 做正文 `<mark>` 高亮（hits 的 `index`/`length` 切片原文）+「按建议一键替换」；检测保持同步（本地 AC、无积分），改写保持异步；补 `jobId` 持久化 + 跨页恢复 + 任务中心回显 | 前端为主 |
| 3 | 平台选项统一维护（一稿多吃/文案统一复用） | 前端 `apps/web/app/constants/catalog.ts` 单一来源；key 契约：`wechat`=公众号、`wechat_channels`=视频号、`xiaohongshu` 统一（废弃 `xhs` 别名）；后端 `/compliance/meta` 已暴露平台清单，对齐 key；各消费页面从常量派生 | 前端 + 小后端 |
| 4 | 一稿多吃全异步 | 后端已全量 enqueue（调研取证），修硬 bug：前端传 `xiaohongshu` 后端只认 `xhs`，导致小红书按公众号生成+计费；统一 `normalizeFormat`；抽公共 `useJobPolling`（超时/退分/跨页恢复）；进度中心统一读 `jobs` 表 | bugfix + 前端 |
| 5 | 视频/封面比例统一维护 | 比例表含 `9:16`/`3:4`/`4:5`/`1:1`/`16:9`/`4:3`(legacy)/`2.35:1`；cover.vue、production.vue、agentic 相关从表派生；移除 cover.vue 硬编码 `9:16→3:4、其余→4:3` 映射 | 前端 + 小后端 |
| 6 | 成片环境与前序衔接 | URL 契约 `/production?job=&content=&source=&title=`；production.vue 解析 query 预填表单 + 顶部来源角标；DTO 扩 `source_type/content_id/topic_id` 并随 jobSpec 透传；`produceVideo` 回跳带参、结果卡深链；writing 定稿区加「去成片」 | 前端 + 小后端 |
| 7 | 封面表单改常规表单 | 一个连贯 form、三个 fieldset（内容参考 / 封面标题 / 画面与形象）、一个底部提交条；去掉 disabled 控件、折叠隐藏与割裂 Panel；补 label/hint/必填/错误态；`resolvedScript` 统一驱动 AI 标题与生成；按 impeccable craft-floor 校验 | 前端 UI |

## 共享契约（前端 `apps/web/app/constants/catalog.ts`）

```ts
export type PlatformKey = 'douyin' | 'xiaohongshu' | 'wechat' | 'wechat_channels' | 'bilibili' | 'kuaishou' | 'weibo' | 'zhihu' | 'x' | 'youtube' | 'other' | 'saved';
export interface PlatformDef { key: PlatformKey; label: string; aliases: string[]; color?: string; kind: 'feed'|'video'|'article'|'virtual'; }
export const PLATFORMS: PlatformDef[] = [/* 顺序：抖音、小红书、视频号、公众号、B站、快手、微博、知乎、X、YouTube、其他、稍后看 */];
export const normalizePlatform = (v: string): PlatformKey => {/* aliases → key，未知→other */};

export interface RatioDef { key: string; label: string; width: number; height: number; category: 'vertical'|'square'|'horizontal'; platforms?: PlatformKey[]; }
export const RATIOS: RatioDef[] = [/* 9:16, 3:4, 4:5, 1:1, 16:9, 4:3(legacy), 2.35:1 */];
export const normalizeRatio = (v: string): string => {/* 别名归一，未知回退 9:16 */};
```

后端契约（`apps/api/src/common/catalog/`）：导出同样的 key 联合类型 + `normalizePlatform` / `normalizeRatio` 纯函数；`/compliance/meta` 的 `platforms` 输出改为从该常量生成（compliance.rules.ts 的 `COMPLIANCE_PLATFORMS` 与之对齐，`wechat_channels`=视频号）。不新建 pnpm workspace 包（pnpm-workspace.yaml 仅 `apps/*`，跨包配置成本高），采用「双端各自单一来源 + key 契约一致 + API meta 对齐」。

## 逐需求 spec

### 需求 1 · 技能管理 drawer
- 新建 `apps/web/app/components/skills/SkillManagerPanel.vue`：从 `pages/skills/index.vue` 抽出内容区（状态卡 + 分类树 + 技能列表 + 启停/挂载/安装），props 可传 `embedded: boolean` 控制页头显隐。
- 新建 `apps/web/app/components/skills/SkillManagerDrawer.vue`：`Sheet wide` + `SkillManagerPanel embedded`。
- 改 `SkillQuickPicker.vue`：footer「管理技能」由 `navigateTo('/skills')` 改为 `emit('manage')`，保留兜底链接。
- 改 `writing.vue`：`@manage="skillManagerOpen = true"`，挂 `<SkillManagerDrawer v-model="skillManagerOpen" />`；移除/替换 `:89` 的 `NuxtLink /skills`（保留文字入口也行，但主入口是 drawer）。
- 生产页若已有 picker，同样挂 drawer（若实现 C 不涉及，可省）。
- `pages/skills/index.vue` 变薄壳：`<SkillManagerPanel /> + PageHeader`，保留 `/skills` 深链可用。
- 验收：在成稿页点「管理技能」→ 右侧 drawer 打开 → 启停技能成功 → 关闭 drawer 后 writing 页技能列表刷新。

### 需求 2 · 违禁词高亮 / 一键替换 / 异步恢复
- `CompliancePanel.vue`：新增 `highlightedText` computed，基于 `report.hits`（`index`/`length`）把原文切成 `text + <mark class="...">命中词</mark>` 片段；按 `level` 区分 `danger/warn` 样式；点击高亮词弹出建议（`suggestion`），提供「替换为建议」按钮 → emit `replace` 事件带 `{ index, length, replacement }`。
- `writing.vue`：`@replace` 处理——若当前在 diff 视图且结果是定稿，直接改 `result.body` 对应片段；若查的是原稿，则改 `draftText`；改后重新 `compliance/check`。
- 高亮必须在**可见正文**上（结果区 `<pre>`/Textarea 切换：编辑态 Textarea 无法内嵌 mark，diff 态用带 mark 的渲染；提供「查看高亮」切换）。
- `useCompliance.ts`：加 `jobId` localStorage 持久化（key 含 workspace/content），页面 mounted 时若存在未完成 jobId 则轮询恢复结果；任务中心条目能跳回。
- 验收：命中词在结果正文高亮；点替换后正文变化且 hit 消失；改写中途刷新页面，结果回来而非空白。

### 需求 3/5 · 平台与比例统一
- 新建 `apps/web/app/constants/catalog.ts`（见上契约）。
- 新建 `apps/api/src/common/catalog/catalog.ts`（后端纯函数 + 常量），`compliance.rules.ts` 的 `COMPLIANCE_PLATFORMS` / labels 改为从它派生。
- 消费方替换（前端）：`useSourcesFilter.ts`、`useAgenticCopilot.ts`、`tools.registry.ts`(api)、`WorkspaceRulesPanel.vue`、`repurpose.vue`、`cover.vue`、`production.vue`、`agentic.service.ts`(api)、`mcp.service.ts`(api)。
- 关键修正：`repurpose.vue` 的 `formats` 从 `[{key:'wechat'},{key:'xiaohongshu'}]` 改为从 catalog 派生；`cover.vue`/`production.vue` 的比例选项从 `RATIOS` 过滤派生，删掉硬编码映射。
- 验收：平台清单在所有页面顺序/文案一致；切换规则比例后封面/成片选项同步出现；`xiaohongshu` 不再落库成 `wechat`。

### 需求 4 · 一稿多吃异步
- `apps/api/src/repurpose/repurpose.service.ts`：`normalizeFormat(format)` 统一 `xhs|xiaohongshu → xiaohongshu`；`quoteFor`/`start` 全用它；落库 `format` 统一为 `xiaohongshu`。
- 新建 `apps/web/app/composables/useJobPolling.ts`：`pollJob(workspaceId, jobId, { interval, maxAttempts, onTimeout })`，封装等待 + 超时 + 退分提示 + 跨页恢复；`writing.vue`/`cover.vue`/`repurpose.vue` 的本地 `waitJob` 逐步替换。
- 任务列表/进度中心：确保读 `jobs` 表（`/workspaces/:id/jobs`），失败/超时状态可见并可重试。
- 验收：一稿多吃选小红书 → 生成小红书卡片（不是公众号长文）；刷新页面任务记录仍在；超时有明确提示。

### 需求 6 · 成片衔接
- `production.vue`：`const route = useRoute()`，onMounted 解析 `job`/`content`/`source`/`title`；`source` 或 `content` 有值时异步 GET 内容详情预填 `form.script`/`form.title`；顶部渲染来源角标（选题/成稿/一句话成片）。
- `apps/api/src/production/production.service.ts`：`CreateProductionDto` 扩 `source_type?, content_id?, topic_id?`；`create()` 落 `source_id` 与 jobSpec payload 透传。
- `apps/web/app/composables/copilotActions.ts` 的 `produceVideo`：确认后 `navigateTo('/production?job=...&content=...&source=...&title=...')`，带 contentId/topicId；`buildOutcome`/结果卡加深链。
- `writing.vue` 定稿区加「去成片 →」按钮：`navigateTo('/production?content=<result.content_id>&source=writing&title=<title>')`。
- 验收：从成稿定稿点「去成片」→ 成片页自动带入口播稿与标题；一句话成片确认后回跳成片页带来源角标；提交 job 的 `source_id` 落库。

### 需求 7 · 封面表单（impeccable craft-floor）
- 重写 `cover.vue` 的模板：一个 `<form>` + 3 个 `<fieldset class="...">`（内容参考 / 封面标题 / 画面与形象）+ 一个 sticky 底部提交条。
- 字段：内容来源（Radio：导入成稿 / 粘贴口播稿）、来源选择/文稿 Textarea（label + hint + 必填星号）、封面标题（Radio：AI 生成 / 自定义 + 标题输入 + 画面重点）、人物形象（可选，说明用途）、画幅（从 `RATIOS` 派生，说明各平台适配）、积分预估。
- 去 `disabled` 的定稿版本控件；`resolvedScript` computed 统一驱动 `genTitles` 与 `generate`；`ratio` 不再硬编码映射，直接用 catalog key。
- craft-floor：对比度 ≥4.5:1、紧凑组内间距 + 分节上方留白、标题层级清晰、hover/disabled/loading/error/empty 状态齐备、copy 用产品自身语言、按钮命名具体（「生成封面」而非「提交」）。
- 验收：从封面页截图看是一张连贯表单、无割裂卡片；空稿时有明确错误提示；生成按钮在底部固定可见；生成结果与所选比例一致。

## 实现分工（文件边界，避免冲突）

- **impl-catalog**（需求 3/5 基础设施）：`apps/web/app/constants/catalog.ts`、`apps/api/src/common/catalog/*`、`compliance.rules.ts` 的常量派生；**不改页面**。
- **impl-compliance**（需求 2/4）：`CompliancePanel.vue`、`useCompliance.ts`、`writing.vue`、`repurpose.vue`(api+web)、`useJobPolling.ts`。
- **impl-flow-ui**（需求 1/6/7 + 页面接 catalog）：`components/skills/*`、`SkillQuickPicker.vue`、`pages/skills/index.vue`、`production.vue`(web+api)、`cover.vue`、`copilotActions.ts`、`agentic.service.ts`/`tools.registry.ts`/`mcp.service.ts` 中比例/格式常量替换；writing.vue 的 drawer 挂载由 impl-compliance 代做（只加 3 行：import + state + 组件标签 + picker @manage）。
- **主代理 lead**：综合、构建验证、集成修复、ego lite spec + e2e、memory digest。

## 全局验收

- `pnpm --filter @metadream/api build` 与 `pnpm --filter @metadream/web build` 通过。
- `node e2e/api-contract.mjs` 通过（原有 11 项不回归）。
- `ego-browser nodejs < e2e/one-shot-seven-spec.mjs` 通过（新写 spec，覆盖 7 项关键路径）。
- impeccable：`impeccable detect --json --changed` 在改动页面上无 ERROR 级问题（治理完成后执行）。

---

# 第二轮返工 Spec（m00466 用户复核反馈，2026-12-15）

> 触发：用户复核指出「第 3、5 点没完成，比例收录感觉不太对（看即梦）；技能管理抽屉样式有问题，用 impeccable」。
> 流程：派 3 个调研子代理取证（已完成）→ 写文档（已完成）→ 派实现子代理落地 → 集成 build → ego lite 走 spec + e2e。
> 本轮定位为**修漏 + polish refinement**，保留第一轮既有视觉世界与功能，不 redesign、不改产品事实文案。

## 调研证据（本轮新增三份）

- `docs/research/JIMENG_PLATFORM_RATIO_RESEARCH.md`：即梦真实画幅 + 13 处待改清单 + 可落地 RatioDef 结构。
- `docs/research/PLATFORM_CATALOG_AUDIT.md`：平台契约层已统一、消费侧只收一半；P0 串台 bug + 逐条文件:行号 + 7 组 e2e 断言。
- `docs/research/SKILL_MANAGER_DRAWER_STYLE_FIX.md`：抽屉溢出/嵌套卡/断点的铁证 + 逐组件改法 + 13 条 e2e 断言。

## 决策修订（覆盖上文第一轮的同名条目）

### 需求 5 · 比例（修正为即梦官方口径）

- 即梦图片编辑 7 种 `9:16 / 2:3 / 3:4 / 1:1 / 4:3 / 3:2 / 16:9`；即梦同源视频 3.0 Pro API 6 种 `16:9 / 4:3 / 1:1 / 3:4 / 9:16 / 21:9`（默认 16:9）；合并 8 种，`2.35:1` 仅作公众号头图 legacy。
- catalog 从 7 项扩到 10 项（新增 `2:3`/`3:2`/`21:9`）；`4:3` 去 legacy 标记、`3:4` 挂 video、`wide/cinema` 别名改指 `21:9`。
- `RatioDef` 增补 `ratio/generators/displayPixel/platforms/usage/sortOrder/evidence`；`ratiosFor('video')` 从 2 项扩到 5 项（成片 enum 不再锁死二元）。
- 旧 `LEGACY_COVER_RATIO_MAP` 换成 `COVER_DISPLAY_RATIO` 平台×比例二维表（对齐即梦「3:4→1:1/9:16 多尺寸适配」工作流，不反向硬映射）。
- 所有写死比例处改为从目录派生（`normalizeRatio()` / `RATIO_KEYS` / `ratiosFor()`）；两端 catalog 逐字段镜像。

### 需求 3 · 平台统一（消费侧收尾）

- **P0 真 bug**：`agentic.service.ts` 解析「微信视频号」时先命中 `wechat_channels` 又被 `/微信|公众号|wechat/` 命中同句 → 同时下发两个 platform。改为统一 `parsePlatformKeys(q)`：遍历目录 aliases/label/key 按 order 命中、命中即从剩余串剔除；关键互斥断言 `normalizePlatform('微信视频号') !== normalizePlatform('微信')`。
- `tools.registry.ts` 的 `setFilter.description` 由 `PLATFORMS` 生成，与 `enum: PLATFORM_KEYS` 对齐（12 key）。
- 删 `sources.service.ts` 本地 `PLATFORMS` 副本、`platformName`/默认 platforms 从目录派生。
- `workspaces/templates.ts` 去 legacy `xhs`，补齐视频号/快手/微博/知乎场景。
- `repurpose.service.ts` + `jobs.service.ts`：format 归一统一到目录、去 SQL 的 `format IN (?, 'xhs')` 特例。
- 文案统一：wechat 显示名一处定义（目录「公众号」）、other「其他来源」；repurpose.vue / publish.vue / 素材库各页 / 计费页的平台名从目录 label 插值，删重复 map。
- e2e 原则：**锁 key 集合与别名归一，不锁中文文案字面值**（唯一例外：同一 key 跨页 `textContent` 必须相等）。

### 技能抽屉 · impeccable polish refinement

- 保留 Sheet 视觉世界 / 全部功能文案 / 相邻抽屉惯例；只修缺陷（craft-floor + polish §3 triage）。
- P0：embedded 模式用 `@container` 替视口断点（避免视口下断点全开把 560px 抽屉挤爆）；卡片 footer `flex-wrap` 消横向溢出（实测 scrollWidth 622 > clientWidth 549）；去嵌套卡片（SkillCard 去 `<Panel>` surface）。
- P1：Panel embedded 内边距清零交给 Sheet；标题去重（embedded 隐藏重复说明、分类标题 h2→h3）；搜索框 `w-full`；`Sheet.vue` Escape 栈（嵌套抽屉只关栈顶）。
- P2：Stat 紧凑尺寸；骨架/空态适配；writing 入口透传 `focusSurface="writing"`。
- 验收：抽屉 `scrollWidth === clientWidth`、footer 全在右边界内、卡片单/双列且宽≥220px 高≤320px、嵌套卡 surface ≤1、文案只出现一次、Escape 逐层关、无 Vue warning。

## 实现分工（第二轮，文件所有权严格互斥，禁止越界）

> 依赖说明：代理 B 消费代理 A 扩展后的 catalog 导出；A **只增不改函数签名与导出名**，故可并行。三个代理不得编辑彼此文件；确需改对方文件，写入交付报告交 lead 集成。

- **impl-ratio-core（代理 A）**：`apps/web/app/constants/catalog.ts`、`apps/api/src/common/catalog/catalog.ts`；以及仅涉比例不涉平台的消费文件 `apps/web/app/composables/copilotActions.ts`、`apps/api/src/production/production.service.ts`、`apps/api/src/cover/cover.service.ts`、`apps/api/src/mcp/mcp.service.ts`。**禁止碰** agentic.service.ts / tools.registry.ts / templates.ts / settings.controller.ts（这些含平台逻辑，交代理 B 统一改）。
- **impl-platform-consume（代理 B）**：`apps/api/src/agentic/agentic.service.ts`、`apps/api/src/agentic/tools.registry.ts`、`apps/api/src/sources/sources.service.ts`、`apps/api/src/workspaces/templates.ts`、`apps/api/src/repurpose/repurpose.service.ts`、`apps/api/src/jobs/jobs.service.ts`（若路径不同以实际为准）、`apps/api/src/settings/settings.controller.ts`；前端 `pages/repurpose.vue`、`pages/publish.vue`、`pages/cover.vue` 的平台/比例文案、`components/library/*`、`utils/library/shared.ts`（或实际路径）、`components/preview/VideoPreview.vue`、`settings/billing/today/layout/commands/topbar` 中写死平台名处。比例部分只用 A 的目录导出，不重定义 RatioDef。
- **impl-drawer-polish（代理 C）**：`apps/web/app/components/skills/SkillManagerDrawer.vue`、`SkillManagerPanel.vue`、`SkillCard.vue`、`apps/web/app/components/ui/Sheet.vue`、`apps/web/app/components/ui/Stat.vue`（或实际路径）、`apps/web/app/pages/writing.vue`（仅抽屉入口 3 处改动）。**禁止碰** catalog 与任何后端文件。
- **lead（主代理）**：写本 spec、集成三方改动、api/web build、e2e spec 更新、ego lite 执行、memory digest。

## 第二轮全局验收

- `pnpm --filter @metadream/api build` 与 `pnpm --filter @metadream/web build` 双绿。
- `node e2e/api-contract.mjs` 原有项不回归；新增目录镜像 / 别名归一 / 视频号互斥 / compliance meta 契约断言（调研文档 §5 的 7 组）。
- `ego-browser nodejs < e2e/one-shot-seven-spec.mjs` 追加抽屉 13 条断言与比例/平台契约断言后全过。
- impeccable：`detect --json --changed` 无 ERROR；`impeccable shot` 复核抽屉首屏/滚动底/嵌套/空态/390px 窄屏。
- 全部改动留在工作区，不 commit。

---

# 第三轮返工 · 即梦口径统一配置（比例 × 清晰度 × 模型 × 场景 × 工作台）

> 状态：✅ 已落地并验证（2026-12-15）。后端 tsc exit 0；web build exit 0；web 目标六文件零类型错误；e2e ego lite：jimeng-config-matrix 12/12、round2-verify 8/8、one-shot-seven 12/12 全绿；impeccable detect --changed 无告警。实现相对 spec 的偏差：cover 场景模型含图片+视频共 10 项（spec 写图片 5+视频 5，一致）；production 后端按模型校验清晰度（seedance-2-5 仅 auto/480p/720p），前端 Segmented 按模型收窄；repurpose 图卡渲染为 Segmented（非 select）。
> 用户原话（m00937）：①看即梦的图1 视频配置 ②看即梦的图2 视频配置（图片） ③比例可以统一管理，按不同使用场景开放哪些配置，清晰度同理 ④工作台配置里「采集平台 / 一稿多吃产出平台」共用一份配置选取开放哪些配置 ⑤技能管理从侧边栏打开有样式问题，用 impeccable skill 重新整一下
> 调研证据：[JIMENG_UNIFIED_CONFIG_RESEARCH.md](research/JIMENG_UNIFIED_CONFIG_RESEARCH.md)（605 行，含截图对照、官方来源、逐文件行号）
> 前两轮 spec 保持不变；本轮只增补。

## 决策总表

| # | 需求 | 决策 | 性质 |
|---|---|---|---|
| A | 比例目录对齐即梦 | `RATIOS` 10 → 11 项（新增 `9:21`）；`1:1` 加 `video`；`16:9` 加 `graphic`；`21:9` `generators` 加 `jimeng-image`、`usage` 加 `graphic/cover`；`4:5` / `2.35:1` 保持不动 | 两端目录镜像 |
| B | 清晰度目录 | 新增 `RESOLUTIONS`（`ResolutionDef`）：视频 `auto/480p/720p/1080p`，图片 `auto/1.5k/2k/3k`；`usage: ('video'\|'image'\|'cover')[]`、`pixelHint`、`numeric`、`default`、`evidence` | 两端目录镜像 |
| C | 模型目录 | 新增 `MODELS`（`ModelDef`）：视频 5 档（Seedance 2.5 Flash / 2.5（样片模式）/ 2.5 / 2.0 mini / 2.0 Fast VIP）、图片 5 档（Seedream 5.5 / 5.0 Pro / 5.0 Flash / 5.0 Lite / 4.7）；`label` 照抄截图 | 两端目录镜像 |
| D | 场景开放配置 | 新增 `SCENE_CONFIG`（`video`/`cover`/`image`）+ `configForScene(scene, model?)` + `DEFAULT_MODEL` / `DEFAULT_RESOLUTION`；页面选项一律从场景派生，禁止手写 | 两端目录镜像 |
| E | 工作台统一平台配置 | `workspace_settings` 加 `platform_config TEXT DEFAULT '{}'`（`{ enabledPlatforms, scene? }`）；旧 `collect.platforms` / `repurpose.formats` 读兼容派生、写回填；01 选题与 05 一稿多吃共用一份平台多选 | 后端 + 前端 |
| F | 页面接入真实配置 | production/cover 增清晰度+模型选择并提交；repurpose 产出平台从工作台 `enabledPlatforms ∩ repurpose` 派生，图卡场景增比例/清晰度/模型；后端 DTO 校验场景合法值（非法 400） | 后端 + 前端 |
| G | 技能抽屉 impeccable 复核 | 复核第二轮 polish 实机效果（`SkillManagerDrawer`/`SkillManagerPanel`/`SkillCard`/`Sheet`），仍有问题按 container query/去嵌套卡/ESC 栈/表单模式修；容器内不得出现视口断点导致的错位 | 前端 UI |

## 共享契约（两端 `catalog.ts` 逐字节镜像，api 去掉 `~/` 相对 import）

```ts
/* ── 比例（扩 11 项） ── */
export type RatioKey = '9:16'|'2:3'|'3:4'|'4:5'|'1:1'|'4:3'|'3:2'|'16:9'|'21:9'|'9:21'|'2.35:1';
// 既有项字段修订：
//   1:1   usage → ['video','cover','graphic','header']
//   16:9  usage → ['video','cover','graphic','header']
//   21:9  generators → ['jimeng-image','jimeng-video']; usage → ['video','graphic','cover','header']
// 新增 9:21：generators ['jimeng-image']、platforms []、usage ['graphic']、sortOrder 95、evidence 'jimeng-ui-screenshot'
// 派生：ratiosFor('video') 严格 = ['9:16','3:4','1:1','4:3','16:9','21:9']（6 项）
//       ratiosForGenerator('jimeng-image') 且 usage 含 graphic（非 cover-only）= 9 项：1:1,3:4,16:9,4:3,9:16,2:3,3:2,21:9,9:21

/* ── 清晰度 ── */
export type ResolutionUsage = 'video' | 'image' | 'cover';
export type VideoResolutionKey = 'auto'|'480p'|'720p'|'1080p';
export type ImageResolutionKey = 'auto'|'1.5k'|'2k'|'3k';
export type ResolutionKey = VideoResolutionKey | ImageResolutionKey;
export interface ResolutionDef { key: ResolutionKey; label: string; media: 'video'|'image'; usage: readonly ResolutionUsage[];
  pixelHint: number|null; numeric: number|null; note?: string; default?: boolean; sortOrder: number; evidence: string; }
export const RESOLUTIONS: readonly ResolutionDef[]; // 8 项：视频 4 + 图片 4
export function resolutionsFor(media: 'video'|'image', usage?: ResolutionUsage): ResolutionDef[];

/* ── 模型 ── */
export type ModelUsage = 'video' | 'image';
export type ModelKey = 'seedance-2-5-flash'|'seedance-2-5-sample'|'seedance-2-5'|'seedance-2-0-mini'|'seedance-2-0-fast-vip'
  |'seedream-5-5'|'seedream-5-0-pro'|'seedream-5-0-flash'|'seedream-5-0-lite'|'seedream-4-7';
export interface ModelDef { key: ModelKey; label: string; alias: readonly string[]; usage: ModelUsage; tier: string; provider: 'jimeng';
  sortOrder: number; default?: boolean; ratios?: readonly RatioKey[]; resolutions?: readonly ResolutionKey[]; description: string; note?: string; evidence: string; }
export const MODELS: readonly ModelDef[];
export const MODELS_BY_USAGE: (u: ModelUsage) => ModelDef[];
export const DEFAULT_MODEL: Record<ModelUsage, ModelKey>; // { video:'seedance-2-5', image:'seedream-5-5' }
export const DEFAULT_RESOLUTION: Record<'video'|'image', ResolutionKey>; // { video:'auto', image:'auto' }
export function modelAllowsRatio(m: ModelDef, r: RatioKey): boolean;
export function modelAllowsResolution(m: ModelDef, k: ResolutionKey): boolean;

/* ── 场景 ── */
export type SceneKey = 'video' | 'cover' | 'image';
export interface SceneConfig { key: SceneKey; label: string; ratios: readonly RatioKey[];
  resolutions: { video?: readonly ResolutionKey[]; image?: readonly ResolutionKey[] };
  models: readonly ModelKey[]; defaults: { ratio: RatioKey; resolution: ResolutionKey; model: ModelKey }; }
export const SCENE_CONFIG: Record<SceneKey, SceneConfig>;
// video: ratios 6 项（同 ratiosFor('video')）、resolutions 视频 4 项、models 视频 5 项、默认 9:16/auto/seedance-2-5
// cover: ratios = ratiosFor('cover')（9:16,3:4,4:5,1:1,4:3,16:9,21:9）、resolutions 视频 4 + 图片 4、models 图片 5 + 视频 5、默认 3:4/auto/seedream-5-5
// image: ratios = jimeng-image 且 graphic 9 项、resolutions 图片 4 项、models 图片 5 项、默认 3:4/auto/seedream-5-5
export function configForScene(scene: SceneKey, model?: ModelKey): { ratios: RatioKey[]; resolutions: { video?: ResolutionKey[]; image?: ResolutionKey[] } };

/* ── 工作台统一平台配置 ── */
export interface WorkspacePlatformConfig { enabledPlatforms: PlatformKey[];
  scene?: Partial<Record<SceneKey, { ratios?: RatioKey[]; resolutions?: Partial<Record<'video'|'image', ResolutionKey[]>>; models?: ModelKey[] }>>; }
export function normalizePlatformConfig(input: { platform_config?: Partial<WorkspacePlatformConfig>; collect?: { platforms?: string[] }; repurpose?: { formats?: string[] } }): WorkspacePlatformConfig;
```

## 后端改动

1. `apps/api/src/common/catalog/catalog.ts`：按上节扩 11 比例、新增 RESOLUTIONS / MODELS / SCENE_CONFIG / 派生函数 / normalizeRatio 别名（`9：21`,`9/21`,`超长竖版`,`长竖图`,`9x21`）；与 web `catalog.ts` 对应段保持逐字节一致。
2. `apps/api/src/storage/storage.service.ts`：`workspace_settings` 建表加 `platform_config TEXT DEFAULT '{}'`；迁移块补 `ALTER TABLE workspace_settings ADD COLUMN platform_config TEXT DEFAULT '{}'`。
3. `apps/api/src/workspaces/workspaces.service.ts`：`settings()` 读 `platform_config`（缺省经 `normalizePlatformConfig` 从 `collect.platforms ∪ normalize(repurpose.formats)` 回填 `enabledPlatforms`）；`saveSettings()` 合并 `platform_config` 并派生回填 `collect_rules.platforms` / `repurpose_rules.formats`；`applyTemplate()` / `duplicate()` / `create()` 写入 `platform_config`（由模板 `collect.platforms ∪ repurpose.formats` 派生）；所有 INSERT 列清单同步。
4. `apps/api/src/workspaces/templates.ts`：`rulesFromTemplate` 返回 `platform_config`；模板默认比例/清晰度/模型从 `SCENE_CONFIG` 派生。
5. `apps/api/src/settings/settings.controller.ts`：`RATIO_HELP` 用 `RATIOS.filter(r=>!r.legacy)` 派生（补 9:21）。
6. `apps/api/src/production/production.service.ts`：DTO 加 `resolution?: string`、`model?: string`；`create()` 校验 `ratio ∈ SCENE_CONFIG.video.ratios`、`resolution ∈ SCENE_CONFIG.video.resolutions.video`、`model ∈ SCENE_CONFIG.video.models` 且 `modelAllowsRatio/modelAllowsResolution`，非法 `BadRequestException`（文案含字段名）；落库/返回 `resolution/model`（`production_jobs` 表加列并迁移）。
7. `apps/api/src/cover/cover.service.ts`：`start()` 接受 `resolution?`、`model?`，校验 `ratio ∈ SCENE_CONFIG.cover.ratios`、模型 ∈ `SCENE_CONFIG.cover.models`、清晰度 ∈ `SCENE_CONFIG.cover.resolutions` 并集，非法 400；`payload` 存 resolution/model。
8. `apps/api/src/repurpose/repurpose.service.ts`：DTO 加 `ratios?`/`ratio?`/`resolution?`/`model?`（xhs 图卡用 `SCENE_CONFIG.image` 校验，非法 400）；`start()` 校验 `format ∈ enabledPlatforms ∩ surfaces('repurpose')`（读 `platform_config`，无配置回退 `collect.platforms ∪ repurpose.formats`；不在清单内 `BadRequestException` 400）；`quoteFor` 不变计费口径。
9. `apps/api/src/agentic/tools.registry.ts` / `agentic.service.ts` / `mcp.service.ts`：成片/封面工具 enum 与默认值从 `SCENE_CONFIG` 派生；`produceVideo` 参数加 `resolution/model`；`agentic.service.ts` 默认 ratio 用 `SCENE_CONFIG.video.defaults.ratio`，正则补 `4:3/1:1/3:4/21:9`、`480p/720p/1080p` 与模型名。
10. `apps/api/src/sources/sources.service.ts`：`rules()` 优先读 `platform_config.enabledPlatforms ∩ platformsFor('sources')`；`collect()` 抓后按开放平台过滤；报价按过滤后数量。

## 前端改动

1. `apps/web/app/constants/catalog.ts`：与 api 同款全量新增；`RATIO_ALIAS` 加 9:21；`normalizeRatio` 支持 11 key；导出 `SCENE_CONFIG`/`configForScene`/`RESOLUTIONS`/`MODELS` 等。
2. `apps/web/app/pages/production.vue`：description 动态拼 `SCENE_CONFIG.video.ratios`；表单增「清晰度」Segmented（`SCENE_CONFIG.video.resolutions.video`）与「模型」Select（`configForScene('video', model)` 联动收窄）；`form` 加 `resolution:'auto'`、`model:DEFAULT_MODEL.video`；submit 带 `resolution/model`；比例选项 `SCENE_CONFIG.video.ratios`（6 项含 1:1、21:9）；任务卡展示 `ratio · resolution · model`。
3. `apps/web/app/pages/cover.vue`：增清晰度/模型选择（`SCENE_CONFIG.cover`，切模型联动）；POST `/video-covers` 带 `resolution/model`；`ratioOptions` 用 `SCENE_CONFIG.cover.ratios`；`SkeletonCards` 硬编码 ratio 改动态。
4. `apps/web/app/pages/repurpose.vue`：`formats` 改为 `PLATFORMS.filter(p => p.surfaces?.includes('repurpose') && enabledPlatforms.includes(p.key))`（空回退 `wechat`/`xiaohongshu`）；`formatLabel` 统一；选 xiaohongshu 时显示图卡场景比例（`SCENE_CONFIG.image.ratios` 9 项）+ 清晰度（图片 4 项）+ 模型（图片 5 项）；POST 带 `ratios/ratio/resolution/model`。
5. `apps/web/app/components/WorkspaceRulesPanel.vue`：01 与 05 共用 `enabledPlatforms`（`platformConfig` ref），任一处点选两处同步；03 成片、04 封面增清晰度+模型（比例从 `SCENE_CONFIG`）；05 增图卡比例/清晰度/模型；`save()` 提交 `platform_config`；`hydrate` 经 `normalizePlatformConfig`。
6. `apps/web/app/pages/sources.vue`：`applyRules(patch.platforms)` 优先读 `platform_config.enabledPlatforms` 回落 `collect.platforms`。
7. `apps/web/app/composables/copilotActions.ts`：`produceVideo` 透传 `resolution/model` 并校验 `configForScene('video', model)`。
8. 技能抽屉（需求 G）：`SkillManagerDrawer.vue`/`SkillManagerPanel.vue`/`SkillCard.vue`/`Sheet.vue` 复核；先实机 ego lite 打开抽屉截图取证再改。

## 验收契约（e2e 断言）

- **AC-1 目录镜像**：两端 `RATIOS`/`RESOLUTIONS`/`MODELS`/`SCENE_CONFIG` key 集合与顺序一致。
- **AC-2 比例口径**：`RATIO_KEYS.length===11` 含 `9:21`；`ratiosFor('video')` 严格 6 项 `['9:16','3:4','1:1','4:3','16:9','21:9']`；`jimeng-image+graphic` 9 项含 `9:21` 不含 `4:5`；`4:5` 无 generators；`2.35:1` legacy+header。
- **AC-3 清晰度**：视频 4 项（智能/480P/720P/1080P）、图片 4 项（智能/1.5K/2K/3K）；每 media 一个 default。
- **AC-4 模型**：视频 5 项 label 含「Seedance 2.5（样片模式）」「Seedance 2.0 Fast VIP」；图片 5 项；`DEFAULT_MODEL={video:'seedance-2-5',image:'seedream-5-5'}`；`seedream-5-0-lite` 支持 2k/3k 不含 1.5k；`seedance-2-5` 支持 auto/480p/720p。
- **AC-5 场景矩阵**：`SCENE_CONFIG.video.ratios` 6、`SCENE_CONFIG.image.ratios` 9、`cover` 7（含 4:5）；`configForScene('image','seedream-5-0-lite').resolutions.image` 不含 `1.5k`。
- **AC-6 工作台统一**：`GET /workspaces/settings` 返回 `platform_config.enabledPlatforms`；`PUT` 后 `collect.platforms` 与 `repurpose.formats`（归一）与之一致；01 与 05 点选联动；模板派生一致。
- **AC-7 后端校验**：`POST /production` `ratio:'9:21'` → 400；`model:'seedream-5-5'` → 400；`POST /video-covers` `ratio:'9:21'` → 400；`POST /repurpose` 图卡 `{format:'xiaohongshu', ratio:'9:21', resolution:'3k', model:'seedream-5-0-lite'}` 合法（200）。
- **AC-8 UI 真实渲染**：production 画幅 6 项 + 清晰度 4 项 + 模型 5 项；cover 画幅 7 项不含 9:21；repurpose 切 xiaohongshu 出现 9 项图卡比例含 9:21、不含 4:5；settings 01/05 联动保存后刷新保持。
- **AC-9 抽屉**：无横向溢出、卡片宽≥220、footer 不越界、嵌套 ESC 逐层、截图取证。
- **AC-10 不回归**：round2 spec 与 one-shot-seven spec 更新后全绿。

## e2e

新增 `e2e/jimeng-config-matrix-spec.mjs`（覆盖 AC-1～AC-8），并更新 `e2e/round2-verify-spec.mjs`（R2-C1 集合 11、R2-C2 video 6 项、R2-U1 cover 7 项）、`e2e/one-shot-seven-spec.mjs` 如受集合影响。全部用 ego lite 跑。

---

# 第四轮 · 全量平台 + 模型管理 + 比例图标（m02590）

> 来源调研：[FULL_PLATFORM_CATALOG_RESEARCH.md](research/FULL_PLATFORM_CATALOG_RESEARCH.md)、[MODEL_MANAGEMENT_RESEARCH.md](research/MODEL_MANAGEMENT_RESEARCH.md)、[RATIO_ORIENTATION_ICON_RESEARCH.md](research/RATIO_ORIENTATION_ICON_RESEARCH.md)。
> 目标：工作台配置 01 采集平台 / 05 默认产出全量开放且共用一份清单；模型内置+自定义专门管理并按模块配置；比例选项加横竖图标标识。

## 决策总表

| # | 需求 | 决策 | 性质 |
|---|---|---|---|
| H | 采集平台/默认产出全量开放 | 两端 catalog 扩到 43 key（41 真实 + other/saved），所有真实平台 `surfaces` 加 `rules`+`repurpose`；`WorkspaceRulesPanel` 的 `platformOptions`/`formatOptions` 均从 `PLATFORMS` 按 key 派生，排除 `virtual`+`other`；三处 `repurpose.formats` 硬编码 filter 去掉；`COMPLIANCE_PLATFORM_KEYS` 恒 7 不动，执行层能力边界不变 | 两端目录 + 前端 |
| I | 模型管理（内置+自定义） | 后端 `workspace_settings` 增 `generation_models` 列（`{custom_models: CustomModelDef[]}`），不复用已被文本模型占用的 `model_config`；独立 CRUD `/api/workspaces/:id/models`；三处 service 校验改为内置 ∪ 自定义，自定义按 capabilities 校验；前端 settings `services` tab 加「生成模型管理」Panel（内联表单），`WorkspaceRulesPanel` 三处模型 Select 加 `<optgroup>` 内置/自定义 | 全栈 |
| J | 比例横竖图标 | 从 `RatioDef.category` 派生，推荐零依赖 SVG 缩略矩形 glyph（按真实 w:h 画 outline，currentColor）；`production`/`cover`/`repurpose`/`WorkspaceRulesPanel` 四处接入；原生 `<option>` 用文字方向符降级 | 前端 |

## 关键契约

```ts
// 两端 catalog.ts 同步
type PlatformKey = /* 原 12 */ | 'toutiao' | 'xigua' | 'tencent_video' | 'baijiahao' | 'qiehao'
  | 'sohu' | 'wangyi' | 'douban' | 'tieba' | 'juejin' | 'csdn' | 'jianshu' | 'xiaoyuzhou'
  | 'moments' | 'qqzone' | 'weishi' | 'meipai' | 'baidu' | 'wechat_search'
  | 'tiktok' | 'instagram' | 'facebook' | 'linkedin' | 'threads' | 'pinterest'
  | 'telegram' | 'medium' | 'substack' | 'reddit' | 'quora' | 'tumblr';
// douyin.aliases 去掉 'tiktok'；所有真实平台 surfaces 含 'rules'/'repurpose'
// COVER_DISPLAY_RATIO 给全部新 key 补 {}；COMPLIANCE_PLATFORM_KEYS 保持 7

interface CustomModelDef {
  key: string;              // `custom:<slug>`，与内置隔离
  label: string;
  usage: 'video' | 'image';
  provider: string;
  capabilities: { ratios: string[]; resolutions: string[] }; // 空 = 继承场景全集
  builtin: false;
  created_at: string;
}
type AnyModelDef = ModelDef | CustomModelDef;
```

## 改动清单

**后端**
1. 两端 `catalog.ts` 扩容平台（H），两端逐字节镜像；`agentic/tools.registry.ts` description 跟随目录。
2. `storage.service.ts`：`workspace_settings` 增 `generation_models TEXT DEFAULT '{}'` + ALTER 迁移。
3. `workspaces.service.ts`：`listGenerationModels/createGenerationModel/updateGenerationModel/deleteGenerationModel`；`modelForWorkspace(id)` 返回内置 ∪ 自定义；删除时检查三处引用（scene.video.models / cover.model / repurpose.model）被引用则 409。
4. `workspaces.controller.ts`：`GET/POST/PUT/DELETE :id/models`。
5. `production.service.ts:120-144` / `cover.service.ts:65-97` / `repurpose.service.ts:108-133`：model 校验改 `(内置 keys ∪ workspace 自定义 keys)`；自定义 model 的 ratio/resolution 用 capabilities 校验，内置沿用 `modelAllows*`；400 文案保留 `model`/`ratio`/`resolution` 字段名。

**前端**
1. 两端镜像的 web `catalog.ts` 扩容（H）；`ModelKey` 放宽为内置 key | `(string & {})`，导出 `CustomModelDef` 类型（与 api 同契约）。
2. `WorkspaceRulesPanel.vue`：`platformOptions`/`formatOptions` 全量按 key 派生；三处 filter 去硬编码；03/04/05 模型 Select 合并内置+自定义并 `<optgroup>` 分组；比例 chip/Select 加 glyph。
3. 新增 `apps/web/app/components/ratio/RatioGlyph.vue`：props `{ ratio: string; size?: number }`，从 `RATIOS` 查 `category`/`ratio` 画原生 SVG outline（currentColor，12px），可供 chip 与 Segmented 复用。
4. `production.vue` / `cover.vue` / `repurpose.vue`：比例选项加 glyph（Segmented 若不支持 slot，改传 `{key,label,ratio}` 在按钮内渲染）；原生 `<option>` 用 `▯/▭/□` 文字前缀降级。
5. `settings.vue` services tab：新增「生成模型管理」Panel（文本模型条目之后），列表内置只读+自定义可增删改，内联表单（字段 key/label/usage/provider/capabilities），遵循 impeccable refinement（不加 nested cards/kicker/数字编号/modals）。

## 验收契约（e2e 断言）

- **AC-H1 目录镜像**：两端 `PLATFORM_KEYS` 深相等，真实可选平台数 === `kind!=='virtual' && key!=='other'` 数量（43 key 中 41）；`COVER_DISPLAY_RATIO` 覆盖全部 key；`COMPLIANCE_PLATFORM_KEYS` 恒 7。
- **AC-H2 别名唯一**：`normalizePlatform('tiktok')==='tiktok'`、`('微信视频号')==='wechat_channels'`、`('朋友圈')==='moments'`；无两个 key 归一同一别名。
- **AC-H3 全量选项**：settings 页 01/05 选项集合按 key 相同且 === 41 真实平台；两处点选联动；保存后 `collect.platforms`/`repurpose.formats`/`platform_config.enabledPlatforms` 三处一致且含所选全量 key。
- **AC-I1 模型 CRUD**：`POST /workspaces/:id/models` 建 `custom:foo`，`GET` 返回内置 ∪ 自定义；`PUT` 改名；内置 key `POST` → 400/403；被 `platform_config.scene.video.models` 引用时 `DELETE` → 409，解除引用后 200。
- **AC-I2 校验放宽**：`POST /production` 用 `custom:foo`（usage video, capabilities 支持 9:16/auto）→ 200 且 job 落库；`model:'不存在的模型'` → 400 含字段名；自定义模型 ratio 不在 capabilities → 400 含 `ratio`。
- **AC-I3 模块配置**：`WorkspaceRulesPanel` 03/04/05 三处模型 Select 有「内置/自定义」分组且可选自定义模型；保存后三处 rules 与 settings GET 一致。
- **AC-J1 比例图标**：production/cover 页比例按钮含 glyph（`svg`/方向符），settings 画幅 chip 含 glyph；断言按 name 包含比例文本（避免精确匹配因 glyph 失配）。
- **AC-J2 不回归**：`jimeng-config-matrix-spec.mjs` AC-1~AC-8、`round2-verify-spec.mjs`、`one-shot-seven-spec.mjs` 全绿（AC-8c 保留「小红书图文」文案、AC-8d 联动、R2-P1 合规仍 7）。

## e2e

新增 `e2e/workspace-full-config-spec.mjs`（覆盖 AC-H1~AC-J1），沿用 `ego-harness.mjs` 的 `launch/gotoApp/makeRunner/run/shot/C` 与 demo 登录；全部用 ego lite 跑；回归三套既有 spec 全绿。
