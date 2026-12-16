# 采集服务立项文档

> 把 `apps/api/src/collect/` 这套统一采集层拆成独立项目。
> 状态：**待决策**。本文档给出边界、契约、路线和风险，不做倾向性推销。

---

## 0. 先看结论

**四种形态不是四选一，是一个洋葱：内核只有一个，外面套几层壳。**

```
        ┌─────────────────────────────────────┐
  CLI   │  collect hot --max 50               │  ← 运维 / 脚本 / 手动补数据
        ├─────────────────────────────────────┤
  MCP   │  collect_hot / collect_search …     │  ← AI Agent（已有一套 MCP 基建）
        ├─────────────────────────────────────┤
  HTTP  │  POST /v1/collect/hot               │  ← 跨语言 / 跨进程 / 对外服务
        ├─────────────────────────────────────┤
  npm   │  import { CollectHub }              │  ← 内核，其他三个都是它的壳
        └─────────────────────────────────────┘
```

**内核只写一次，壳按需长。** 不要为「做 API」重写一套，也不要为「做 CLI」复制一遍逻辑。

### 关键发现：MCP 基建已经有了

metadream 里**已经跑着一套 MCP 服务**：

- `apps/api/src/mcp/` —— JSON-RPC 端点，已实现 `tools/list` / `tools/call`
- `apps/api/src/agentic/tools.registry.ts` —— 23 个工具，其中 `collect`、`searchTopics` 就是采集相关

这意味着 **MCP 不是新工作，是把采集层接进已有的工具表**。成本比另起炉灶低一个数量级。

### 那还要不要拆 npm 包

**要，但理由变了。**

不是「为了给别人用」，而是**为了让 CLI / MCP / HTTP 三个壳共用一份内核**。如果不抽包，这三个壳要么各自复制逻辑，要么继续依赖整个 Nest 应用启动——后者意味着 `collect hot` 一条命令要起一个完整后端。

---

## 0.1 四种形态对比

| | npm 包 | HTTP API | MCP | CLI |
|---|---|---|---|---|
| **谁用** | 代码（同语言） | 任何语言 / 外部系统 | AI Agent | 人 / 脚本 / cron |
| **启动成本** | 无 | 1 个服务 | 跟着 MCP 端点走 | 进程启动 |
| **网络开销** | 0 | 1 次往返/调用 | 同 HTTP | 无 |
| **鉴权** | 调用方负责 | 必须做 | MCP 端点已有 | 本地权限 |
| **适合** | metadream 自己 | 对外服务 / 跨语言 | AI 编排 | 运维 / 调试 / 补数据 |
| **现在要不要** | **要** | 暂不要 | **要（已有基建）** | **要（很便宜）** |

### 具体建议

**1. npm 包 —— 现在做**

939 行的内核，抽出来做其他三个壳的基础。不抽的话，CLI 和 MCP 都得依赖整个 Nest 应用。

**2. CLI —— 现在做，很便宜**

```bash
collect hot --platform douyin --max 50
collect search --platform douyin --kw "AI工具" --json
collect url https://v.douyin.com/xxx/
collect channels            # 通道健康 + 能力面
collect spend               # 今日花费
```

为什么现在做：**这是唯一一个能脱离业务系统独立验证采集层的东西。** 抖音改版时，先跑 `collect hot` 看还通不通，不用起整个后端、不用点 UI。调试价值远大于「有个命令行」。

**3. MCP —— 接进已有工具表**

不用新建，在 `tools.registry.ts` 加几个工具，指向 `CollectHub`：

```
collect_hot      热榜
collect_search   关键词搜索
collect_url      单条解析
collect_profile  主页资料
collect_channels 通道状态
```

`collect` 这个工具名已经被 `sources.collect` 占了（那是业务层「按规则采集」，走的是积分），新的采集工具要用 `collect_*` 前缀避免冲突。

**4. HTTP API —— 暂时不做**

理由：现在调用方只有 metadream 自己，进程内调用零延迟。包一层 HTTP 只是多一次序列化和往返，收益为零。

**什么时候该做 HTTP：**
- 别的项目要调（跨语言 / 跨仓库）
- 采集要独立扩缩容（比如 24h 不间断爬）
- 要对外卖数据服务

这三个条件一个都没到。

---

## 1. 为什么要拆

### 现状的摩擦点

| 摩擦 | 具体表现 |
|---|---|
| **业务代码污染采集逻辑** | `video-intel.service.ts` 815 行里，一半是采集调度，一半是情报入库、AI 摘要、雷达转选题 |
| **改一处要动三处** | 换采集通道要改 `video-intel.service` + `resources.service` + `system.controller` |
| **无法独立测试** | 采集逻辑和 SQLite、Nest 注入、工作台隔离缠在一起，单测要起整个 app |
| **配置和业务混住** | `config.registry.ts` 里采集配置和模型配置并列，改采集要读业务配置代码 |

### 拆开后得到什么

- 采集层可以独立跑测试，不用起数据库
- 采集可以独立部署、独立扩容
- 未来别的项目（不只 metadream）能直接复用

---

## 2. 拆什么、不拆什么

### 搬走（939 行）

```
apps/api/src/collect/
├── channel.contract.ts        83 行   契约：Platform / Scene / CollectChannel / canRun
├── collect-hub.service.ts    171 行   排序 / 降级 / 预算 / 矩阵
├── collect-ledger.service.ts 104 行   记账 + 日预算
├── direct-douyin.adapter.ts  199 行   免费直连（热榜 / 解析 / 主页 / 下载）
├── redfox.adapter.ts         321 行   供应商通道（前缀查表）
├── bridge.ts                  44 行   旧通道 → 新契约
└── collect.module.ts          17 行   Nest 模块声明
```

### 必须一起搬（否则新项目跑不起来）

```
apps/api/src/common/net.ts              112 行   HTTP 封装（超时 / 重试 / 头）
apps/api/src/resources/resolvers.ts     483 行   抖音分享页解析、yt-dlp、短链展开
```

`resolvers.ts` 是直连能力的核心，它现在放在 `resources` 模块里是历史包袱。搬到新项目后它应该叫 `adapters/douyin/share-page.ts` 之类。

### 不搬（留在业务侧）

| 留在 metadream | 理由 |
|---|---|
| `video-intel.service.ts` 的入库 / 去重 / AI 摘要 | 业务逻辑，不属于采集 |
| `storage.service.ts` 的 `video_intel` 表 | 采集层不碰 DB，入库交给调用方 |
| 工作台隔离 | 采集是全局数据源，隔离在业务层做 |
| 前端所有组件 | — |

**这条边界很重要：采集层不碰数据库。** 现在的 `CollectHub` 已经是无状态的（`setLedger` 让调用方注入记账能力），保持这个性质，拆出去才有意义。

---

## 3. 目标架构

```
┌──────────────────────────────────────────────────┐
│  metadream（业务侧）                              │
│  video-intel / resources / benchmark / schedule   │
└───────────────────┬──────────────────────────────┘
                    │  ① 库调用（第1步）  ② HTTP（第2步）
┌───────────────────▼──────────────────────────────┐
│  @collect/core（新项目）                          │
│                                                   │
│  ┌─────────────────────────────────────────────┐ │
│  │ CollectHub                                  │ │
│  │  exec(platform, scene) → 选通道 → 执行 → 归一 │ │
│  │  降级 / 预算 / 能力面过滤                     │ │
│  └──────────────┬──────────────────────────────┘ │
│                 │                                 │
│   ┌─────────┬───┴────┬──────────┬──────────┐     │
│  Direct  RedFox  TikHub    Apify    (未来)  │     │
└──────────────────────────────────────────────────┘
```

### 核心契约（保持不变）

```ts
export interface CollectChannel {
  name: string;
  supports: Array<{ platform: Platform; scenes: Scene[] }>;
  costPerCall?: number;
  health(): ChannelHealth;
  run: Partial<{
    hot:      (p: Platform, max: number) => Promise<Item[]>;
    search:   (p: Platform, kw: string[], max: number) => Promise<Item[]>;
    accounts: (p: Platform, ids: string[], max: number) => Promise<Item[]>;
    url:      (url: string) => Promise<Item[]>;
    comments: (p: Platform, id: string) => Promise<Item[]>;
    profile:  (p: Platform, id: string) => Promise<any>;
    download: (url: string) => Promise<any>;
  }>;
}
```

**新增通道 = 实现这个接口 + 在 `PRIORITY` 表里插一行。** 不改任何已有代码。这是这套设计最大的价值，拆项目时必须原样保留。

---

## 4. 对外接口

### 第 1 步：库调用（推荐先做这个）

```ts
import { CollectHub, DirectDouyinAdapter } from '@collect/core';

const hub = new CollectHub({ channels: [direct, redfox], ledger });
const r = await hub.exec('douyin', 'hot', (ch) => ch.run.hot('douyin', 50));
// → { items, channel: 'direct_douyin', fallback_from?: [], skipped_paid?: [] }
```

业务侧照常自己入库，采集层不知道也不关心。

### 第 2 步：HTTP 服务（真需要独立部署时）

```
POST /v1/collect/hot        { platform, max }
POST /v1/collect/search     { platform, keywords[], max }
POST /v1/collect/accounts   { platform, account_ids[], max }
POST /v1/collect/url        { url }
POST /v1/collect/profile    { url }
GET  /v1/collect/channels            通道全貌 + 能力面 + 健康
GET  /v1/collect/spend               今日花费 / 预算 / 明细
```

响应统一形状：

```json
{
  "items": [],
  "channel": "direct_douyin",
  "fallback_from": ["redfox: 未配置"],
  "skipped_paid": [],
  "cost": 0
}
```

**为什么先库后服务**：库调用是同步的、无网络的、可直接 debug 的。HTTP 化之后每一次采集都多一次序列化和网络往返，而现在的调用频率（每天几十次）完全不需要。

---

## 5. 已验证的能力面（可继承）

这些是实测结论，新项目可以直接信任：

| 平台 | 能力 | 通道 | 状态 |
|---|---|---|---|
| 抖音 | 热榜 TOP50 | 直连 `aweme/v1/web/hot/search/list/` | ✅ 实测 50 条 |
| 抖音 | 单条作品全字段 | 直连分享页 `_ROUTER_DATA` | ✅ 点赞/评论/收藏/话题 |
| 抖音 | 去水印原片 | 直连 `play_addr.uri` → play 端点 | ✅ 8.4MB 无水印 |
| 抖音 | 账号资料 | 直连 `web/api/v2/user/info/` | ✅ 1.8万粉 |
| 抖音 | 关键词搜索 | ❌ 需签名 | 返回 200 空列表 |
| 抖音 | 账号作品列表 | ❌ 需签名 | 403 Argus |
| 抖音 | 评论 | ❌ 需签名 | 200 空响应体 |
| 小红书 | 搜索/账号/主页/下载 | RedFox | 代码已写，未验证（缺 key） |

**签名问题详见 [COLLECT_SELFHOST.md](./COLLECT_SELFHOST.md)**，那里有完整实测记录。

### 已知的坑（新项目要避免重蹈）

1. **签名缺失时接口返回 200 + 空列表**，不报错。只看状态码会误判成功。
2. **热榜返回的是「词」不是「作品」**。包成统一形状时 `aweme_id` 用 `hot_<sentence_id>`，否则入库去重和卡片渲染都要另写一套。
3. **供应商接口前缀无规律**（RedFox 的 `dyData` / `dy/data` / `parseWork` 混用），必须查表映射，不能拼路径。
4. **付费通道按次计费**（¥0.02–0.6/次），没有预算守卫时一轮定时任务能烧掉几十块。

---

## 6. 分阶段路线

### 第 1 步：抽内核（1–2 天）

放在 monorepo 里，不新开仓库：

```
metadream-media/
├── packages/
│   └── collect-core/
│       ├── src/
│       │   ├── contract.ts        ← channel.contract.ts 原样搬
│       │   ├── hub.ts             ← collect-hub.service.ts，去掉 @Injectable
│       │   ├── ledger.ts          ← 记账接口化（不绑 SQLite）
│       │   ├── net.ts             ← common/net.ts
│       │   └── adapters/
│       │       ├── direct-douyin.ts
│       │       ├── redfox.ts
│       │       └── tikhub.ts
│       └── package.json
└── apps/api/   ← 改为依赖 @metadream/collect-core
```

改动点：
- 去掉所有 `@Injectable()` / `@nestjs/common` 依赖
- `CollectLedgerService` 的 SQLite 落库改成接口注入（业务侧实现）
- `resolvers.ts` 搬进 `adapters/direct-douyin/`
- `pnpm-workspace.yaml` 加 `packages/*`

**验收标准：** metadream 改为依赖这个包，所有 e2e 通过，行为零变化。

### 第 2 步：加 CLI（半天）

内核的壳，**不需要 Nest、不需要数据库、不需要起服务**：

```bash
collect hot --platform douyin --max 50 --json
collect url https://v.douyin.com/DeUJUKADNJg/
collect channels --json
collect spend
```

实现要点：
- `packages/collect-cli/`，bin 指向 `dist/index.js`
- 复用内核的 `CollectHub`，记账用内存实现（CLI 不需要落库）
- `--json` 输出给脚本用，默认人类可读

**这是整个拆分里性价比最高的一步**：抖音改版时，`collect hot` 一条命令就能验证通道还通不通，不用起后端、不用开 UI。

### 第 3 步：接 MCP（半天）

在 `apps/api/src/agentic/tools.registry.ts` 加工具，指向 `CollectHub`：

```ts
{ name: 'collect_hot',      description: '抖音热榜 TOP N', ... }
{ name: 'collect_search',   description: '关键词搜索作品', ... }
{ name: 'collect_url',      description: '单条链接解析', ... }
{ name: 'collect_profile',  description: '账号主页资料', ... }
{ name: 'collect_channels', description: '采集通道健康状态', ... }
```

**命名冲突提醒**：`collect` 这个工具名已被 `sources.collect` 占用（业务层「按规则采集」，消耗积分）。新工具一律用 `collect_*` 前缀。

同时在 `apps/api/src/mcp/mcp.service.ts` 的 `tools/call` switch 里加对应的 case。

### 第 4 步：补齐能力（按需）

- 搜索降级方案：热榜词 + 逐词解析（免费，绕开签名）
- TikHub 改用新契约（现在是 `fromLegacy` 桥接）
- 小红书 / B站 / 视频号（都要第三方或单独逆向）

### 第 5 步：HTTP 化（真有需要时再走）

**触发条件（满足任一才做）：**
- 别的项目要跨语言调用
- 采集要独立扩缩容（24h 不间断）
- 要对外卖数据服务

**做的时候：**
- 内核已经抽好了，HTTP 层只是 `packages/collect-api/` 的一个薄壳
- 加鉴权、限流、健康检查
- metadream 改为 HTTP 调用

**不要现在做。** 现在调用方只有 metadream 自己，进程内零延迟，包一层 HTTP 只增加序列化和网络往返。

---

## 7. 成本与风险

### 运行成本

| 项 | 第 1 步 | 第 2 步（HTTP） |
|---|---|---|
| 部署 | 0（跟着主应用走） | 1 个服务 + 1 个容器 |
| 网络开销 | 0 | 每次采集 1 次往返 |
| 监控 | 无 | 要单独接日志/告警 |
| 调试 | 直接断点 | 跨进程 |

### 风险

| 风险 | 影响 | 缓解 |
|---|---|---|
| **双份代码漂移** | 拆出去后主应用又改了一版 | 拆完立即让主应用依赖新包，不留副本 |
| **契约演进不同步** | 业务侧用的旧契约，采集侧已升级 | 契约加版本号，`@collect/core@2` 不兼容 `@collect/core@1` |
| **平台反爬变化** | 抖音改版，直连全挂 | 通道降级机制已经兜住；供应商做兜底 |
| **过早微服务化** | 复杂度暴涨，收益为零 | 坚持先库后服务 |

### 一个诚实的判断

**现在拆出去，收益主要是「架构清晰」和「未来可复用」，不是「性能」或「成本」。**

如果你的目标是让采集成为独立产品（卖数据服务），那拆得值。如果只是想让代码整洁一点，那**保持进程内模块、把边界划清楚就够了**——现在的 `collect/` 目录已经做到了这点。

---

## 8. 需要你定的三件事

1. **拆到哪一步？** 库 / HTTP 服务 / 只划边界不拆
2. **新项目放哪？** 独立仓库，还是 monorepo 里加 `packages/collect-core`
3. **要不要对外卖？** 如果要，接口设计、鉴权、计费模型现在就得定；如果只是内部用，可以后补

---

## 9. 参考资料

- [COLLECT_PLATFORM.md](./COLLECT_PLATFORM.md) — 统一采集层的设计与现状
- [COLLECT_SELFHOST.md](./COLLECT_SELFHOST.md) — 自建 vs 第三方的实测评估
