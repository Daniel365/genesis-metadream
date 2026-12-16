# 复盘页 · 抄参考站方案

> 参考站：`https://gxai.sscps.cn/workbench#publish`（路由标签「05 复盘」，H1「复盘」）
> 取证方式：**ego-browser 真实登录态访问**（2026-12-16），DOM 全量抓取 + `index-*.js` 源码级核对，含全部 class 名与 CSS 栅格值。
> 性质：设计 spec + 实施计划。
> 状态：待评审。

---

## 0. 结论先行

1. **`apps/web/app/pages/publish.vue` 本身已经是复盘页**（`PageHeader title="复盘"`），`pages/review.vue` 是 4 行重定向到 `/publish`。所以本次是**往已有页面里加模块**，不是建页。

2. **参考站有 10 个区块，我们有 8 个，但其中 4 个是空壳**。我们的 `publish.vue` 里「记录作品观察」「下周选题策略和测试计划」两个 Panel **只有一行占位文案、无任何交互**；「下周排期」三个按钮两个是 `notify()`、一个（确认排期）**连 handler 都没有**；「数据拆解」按钮是 `notify('演示环境仅展示可用指标')`；分页是死按钮。参考站这些区块全部有真实结构和字段。

3. **我们有、但后端是假数据的**（读 `apps/api/src/review/review.service.ts` 确认）：
   - `completion` / `finish_rate: '34%'`（L161/L173）—— **写死的常量**，不是算出来的
   - `audience`（L177）—— **硬编码中文字符串** `'25–34 岁 52%'`，只按"有没有数据"判断显不显示
   - `previous: null`（恒为 null）→ 环比永远算不出来
   - `plans()`（L210-212）—— `{plans:[], candidates:[]}` **硬编码空**
   - `trend` 只有 `{date, plays}`，没有其它指标

4. **建议本次只抄三样，都是能真接上数据的**：
   - ① **数据流转漏斗**（曝光→点赞→收藏→评论→涨粉）—— 只要 4 个比率，几乎免费，参考站视觉效果最强的一块
   - ② **评分推导明细**（`周期 N 条 · 中位数 X · 第 Y% 位 · 实际权重 Z%`）—— 我们的 `score` 已有加权算法，只差把推导过程吐出来
   - ③ **「继续做 / 少做」双栏 + 证据 chips** —— 把现在两个裸 textarea 变成带数据依据和代表作的结构化结论

5. **不建议本次抄的**：「后台快照切换」（要插件抓包链路，我们没有）、「AI 生成下周方案 / 实验卡片三段式」（`plans()` 是空的，没有数据源）、「用户画像维度切换」（`audience` 是硬编码）。这三样抄过来就是又一层假 UI。

6. **一个必须修的真 bug**：`publish.vue:205-206` 的 `keepDoing` / `stopDoing` 只存在内存，**没有任何保存端点，刷新即丢**。用户以为自己在做复盘记录，实际什么都没存。

---

## 1. 现状取证

### 1.1 我们的 publish.vue 区块清单

| # | 区块 | 行 | 状态 |
|---|---|---|---|
| 1 | 复盘账号 | 12-32 | ✅ 真（`GET review-accounts`） |
| 2 | 近 N 天经营简报（KPI 4 宫格） | 34-53 | ⚠️ 部分真（完播率是常量） |
| 3 | 用户画像 | 55-63 | ❌ 硬编码字符串 |
| 4 | 作品发布日历 | 66-81 | ✅ 真（`GET review-calendar`） |
| 5 | 作品数据表 | 83-107 | ⚠️ 真数据，但「数据拆解」是 notify |
| 6 | 哪些作品值得复验 / 复盘结论 | 109-125 | ⚠️ 复验真；结论不落库 |
| 7 | 记录作品观察 | 127-129 | ❌ **纯占位，无交互** |
| 8 | 下周选题策略和测试计划 | 131-133 | ❌ **纯占位** |
| 9 | 下周排期 | 135-142 | ❌ 按钮全是 notify / 无 handler |
| 10 | 评分怎么算 | 144-151 | ✅ 真（但用旧令牌 `bg-paper`） |

### 1.2 后端真实能力边界

| 端点 | 返回 | 真实性 |
|---|---|---|
| `GET review-accounts` | `{accounts:[{id,platform,handle,followers,created_at,post_count}], observations:[]}` | ✅ 真（`observations` 恒空） |
| `GET review-accounts/:aid/posts` | `[{id,title,plays,likes,saves,comments,fans_delta,dm,published_at,engagement,score,band}]` | ✅ 真。`score` 需 **≥3 条**才有值，否则 `null` |
| `GET review-metrics?days=` | `{totals:{plays,fans,fans_delta,posts,likes,saves,comments,dm,finish_rate,engagement}, posts, trend, audience, completion, previous, weights}` | ⚠️ 混合：totals/trend 真，`completion`/`audience` 假，`previous` 恒 null |
| `GET review-calendar?month=` | `{month, days:{date:[{id,title,plays}]}, counts:{date:n}, total}` | ✅ 真 |
| `GET review-accounts/plans` | `{plans:[], candidates:[]}` | ❌ 硬编码空 |
| `GET benchmark/account-monitors/:mid/report` | `{windows, change_pct, playbook:[{source_work, formula, reusable_angle}]}` | ✅ **真，且是唯一带「打法/结论」语义的接口** |

评分算法（`review.service.ts:8` / `L104`）：min-max 归一 + 权重 `plays .35 / fans .25 / likes .2 / saves .15 / comments .05`，`12 + round(score*85)`。

### 1.3 参考站布局（实测 y 坐标，总高 4524px）

```
review-dashboard (x284 w1577)
├─ [1] 账号复盘           y=173  h=436    我的账号 / 筛选 chip / 插件同步三步引导 / 后台快照下拉
├─ [2] 经营简报           y=740  h=455    eyebrow「近 7 天经营简报」+ h3「播放量上涨 42.3%」
│                                         KPI 4 宫格（可点击切换折线指标）+ ECharts 双系列折线
│                                         + 数据流转漏斗（5 步）
│                                         + details「更多指标与周期口径」
├─ [3] 用户画像           y=1211 h=243    ┐ 2 列栅格
├─ [4] 作品发布日历       y=1211 h=547    ┘ (780.5 × 780.5)
├─ [5] 逐条作品表现       y=1774 h=260    筛选器(类型/搜索/时间范围/排序 8 项) + 作品卡网格
│                                         每卡：封面 + 日期/类型/评分 + 标题 + 5 项指标 + 一句话诊断
│                                         分页 8 条/页
├─ [6] 哪些作品值得复验   y=2050 h=104    封面 + 标题 + 指标对比中位数 + 「为什么值得复验」+ 可复用维度
├─ [7] 复盘结论           y=2170 h=487    「继续做」/「少做」双栏，每条带 数据依据 / 放大动作 / 代表作 chips
│                                         + 记录作品观察表单（证据作品/维度/结论/证据/下一步）
├─ [8] 下周选题策略       y=2673 h=1510   3 个实验块 × 三段式验收
├─ [9] 近期大盘热点与对标 y=4101 h=53     空态
└─ [10] 下周排期          y=4221 h=476    「每次 8 积分」+ AI 生成方案 + 排期日历
```

---

## 2. 本次抄什么

### 2.1 数据流转漏斗（抄，优先级最高）

参考站实测（`aria-label="近期数据流转漏斗"`）：

```
5 步：播放曝光(100%) → 点赞认可(赞播比) → 收藏沉淀(藏播比) → 评论互动(评播比) → 新增粉丝(粉播比)
每步：label + em.rateLabel pct + b 绝对值 + div.cl-review-flow-bar > i[style width]
宽度 = min(100, max(6, sqrt(pct) * 18))%     ← sqrt 压缩，避免后段条全看不见
首节点 is-entry，末节点 is-goal
```

**为什么值得抄**：我们 `metrics.totals` 里 `plays / likes / saves / comments / fans` 全都有，**纯前端 5 行代码就能算**，零后端改动。而且它把「播放高但涨粉差」这种结论直接可视化出来了 —— 比 4 个孤立 KPI 数字有用得多。

**落地位置**：塞进现有「近 N 天经营简报」Panel，KPI 宫格下方、`<details>更多指标</details>` 上方。不改后端。

```ts
// 纯前端派生
const flow = computed(() => {
  const t = metrics.value?.totals;
  if (!t?.plays) return [];
  const rate = (n: number) => (t.plays ? n / t.plays : 0);
  return [
    { key: 'plays',   label: '播放曝光', abs: t.plays,             pct: 1 },
    { key: 'likes',   label: '点赞认可', abs: t.likes   ?? 0,      pct: rate(t.likes ?? 0) },
    { key: 'saves',   label: '收藏沉淀', abs: t.saves   ?? 0,      pct: rate(t.saves ?? 0) },
    { key: 'comments',label: '评论互动', abs: t.comments ?? 0,     pct: rate(t.comments ?? 0) },
    { key: 'fans',    label: '新增粉丝', abs: t.fans_delta ?? 0,   pct: rate(t.fans_delta ?? 0) },
  ].map((s) => ({ ...s, bar: Math.min(100, Math.max(6, Math.sqrt(s.pct) * 180)) }));
});
```

> 注意 `sqrt(pct)*18` 是参考站在「比率已经是百分数」语境下的常数；我们的 `pct` 是 0–1 小数，系数要放大到 `*180` 才等效。落地时按实际视觉微调。

### 2.2 评分推导明细（抄，第二优先）

参考站作品详情里有 `performance-calculation` 拆解块，每个加权分项一行：

```
指标名    数值
周期 N 条 · 中位数 X · 第 Y% 位
实际权重 Z%
```

无评分时文案：`当前作品的可用指标没有达到至少 3 条可比作品的条件。`

**我们已有全部素材**：`review.service.ts` 里的 `score` 算法本来就是 min-max 归一 + 加权，只是把中间量丢了。需要后端 `posts()` 每项多返回一个 `breakdown`：

```ts
breakdown: Array<{
  key: string;          // 'plays'
  label: string;        // '播放量'
  value: number;
  median: number;       // 同期中位数
  percentile: number;   // 0-100
  weight: number;       // 实际权重（缺失指标重算后）
  contributed: number;  // 该分项贡献分
}> | null
```

前端把它渲染成现有「数据拆解」按钮弹出的 Dialog。**这同时修掉了 `publish.vue:96` 那个 notify 占位**。

### 2.3 「继续做 / 少做」结构化结论（抄结构，但要先修落库）

参考站每条结论的字段：

```
article.review-macro-card
├─ div.review-macro-badges   span.review-macro-tag「标签」 + span.review-macro-metric「指标徽标」
├─ h6 标题
├─ p.review-macro-insight   洞察
├─ dl.review-macro-dl       dt/dd：数据依据 / 放大动作
└─ div.review-sample-chips  「代表作：」+ 作品 chip 按钮
空态：「暂无足够多作品聚合系列优势，继续同步作品后会自动提炼。」
      「当前周期暂无显著共性短板。」
```

**我们现在的两个裸 Textarea 是错的**：没有「数据依据」、没有「代表作」、不落库。

**修法**（三步，缺一不可）：

1. **先补落库**：`PUT /workspaces/:id/review-conclusions`，body `{ conclusions: [{id, kind:'keep'|'avoid', title, insight, evidence, action, sample_post_ids:[]}] }`，存 `workspace_settings.review.conclusions` 或独立表。
2. **再改 UI**：每条结论 = 卡片，带 `标签 / 标题 / 洞察 / 数据依据 / 放大动作 / 代表作 chips`。代表作 chip 从 `metrics.posts` 里选，点击跳作品详情。
3. **空态文案照抄**参考站：把「没数据」和「没结论」区分开。

> ⚠️ 第 1 步不做，第 2 步就是给假 UI 加壳。**落库是本项的前置条件。**

---

## 3. 不抄什么（及原因）

| 参考站模块 | 不抄原因 |
|---|---|
| 抖音数据同步三步引导（插件绑定码） | 需要浏览器插件 + 后端绑定链路，我们没有插件产物 |
| 后台快照下拉（可回切历史） | 数据源依赖插件抓包。`creator-snapshots` 端点我们这边也是硬编码 `[]` |
| 用户画像维度切换（年龄/性别/地域/兴趣） | `metrics.audience` 是硬编码字符串，切了也没数据。**先把它从 UI 摘掉或标「暂无」**，别让用户以为能切 |
| 逐条作品表现的作品卡网格（含封面/诊断/看原视频） | 改动量大，且 `diagnosis` 我们没有。可后续迭代，本次保留现有表格 |
| 下周选题策略 · 实验卡片三段式 | `plans()` 返回空。**抄过来就是假 UI** |
| 下周排期 · AI 生成方案 | 同上，无数据源 |
| 近期大盘热点与对标参考 | 依赖素材库联动，本次不做 |
| 「评分怎么算」折叠 | 我们已有，但把权重写进 `<summary>` 是更好的做法（见 2.4） |

### 2.4 顺手做的小修（低成本、高收益）

1. **`bg-paper` → `bg-card`**（`publish.vue:144`）：旧令牌，和周围卡片不一致。
2. **权重写进 `<summary>`**：参考站是 `评分怎么算 播放 35% · 涨粉 25% · 点赞 20% · 收藏 15% · 评论 5%`，不点开就能看到算法。
3. **`topPosts` 阈值与描述不符**（`publish.vue:247`）：`score >= 45` 是绝对分，但 Panel 描述写的是「高于同期中位数」。二选一：改描述，或真按中位数算。
4. **手写胶囊换 `ChipGroup`**（`publish.vue:22-28`）：`ui/ChipGroup.vue` 注释明确说这是为了「避免改一处漏三处」。
5. **补 `eyebrow="STAGE 06 · 复盘"`**：和 `production.vue:3` 统一。

---

## 4. 实施顺序

| # | 改动 | 文件 | 依赖 | 后端 |
|---|---|---|---|---|
| 1 | 补 `eyebrow`、`bg-paper`→`bg-card`、权重进 summary、胶囊换 ChipGroup | `publish.vue` | 无 | 无 |
| 2 | 数据流转漏斗 | `publish.vue`（+ 可选抽 `components/review/DataFlow.vue`） | 1 | **无** |
| 3 | `posts()` 返回 `breakdown` | `review.service.ts` | 无 | 有 |
| 4 | 作品详情 Dialog 显示推导明细 | `publish.vue` + `components/review/ScoreBreakdown.vue` | 3 | — |
| 5 | 结论落库端点 | `review.controller.ts` / `review.service.ts` | 无 | 有 |
| 6 | 结论改结构化卡片 + 空态文案 | `publish.vue` | 5 | — |
| 7 | 用户画像无数据时明确显示「暂无」，移除维度切换假象 | `publish.vue` | 无 | 无 |

**1、2、7 是纯前端，可立刻做**（第 2 项收益最大）。3–6 需要动后端。

---

## 5. 验收标准

1. 经营简报里出现「数据流转」漏斗，5 个节点，条形宽度随比率变化；无播放数据时不渲染。
2. 点「数据拆解」打开 Dialog，显示每项指标的 `数值 / 周期条数 / 中位数 / 百分位 / 实际权重`。
3. 作品数 <3 时，Dialog 显示 `当前作品的可用指标没有达到至少 3 条可比作品的条件。`
4. 「继续做 / 少做」结论保存后刷新仍在。
5. 用户画像在 `audience` 为空时显示明确空态，不再展示 4 个点了没反应的维度按钮。
6. `publish.vue` 内不再有 `notify(...)` 冒充功能的按钮（除确实为占位且有明确文案的）。

---

## 6. 遗留

- `review.service.ts` 的 `completion` 常量与 `audience` 硬编码是**数据可信度问题**，不在本方案范围，但建议单独开一条：要么接真数据，要么从 UI 摘掉。
- 逐条作品卡网格（含封面、诊断、看原视频）是参考站体验最好的一块，建议作为下一轮迭代。
