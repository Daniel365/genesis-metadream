# 系统管理 · 系统配置 + 赛道地图自动采集

> 目标：① 01 赛道地图的数据可以按固定周期自动抓取（默认 30 天，可配）；
> ② 侧栏新增「系统管理 → 系统配置」，把散落在 `.env` 里的服务连接集中管理；
> ③ 工作台配置里的「服务连接」tab 与系统配置共用同一套配置读取逻辑。

---

## 1. 现状与问题

### 1.1 数据抓取：完全手动，且早已过期

实测（本地工作台 `f4a0b13…`）：

```
hot_board  69 条  →  最新 2026-12-13
account     6 条  →  最新 2026-09-15
keyword    19 条  →  全部 2026-09-04（三个月没动）
url         1 条  →  2026-12-12
```

**全库没有任何定时任务**（`grep Cron|@Interval|setInterval|schedule` 零命中）。
唯一的「自动」是 `onModuleInit` 里的启动预热，且默认关闭（`VIDEO_INTEL_AUTO_FETCH` 未设）。
数据只会在用户点「同步 / 加入对标并采集 / 采集最新赛道博主」时进库。

**后果**：01 赛道地图是对 `video_intel` 的实时聚类，没有新数据就不会变；
`as_of` 停在最后一次采集的日期，页面上永远显示「截至 12/16」。

### 1.2 环境变量：分散、只读、不透明

API 读了 37 个环境变量，全部在构造函数里固定：

```ts
// upstream-proxy.service.ts:16-17 —— 构造时读，改 env 必须重启进程
private base = process.env.VIDEO_INTEL_UPSTREAM_URL ?? 'https://ai.shunchi.vip/api/v1';
private token = process.env.VIDEO_INTEL_UPSTREAM_TOKEN ?? '';

// apify-douyin.adapter.ts:22 —— 同上
private token = (process.env.APIFY_API_TOKEN ?? '').trim();

// ai.service.ts:49-55 —— 同上
base: process.env.OPENAI_BASE_URL || '',
key: process.env.OPENAI_API_KEY || '',
```

而「服务连接」tab（`settings.vue:126`）只是**静态展示**：

```vue
<Badge tone="muted">未连接</Badge>   <!-- 采集服务：写死未连接 -->
```

真正的连接状态来自 `video-intel` 的 `channelStatus()`，两处数据源不一致。
用户改了 `.env` 必须重启进程，页面也不告诉改了什么、缺什么。

### 1.3 结论

- 定时采集：需要新增一个**调度器**，在进程内按周期触发采集（参考站 gxai 的「每周一、周四 07:00」也是这个形态）。
- 系统配置：需要一个**运行时配置层**（DB 存 → 服务读），让 env 既能从文件读、也能从页面改。
- 服务连接 tab：改为消费同一份配置 + 同一个状态接口，不再写死。

---

## 2. 设计：运行时配置层

### 2.1 优先级

```
页面设置（DB: system_settings） > 环境变量（process.env） > 代码默认值
```

页面设置的值写进 DB，服务读取时先查 DB，查不到再回落到 env。
这样既保留了 `.env` 作为部署默认值，又让页面能即时覆盖——**不用重启**。

### 2.2 配置表

```sql
CREATE TABLE IF NOT EXISTS system_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL DEFAULT '',
  source     TEXT NOT NULL DEFAULT 'db',   -- db | env | default
  is_secret  INTEGER NOT NULL DEFAULT 0,   -- 1 = 页面显示为 ****，接口不回明文
  updated_at TEXT
);
```

**只存用户在页面改过的项**。没改过的项 `source` 保持 `env` 或 `default`，
由读取逻辑现算，不冗余落库（避免 DB 里存一份和 env 不一致的副本）。

### 2.3 配置读取服务

```
apps/api/src/system/config.service.ts
  get(key)            → 优先级查找
  getEffective()      → 返回全量 { key, value, source, is_secret, default, configured }
  set(key, value)     → 写 DB，source='db'
  reset(key)          → 删 DB 行，回落 env
  getStatus()         → 服务健康状态（给「服务连接」tab 用）
```

### 2.4 服务改造（关键）

现有服务把 env 读进 `private readonly` 字段，必须改成**按需读取**：

| 服务 | 现在 | 改后 |
| --- | --- | --- |
| `UpstreamProxyService` | 构造时读 `token` / `base` | getter 读 `config.get()` |
| `ApifyDouyinAdapter` | 构造时读 `token` / `actorId` | getter 读 `config.get()` |
| `AiService` | 构造时读 `base` / `key` / `model` | getter 读 `config.get()` |

改法是引入 `ConfigService` 注入，把 `private token = env.X` 换成
`private get token() { return this.config.get('APIFY_API_TOKEN'); }`。
`health()` / `configured` 逻辑不变，只是数据来源换成配置层。

### 2.5 配置清单（首版）

| key | 分组 | 说明 | 默认 | 是否敏感 |
| --- | --- | --- | --- | --- |
| `OPENAI_BASE_URL` | 文本模型 | 模型网关地址 | — | 否 |
| `OPENAI_API_KEY` | 文本模型 | 模型密钥 | — | ✅ |
| `OPENAI_MODEL` | 文本模型 | 默认模型 | `doubao-seed-2-1-pro-260915` | 否 |
| `AI_LOCAL_AGENT` | 文本模型 | 本机 Agent（`none` 关闭） | — | 否 |
| `VIDEO_INTEL_UPSTREAM_URL` | 采集服务 | 上游地址 | `https://ai.shunchi.vip/api/v1` | 否 |
| `VIDEO_INTEL_UPSTREAM_TOKEN` | 采集服务 | 上游 token | — | ✅ |
| `APIFY_API_TOKEN` | 采集服务 | Apify 令牌 | — | ✅ |
| `APIFY_ACTOR_ID` | 采集服务 | 抖音采集 Actor | `selleraim.com~douyin-pro-scraper` | 否 |
| `SCHEDULE_ENABLED` | 自动采集 | 定时任务开关 | `on` | 否 |
| `SCHEDULE_INTERVAL_DAYS` | 自动采集 | 抓取周期（天） | `30` | 否 |
| `SCHEDULE_MAX_ITEMS` | 自动采集 | 单次抓取条数上限 | `20` | 否 |
| `SCHEDULE_KEYWORDS` | 自动采集 | 赛道关键词，逗号分隔 | 5 个 AI 词 | 否 |
| `SCHEDULE_WORKSPACES` | 自动采集 | 参与采集的工作台 ID；**留空 = 只跑主台** | `''` | 否 |
| `DATABASE_PATH` | 系统 | 数据库路径 | — | 否 |
| `PLUGINS_DIR` | 系统 | 插件目录 | — | 否 |

敏感项（`is_secret=1`）：页面只显示「已配置 / 未配置」+ 掩码 `sk-****abc`，
接口永不返回明文；保存时允许传空值表示「保持不变」。

---

## 3. 定时采集设计

### 3.1 调度方式

进程内 `setInterval`（每小时 tick 一次）+ **DB 持久化计时**，不用外部 cron：

- 30 天这个周期，服务重启后不应该重新计时（否则频繁重启就永远不触发）。
  启动时先算是否到点，满足就立刻补跑一次。
- 加**互斥锁**：`system_settings` 里写 `schedule_running_since`，
  超过 1 小时视为僵死可重入，避免上一个任务没跑完又起一个。

**两个计时基准必须分开**（这是实测踩出来的）：

| 字段 | 含义 | 谁写 |
| --- | --- | --- |
| `schedule_last_ok_at` | 最近一次**成功** | 周期计时以它为基准 |
| `schedule_last_run_at` | 最近一次**执行**（失败也写） | 只用于页面展示 |
| `schedule_retry_at` | 全失败后的重试闸门 | 失败时写 `now + 6h` |

最初的实现只有一个 `last_run_at`，失败也推进 30 天 —— 一次 Apify 额度用尽就要等
一整个月才重试。修法是把计时基准换成 `last_ok_at`，失败只设 6 小时闸门，
避免每小时都去撞额度上限。

### 3.2 只跑主工作台（关键设计修正）

**上游数据源是全局的**，同一个赛道词在任何工作台抓回来都是同一批作品。
按工作台逐个抓取纯属重复烧额度 —— 实测 19 个工作台（其中 17 个是 e2e/qa/调试台）
× 3 步 = 57 个采集任务，既慢又贵（≈ $5.7/次）。

因此 `targetWorkspaces()` 的规则是：

- 默认只取**作品数最多的那一个工作台**（代表真实使用的主台，测试台数据少会被自然淘汰）
- 排除 `demo%` 前缀
- 需要多台时显式配 `SCHEDULE_WORKSPACES`（工作台 ID 逗号分隔，支持前缀匹配）

实测结果：19 个台 → 1 个「AI自媒体工作台」，3 步 3 秒跑完。

### 3.3 抓什么

自动采集 = 三路串行（避免同时打 Apify 触发限流）：

1. **今日热榜** `fetchHotBoard(max_items)` —— 覆盖大盘趋势样本
2. **已监控账号** `fetchAccounts(全部账号, max_items)` —— 覆盖 02 的数据
3. **赛道关键词** `fetchKeywords(SCHEDULE_KEYWORDS, max_items)` —— 覆盖 01 细分赛道

后两项都复用现有 `VideoIntelService` 的方法，落库逻辑不变。
跑完后 01/02 的接口缓存自动失效（`invalidate(ws)`）。

**降级要当真失败处理**：采集层遇到「Apify 额度耗尽 / 上游 401」时是降级返回
`{ added: 0, degraded: true, reason }` 而不是抛错（避免任务炸掉）。
调度层必须认这个标记，否则会把全失败当成功。单步轮询上限 40 次 × 1.5s = 60s。

### 3.4 调度状态可见

`GET /system/schedule` 返回
`{ enabled, interval_days, max_items, keywords, last_run_at, last_ok_at, next_run_at, retry_at, last_result, running, due, workspaces }`

- 系统配置页「自动采集」tab 显示：开关、周期、条数、上次成功、下次执行（失败时变「失败重试」）、
  状态、关键词、**参与采集的工作台清单**、预计消耗、上次执行结果逐步骤
- 有「立即执行一次」按钮

### 3.5 成本保护

Apify 按条计费（约 $0.005/条）。默认 `max_items=20`，三路 × 1 个工作台 = 60 条 ≈ $0.30/次，
30 天一次 ≈ $3.6/年。页面按 `max_items × 3 × 工作台数` 实时算预计消耗，
并要求二次确认才允许把周期改到 < 7 天。

---

## 4. 前端

### 4.1 侧栏

```
工作室
  ├ 任务与成果
  ├ 会员与积分
  ├ 邀请奖励
  ├ 工作台设置
  └ 系统管理          ← 新增，可折叠子菜单
       ├ 系统配置     /system/settings
       └ (后续扩展位)
```

侧栏数据当前是硬编码数组（`AppSidebar.vue:238`），新增一组 `system`：

```ts
const system = [
  { label: '系统配置', path: '/system/settings', icon: Settings },
];
```

渲染时判断是否展开子菜单；首版只有一个子项，直接用分组标题 + 单项。

### 4.2 系统配置页 `/system/settings`

用 `Tabs` 组件（已有），与工作台设置同构：

```
[环境变量] [自动采集] [服务状态]
```

**环境变量 tab**：按 `group` 分区（文本模型 / 采集服务 / 系统），每行：
- key（mono 字体）+ 说明
- 值输入框（敏感项显示掩码，点「显示」才回明文）
- 来源徽标：`页面设置` / `环境变量` / `默认值`
- 单行「重置」回落到 env

**自动采集 tab**：
- 开关、周期（天，数字输入，<7 天需二次确认）
- 下次执行时间、上次执行结果
- 「立即执行一次」按钮

**服务状态 tab**：实时探测三路通道
- 文本模型：`AiService.health()`（新增，返回 configured / model）
- 采集通道：`channelStatus()`（已有）
- 数据库 / 插件目录：路径 + 可写性

### 4.3 工作台配置的「服务连接」改造

现在 `settings.vue:126-147` 是静态写死。改为：

1. 复用 `useSystemConfig()` composable 拉 `/system/config/effective`
2. 「文本模型」「采集服务」两行的徽标改为读真实状态（来自 `/system/status`）
3. 在每行末尾加「去系统配置修改 ↗」链接，跳到 `/system/settings?tab=env`
4. 保留 `ModelHubPanel`（模型中心是工作台级，不归系统配置）

这样两处消费同一份数据，不再出现「页面说未连接、实际通道正常」的矛盾。

---

## 5. 实现清单

### 5.1 后端

```
apps/api/src/system/
  system.module.ts
  system.controller.ts        // /system/config, /system/status, /system/schedule
  config.service.ts           // 优先级读取 + DB 持久化 + 掩码
  schedule.service.ts         // 定时采集：interval / 互斥 / 补跑
  config.registry.ts          // 配置项元数据（分组/说明/默认值/是否敏感）
```

改造：

- `apps/api/src/storage/storage.service.ts` 加 `system_settings` 表 + 迁移
- `apps/api/src/video-intel/upstream-proxy.service.ts` 改为按需读配置
- `apps/api/src/video-intel/apify-douyin.adapter.ts` 同上
- `apps/api/src/common/ai.service.ts` 同上
- `apps/api/src/app.module.ts` 注册 `SystemModule`

### 5.2 前端

```
apps/web/app/pages/system/settings.vue   // 系统配置页（三个 tab 内联，暂不拆子组件）
apps/web/app/composables/useSystemConfig.ts
```

三个 tab 的内容目前直接写在 `settings.vue` 里。tab 用 `?tab=env|schedule|status` 落 URL，
后续加功能（如日志、备份）时再按需拆成 `components/system/*.vue`——过早拆会让首版
多出三份只有十几行的 props 转发。

改造：

- `apps/web/app/components/AppSidebar.vue` 加「系统管理 → 系统配置」
- `apps/web/app/pages/settings.vue` 服务连接 tab 改为消费真实状态
  （`/workspaces/:id/video-intel/feed` 的 `channel` 对象，显示「通道名 · 已降级」+ 降级原因），
  并加「去系统配置 ↗」链接

### 5.3 验证

自动化：`ego-browser nodejs < e2e/system-settings-spec.mjs`（12 项，全过）

- `api-1` config 按组返回配置项
- `api-2` 密钥掩码、非密钥明文
- `api-3` 周期 30 天
- `api-4` 只跑 1 个主工作台
- `ui-1` 侧栏有「系统管理 → 系统配置」
- `ui-2` 点击侧栏进入系统配置页
- `ui-3` 环境变量按组渲染
- `ui-4` 密钥以 password 框渲染、无明文泄漏
- `ui-5` 自动采集显示周期与工作台
- `ui-6` 服务状态显示模型与采集通道
- `api-5` 改配置 → 读回 → 还原（`source` 变 `db`，reset 后回落 env）
- `api-6` 全失败不推进周期，只设 6 小时重试闸门

构建：`npm run build`（api + web）均通过。

已知限制：`DATABASE_PATH` / `PLUGINS_DIR` 改动后需重启，页面只标「需重启」不拦截。

---

## 6. 非目标

- 不做多用户/多租户的系统配置隔离（系统配置是全局的，工作台设置才是每台的）
- 不接外部调度（crontab / 云函数）；进程内调度 + DB 持久化足够
- 不改 `video_intel` 表结构
- 不在页面编辑 `DATABASE_PATH` 这类启动期变量（改了要重启，容易把自己锁死），
  只展示状态 + 提示「改此项需重启」
