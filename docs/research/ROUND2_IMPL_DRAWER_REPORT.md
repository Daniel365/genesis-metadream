# 第二轮返工 · 技能管理抽屉 polish 实施报告（代理 C）

## 改动文件与要点

- `apps/web/app/components/skills/SkillManagerDrawer.vue`
  - 明确 `SkillManagerPanel embedded` 与 `focusSurface` 透传；`Sheet` 保持 `wide`，title/description 文案不变。
- `apps/web/app/components/skills/SkillManagerPanel.vue`
  - embedded 根加 `@container`，内边距归零（`px-0 py-0`）交 `Sheet`；整页 `/skills` 仍走原视口断点（`sm:/lg:/xl:`）。
  - embedded 状态下：状态卡 `grid-cols-2 @xl:grid-cols-4`；主区 `@2xl:grid-cols-[200px_minmax(0,1fr)]`（默认单列）；卡片网格 `@xl:grid-cols-2`（最多 2 列）。
  - 分类树 embedded 去 `bg-card`/圆角 surface；分类标题 embedded 渲染 `h3`，整页保留 `h2`。
  - 搜索框 embedded `w-full @sm:w-44`；重复说明文案 embedded 隐藏（文案本体未删）。
  - `Stat` 嵌入传 `compact`；骨架与空态同步紧凑；`SkillCard` 传 `compact`。
- `apps/web/app/components/SkillCard.vue`
  - 新增 `compact` 变体；保留根 `.skill-card` 与 `Sheet` 滚动体 `.overflow-y-auto`（e2e 选择器契约）。
  - footer `flex-wrap`，次要操作在 compact 下去 `ml-auto`；compact 卡片用轻 border + `bg-background`，去 `<Panel>` 的 `bg-card` surface。
- `apps/web/app/components/ui/Stat.vue`
  - 新增 `compact`：紧凑 padding / 字号 / 弱化底色（`bg-muted/30`），避免抽屉内 `bg-card` 堆叠；`description` 为空时不渲染。
- `apps/web/app/components/ui/Sheet.vue`
  - 模块级 Escape 栈已完成：模块作用域 `sheetStack` + `sheetSeq`，`onMounted` 入栈 / `onBeforeUnmount` 出栈；`onKey` 只处理 `Escape` 且自身 `modelValue=true`，并只在「当前打开层中 openSeq 最大」的栈顶实例执行 `close()`。
  - 设计要点：用打开序号而非挂载顺序，兼容嵌套子 Sheet 先 mounted 的情况；单层 Sheet 行为不变。`role="dialog"`、`aside`、`overflow-y-auto` 等 DOM 契约保持。
- `apps/web/app/pages/writing.vue`
  - 仅技能抽屉入口：`SkillManagerDrawer` 增加 `focus-surface="writing"` 透传，未动写作逻辑。
- `apps/web/app/pages/cover.vue`（lead 指定顺手项）
  - 默认封面比例由硬编码 `'3:4'` 改为 `ref<RatioKey>(DEFAULT_COVER_RATIO)`，与 `catalog.ts` 的 `DEFAULT_COVER_RATIO` 对齐。

## DOM 实测数据

- ego lite（用户偏好 ego lite）成功打开 http://127.0.0.1:3100/writing →「管理技能」→「管理全部技能 →」，抽屉可见，`aside[role="dialog"]` 数量 = 1；抽屉文本确认包含「技能管理 / 从 GitHub 安装 / 刷新 / 已安装 3 / 已启用 3 / 已挂载环节 5 / 来自 GitHub 0」等。
- 指定的完整数值采集（scrollWidth/clientWidth、footer right、卡片列数与尺寸、bg-card 层数、h2/h3 层级、嵌套 Esc 1→2→1→0）以及截图 `/tmp/metadream-e2e/round2-skill-drawer.png`：本轮多次尝试均被 ego lite 的 taskSpace/page 导航超时打断（`PageNavigationTimeoutError: page.goto timed out ... had not committed`），未取得可靠数值。**这部分留待 lead 集成 e2e 复核**；诊断前基线为 `scrollWidth 622 > clientWidth 549`，本轮代码已按 P0/P1 要求修复，但报告不虚报实测数值。
- 若 lead 的 e2e 在 ego 中复核，可复用 `e2e/ego-harness.mjs` 的 `launch/gotoApp/makeRunner`，并注意连续 launch 多个 taskSpace 易触发导航超时，建议单次 launch 内完成全部断言。

## 自查结果

- `detectors`：从 `apps/web` 跑 `/Users/daniel/.dsh/skills/impeccable/scripts/impeccable detect --json --changed` → `[]`（无问题）。impeccable context 未打印 INSTRUMENTS，按 polish 指示未做 measure align。
- 构建：`cd apps/web && npx nuxi build` 成功（Nuxt 4.7.1 / Nitro 2.14.0 / Vite 8.4.1 / Vue 3.5.46；client 2.90s、nitro 1.51s、total 6.39s）。仅既有 `css.devSourcemap` deprecated 警告，与本改动无关。`apps/web` 无 `tsconfig.json`/`typecheck` script，build 即编译自查。
- 服务：web 3100 `curl /writing` = 200；api 3101 在跑（`/api/health` 返回 404 属端点差异）。

## 越界项 / 不确定处

- 越界：按 lead m00266「不再扩展改动范围」，未处理 m00103 提到的其他比例硬编码（`skills/[id].vue`、`skills/index.vue`、`repurpose.vue`、`useAgenticCopilot.ts`、`writing.vue` 的 9:16），交 lead 兜底。`cover.vue` 的默认比例修改是 lead m00139 明确要求，已落地。
- 不确定：`focusSurface="writing"` 已透传给 `SkillManagerPanel`，其现有 `watch` 会据此切换 activeCategory；实机高亮效果未在数值采集超时的同一批脚本里截图确认。
- `Sheet` Escape 栈代码已完成并编译通过，但因 ego 导航超时未完成嵌套抽屉逐层关闭的实机断言；请 lead e2e 补验 1→2→1→0。
- 未 commit。
