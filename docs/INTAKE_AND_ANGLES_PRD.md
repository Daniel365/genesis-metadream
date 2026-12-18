# 导入素材 / 选题拆解 / 成稿 交互重构 PRD

> 版本：v1.0（2026-12-18）
> 范围：`apps/web`（导入素材、选题、成稿三处交互）＋ `apps/api`（提取记录表、选题拆解数据结构、文件上传、产物列表接口）
> 参照站：`https://gxai.sscps.cn/workbench`（本次实测：`?view=import#sources`、`?view=topic-angles#sources`）

---

## 0. 一页结论

三件事，共同的方向是**「页面只负责浏览与挑选，所有带副作用的操作都收进右侧抽屉，并且每次操作都留一条可回归的记录」**：

| # | 需求 | 做法 | 落地面 |
|---|---|---|---|
| 1 | 导入素材重构 | 独立面板 `导入素材`，五个 tab：**公开链接 / 粘贴文稿 / 本地文稿 / 上传音视频 / 提取记录**，四路入库统一落到 `intake_records` 一张记录表 | web 新组件 4 个 + api 1 个新服务 |
| 2 | 选题操作收进右侧抽屉，操作结果进「提取记录」并可复用 | 卡片不再内联展开分析面板；`选题拆解`/`文案分析`/`数据`/`加入批选` 全部交给**一个右侧抽屉**，抽屉内分「结果 / 详情」两态；结果自动读最近一次记录，不再每次重算；`重新生成` 显式按钮；`选题拆解` 补齐参照站的**原作拆解 + 切口四要素**（我们现在的输出太薄） | 抽屉重写 + api 数据结构升级 |
| 3 | 成稿的「技能」「历史稿件」进右侧抽屉 | `SkillQuickPicker`、历史稿件都改成 `SideDrawer` 打开，与成稿页两栏布局并存 | 成稿页 2 处替换 |

一条硬约束贯穿全篇：**同一条素材的同一种操作，只能有一份最新结果，历史全留**。用户回到某条素材，看到的是上次的结果 + 一个「重新生成」，而不是又跑一次模型。

---

## 1. 参照站实测事实（只取事实，不取皮肤）

### 1.1 导入素材（`?view=import#sources`）

- 五个 tab 平铺在素材来源卡下方：`公开链接 / 粘贴文稿 / 本地文稿 / 上传音视频 / 提取记录`。
- `公开链接`：一个输入框 + 「提取文稿」按钮；下方**常驻**「文稿提取记录」区块，每行是 `标题 + 状态徽标（成功 · 已入库）+ 来源（公开链接 · 12/5 11:30）+ 查看文稿`。
- `粘贴文稿`：`选题标题` / `想法或完整文案` / `使用说明（可选）` 三个字段 + `保存到素材库`；下方**同样**是那份提取记录。
- `本地文稿`：`导入本地 TXT / Markdown 素材` 文件选择 + `导入到素材库`；下方同一份记录。
- `上传音视频`：`原视频或音频文件`（60 分钟 / 160 MB 上限）、`原作品链接（可选）`、`文稿标题（可选）`、`开始转写`；下方同一份记录。
- `提取记录` tab：只有那份记录（四个 tab 都带它，第五个 tab 是它的全量视图）。
- 反幻觉文案（值得照抄的**信息设计**，不是文案照抄）：`超限不会截断冒充全文`、`30 分钟未完成会停止并提示重试`、`登录限制、失效链接或读取不完整会明确报错，不使用简介代替全文`。

**结论**：记录不是第五个 tab 的私有物，而是**四路共用的落库结果**。我们在实现上把它做成一张表 + 一个列表组件，四路复用。

### 1.2 选题拆解（`?view=topic-angles#sources`，从 bundle 里读出的真实渲染结构）

- 头部：`← 选题看板` + 标题 `选题拆解`。
- **原作参考区**：平台 · 作者 · 发布时间 · 封面 · 标题 · 指标（播放/阅读、点赞、收藏、评论）· `查看原作 ↗`；
  展开 `原作开头与完整文稿`（已采开头 220 字 + 完整全文 `<pre>`）。
- **原作拆解（analysis）**，分两种模式：
  - `爆款衍生`：`原作主题` / `爆款因素[]` / `爆款构成[]` / `原作风格与形式`，末尾一句 `{证据等级} 走红因素是基于可见内容的推测。`
  - `热点+行业切入`：`素材中的关键热点` / `与{行业}的关联`，末尾 `热点依据来自所选素材，行业应用为待验证的选题方向。`
  - 依据分级（`evidence_level`）：`title` 只有标题 / `excerpt` 标题+摘要 / `partial` 正文片段 / `fulltext` 已入库正文，各配一句说明。
  - 时效（`freshness`）：`unknown 热点时效待核实` / `historical 历史素材·作为案例参考` / 窗口内 + 日期。
- **衍生结果**（viral 每条）：
  `衍生 N` · `标题` · `衍生角度` · `具体做法` · `主拍法` · `镜头里要给观众看什么`；
  折叠 `查看选题细节与原作依据`：`主题` / `受众与场景` / `包含内容[]` / `制作规则[]` / `原作依据`。
- **热点+行业结果**（hotspot 每条）：`主题` / `行业切入点` / `具体做法` / `受众与场景` / `包含内容[]` / `制作规则[]`。
- **进度**：`正在确认积分并提交 → 已提交，正在准备参考素材 → 模型正在拆解并生成选题 → 正在核对原作依据和重复角度`，带 `已用 N 秒`；完成后 `拆解完成 · 用时 N 秒`。
- **重新拆解**（`topic-angle-regenerate`）：按钮存在；若锚点素材与上次不同，旧结果**不展示**（`R` 被置空），提示 `以下是历史选题。重新拆解后会显示本次原作分析。`。
- 行业选项是 `当前赛道 + [教育培训, AI 自媒体, 餐饮, 零售电商, 本地生活, 企业服务, 文旅, 房地产]` 去重，可点选也可手填。

### 1.3 我们现状（已核对代码）

| 面 | 现状 | 缺口 |
|---|---|---|
| 导入素材 | `LibraryImportDrawer` 两个模式（解析视频去水印 / 批量粘贴链接），标题「导入素材」 | 缺 粘贴文稿 / 本地文稿 / 上传音视频 / 提取记录；无统一记录 |
| 选题卡 | `SourceBoardCard.vue` 在卡片内**就地展开** `选题拆解`/`文案分析` 面板，自带接口调用、模式切换、重新拆解 | 交互在子组件里；展开会把网格撑高、把下面的卡挤走 |
| 选题拆解结果 | `source-analysis.service.ts#angles` 每条只有 `title/borrowed/how/hook/evidence`，**5 条上限**，无原作拆解、无证据分级、无时效 | 输出太薄，用户拿到「衍生角度」一句话，拍不出来 |
| 结果留存 | `source_analyses` 表已按 `(workspace,source,kind)` 存历史，`GET /:sid/analysis/:kind` 取最近一份 | 前端**从不读**这份记录，每次点都重算、重新扣分 |
| 成稿 | 技能走 `SkillQuickPicker`（弹层），历史稿件走 `Dialog` | 与「右侧抽屉统一承载」的目标不一致 |

---

## 2. 目标与非目标

### 2.1 目标

1. 用户在一个地方（导入素材抽屉）完成「链接 / 粘贴 / 本地文件 / 音视频」四路入库，且**每条都能在提取记录里回看全文**。
2. 选题卡只做两件事：**看**和**挑**。所有分析动作进右侧抽屉，抽屉关掉卡片回到原样。
3. 任何一次 AI 操作（文案分析、选题拆解）都落记录；回到同一条素材，**先展示上次结果**，用户满意就不用再花钱。
4. 选题拆解的输出按参照站的四要素重做，让结果**可直接开拍**（角度 / 做法 / 主拍法 / 镜头）。
5. 成稿页的技能、历史稿件在右侧抽屉打开，主编辑区不被弹层遮挡。

### 2.2 非目标

- 不做参照站的云端转写计费与行业库运营；上传音视频走我们已有的本地 faster-whisper。
- 不重做 `useSourcesFilter` / 采集规则 / 达标判定。
- 不改变 `sources` 表结构（除已有字段），新数据只进新表。
- 不做 `gxai` 的「赛道地图」类空壳。

---

## 3. 需求一：导入素材重构

### 3.1 入口

`/sources` 页面 SOURCE 卡「导入素材」→ 打开右侧抽屉 `LibraryImportDrawer`（复用，改造）。
页面顶部标题区新增一个 `＋ 导入素材` 主按钮（参照站同位置），行为一致。
保留现有 `?tab=import` 直达语义。

### 3.2 五个 tab（语义与字段）

| tab key | 名称 | 字段 | 主操作 | 落库 |
|---|---|---|---|---|
| `url` | 公开链接 | `url`（必填，单条或多条换行） | `提取文稿` | 解析 → 建 `sources` 行 → `intake_records`(kind=url) |
| `text` | 粘贴文稿 | `title`、`body`（必填，≤20000 字）、`note`（可选） | `保存到素材库` | 直接建 `sources` 行（platform=`manual`）→ `intake_records`(kind=text) |
| `file` | 本地文稿 | `file`（.txt/.md，≤2MB）、`title`（可选，默认取文件名） | `导入到素材库` | 前端读文本 → 同上（kind=file） |
| `media` | 上传音视频 | `file`（mp4/mov/mp3/m4a/wav，≤160MB）、`url`（可选）、`title`（可选） | `开始转写` | 上传 → job 转写 → 回填 `sources.fulltext` → `intake_records`(kind=media) |
| `records` | 提取记录 | — | — | 读 `GET /intake/records` |

**所有 tab 下方都渲染同一个 `IntakeRecordList` 组件**（参照站做法）。`records` tab = 该列表的全量视图（带 kind 筛选 + 分页 + 搜索）。

### 3.3 提取记录行（列表项）

```
[平台徽标] 标题                              [成功·已入库 / 转写中 / 失败]
           公开链接 · 12/05 11:30 · 2,340 字           [查看文稿]  [···]
```

- `查看文稿` → 右侧抽屉内二级视图（`IntakeRecordDetail`）：全文 + `带入成稿` + `选题拆解` + `查看原作 ↗` + `删除`。
- `···` → 重新提取（失败/超时）、复制全文、打开原作。
- 状态徽标四档：`成功 · 已入库`（绿）/ `转写中 · 已用 Ns`（黄，带进度轮询）/ `失败 · {原因}`（红）/ `仅文案`（灰，降级交付）。
- 空态：`还没有提取记录。从上面任一入口导入一条试试。`

### 3.4 状态与错误（必须说清楚，不许静默）

| 情况 | 文案 | 处置 |
|---|---|---|
| 链接平台不支持 | `暂不支持该平台直接提取：{host}` | 不提交，行内红字 |
| 链接失效 / 需登录 | 透传后端原因，例：`链接需要登录，无法读取正文` | 记录标失败，可重试 |
| 文件超限 | `视频上限 60 分钟 / 160 MB，超限不会截断冒充全文` | 不提交 |
| 本地文稿超限 | `文件超过 2 MB，请拆分后再导入` | 不提交 |
| 转写 30 分钟未完成 | `转写超时，已停止；可稍后重试` | 记录标失败 |
| 降级交付 | `没有取到视频直链，已提取文案信息（非完整口播）` | 记录标「仅文案」 |

### 3.5 API

```
POST   /workspaces/:id/intake/url      { url }            -> { job_id, record_id, credits }
POST   /workspaces/:id/intake/text     { title, body, note } -> { record_id, source_id }
POST   /workspaces/:id/intake/file     multipart(file)   -> { record_id, source_id }
POST   /workspaces/:id/intake/media    multipart(file, url?, title?) -> { job_id, record_id }
GET    /workspaces/:id/intake/records?kind=&status=&q=&limit=&cursor=
GET    /workspaces/:id/intake/records/:rid
POST   /workspaces/:id/intake/records/:rid/retry
DELETE /workspaces/:id/intake/records/:rid
```

### 3.6 数据模型（新表，不改旧表）

```sql
CREATE TABLE IF NOT EXISTS intake_records (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL,
  kind          TEXT NOT NULL,            -- url | text | file | media
  source_id     TEXT,                     -- 落库后的 sources.id（可能为空：仅记录未入库）
  platform      TEXT,
  title         TEXT,
  origin_url    TEXT,
  status        TEXT NOT NULL,            -- pending | running | success | partial | failed
  chars         INTEGER DEFAULT 0,
  job_id        TEXT,
  error         TEXT,
  engine        TEXT,                     -- direct | faster-whisper | metadata-fallback | manual
  partial       INTEGER DEFAULT 0,
  created_at    TEXT,
  updated_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_intake_ws ON intake_records(workspace_id, created_at DESC);
```

迁移方式沿用 `StorageService.migrate()` 的 `CREATE TABLE IF NOT EXISTS` 写法（新表无需 ALTER）。

---

## 4. 需求二：选题操作收进右侧抽屉 + 结果记录化

### 4.1 原则

> **子组件只 emit，不请求。** `SourceBoardCard` 删除全部接口调用与展开面板，改为 `emit('action', { kind, item })`。
> **一个抽屉承载一类操作。** `/sources` 页持有 `SourceActionDrawer`，按 `kind` 渲染不同主体。
> **结果优先读记录。** 抽屉打开 → 先 `GET /:sid/analysis/:kind` → 有就展示（带「生成于 xx · 消耗 N 积分」），没有再调 `POST`。

### 4.2 卡片交互（收敛后）

| 位置 | 动作 |
|---|---|
| 动作行 | `提取全文`（有全文时变 `查看全文`）、`☆收藏`、`⋯` |
| `⋯` 菜单 | `选题拆解`、`文案分析`、`查看原作 ↗`、`数据`、`加入批选` |

`选题拆解` / `文案分析` / `数据` 三个 → 都打开**同一个** `SourceActionDrawer`（`kind` 不同，tab 不同，可互切）。
卡片内不再渲染任何结果区块；`⋯` 菜单项加 `data-card-*` 选择器保持既有 e2e 可点。

### 4.3 抽屉结构（`SourceActionDrawer`，size=lg，storage-key=sources-action）

```
┌ 头部 ─────────────────────────────────────────────┐
│ [封面缩略图] 标题                                  │
│ 抖音 · @作者 · 10.2万赞 · 提取于 12/05     [关闭]  │
│ ┌ tab: 选题拆解 | 文案分析 | 数据 ┐                │
└────────────────────────────────────────────────────┘
  状态条：生成于 12/05 11:30 · 依据「完整正文」 · 消耗 5 积分   [重新生成]
  ── 选题拆解 ──────────────────────────────────────
  ① 原作参考   平台/作者/时间/指标 + 查看原作
               ▸ 原作开头与完整文稿（有全文才出现）
  ② 原作拆解   模式切换 [爆款衍生 | 热点+行业切入]
               （hotspot 额外：行业输入 + 常用行业 chip）
               原作主题 / 爆款因素 / 爆款构成 / 原作风格与形式
               依据分级一句话
  ③ 衍生选题   衍生 1 … N（每条：标题 / 衍生角度 / 具体做法 /
               主拍法 / 镜头里要给观众看什么 / ▸ 细节与原作依据）
               每条底部：[按这个切口写稿 →]  [复制选题]
  ④ 空态/错误  见 4.6
  ── 文案分析 ──────────────────────────────────────
  钩子 · {类型} / 结构节奏 / 价值内核 / 评论需求（分组）
  [带入成稿改写 →]  [重新生成]
  ── 数据 ──────────────────────────────────────────
  现有卡片内的 data 区块整段搬进来（指标、缺哪些、采集时间、口径说明）
└ 底部 ─────────────────────────────────────────────┘
  [关闭]                     [按这个切口写稿]（选中切口时出现）
```

### 4.4 结果复用逻辑（核心）

```
打开抽屉
  ├ GET /workspaces/:id/sources/:sid/analysis/angles
  │   ├ 命中 → 渲染记录（mode / industry / basis / evidence_level / freshness / created_at / credits）
  │   │         顶部显示「生成于 …」+ 主按钮「重新生成」
  │   └ 未命中 → 自动触发一次 POST（首次免费展示口径：按钮文案「生成选题拆解 · N 积分」，
  │              不自动扣分，需用户点）
  ├ 用户切换 mode（viral ↔ hotspot）
  │   ├ 该 mode 已有记录 → 直接切过去展示，不重算
  │   └ 没有记录 → 显示「这个方式还没有拆解过，点生成」，不自动跑
  └ 用户点「重新生成」
      → POST（带 mode/industry），扣分口径不变（失败不扣），
        新记录追加，抽屉内切换到新记录，顶部标注「第 N 次生成」
```

**关键规则**：`POST` 一律显式触发，不做「打开就自动跑」。`GET` 命中就白看。这一条同时解决「每次都重新生成」和「积分被偷偷扣」。

### 4.5 选题拆解输出规格（对齐参照站，替换现有 prompt 与返回结构）

```ts
// POST /workspaces/:id/sources/:sid/analysis/angles
// body: { mode: 'viral' | 'hotspot', industry?: string }
interface AnglesResult {
  mode: 'viral' | 'hotspot';
  industry: string;                       // hotspot 才有值
  evidence_level: 'title' | 'excerpt' | 'partial' | 'fulltext';
  evidence_note: string;                  // 「依据已入库正文。封面和镜头表现按实际采集情况判断。」
  freshness: { state: 'in_window' | 'historical' | 'unknown'; date?: string; date_kind?: string; window_days: number };
  analysis: {                             // 原作拆解（每次拆解都产出一份）
    theme: string;
    factors: string[];                    // 爆款因素（viral）
    composition: string[];                // 爆款构成（viral）
    format: string;                       // 原作风格与形式（viral）
    event: string;                        // 关键热点（hotspot）
    industry_angle: string;               // 与行业的关联（hotspot）
  };
  topics: Array<{
    title: string;
    angle: string;                        // 衍生角度 / 行业切入点
    method: string;                       // 具体做法
    treatment: string;                    // 主拍法（viral）
    on_screen: string;                    // 镜头里要给观众看什么（viral）
    theme: string;
    audience: string;                     // 受众与场景
    contents: string[];                   // 包含内容
    rules: string[];                      // 制作规则
    evidence: string;                     // 原作依据（原句）
  }>;
  basis: 'transcript' | 'title_only';
  basis_note: string;
  model_note: string;                     // 模型没回内容时如实说明
  credits: number;
  created_at: string;
  source_title: string;
  source_url: string;
}
```

- `topics` 上限从 5 提到 **6**（viral）/ **5**（hotspot）。
- 每条必须给出 `evidence`（原句或原结构），模型编造的引文要被裁掉：沿用现有 `commentNeeds` 里「证据句必须在样本里」的校验思路，`evidence` 若不在 `fulltext/title` 中，替换为 `''` 并置 `evidence_verified=false`。
- 保存进 `source_analyses.payload`（JSON），`kind='angles'`。历史记录自动保留（表已支持）。

### 4.6 空态与错误文案

| 情况 | 文案 |
|---|---|
| 素材没有正文 | `这条素材只有标题，切口依据较弱；先「提取全文」再拆解会更准。` + 主按钮 `先提取全文` |
| 模型没回 | `模型这次没有返回内容（超时或未配置模型），可以稍后重试；本次不计费。` |
| 切口为空 | `这条素材暂未找到有足够依据的衍生切口。可以换一条素材，或先补全正文。`（hotspot：`当前素材与这个行业缺少可核实的切入点，可以更换行业。`） |
| 证据被裁掉 | 卡片角落小字 `依据未在原作中找到，已隐藏` |

### 4.7 「带入成稿」链路（保持并补全）

`按这个切口写稿` → `/writing?mode=original&source={sid}&topic={title}&pkg={base64({title,angle,method,treatment,on_screen,theme,audience,contents,rules})}`。
`writing.vue` 的 `composeFromPkg` 补读 `angle/method/treatment/on_screen/contents/rules`，拼进补充要求。

---

## 5. 需求三：成稿页右侧抽屉

| 现状 | 改为 |
|---|---|
| `SkillQuickPicker`（弹层居中） | `SideDrawer size="sm"`，标题 `成稿技能`，勾选后即时生效，`管理技能 →` 打开 `SkillManagerDrawer` |
| `Dialog` 历史稿件 | `SideDrawer size="md" storage-key="writing-history"`，列表项 `标题 · 模式 · 更新时间`，点开载入结果区；底部 `重新载入当前原稿` |

要求：
- 两个抽屉与主编辑区并存，不锁住主区滚动（`lock-scroll` 保持默认即可，因为抽屉是覆盖式）。
- 技能抽屉保留「已选 N / 共 M」计数与 `data-*` 选择器。
- 历史稿件列表分页（20 条/页，`再显示 20 条`）。

---

## 6. 实现拆分（按可独立交付切块）

| 块 | 内容 | 依赖 |
|---|---|---|
| A1 | 新表 `intake_records` + `IntakeService`（url/text/file/media 四路）+ 控制器 | — |
| A2 | 文件上传接口（multipart → 临时文件 → 转写 → 回填 sources.fulltext）；限制与错误文案 | A1 |
| B1 | `LibraryImportDrawer` 改五 tab，接 A1 | A1 |
| B2 | `IntakeRecordList` + `IntakeRecordDetail`（抽屉内二级视图） | B1 |
| C1 | `source-analysis.service.ts#angles` 新 prompt 与新结构 + 证据校验 + `evidence_level/freshness` | — |
| C2 | `analyzeAngles` 保存结构升级，`GET :sid/analysis/:kind` 返回 `created_at/credits/mode` | C1 |
| D1 | `SourceActionDrawer`（选题拆解 / 文案分析 / 数据 三 tab）+ 记录优先逻辑 | C2 |
| D2 | `SourceBoardCard` 瘦身：删内联面板，emit `action` | D1 |
| D3 | `/sources` 挂抽屉，卡片动作接线 | D1 D2 |
| E1 | `writing.vue` 技能 / 历史稿件改 `SideDrawer`；`composeFromPkg` 补字段 | — |

并行建议：A、C、E 三块互不触碰文件，可并行；B 依赖 A，D 依赖 C。

## 7. 验收

- [ ] 四个导入入口都能入库，且都在提取记录里出现一行，状态徽标正确。
- [ ] 提取记录点开能看到全文；「带入成稿」跳转后成稿页原稿已预填。
- [ ] 选题卡片上点 `选题拆解` 打开右侧抽屉；卡片本身高度不变。
- [ ] 关掉抽屉再打开同一条，直接显示上次结果，不调 `POST`。
- [ ] 切到「热点+行业切入」且没有记录时，不自动跑；有记录时直接显示。
- [ ] 点「重新生成」会新增一条记录，顶部显示「第 N 次生成」。
- [ ] 拆解结果含原作拆解四项与每条切口的做法/主拍法/镜头内容。
- [ ] 证据句不在原文中的条目，`evidence` 被清空并标记。
- [ ] 成稿页技能、历史稿件都在右侧抽屉打开。
- [ ] `pnpm -C apps/web typecheck`（或 lint）与 `pnpm -C apps/api build` 通过。

## 8. 风险

1. **上传音视频的内存**：base64 进 JSON 会炸。必须用 multipart + 临时文件，且 `160MB` 上限要在 nginx/express 层同步放开。
2. **转写时长**：`faster-whisper` 单文件转写可能超 30 分钟；记录必须可中断、可重试，前端只轮询 `intake_records.status`。
3. **积分重复扣**：所有 `POST` 显式触发；`analyzeAngles` 现有「失败不扣分」逻辑保留。
4. **旧数据兼容**：`source_analyses.payload` 里已有旧结构（无 `analysis/freshness`），抽屉渲染必须做字段兜底（缺失时隐藏对应区块，不报错）。
