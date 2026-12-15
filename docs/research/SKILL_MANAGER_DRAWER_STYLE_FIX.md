# 技能管理抽屉样式诊断与整改方案

- 目标组件：`apps/web/app/components/skills/SkillManagerDrawer.vue`
- 入口：成稿页「技能」按钮 → SkillQuickPicker → 「管理全部技能 →」（`apps/web/app/pages/writing.vue:5-9`、`:16-17`、`:80`）
- 方法：impeccable `context` + `craft-floor` + `polish`（narrow refinement，不 redesign）
- 实机：dev server `http://127.0.0.1:3100/writing` 可用（HTTP 200），ego-browser lite TaskSpace 582，1920×866 桌面实测；截图 `skill-manager-drawer-observed.png`（见文末 MEDIA REFS）
- 边界：本文档只做诊断与方案，不含代码改动

---

## 0. 一句话结论

**最关键的问题：把整页 `SkillManagerPanel`（为 1180px 宽页面设计、布局断点基于视口宽度）原样塞进 560px 的 `Sheet wide` 抽屉，导致断点误判——四张状态卡各 110px、左侧分类树吃掉 220px、技能卡被压成 72px 宽 × 780px 高并横向溢出。**
改法：在 embedded 场景把布局依据从「视口」换成「容器」（container queries），去掉 Sheet 与 Panel 的双层内边距，消除嵌套卡片，修卡片 footer 换行，并让 Escape 只关最上层抽屉。保留现有视觉世界、文案与全部功能，只做 refinement。

---

## 1. 问题清单（每条含文件:行号证据 + 违反的 craft-floor 条款）

### P0-1 视口断点误判：整页 Panel 被塞进窄抽屉（根因，最关键）

- 证据：
  - `apps/web/app/components/skills/SkillManagerDrawer.vue:2-4` — `<Sheet ... wide><SkillManagerPanel embedded /></Sheet>`，没有任何容器级适配。
  - `apps/web/app/components/ui/Sheet.vue:44` — `widthClass = props.wide ? 'sm:max-w-[560px]' : 'sm:max-w-[420px]'`，抽屉最大 560px。
  - `apps/web/app/components/skills/SkillManagerPanel.vue:2` — root `max-w-[1180px]`（页面尺度）。
  - `apps/web/app/components/skills/SkillManagerPanel.vue:27` — `grid-cols-2 gap-2.5 sm:grid-cols-4`（视口 `sm` 即 4 列）。
  - `apps/web/app/components/skills/SkillManagerPanel.vue:34` — `mt-4 grid gap-3 lg:grid-cols-[220px_minmax(0,1fr)]`（视口 `lg` 即左侧固定 220px）。
  - `apps/web/app/components/skills/SkillManagerPanel.vue:71`、`:84` — `grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3`（视口 `xl` 即 3 列）。
- 实机数据（1920×866，抽屉 560px）：状态卡 `grid-template-columns: 109.75px × 4`；主区 `220px + 237px`；卡片网格 `72.33px × 3`；单卡高 780px、padding 20px。
- 违反：craft-floor **Verify → responsive / browser surfaces**（「Check computed values」「test real copy at every breakpoint and fix overflow」）；polish §2「representative sizes」、§3「flow, hierarchy, responsive drift」。
- 分类：conceptual mismatch（整页布局套进 drawer 容器）。

### P0-2 卡片 footer 横向溢出被裁剪

- 证据：
  - `apps/web/app/components/SkillCard.vue:74-81` — `<div class="mt-auto flex items-center gap-2 border-t border-border pt-3">` 内并列 4 个操作：`Button 启用/停用`（:75-77）、`Button 挂载环节`（:78）、`NuxtLink 查看 →` + `ml-auto`（:79）、`button 卸载`（:80）；无 `flex-wrap`、无收缩策略。
  - 实机：滚动体 `scrollWidth=622` / `clientWidth=549`；`挂载环节` right=1933、`查看 →` right=1953、`卸载` right=1973，均超出抽屉右边界 1910。
- 违反：craft-floor **Verify → States / responsive layout**（「fix overflow」）；polish §4「test measure, wrapping … and every supported viewport」。
- 分类：local defect（窄容器下的排布缺失）。

### P0-3 嵌套卡片（craft-floor 明令）

- 证据：
  - 抽屉底 `bg-popover`（`Sheet.vue:14`）→ 技能卡 `Panel`（`SkillCard.vue:2`，`Panel.vue:2` 为 `rounded-xl border border-border bg-card ... p-4 sm:p-5`）→ 卡内又有 `Button`/摘要按钮/徽标。
  - 4 张状态卡各自 `Stat.vue:2` `rounded-lg border border-border bg-card p-3.5`。
  - 分类树 `SkillManagerPanel.vue:36` `h-fit rounded-lg border border-border bg-card p-2`，内部每个分类又是 `rounded-md` 按钮（:39-53）。
- 违反：craft-floor **Refuse → Page scaffolds**：「Same-size icon+heading+text card grids as page structure; **nested cards are always wrong**」（该条为 ban）。
- 分类：conceptual mismatch / one-off implementation。
- 对照：同类抽屉 `PluginCenterDrawer.vue:9-138`、`LibraryImportDrawer.vue:9-121`、`SkillMarketDrawer.vue:4-133` 都是「一层 grid + section」，没有把整页卡片体系搬进抽屉。

### P1-4 Sheet 与 Panel 双层内边距叠加

- 证据：
  - `Sheet.vue:27` — body `px-4 py-3.5`。
  - `SkillManagerPanel.vue:2` — root `px-4 py-5 sm:px-6`；embedded 未覆盖内边距（:34 只改了 `gap-2.5`）。
  - 实机：抽屉 body padding `14px 16px`，panel root padding `20px 24px` → 左 40px、上 34px；560px 抽屉里 panel root 仍 517px 宽，body 宽 559px；`scrollHeight 1135 > clientHeight 791`。
- 违反：craft-floor **Verify → Spacing**（「tight groups and generous separation」「Check computed values」）；polish §4「Align to the grid and spacing scale optically as well as mathematically」。

### P1-5 标题层级冲突 + 文案重复

- 证据：
  - `Sheet.vue:20` — header `<h2 class="text-[14px] font-semibold leading-snug">{{ title }}</h2>` = 「技能管理」。
  - `SkillManagerPanel.vue:3` — `PageHeader` 仅在 `!embedded` 渲染；embedded 下没有 h1。
  - `SkillManagerPanel.vue:60` — `<h2 class="text-[13.5px] font-semibold">{{ active.label }}</h2>` = 「全部技能」，与抽屉标题同为 h2。
  - `Sheet.vue:21` description「启停、挂载与安装技能，所有修改保存后自动生效。」与 `SkillManagerPanel.vue:15` embedded 说明「内置技能 + GitHub 收录，按环节灵活挂载。装完默认停用。」语义高度重叠，同屏出现两次引导句。
- 违反：craft-floor **Verify → Type**（「clear scale/weight steps」「same-role typography consistent」）与 **Copy**（「the product's own language… consistent」）；polish §4「Flow and hierarchy」「Content and code」。

### P1-6 嵌套抽屉一次 Escape 全关（交互状态缺陷）

- 证据：
  - `Sheet.vue:48-52` — `onKey` 监听全局 `window keydown`，仅判断 `props.modelValue`，不看层级：`if (e.key === 'Escape' && props.modelValue) close();`。
  - `SkillManagerPanel.vue:97` 在抽屉内又挂了 `<SkillMarketDrawer v-model="marketOpen" />`。
  - 实机：点击「从 GitHub 安装」后 `aside[role="dialog"]` 由 1 → 2；按一次 Escape 后为 0（两层同时关闭）。
- 违反：craft-floor **Verify → States / browser surfaces**；polish §3 triage 第 (1) 类「broken or blocked tasks / inaccessible paths」优先修。
- 说明：属交互而非纯样式，但直接影响抽屉可用性，列入本方案。

### P1-7 搜索框固定宽 + ml-auto 挤占窄区

- 证据：`SkillManagerPanel.vue:67` — `class="ml-auto h-8 w-44 ..."`；在实测 237px 的右区里，`w-44`（176px）与标题 h2、Badge 同行 flex-wrap，剩下的空间不足以显示完整占位文案（「按名称 / 描述 / 来源过滤」）。
- 违反：craft-floor **Verify → Type**（「test real copy … fix overflow」）；polish §4「prevent overflow」。

### P2-8 四张等宽「大数字」指标卡属于页面节奏误用

- 证据：`Stat.vue:7` `font-serif text-[22px] ... sm:text-[25px]`；`SkillManagerPanel.vue:27` 四列等宽；实测每卡 110px 宽。
- 违反：craft-floor **Refuse → Page scaffolds**：「Hero-metric template: big number, small label, supporting stats, accent」（category default，非 ban；在 560px 抽屉里属应改写的反例）。

### P2-9 加载骨架 / 空态按页面尺度写死

- 证据：`SkillManagerPanel.vue:71-72` — `h-[196px]` 骨架块，沿用页面卡片高度；`Empty.vue:2` — `px-5 py-9`；实测卡片区仅 237px 时骨架与空态比例失衡。
- 违反：craft-floor **Verify → States**（「loading, empty … plus real content」）；polish §4「complete … loading, empty … states」。

### P2-10 成稿页入口未传 `focusSurface`

- 证据：`SkillManagerPanel.vue:106` 定义 `focusSurface`，`:143-151` watch 定位分类；但 `writing.vue:17` `<SkillManagerDrawer v-model="skillManagerOpen" />`，`SkillManagerDrawer.vue:2-4` 也未透传；从成稿页「技能」入口打开时不会定位到成稿环节。
- `SkillQuickPicker` 的 `surface="writing"`（`writing.vue:16`）没有延续到管理抽屉。
- 违反：polish §4「Flow and hierarchy: Match neighboring mental models / routing」；craft-floor **Verify → Coverage**（「every brief requirement present and findable within seconds」）。
- 说明：功能关联项，按 polish「functional before cosmetic」应在样式修复时一并评估，但不属于 CSS 问题。

### P2-11 窄视口未在本次实机覆盖

- 用 `page.cdp("Emulation.setDeviceMetricsOverride", { width: 420, height: 800, mobile: true })` 后 `window.innerWidth` 仍为 1920（override 未生效），故 390/420px 数据缺失。
- 需在 e2e 阶段实机验证（见 §4）。

---

## 2. 整改方案（polish refinement：保留，不重做）

### 2.1 保留（明确不动）

- Sheet 的视觉世界与结构：遮罩、`z-[120]/[121]`、header（`Sheet.vue:18-26`）、footer（`:30-32`）、滑入动效（`:6-11`）、560px `wide` 宽度、tokens 与 `main.css` 的主题/字体/焦点环/滚动条。
- 全部内容与功能：4 张状态卡的数字与描述、分类树、搜索、启用/停用、挂载环节 Dialog、安装、卸载、空态/加载态、所有现有文案。
- 成稿页入口与 SkillQuickPicker 路径。
- 相邻抽屉的实现方式（`SkillMarketDrawer.vue`、`PluginCenterDrawer.vue`、`LibraryImportDrawer.vue`）作为本项目「抽屉内布局」的既定惯例。

### 2.2 修复优先级（按 polish §3 triage）

1. 功能/路径：P1-6 Escape 层级；P2-10 focusSurface 透传（评估）。
2. 状态与完整性：P2-9 骨架/空态适配。
3. 流、层级、响应式、设计系统漂移：P0-1 容器断点、P0-2 footer 溢出、P1-5 标题层级与重复文案、P1-7 搜索框。
4. 视觉一致性：P0-3 嵌套卡片、P1-4 双倍内边距、P2-8 指标卡尺度。

### 2.3 实现层级（polish §1「fix at the narrowest correct level」）

| 层级 | 改什么 | 为什么在这一层 |
|---|---|---|
| `SkillManagerDrawer.vue` | 作为 adapter：给 embedded 模式传紧凑参数、可选透传 `focusSurface`、可选追加 body class | 问题由「谁把整页 Panel 放进抽屉」造成，适配责任在调用方 |
| `SkillManagerPanel.vue` | embedded 专属容器查询、隐藏重复说明、标题降级、分类树去卡片化、搜索框换行 | 布局属于 Panel 自身；用 `@container` 而非改全局断点，避免影响 `/skills` 整页 |
| `SkillCard.vue` | `compact`/`embedded` 变体：更轻的 surface、footer 换行、次要操作降权 | 卡片是复用组件，不能在抽屉里写死覆写样式 |
| `Stat.vue` | embedded 下紧凑尺寸（可选 prop 或 class 覆盖） | 4 张卡共用，避免为抽屉复制实现 |
| `Sheet.vue` | 可选 `bodyClass` prop + Escape 栈 | 双层内边距与 Escape 是共享组件的正确修复点；默认行为不变，不影响其他抽屉 |

---

## 3. 具体到组件 / 样式的改法建议

> 以下为建议，不含实际代码改动。类名沿用项目现有 Tailwind v4 习惯。

### 3.1 `SkillManagerDrawer.vue`（适配层）

- 保持 `wide`（560px）；若卡片单列仍不足，再考虑给 `Sheet.vue:44` 增加 `width` prop（如 `sm:max-w-[640px]`），但优先不加新规格。
- 透传环节：`const props = defineProps<{ focusSurface?: SkillSurface }>()`，模板 `<SkillManagerPanel embedded :focus-surface="props.focusSurface" />`；`writing.vue:17` 传 `:focus-surface="'writing'"`，与 `SkillQuickPicker surface="writing"` 对齐。
- 内边距：优先在 Panel 侧清零（见 3.2），不新增 Sheet prop；如需 Sheet 侧控制，则给 `Sheet.vue:42` props 增加 `bodyClass?: string`，`:27` 改为 `cn('min-h-0 flex-1 overflow-y-auto px-4 py-3.5', props.bodyClass)`，本抽屉传 `body-class="!px-3 !py-3"`。默认行为不变。

### 3.2 `SkillManagerPanel.vue`（embedded 布局核心）

- root（`:2`）：加 `@container`；embedded 时用 `:class="embedded && 'px-0 py-0'"`，把唯一内边距交给 `Sheet.vue:27` 的 `px-4 py-3.5`。保留 `mx-auto w-full max-w-[1180px]`（整页不变）。
- 状态卡（`:27`）：把 `sm:grid-cols-4` 换成容器断点 `@xl:grid-cols-4`；embedded 且容器 < @xl 时保持 `grid-cols-2`。目标：抽屉内每张 ≥ 140px（当前 110px）。
- 主区（`:34`）：`lg:grid-cols-[220px_minmax(0,1fr)]` → `@2xl:grid-cols-[200px_minmax(0,1fr)]`（容器够宽才分栏）；抽屉内默认单列。分类树（`:36`）改为：embedded 下 `bg-transparent p-0`、去掉 `rounded-lg border`，用分组标题（`:38` 已有 uppercase 小标题）+ 细分隔线承担层级；节点按钮（`:39-53`）保留 `rounded-md`，但不再套一层卡片 surface。可选：窄容器下把分类树收进 `<details>` 或横向 `scrollbar-none` chip 行（项目已有 `@utility scrollbar-none`，`main.css:224-229`）。
- 卡片网格（`:71`、`:84`）：`sm:grid-cols-2 xl:grid-cols-3` → `@xl:grid-cols-2`（上限 2 列）；560px 抽屉内容区约 480px，单卡约 235px，可容纳 footer。目标：单卡宽 ≥ 220px，高 ≤ 320px（当前 72px / 780px）。
- 搜索框（`:67`）：`w-44` → `w-full @sm:w-44`；`ml-auto` 仅宽容器生效（或 embedded 下用 `ml-0`），让搜索在窄容器独占一行。
- 重复说明（`:14-15`）：embedded 下隐藏 `<p>`（`v-if="!embedded"` 或 `class="hidden"`），因为 `Sheet.vue:21` 已承载「启停/挂载/安装」引导；按钮组（`:16-23`）保留。按 polish「ask before replacing factual copy」——这里不改写文案，只去重。
- 标题层级（`:60`）：embedded 下把分类标题 `<h2>` 降为 `<h3>`（抽屉 header 已是 `h2`，见 `Sheet.vue:20`），字号仍 `text-[13.5px]`，保持同角色一致。
- 骨架（`:72`）：`h-[196px]` → `min-h-[132px]`，并与目标卡片高度接近（embedded 用 `@container` 或直接 `h-[168px]`）。
- 空态：`Empty.vue:2` 的 `px-5 py-9` 在 embedded 下通过 class 覆盖为 `px-3 py-6`（避免改全局组件）。

### 3.3 `SkillCard.vue`（卡片变体）

- `:2` `<Panel class="skill-card flex h-full flex-col">`：增加 `compact?: boolean` prop；compact 下使用更轻的 surface：`rounded-lg border border-border bg-background p-3`，不走 `Panel.vue:2` 的 `bg-card p-4 sm:p-5`。这样抽屉内只剩 `bg-popover` 一层 surface，消除 P0-3。若不想改 prop，至少传 `:padded="false"` 并覆写 `p-3`（`Panel.vue:19` 的 `padded` 默认为 true）。
- `:74` footer：`mt-auto flex items-center gap-2` → `mt-auto flex flex-wrap items-center gap-x-2 gap-y-1.5`；`:79` 的 `ml-auto` 改为 `@sm:ml-auto`（或 compact 下 `ml-0`），让「查看 →」「卸载」自然落到第二行且不溢出。
- 操作降权：主操作「停用/启用」（`:75-77`）与「挂载环节」（`:78`）仍用 `Button`；「查看 →」（`:79`）「卸载」（`:80`）保持文字按钮但允许换行，保持危险色 `text-destructive` 不变。
- `:25` description `line-clamp-2`、`:28` 正文状态、`:40` 来源、`:58` sha 均保留；仅靠容器宽度修复换行，不改内容。

### 3.4 `Stat.vue`（紧凑指标）

- embedded 场景加 class 覆盖：`p-3.5` → `p-2.5`；`:7` 字号 `text-[22px] sm:text-[25px]` → `text-[18px] @sm:text-[20px]`；`:4` label `text-[12px]` 保留。目标：去掉 big-metric 感，同时保持数字可读（craft-floor 正文 ≥4.5:1 由 token 保证，不改颜色）。

### 3.5 `Sheet.vue`（共享组件最小改动）

- Escape 层级（`:48-52`）：维护模块级栈 `const stack: symbol[] = []`；`onMounted` 入栈、`onBeforeUnmount` 出栈；`onKey` 仅当 `stack.at(-1) === myId && props.modelValue` 时 `close()`。行为变化：嵌套时只关最上层；单层抽屉与现有行为完全一致。
- 可选 `bodyClass`（如 3.1 所述）：默认 `undefined`，其他抽屉零影响。
- 不改 `widthClass`（`:44`）、header/footer 样式（`:18-32`）、动效（`:3-11`）。

### 3.6 对照参照（保持一致性）

- 间距节奏参照 `PluginCenterDrawer.vue:9`（`grid gap-3`）与 `LibraryImportDrawer.vue:9`（`grid gap-3.5`）；embedded panel 内部统一 `gap-2.5`（`SkillManagerPanel.vue:34` 已有）。
- 内容自适应参照 `SkillMarketDrawer.vue:54`（自带 `flex-1 overflow-y-auto`）与 `:119`（`sm:grid-cols-[1.6fr_1fr_1fr_auto]`）的「内容自己决定滚动/换行」思路。

---

## 4. 验证清单

### 4.1 e2e 断言（桌面 1920×866、笔记本 1280×800、手机 390×844）

1. 打开 `writing` → 「技能」→「管理全部技能 →」，`aside[role="dialog"]` 恰好 1 个，`h2` 文本为「技能管理」。
2. 抽屉滚动体 `scrollWidth === clientWidth`（**无横向溢出**）；所有 footer 操作按钮的 `getBoundingClientRect().right ≤ drawer.right - 16px`。
3. 状态卡：抽屉内 `grid-template-columns` 为 2 列或 1 列；单卡宽 ≥ 140px。
4. 主区：窄容器为单列；宽容器分类树 ≤ 200px 且内容区 ≥ 300px。
5. 卡片网格列数 ≤ 2；单卡宽 ≥ 220px、高 ≤ 320px；description 保持 2 行截断。
6. 嵌套卡片：抽屉内 `bg-card` surface 层数 ≤ 1（分类树与状态卡去卡片化后应为 0–1）。
7. 文案去重：「内置技能 + GitHub 收录」在同屏只出现 1 次。
8. 标题层级：抽屉内只有一个 `h2`（Sheet header），分类标题为 `h3`。
9. 嵌套抽屉：管理抽屉内点「从 GitHub 安装」→ dialogs = 2；按一次 Escape → dialogs = 1（仅市场关闭，管理仍在）；再按一次 → 0。
10. 从成稿页入口打开时，分类树高亮「成稿」（若实现 P2-10 的 focusSurface 透传）。
11. 空态：搜索无结果时 `Empty` 不溢出、按钮可见；loading 时骨架高度与实际卡片一致。
12. 键盘：Tab 顺序为 header 关闭 → embedded 按钮 → 分类树 → 搜索 → 卡片操作；`:focus-visible` outline 可见（`main.css:194-197`）。
13. 控制台无 Vue warning，无布局抖动（CLS ≈ 0）。

### 4.2 截图看什么

- 桌面首屏：状态卡 2×2、分类树不挤压卡片区、卡片单/双列、footer 四个操作完整可见。
- 滚动到底：卡片 footer 不被裁、无横向滚动条、最后一张卡可完整阅读。
- 打开市场抽屉：两层抽屉层级清晰，ESC 只关一层。
- 手机 390×844：抽屉全宽、分类树折叠/横向滚动、卡片单列、搜索框换行、无溢出。
- 空态与加载态各一张。
- **需在 e2e 阶段实机验证窄视口**：本轮 ego cdp viewport override 未生效（实测仍 1920），390/420px 结论待补。

### 4.3 本次实机证据摘要

- viewport 1920×866；`aside` x=1350 w=560；body x=1351 w=559 padding `14px 16px`；panel root x=1367 w=517 padding `20px 24px`。
- `scrollHeight 1135 > clientHeight 791`；`scrollWidth 622 > clientWidth 549`。
- `statGrid: 109.75px × 4`；`contentGrid: 220px + 237px`；`cardGrid: 72.33px × 3`；卡片 padding 20px、高 780px。
- 溢出元素 right：`挂载环节 1933`、`查看 → 1953`、`卸载 1973`，均 > 抽屉右边界 1910。
- 嵌套抽屉：dialogs `1 → 2 →（Escape）0`。

---

## 5. MEDIA REFS

- 实机截图：`/Applications/MyMedia/project/media-work/skill-manager-drawer-observed.png`（ego-browser lite TaskSpace 582 / Page p1；本代理模型无图像输入能力，文件保留供有视觉能力的 e2e 阶段复核）

---

## 6. impeccable 流程记录

- `skill=impeccable` 已加载；`impeccable context --target 'apps/web/app/components/skills/SkillManagerDrawer.vue'`（cwd=项目根）输出：`NO_PRODUCT_MD`（存在 incumbent visual implementation，narrow refinement 可继续，末尾 offer `/impeccable init`）、`RESOLVED_CONTEXT`（targetExists=true，projectRoot=.../apps/web，repoRoot=.../metadream-media）、`MANUAL_DETECTOR_REQUIRED`（无 UI 编辑，不跑 detect）、`AUTONOMY_DIRECTIVE_CHECK`、`SUBAGENT_AUTHORIZATION`。
- 未打印 `INSTRUMENTS`，按 polish §2 跳过 `measure align` / `shot --view guides`。
- 已读 `reference/craft-floor.md`（45 行）与 `reference/polish.md`（48 行）。
- 未找到 `DESIGN.md` / `PRODUCT.md`；按 polish §1「follow coherent project conventions when no formal system exists」，以 `main.css` tokens + 现有 Drawer/Panel/Stat 组件作为系统依据。
