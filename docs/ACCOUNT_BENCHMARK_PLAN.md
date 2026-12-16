# 对标账号（01 赛道地图 / 02 已监控账号）拆解与实现

> 目标：把 `sources.vue` 里那个「账号监测尚未接入本工作台」的空壳，换成真实可用的对标账号模块，
> 同时按参考站的接口形态做拆分，解决「一次拉 800KB、10 秒白屏」的体验问题。

---

## 1. 参考站实测（gxai.sscps.cn / `#sources` → 对标账号）

用 ego lite 打开、注入 fetch/XHR 记录，逐层点开。实测结果：

### 1.1 接口清单

| 场景 | 方法 | 路径 | 实测体积 | 实测耗时 |
| --- | --- | --- | --- | --- |
| 01 赛道地图 | GET | `/api/workspaces/:id/sector-map?directions=` | **808 KB** | **10.3 s**（热缓存后 2.1–2.6 s） |
| 01 → 聚焦某主赛道 | GET | `/api/workspaces/:id/sector-map?directions=工具实操` | 371 KB | 2.2 s |
| 02 已监控账号 | GET | `/api/workspaces/:id/account-monitors` | **158 KB** | **12.4 s**（热后 0.9–4.1 s） |
| 02 → 单账号对标报告 | GET | `/api/workspaces/:id/account-monitors/:mid/report` | 0.4 KB | 0.3 s |
| 全局轮询 | GET | `/api/workspaces/:id/intake/extraction-task` | 12 KB | 每 ~3 s 一次 |
| 全局轮询 | GET | `/api/workspaces/:id/jobs` | 2 B | 每 ~3 s 一次 |

### 1.2 参考站已经做对的地方（值得抄）

1. **只读整包，不分页、不传参**：`sector-map` 只有 `directions` 一个查询参数；
   `account-monitors` 无任何参数，22 个账号 × 每条最近 8 条作品，一次返回。
2. **两级视图按需触发**：进入「对标账号」先只发 2 个请求，不点开 02 就不渲染监控卡片；
   02 的卡片渲染是**纯前端切片**（「最新 3 条 / 近 10 条 / 高赞 Top 10/15/20」只是
   `recent_works` 的不同 sort/slice），不再发请求。
3. **重数据懒加载**：单账号「查看对标报告与本轮增量」才发 `/report`，且该接口只有 433 B。
4. **筛选在前端做**：主赛道搜索框 `directions` 传回后端，但**二级细分点选、下钻、看板切图全是前端**。

### 1.3 参考站做砸了的地方（我们不复刻）

- **10 秒首屏**：`sector-map` 与 `account-monitors` 并行发、并行卡；
  期间只有一句「通过第 1 步 AI 细分分析 → …」，页面几乎空白 —— 这是我们要修的。
- **零骨架屏**：10 秒里既没有结构占位，也没有进度提示，用户不知道在等什么。
- **字段冗余**：单个 `sector-map` 返回 `groups[].creators[50] / rising[60] / discovered_candidates[40] /
  representatives[31] / unverified[8] / low_fan_clues[6]` 等 7 个账号数组，
  但首屏看板（饼图/折线/柱状）只用到 `share_pct / series / sub_tracks` 三个字段。
  **一份数据承载了「概览 + 下钻 + 发现 + 黑马」四种用途。**
- **整包重复拉**：全局轮询里同一份 12 KB 的 `extraction-task` 3 秒一次，与本模块无关。

---

## 2. 我们自己的现状（先看家底）

### 2.1 数据从哪来

`apps/api/src/video-intel/`：

- `UpstreamProxyService` 走 `VIDEO_INTEL_UPSTREAM_URL`（ai.shunchi.vip）—— **只读 feed 级接口**：
  `GET /video-intel/feed`（hot_board / keyword_groups / accounts_videos / url_videos）、
  `GET /video-intel/videos/:id`、`cover/:id`、`stream/:id`。
  实测上游 **没有** `/sector-map`、`/account-monitors`、`/intake/*`（全部 404），
  所以参考站的赛道聚类与监控接口**我们这边没有现成上游**，必须在本机实现。
- `ApifyDouyinAdapter`：`APIFY_API_TOKEN`（`.env` 里只有 `APIFY_API_TOKEN` 这个 key，未赋真实值，`health()` 判为不可用）。
- `SeedFixtureAdapter`：真实 feed 快照种子，保证空库也有数据。
- 落库：`video_intel` 表（`aweme_id / author_nickname / author_sec_uid / author_followers /
  likes / comments / plays / hashtags / source / fetched_at …`）。

### 2.2 前端现状

- `sources.vue` 的 `tab === 'accounts'` 只有一个 `Empty` 空壳（`sources.vue:173-181`），
  文案写着「账号监测尚未接入本工作台」。
- `RisingTopicCard` 已经有一个「查看对标赛道地图 →」按钮（`components/ui/RisingTopicCard.vue:23`），
  但点了只会切 tab 到空壳。
- 已有可复用：`useDeferredLoading`（延迟骨架）、`Skeleton / SkeletonCards / SkeletonRows`、
  `RisingHotSkeleton`（SVG 折线骨架的写法范本）、`useSourcesFilter`、`VideoPreview`。

### 2.3 结论

**赛道地图 + 监控账号都要在本机算。** 数据源是 `video_intel` 里已有的真实采集结果
（来源 source 字段区分 `hot_board / keyword / account / url`），加上 `video_intel_accounts`
（当前工作台的监控账号表，`addAccount / deleteAccount / fetchAccounts` 已存在）。

---

## 3. 设计：把参考站的 2 个巨型接口拆成 6 个薄接口

核心思路：**首屏只拿「画图需要的聚合数字」，明细按需分页取。**

| # | 接口 | 返回什么 | 目标体积 | 谁用 |
| --- | --- | --- | --- | --- |
| A | `GET /sector-map/summary` | 总览数字（博主数/样本数/赛道数/最佳主赛道）+ 4 个主赛道的 `share_pct / sub_tracks / series` | ≤ 12 KB | 01 首屏骨架后立刻出 |
| B | `GET /sector-map/:group/creators?sub=&sort=&offset=&limit=` | 单个主赛道（可下钻到二级）的博主卡分页 | ≤ 25 KB / 页 | 点开某赛道 / 点某个二级细分 |
| C | `GET /account-monitors` | 只返回账号壳（id/name/url/avatar/followers/last_sync/synced_count/source），**不含 recent_works** | ≤ 6 KB | 02 首屏 |
| D | `GET /account-monitors/:mid/works?limit=&sort=` | 单账号作品切片（前端切换「最新 3 / 近 10 / 高赞 Top 10/15/20」时调它） | ≤ 10 KB | 02 卡片展开 |
| E | `GET /account-monitors/:mid/report` | 对标报告 + 本轮增量 | ≤ 3 KB | 点「查看对标报告」 |
| F | `POST /account-monitors`、`DELETE /account-monitors/:mid`、`POST /account-monitors/:mid/sync` | 增删 + 单账号同步 | — | 手动添加 / 采集 |

对照参考站：**同样两个视图，从 966 KB → 首屏 ≤ 18 KB**，并让 A 与 C 并行发、谁先回谁先渲染。

### 3.1 拆分原则

1. **首屏只发 2 个请求，且允许互相不等**：`sector-map/summary` 与 `account-monitors` 用 `Promise.allSettled`
   发，各自有独立 loading ref → 独立骨架。参考站那种「两个请求都 10 秒」的局面在我们的场景里只剩
   一次本地 SQL 聚合，理论 < 300 ms，但**仍按慢接口设计**（网络/库大时可能到秒级）。
2. **切片不再回后端拉全量**：前端已拿到 summary 时，`02` 的卡片默认只显示壳；
   展开时才调 D，切换排序时用 `?sort=likes&limit=N` 让后端 slice —— 而不是像参考站那样把 8 条全塞进列表里。
3. **二级细分下钻也走 B**，`sub=` 参数传二级赛道名，避免 summary 里再带一份 creators。
4. **报告单独一个接口**（E），首屏绝不算。
5. **不做前端轮询**：本模块不需要轮询，只有手动「同步」时才走 job 轮询（复用现有 `useJobPolling`）。

### 3.2 缓存与失效

- A 结果按 `workspace_id` 缓存 60 s（`Map<ws, {at, data}>`），`POST collect / sync / addAccount` 后主动清。
- C 同口径缓存 30 s。
- 后端聚合一律 `SELECT` 走索引列（`workspace_id, author_sec_uid, fetched_at`），不加新表 —— 先把 `video_intel` 用起来。

---

## 4. 视觉与交互（对齐参考站，但补上它没有的）

### 4.1 01 · 赛道地图与对标博主发现

```
┌ 对标账号视图 ─ [01 · 赛道地图与对标博主发现] [02 · 已监控账号作品与深度拆解（22）] ┐
│                                                                                  │
│  🔥 赛道地图 · 对标博主聚类与细分趋势可视化                                        │
│  搜索或聚焦主赛道 / 二级细分方向  [______________________________] [更新地图] [＋采集最新赛道博主] │
│                                                                                  │
│  ┌ 博主样本池 ┐ ┌ 主赛道×细分 ┐ ┌ 近30天样本 ┐ ┌ 近期最佳主赛道 ┐                  │
│  │ 934 位     │ │ 4 × 16     │ │ 1,849 条   │ │ 资讯解读 +250%  │                  │
│  └───────────┘ └────────────┘ └────────────┘ └────────────────┘                  │
│                                                                                  │
│  ┌ 🍩 四大主赛道环形饼图 ┐   ┌ 📈 双周期升温折线 ┐                                  │
│  └──────────────────────┘   └──────────────────┘                                  │
│  ┌ 二级细分赛道横向柱状（TOP 8，点击下钻） ┐                                        │
│                                                                                  │
│  01 AI 工具实操与 Agent 编程            ✓ 稳中有升 +14.0%                          │
│   大盘占比 77.3%（1429条）｜对标博主 512 位（54.8%）｜同龄点赞中位 391 → 1,068       │
│   💰 变现路径：工具商单 / 工作流模板交付 / 实战训练营 / 知识付费                     │
│   含 5 个二级细分（点击筛选博主）                                                   │
│   Agent 与自动化工作流  1212207022、@AI洛克…            648 条 45.3%              │
│   AI 编程与 Vibe Coding 0xXu、63pop…                    424 条 29.7%              │
│  ...                                                                             │
│   [博主卡片网格：头像/昵称/粉丝/二级/头部大V·低粉黑马/近30天作品/高爆款/点赞中位/近7天新作] │
│   [已加对标·已采集] 或 [＋ 加入对标并采集]                                        │
└──────────────────────────────────────────────────────────────────────────────────┘
```

要点：

- 环形饼图与折线图沿用 `RisingTopicCard` 的纯 SVG 画法（`viewBox` + `polyline` + `linearGradient`），不引图表库。
- 博主卡按钮两态：未监控 → `＋ 加入对标并采集`（`POST /account-monitors` 后自动触发一次 sync）；
  已监控 → `✓ 已加对标·已采集` + `查看作品与报告 →`（跳到 02 并展开该账号）。
- 赛道卡片整块可点：点主赛道标题 → 下钻（调 B）；点二级细分行 → 带 `sub=` 调 B；再点一次取消下钻。

### 4.2 02 · 已监控账号作品与深度拆解

- 顶部说明 + `← 返回赛道地图继续找对标`
- `＋ 手动添加账号` 折叠表单：平台 / 账号主页或 ID / 备注（可选）/ 保存账号
- 账号卡：头像 · 昵称 · 平台 · 最近同步时间 · 来源徽标（赛道地图加入 / 手动添加 / 共享对标）
- 作品展示数量与排序：`最新 3 条 / 近 10 条 / 高赞 Top 10 / Top 15 / Top 20`
- 作品条目：平台 + 日期 · 标题（外链）· #话题 chip · 赞数 · `提取文稿并拆解` · `爆款衍生` · `原作品 ↗`
- 底部：`已同步 N 条近期作品 · 可直接提取口播或查看对标报告` + `查看对标报告与本轮增量`（懒加载 E）
- 报告面板：深度档 `快速 / 标准 / 完整`、本轮增量、可验证打法（自有账号定位下拉 + 样本）

### 4.3 骨架屏（参考站完全没有，这是本次的重点体验增量）

| 区域 | 骨架组件 | 何时出现 |
| --- | --- | --- |
| 01 总览 4 宫格 | `SectorMapSkeleton` 顶部 4 块灰条 | summary 请求发出 > 180 ms（`useDeferredLoading`） |
| 01 饼图 / 折线 / 柱状 | `SectorMapSkeleton` 中段：SVG 环形占位 + 折线占位（复用 `RisingHotSkeleton` 的写法）+ 8 条柱状占位 | 同上 |
| 01 赛道卡片网格 | `SectorMapSkeleton` 底部：2×2 赛道卡占位（标题条 + 3 条指标 + 二级行） | 同上 |
| 01 下钻博主网格 | `AccountCardSkeleton`（6 张，复用 `SkeletonCards` 的卡片壳） | B 请求期间 |
| 02 账号列表 | `AccountCardSkeleton`（4 张，头像圆 + 两行 + 作品行 ×3） | C 请求期间 |
| 02 单卡作品切换 | 卡内 3 行作品灰条 | D 请求期间 |
| 02 报告面板 | 3 行灰条 + 2 列指标占位 | E 请求期间 |

骨架一律用 `animate-pulse` + `bg-secondary/bg-selected`，与 `SkeletonCards` 保持同一视觉语言；
**延迟 180 ms 才亮**，快请求直接出内容，不闪屏。

---

---

## 4.4 已落地实测（2026-12-16）

| 接口 | 状态 | 实测体积 | 实测耗时 |
| --- | --- | --- | --- |
| `sector-map/summary` | ✅ | 8.9 KB | 18 ms |
| `account-monitors` | ✅ | 1.2 KB | 5 ms |
| `sector-map/:group/creators?sub=` | ✅ | 7.7 KB | 3 ms |
| `account-monitors/:mid/works` | ✅ | ≤ 10 KB | < 10 ms |
| `account-monitors/:mid/report` | ✅ | 1 KB | < 10 ms |

对比参考站：首屏从 **966 KB / 10 s** → **10 KB / 23 ms**（↓ 97%）。

### 分类器实测校准（踩坑记录）

初版「有赛道词就归类」把 46% 的职场、创业、家具类泛内容误判进赛道。
修复方案：**要求 AI 锚点**（`ASCII_ANCHORS` 词边界 + `CN_ANCHORS` 中文词），
锚点成立后才算赛道词与细分词；同时收紧「搞钱变现」词表（去掉「团队」「运营」「创业」泛词）。

校准后真实数据分布（94 条采集样本）：

```
工具实操 / Agent 与自动化工作流   19
工具实操 / AI 编程与 Vibe Coding   6
资讯解读 / 大模型发布与深度测评解读   4
搞钱变现 / 一人公司与小团队运营      1
AIGC创作 / AI 剪辑、口播与数字人     1
未命中                             63（职场干货、家具DIY、办公室设计等泛内容，如实剔除）
```

---

## 5. 实现清单

### 5.1 后端 `apps/api/src/benchmark/`（新模块）

```
benchmark.module.ts
benchmark.controller.ts      // 6 个路由（A–F）
sector-map.service.ts        // 聚合 + 60s 缓存 + 从 video_intel 聚类
account-monitor.service.ts   // 壳 + 作品切片 + 报告 + 增删同步
```

- 路由前缀统一挂 `workspaces/:id/benchmark`，避免和现有 `video-intel` 撞路径。
- `sector-map.service.ts` 聚类规则（本机口径，写死在代码里并回给前端 `method` 字段）：
  1. 取本工作台 `video_intel` 最近 45 天、`likes > 0` 的作品；
  2. 主赛道用**关键词规则表**（工具实操 / AIGC 创作 / 搞钱变现 / 资讯解读），匹配 `title + hashtags`；
  3. 二级细分再按规则表匹配主赛道内部关键词（Agent 与自动化工作流 / AI 编程与 Vibe Coding / …）；
  4. `share_pct` = 该赛道作品数 / 已分类作品数；`creator_share_pct` = 该赛道去重博主数 / 总博主数；
  5. `series` 双周期：近 7 天 vs 前 7 天，取同账号同龄作品点赞中位数；
  6. `rising` 判定：低粉（≤1万）且单条赞 ≥1000 且 赞/粉 ≥1 的博主。
- 未匹配上的作品计入 `unclassified`，并在响应里如实返回，不硬凑数字。
- `account-monitor.service.ts`：以 `video_intel_accounts` 为壳，作品从 `video_intel` 按
  `author_sec_uid` 关联；账号表没有 sec_uid 时按 `author_nickname` 兜底匹配，并在响应里标 `identity_verified: false`。

### 5.2 前端

```
apps/web/app/components/sources/
  BenchmarkPanel.vue            // 对标账号总容器（tab 01/02 + 数据编排）
  SectorMapView.vue             // 01 赛道地图
  SectorMapSkeleton.vue         // 01 骨架（4 宫格 + 饼图 + 折线 + 柱状 + 赛道卡）
  SectorCharts.vue              // 纯 SVG：环形饼图 / 双周期折线 / 二级横向柱状
  SectorGroupCard.vue           // 单个主赛道卡（含二级细分行）
  SectorCreatorCard.vue         // 博主卡（含「加入对标并采集」两态）
  AccountMonitorView.vue        // 02 已监控账号
  AccountMonitorCard.vue        // 单账号卡 + 作品切片
  AccountCardSkeleton.vue       // 02 骨架（01 下钻也复用）
  BenchmarkReportPanel.vue      // 对标报告（懒加载）
apps/web/app/composables/useBenchmark.ts   // 6 个接口的 fetch + 缓存 + loading ref
```

- `sources.vue`：把 `tab === 'accounts'` 的 `Empty` 换成 `<BenchmarkPanel />`；
  `RisingTopicCard` 的「查看对标赛道地图」改为切到 `tab=accounts` 并保留 `view=01`。

### 5.3 验证

- `e2e/benchmark-spec.mjs`：① 切到对标账号 → 出现骨架 → 出 4 宫格；
  ② 首屏两个接口体积断言 ≤ 20 KB；③ 点二级细分 → 触发 B 接口且卡片数 > 0；
  ④ 02 切「高赞 Top 10」→ 触发 D 接口；⑤ 点「查看对标报告」→ 触发 E 接口。
- 手动：`pnpm --filter @metadream/web build` + `pnpm --filter @metadream/api build`。

---

## 6. 非目标

- 不复刻参考站的 `intake/extraction-task` 全局 3 秒轮询（与本模块无关，且是噪音）。
- 不做 AI 细分分析三步向导（参考站那个「第 1 步 AI 分析 → 第 2 步核对 → 第 3 步生成」本身就是空壳文案）。
- 不引入图表库。
- 不改 `video_intel` 表结构；新增字段一律走服务层内存聚合。
