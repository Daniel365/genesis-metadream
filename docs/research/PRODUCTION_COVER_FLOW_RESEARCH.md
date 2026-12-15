# 成片衔接 · 封面表单 · 技能管理 Drawer 调研方案

> 调研范围：本地 MetaDream 仓库 `apps/web` + `apps/api`；只做取证与方案，不改产品代码。
> 链路背景：选题 → 成稿 → 成片（异步 job）→ 封面图（对话框问关键信息 + 异步 job）。
> 设计约束：需求7 表单重构遵循 `impeccable` 技能的 craft-floor（见文末「设计原则对齐」）。

## 一、结论先行

1. **成片和前序步骤的断点有三处，且都在前端**：
   - `production.vue` 完全没读 `route.query`，表单初值全空（`apps/web/app/pages/production.vue:150`），提交只发 `script/title/ratio/voice`（`:185-190`），页面虽然定义了 `source_id` 字段类型（`:133`）但从不赋值、也不提交。
   - 一句话成片的 `produceVideo` 已经直接创建 job 并把 `source_id` 传成 `contentId || topicId`（`apps/web/app/composables/copilotActions.ts:378-384`），但跳路由时只有 `navigate('/production')`（`:389`）——既不携带刚创建的 `jobId`，也不携带稿子正文/来源 id，所以落地后页面是一张空表，用户误以为"环境没衔接"。
   - 后端 `CreateProductionDto` 其实已经接受 `source_id` 并落库（`apps/api/src/production/production.service.ts:11-17,120-127`），但语义是单个模糊字符串，没有 `content_id/topic_id/source_type` 的明确来源契约，且喂给渲染器的 `jobSpec` 不含 `source_id`（`:228-240`）。后端一句话成片规划里 `produceVideo` 的 arguments 没有 `contentId/topicId`（`apps/api/src/agentic/agentic.service.ts:152-159`），前端拿不到可传的值。
   - 对照 `writing.vue` 的深链加载（`loadRouteSource()`，`apps/web/app/pages/writing.vue:377-445`）和 `sources.vue` 的出口（`apps/web/app/pages/sources.vue:351-369`）：上游已经成熟地使用 `?source= / ?pkg= / ?topic= / ?mode=` 把原文带进下一环，成片页缺的是同一套约定。

2. **封面表单"看不懂"的根因是四分五裂**：`cover.vue` 把一件事拆成 4 个 `Panel`（内容参考 / 封面标题 / 人物形象 / 封面画幅）外加一个 `<details>` 折叠的"导入文稿"和一个永远 disabled 的"定稿版本"字段（`apps/web/app/pages/cover.vue:10-66`）；稿件来源有三种入口（母稿下拉、粘贴文稿、上传 MP4）却没有说明选哪个；`genTitles` 的输入只用 `scriptText`（`:151`），选了母稿却生成的是"口播文稿"默认文本，逻辑自相矛盾。重构方向：一个连贯表单、一个主提交按钮、字段按"内容→标题→画面→发布"的自然顺序排成单列，用分节标题而不是卡片把相关字段分组，去掉 disabled 占位控件。

3. **技能管理从右侧 drawer 打开有现成底座**：`ui/Sheet.vue` 就是右侧滑出抽屉（`apps/web/app/components/ui/Sheet.vue:12-34`，`wide` 时 560px，Esc 关闭，footer 插槽），`SkillMarketDrawer.vue` 已经用 `Sheet wide` 做了市场抽屉（`apps/web/app/components/SkillMarketDrawer.vue:1-2`）。而 `SkillQuickPicker.vue` 是居中 `Dialog`（`:1-2`），它的"管理全部技能 →"现在只是 `NuxtLink to="/skills"`（`:50`）；`skills/index.vue` 是 224 行的完整独立页面（`apps/web/app/pages/skills/index.vue:1-224`）。可行路径：把 `skills/index.vue` 的**内容区**抽成 `SkillManagerPanel.vue`，用 `SkillManagerDrawer.vue`（`Sheet wide`）包一层，writing / production 的 `SkillQuickPicker` 增加 `manage` 事件打开 drawer；`/skills` 页面保留为薄壳，避免破坏现有深链。

---

## 二、需求6：成片环境与前序步骤衔接

### 2.1 现状取证（代码事实）

| 事实 | 文件:行号 |
| --- | --- |
| 成片页只有静态路由 `/production`，script 里没有 `useRoute()`，没有任何 query 解析 | `apps/web/app/pages/production.vue:1-226`（全文无 route 引用） |
| 表单初值写死为空，没有来源预填 | `apps/web/app/pages/production.vue:150` `const form = reactive({ title: '', script: '', ratio: '9:16', voice: 'Tingting' })` |
| `Job` 类型声明了 `source_id?`，UI 与提交均不使用 | `apps/web/app/pages/production.vue:133,150,185-190` |
| 提交 payload 只有 4 个字段，无 source/content/draft 来源 | `apps/web/app/pages/production.vue:185-190` |
| 后端 create 契约只有 `script/title/ratio/voice/source_id` | `apps/api/src/production/production.service.ts:11-17` |
| `source_id` 落库并随 detail 返回 | `apps/api/src/production/production.service.ts:120-127`、`:150-167`（serialize） |
| 渲染 jobSpec 不含 source_id，下游拿不到来源 | `apps/api/src/production/production.service.ts:228-240` |
| controller 原样透传 body 给 service | `apps/api/src/production/production.controller.ts:13-14` |
| `generateDraft` 深链写入 `/writing?mode&topic&source&pkg`，并拿到真实 `body/contentId` | `apps/web/app/composables/copilotActions.ts:289-292,296-326` |
| `produceVideo` 传 `source_id = contentId || topicId` 后只跳 `/production`，不带 jobId/正文/来源 | `apps/web/app/composables/copilotActions.ts:378-390` |
| 一句话成片规则规划：`produceVideo` arguments 只有 `script/title/ratio/voice`，没有 `contentId/topicId` | `apps/api/src/agentic/agentic.service.ts:148-159` |
| registry 描述允许 `topicId/contentId` 与 `{{generateDraft.body}}`，但 required 只校验 script | `apps/api/src/agentic/tools.registry.ts:253-274` |
| copilot 结果卡 buildOutcome 没有 produceVideo → /production 的链接 | `apps/web/app/composables/useAgenticCopilot.ts:498-562` |
| `registerPageBridge` 不注册 production 状态 | `apps/web/app/composables/useAgenticCopilot.ts:1338-1357` |
| 上游出口：sources → writing 用 `?mode&source&topic&pkg` | `apps/web/app/pages/sources.vue:125-126,159,351-369,695` |
| 上游加载：writing 用 `loadRouteSource()` 读 `pkg/source/topic` 并拉取正文 | `apps/web/app/pages/writing.vue:377-445,458-463` |

**断点定性**：不是"成片环境没做"，而是**入口契约缺失**——writing 已经证明 `?source= + API 拉取`的深链模式可行，production 既没有接收端，agentic 执行端也没有把 job/稿子身份传出来。一句"开成片环境"的用户，看到的是空表，自然认为和前面没关系。

### 2.2 落地方案

#### A. URL 契约（成片页入口）

统一用 `?` 参数，命名沿用 writing 已建立的词汇，降低认知成本：

```
/production?job=<jobId>                       # 只看刚提交的任务（agentic 回跳）
/production?content=<contentId>               # 带定稿稿件 id，自动拉取正文预填
/production?source=<sourceId>                 # 带选题/素材 id
/production?topic=<urlencoded title>          # 只带标题
/production?title=<urlencoded title>          # 成片标题
/production?content=<id>&source=<id>&title=<t>  # 组合，正常入口
```

优先级与行为：

1. `job` 存在 → 直接 `GET /workspaces/:id/production/jobs/:jobId`（若后端无单条接口则用 `reload()` 后的列表匹配），把该 job 置顶高亮，并把其 `script/title/ratio/voice` 回填表单（用户可改后重新提交）。
2. `content` 存在 → 从稿件接口（`GET /workspaces/:id/contents/:contentId`）或新增的 `GET /workspaces/:id/production/draft-source?content=` 取 `body`，预填 `form.script` 与 `form.title`。
3. `source` 存在 → 沿用 `GET /workspaces/:id/writing/source/:sid` 的思路取原文（复用而不是重造）。
4. `topic/title` 存在 → 只预填标题与一个可见的来源角标，正文留空并给出明确提示"已带入选题，正文需粘贴或回成稿页定稿"。

必须有一个可见的**来源条**（`SourceBanner`），显示"来自：定稿《标题》/ 选题《标题》"，可一键清除回到空白表单，避免用户不知道预填从哪来。

#### B. Job 契约（后端）

`CreateProductionDto` 扩展为明确来源语义，保持向后兼容：

```ts
export interface CreateProductionDto {
  script: string;
  title?: string;
  ratio?: '9:16' | '16:9';
  voice?: string;
  source_id?: string;          // 兼容旧字段
  source_type?: 'topic' | 'content' | 'source';
  content_id?: string;
  topic_id?: string;
}
```

- 落库新增 `content_id / topic_id / source_type` 三列（sqlite migration 或 init 时 `ALTER TABLE ... ADD COLUMN`，保持老数据可空）。
- `serialize()` 返回这些字段；`jobSpec` 把 `source_id/content_id/topic_id/source_type` 一并传给渲染脚本，便于任务日志和产物元信息追踪。
- `topicId/contentId` 不再塞进同一个 `source_id`；`source_id` 保留为"旧客户端或非结构化来源"的兼容位。

#### C. Agentic 一句话成片贯通

- `apps/api/src/agentic/agentic.service.ts:148-159`：确定性 one-shot 的 `produceVideo.arguments` 补 `contentId: '{{generateDraft.contentId}}'`、`topicId: '{{generateDraft.topicId}}'`、`source_id: '{{generateDraft.topicId}}'`（占位符由 saga 执行器按已有回填机制解析，见 `apps/api/src/agentic/saga.coordinator.ts:238,388`）。
- `apps/web/app/composables/copilotActions.ts:378-390`：POST body 带上 `source_type`（有 contentId 则 `content`，否则 `topic`）、`content_id`、`topic_id`；成功后 `navigate('/production?job=' + jobId + (contentId ? '&content='+contentId : '') + (topicId ? '&source='+topicId : '') + '&title=' + encodeURIComponent(title))`。
- `apps/web/app/composables/useAgenticCopilot.ts:498-562`：`buildOutcome` 给 `produceVideo` 加"查看成片 → /production?job=..."链接；confirm 文案区分 produceVideo，别复用"确认执行成稿？"（`:721-733`）。
- writing 页定稿按钮旁增加"去成片"出口：`navigateTo('/production?content=' + result.content_id + '&title=' + encodeURIComponent(result.title))`，复用 `saveFinal()` 已有的 content_id（`apps/web/app/pages/writing.vue:367-375`）。

### 2.3 逐文件改造清单（需求6）

| 文件 | 改动 |
| --- | --- |
| `apps/web/app/pages/production.vue` | 引入 `useRoute`；新增 `loadRouteSource()` 在 `onMounted` 调用；表单加来源角标；submit 带来源字段；job 高亮 |
| `apps/web/app/composables/copilotActions.ts` | produceVideo 传结构化来源；跳转带 job/content/source/title |
| `apps/web/app/composables/useAgenticCopilot.ts` | buildOutcome 加 produceVideo 结果链接；确认文案分支 |
| `apps/web/app/pages/writing.vue` | 定稿后"去成片"出口 |
| `apps/web/app/pages/sources.vue` | 选题卡增加"直接成片"出口（可选，带 `?topic=`） |
| `apps/api/src/production/production.service.ts` | DTO 扩字段、建表/迁移、create/serialize/jobSpec 透传 |
| `apps/api/src/production/production.controller.ts` | 无需改逻辑，类型随 DTO 自动生效；补一条 OpenAPI 注释即可 |
| `apps/api/src/agentic/agentic.service.ts` | one-shot 规划补 contentId/topicId 占位 |
| `apps/api/src/agentic/tools.registry.ts` | produceVideo 参数补 source_type/content_id/topic_id 描述 |

---

## 三、需求7：封面表单改成常规表单

### 3.1 现状取证

| 问题 | 证据（文件:行号） |
| --- | --- |
| 一件事被拆成 4 个 `Panel`（内容参考、封面标题、人物形象、封面画幅） | `apps/web/app/pages/cover.vue:10-32,34-48,50-66` |
| 稿件来源藏在 `<details>` 折叠里，默认看不到 | `apps/web/app/pages/cover.vue:17-29` |
| "定稿版本"下拉永远 disabled，是误导性占位控件 | `apps/web/app/pages/cover.vue:26` |
| 三种来源入口（母稿下拉 / 粘贴 / MP4）并列但无优先级说明 | `apps/web/app/pages/cover.vue:12-30` |
| 标题模式用 Segmented 切成 AI / 自己写两种界面 | `apps/web/app/pages/cover.vue:36-45` |
| 生成标题只读 `scriptText`，忽略 `pickedContent` | `apps/web/app/pages/cover.vue:151` |
| 提交按钮孤立在面板外，下方是另一个"结果"面板 | `apps/web/app/pages/cover.vue:68-71` |
| 无字段级必填标注、无 hint 说明"填了会怎样" | `apps/web/app/pages/cover.vue:20-46` |

### 3.2 重构设计：一个连贯表单

**结构**：主区改成**一个 `<form>`**（一个 Panel 容器），按用户心智顺序单列排布；用 `<fieldset>` + 小标题 + 细分隔线分节，**不出现 stepper、不出现嵌套卡片**。右侧保留结果预览区。

```
表单（单列，max-w-[68ch]）
├─ 第一节 · 用什么内容
│   ├─ 内容来源：Radio group [已保存稿件 | 粘贴文稿 | 上传 MP4]  ← 单选，默认"已保存稿件"
│   ├─ 条件字段：稿件 Select（列出 contents）/ Textarea（粘贴）/ file input（MP4）
│   └─ hint：选了稿件会自动带入正文，改稿后重新选一次即可
├─ 第二节 · 封面写什么
│   ├─ 主标题 Input *（必填，40 字上限，hint：12~20 字最稳）
│   ├─ 次要动作 Button「让 AI 给几个建议」→ 填入下方候选 chips，点 chip 写入主标题
│   └─ 画面重点 Textarea（可选，hint：例 人物在左侧，右侧留大字）
├─ 第三节 · 画面怎么出
│   ├─ 人物形象：一行 [上传照片] + [历史人物 Select]，下方显示已选文件名
│   └─ 画幅：Radio [3:4 竖版 | 4:3 横版]，默认 3:4（规则可覆盖）
└─ 底部操作条
    ├─ 主按钮「生成封面 · N 积分」*
    └─ 按钮下方常驻状态：生成中 / 失败原因 + 重试指引 / 成功后"查看结果"
```

**字段清单（含默认值/校验）**

| 字段 | 控件 | 必填 | 默认值 | hint / 错误信息 |
| --- | --- | --- | --- | --- |
| 内容来源 | Radio | 是 | `content`（有稿件时） | "决定标题和构图从哪来" |
| 已保存稿件 | Select | 条件必填 | 第一篇 contents | "选中后自动带入正文，可改稿后重选" |
| 粘贴文稿 | Textarea | 条件必填 | 空 | "至少 30 字，AI 才能提炼标题"；空→"粘贴正文或改选稿件" |
| 上传 MP4 | file | 条件必填 | 无 | "只传视频时读取开头 90 秒口播" |
| 主标题 | Input | 是 | 空（AI 建议可填） | "12~20 字，最多 40 字"；空→"填写主标题，或点 AI 建议" |
| AI 标题建议 | Button + chips | 否 | — | 基于**当前实际选中的内容**（修 `genTitles` 用 `resolvedScript`） |
| 画面重点 | Textarea | 否 | 空 | "例：人物在左侧，右侧留出大字空间" |
| 人物形象 | Button + Select | 否 | 无 | "不传则用默认形象生成" |
| 画幅 | Radio | 是 | `3:4`（可被 workspace cover 规则覆盖） | "竖版适合抖音/视频号" |

**组件结构草案**

```
pages/cover.vue
├─ PageHeader（标题 + 一句话说明）
├─ div.grid[表单 | 结果]
│  ├─ Panel（唯一表单容器）
│  │  ├─ CoverSourceField.vue     ← 来源单选 + 三种条件字段，v-model 统一 emit resolvedText
│  │  ├─ CoverTitleField.vue      ← 主标题 + AI 建议按钮 + chips
│  │  ├─ CoverVisualField.vue     ← 人物 + 画幅
│  │  └─ form footer（主按钮 + 状态/积分）
│  └─ Panel「封面结果」（保持现有预览，空态文案改为"填完左侧表单点生成"）
```

状态变量保持最小：`form = reactive({ sourceMode:'content', contentId:'', script:'', video:null, title:'', focus:'', portrait:'', ratio:'3:4' })`；`resolvedScript = computed(() => sourceMode==='content' ? contents.find(...).body : script)`，`genTitles` 与 `generate` 都读它，消除"选了母稿却按空文稿出标题"的 bug。

### 3.3 设计原则对齐（impeccable craft-floor）

- **无嵌套卡片 / 无 stepper / 无编号 / 无 kicker**：一个表单容器 + 三个 fieldset 分节；不用 01/02/03、不用 eyebrow、不用渐变文字、不用 emoji 当图标。
- **标签说动作**：按钮写"生成封面 · 4 积分"，不写"提交"；错误写"填写主标题，或点 AI 建议"，不写"校验失败"。
- **状态齐全**：hover / focus-visible / disabled（缺正文或标题时按钮 disabled 并给出原因）/ loading（生成中）/ error（带重试）/ empty（结果区）/ 真实内容预览。
- **排版**：正文测量宽度 65–75ch，标题与字段间距一紧一松，分节标题上方留白大于字段间距；一个克制的动效（结果出现 150ms 淡入）。
- **响应式**：≥lg 双栏（表单 + 结果），≤md 单栏且结果在表单下方；键盘 Tab 顺序 = 视觉顺序，Radio 可用方向键。

### 3.4 逐文件改造清单（需求7）

| 文件 | 改动 |
| --- | --- |
| `apps/web/app/pages/cover.vue` | 合并 4 Panel 为 1 form；移除 disabled 定稿版本；改 `resolvedScript`；修 `genTitles` 入参；提交按钮移入表单底部；补必填标注/hint/错误文案 |
| `apps/web/app/components/cover/CoverSourceField.vue`（新） | 来源单选 + 条件字段，emit `update:resolvedText` |
| `apps/web/app/components/cover/CoverTitleField.vue`（新） | 主标题 + AI 建议 chips |
| `apps/web/app/components/cover/CoverVisualField.vue`（新） | 人物 + 画幅 |
| `apps/api/src/cover/*`（如存在） | 无需改接口；仅确认 `script` 为空时返回可读错误（`POST /video-covers/titles` 的 text 默认值 `'口播文稿'` 建议改为显式报错） |

---

## 四、需求1补充：成稿页技能管理从右侧 drawer 打开

### 4.1 现状取证

| 事实 | 文件:行号 |
| --- | --- |
| writing 页有"技能"按钮 + `SkillQuickPicker surface="writing"` | `apps/web/app/pages/writing.vue:5-16` |
| "管理技能 →"按钮实际只打开同一个 QuickPicker（Dialog），不是管理页 | `apps/web/app/pages/writing.vue:79` |
| 空态用 `NuxtLink to="/skills"` 跳整页 | `apps/web/app/pages/writing.vue:89` |
| `SkillQuickPicker` 是居中 `Dialog`，footer 的"管理全部技能 →"也是 `NuxtLink to="/skills"` | `apps/web/app/components/SkillQuickPicker.vue:1-2,49-52` |
| `/skills` 是独立完整页面：PageHeader + 4 统计卡 + 分类树 + SkillCard 网格 + SkillMarketDrawer | `apps/web/app/pages/skills/index.vue:1-224`（关键 14-84） |
| `Sheet.vue` 是现成右侧抽屉：`fixed inset-y-0 right-0`、`wide`→560px、Esc 关闭、footer 插槽、Teleport body | `apps/web/app/components/ui/Sheet.vue:12-34,42-52` |
| `SkillMarketDrawer.vue` 已经基于 `Sheet wide`，带搜索/安装/挂载提示 | `apps/web/app/components/SkillMarketDrawer.vue:1-2,130-134,142-145` |
| `AppSidebar.vue` 里 `PluginCenterDrawer` 已以全局组件方式挂过一次，证明 drawer 全局挂载模式可行 | `apps/web/app/components/AppSidebar.vue:188,245-261` |

### 4.2 可行路径

1. **抽内容区，不拆逻辑**：把 `apps/web/app/pages/skills/index.vue:14-84` 的模板与 `:88-224` 的 script（PageHeader 与 `definePageMeta` 除外）原样搬进 `components/skills/SkillManagerPanel.vue`。保留 `api.list()/setEnabled()/setMount()/uninstall()` 与 `SkillCard`、`SkillMarketDrawer` 的所有交互；新增可选 prop `focusSurface?: SkillSurface`，打开时把左侧分类树自动切到该环节，便于"从 writing 管理写作技能"。
2. **包一层 drawer**：新增 `components/skills/SkillManagerDrawer.vue`：
   ```vue
   <Sheet v-model="open" wide title="技能管理" description="启用、停用、挂载到环节；装完默认停用。">
     <SkillManagerPanel :focus-surface="surface" @installed="onInstalled" />
     <template #footer>
       <NuxtLink to="/skills" class="mr-auto ...">打开完整页面</NuxtLink>
       <Button size="sm" variant="secondary" @click="open=false">完成</Button>
     </template>
   </Sheet>
   ```
   `const open = defineModel<boolean>()`；复用现成 `Sheet` 与 `SkillMarketDrawer`（panel 内已有，抽屉里再嵌一层市场抽屉时，把市场抽屉改成 panel 内按钮触发的同一实例即可，避免双 Teleport 叠层）。
3. **`/skills` 页面变薄**：保留 `PageHeader` + `<SkillManagerPanel />`，不再重复维护列表逻辑；深链 `/skills/[id]` 继续可用。
4. **writing 挂载按钮**：`SkillQuickPicker` 增加 `emit('manage')`，把 footer 的"管理全部技能"由 `NuxtLink` 改为 `@click="emit('manage'); open=false"`；`writing.vue` 增 `const skillManagerOpen = ref(false)`，页面挂 `<SkillManagerDrawer v-model="skillManagerOpen" surface="writing" />`，并把 `:79` 的按钮改 `@click="skillManagerOpen = true"`、`:89` 的空态链接改为按钮。production 页同样处理（`:5-14`），保持各环节一致。
5. **状态同步**：drawer 里改了 enabled/mount 后，`SkillQuickPicker` 下次打开会重新 `load()`（`:103-105` 已有 watch），无需额外总线；如需即时反馈，drawer `@changed` 后 emit 让 picker 重新 load。

### 4.3 逐文件改造清单（需求1）

| 文件 | 改动 |
| --- | --- |
| `apps/web/app/components/skills/SkillManagerPanel.vue`（新） | 从 `pages/skills/index.vue` 抽出内容区；加 `focusSurface` prop |
| `apps/web/app/components/skills/SkillManagerDrawer.vue`（新） | `Sheet wide` 包 panel，含 footer |
| `apps/web/app/pages/skills/index.vue` | 瘦身为 PageHeader + SkillManagerPanel |
| `apps/web/app/components/SkillQuickPicker.vue` | 新增 `manage` 事件，footer 改按钮 |
| `apps/web/app/pages/writing.vue` | 挂 SkillManagerDrawer，改"管理技能"按钮与空态入口 |
| `apps/web/app/pages/production.vue` | 同上（一致性） |
| `apps/web/app/components/ui/Sheet.vue` | 无需改；如 drawer 内嵌市场抽屉需叠层，补 z-index 分层或把市场嵌入 panel 状态 |

---

## 五、验收要点

**需求6**
- 从选题页点"按此选题写稿"→ writing 带 `?source=&pkg=&topic=` 并预填原文（现状已具备，回归不退化）。
- 在 writing 定稿后点"去成片"→ `/production?content=<id>&title=...` 打开，表单自动带入正文与标题，页面显示来源角标。
- 对话说"一句话成片"→ 两步确认后跳 `/production?job=<id>&content=<id>&source=<id>&title=...`，新 job 高亮，表单带入同一份稿子；结果卡有"查看成片"链接。
- 直接打开 `/production` 无参数 → 与现状一致，空白表单可用。
- job 详情里能看到 `source_type/content_id/topic_id`，老数据这些字段为空不报错。

**需求7**
- 封面页只有一个表单容器，无 stepper、无嵌套卡片、无 disabled 占位控件。
- 切换来源时，AI 标题建议基于**当前实际正文**（修 `genTitles` 的 resolvedScript）。
- 必填空值时按钮 disabled 且旁侧写出原因；生成失败显示错误与重试；生成中显示进度；成功后结果区出现预览。
- 键盘可达、Tab 顺序与视觉顺序一致；窄屏单栏。

**需求1**
- writing / production 点"管理技能"→ 右侧 drawer 打开，自动定位到对应环节分类；启用/停用/挂载可操作并即时反映到 `SkillQuickPicker`。
- drawer 内"从 GitHub 安装"可用；"打开完整页面"跳 `/skills`；Esc / 关闭按钮正常。
- `/skills` 独立页面功能与改造前一致，深链 `/skills/[id]` 不退化。

---

## 六、开放假设（子代理无人工确认通道，已按最小风险标注）

- 假设成片 job detail 接口存在或可由列表接口按 jobId 匹配；若两者都没有，优先新增 `GET /workspaces/:id/production/jobs/:jobId`。
- 假设 `contents/:id` 返回 `body` 字段（writing 的 `openContent()` 已按此读取，`apps/web/app/pages/writing.vue:447-454`），成片页可直接复用。
- 假设 `Sheet` 的 `wide` 宽度足够容纳技能分类树 + 卡片网格（≤560px 时改为单列，属样式细节）。
