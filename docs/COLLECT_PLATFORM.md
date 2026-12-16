# 采集平台：统一采集层设计

> 目标：把全站所有数据采集收进一个入口、一套配置、一张通道表。
> 换供应商不改业务代码；新增场景不改任何已有 adapter。

---

## 0. 结论先行

**不新开项目，也不照搬 redfox.hk。** 在现有 `apps/api` 里扩一层「统一采集层（CollectHub）」，理由在 §4。

三句话概括：

1. **一个入口** —— 所有采集都走 `CollectHub`，业务层只认领域接口（热榜/搜索/账号/链接/评论/主页）。
2. **一套配置** —— `collect.*` 一组配置管供应商选择、优先级、预算、开关；`config.service` 的 DB > env > 默认值三层照旧。
3. **一张通道表** —— 优先级排一次，失败逐个降级；供应商是插件，能力面不同就自动跳过。

---

## 1. 现状盘点：采集散落在哪些地方

全站有 **四条互不相通的采集路径**，各自直连、各自失败、各自配置：

| 路径 | 入口 | 供应商 | 配置来源 | 失败行为 |
|---|---|---|---|---|
| 视频情报 | `video-intel.service` | tikhub / apify / upstream / seed | `config.service` ✓ | 降级 ✓ |
| 资源解析 | `resources/resolvers.ts` | 直连抖音（无 SDK）+ yt-dlp | 无（硬编码 UA） | 抛错 |
| 主页采集 | `resources.service.resolveProfile` | 直连抖音 user/info | 无 | 抛错 |
| 对标监控 | `benchmark/account-monitor` | 委托 video-intel | 间接 | 降级 |
| 定时采集 | `system/schedule.service` | 委托 video-intel | `config.service` ✓ | 记录 partial |
| 链接导入 | `library.importUrls` | 已解析结果入库 | — | — |

**问题不是「没有 adapter 模式」——video-intel 里已经做得很好了。**
问题是 **只有 video-intel 一个模块享受到了这套抽象**，另外三条路径绕过了它。

具体症状：

- 资源解析写死移动端 UA + `Referer`，抖音一改版就全线失效，且**没有备用通道**（TikHub 明明有 `fetch_one_video_by_share_url` 却没接进来）
- 主页采集只有抖音一条路，小红书主页链接直接不支持——而 RedFoxHub 和 TikHub 都有
- 供应商的 key 分散在 `APIFY_API_TOKEN`、`TIKHUB_API_KEY`、`VIDEO_INTEL_UPSTREAM_TOKEN` 三个互不相干的变量里，页面上的「采集服务」只列了其中两个
- **同一个作品可能被两套逻辑各解析一次**（资源解析 + 情报采集），计费与去重都不好说

---

## 2. 供应商能力面对比（实测）

### 2.1 TikHub

- `https://api.tikhub.io/api/v1`，Bearer 鉴权，**1089 个接口 / 333 个抖音**
- 路径有规律：`/{平台}/{版本}/{动词_名词}` —— `/douyin/app/v3/fetch_user_post_videos`
- **一次调用拿到结果**（同步）
- 覆盖：抖音 / TikTok / 小红书 / B站 / YouTube / Instagram / X / 微博 / 快手 / 知乎 …

### 2.2 RedFoxHub（redfox.hk）

- 文档站 `doc.redfox.hk`，接口文档是公开 JSON（无需登录即可读）
- **25 个平台**：抖音 17 / 小红书 19 / 公众号 / 视频号 / 快手 / B站 / 头条 / 微博 / 知乎 / 百家号 / TikTok / YouTube / Instagram / Facebook / X / 汽车之家 / 懂车帝 / 易车 / 沃尔玛 / 亚马逊 + 多平台热点聚合（3 个）
- 全部 `POST /story/api/<前缀>/<方法名>`，鉴权头 `X-API-KEY`
- 计费 **¥0.02–0.6 / 次**，含 0 元接口（异步 result 查询不收费）

**关键差异——前缀毫无规律：**

```
/story/api/dyData/searchUser          抖音·搜账号（优质库）
/story/api/dy/data/searchAccount      抖音·搜账号（广域库）
/story/api/dyData/queryWorkList       抖音·账号作品（优质库）
/story/api/dy/data/listWorkByAccount  抖音·账号作品（广域库）
/story/api/xhsUser/searchUser         小红书·搜账号
/story/api/parseWork/videoDownload/douyin  去水印下载
/story/api/cozeSkill/getLowPowderExplosiveArticle  小红书黑马爆文榜
/story/api/hotSpot/getListByPlatform  各平台热点榜
```

四套前缀（`dyData` / `dy/data` / `dy/search` / `parseWork`）+ 每个平台各有「优质库 / 广域库」两套重复接口 + 部分接口是 submit/result 两段式异步。

### 2.3 选型结论

| | TikHub | RedFoxHub | 直连（现状） |
|---|---|---|---|
| 接口命名 | 规律，可拼装 | **无规律，需查表** | 每个平台重写 |
| 返回 | 同步 | 同步 + 两段式异步 | 同步 |
| 数据源 | 一套 | **优质库 / 广域库两套** | 一套（官方） |
| 平台数 | 多 | **25，含公众号/视频号** | 抖音 |
| 计费 | 按次 | 按次 ¥0.02–0.6 | 免费 |
| 反爬对抗 | 供应商负责 | 供应商负责 | **自己扛** |

**RedFoxHub 的价值是平台广度（公众号、视频号、B站、知乎、小红书），TikHub 的价值是命名规整和同步返回。**
两家都是「按次计费的供应商」，不是要照搬的产品。直连的价值是免费且实时——在抖音这一条上，直连已实测可用（8.4MB 无水印原片、1.8 万粉账号信息）。

所以：**三家并列做通道，谁便宜/可用走谁，不是三选一。**

---

## 3. 目标架构

```
                     ┌──────────── 业务层（不改）────────────┐
                     │ 选题·赛道地图  资源解析  对标监控  自动采集 │
                     └───────────────────┬────────────────────┘
                                         │ 只认领域接口
              ┌──────────────────────────▼──────────────────────────┐
              │                   CollectHub                        │
              │  领域接口：hot / search / accounts / url / comments  │
              │            / profile / download                     │
              │                                                     │
              │  ① Capability 匹配（平台 × 场景 → 谁能干）            │
              │  ② 优先级排序（配置 + 健康度 + 预算）                 │
              │  ③ 执行 + 归一 + 降级（逐条试，全挂才 degraded）       │
              │  ④ 计费守卫（单次上限 / 日预算 / 去重缓存）            │
              │  ⑤ 统一入库（workspace 隔离 / 去重 / 来源标记）        │
              └──────────────────────────┬──────────────────────────┘
                                         │ ChannelSpec
        ┌──────────┬──────────┬──────────┼──────────┬──────────┐
      TikHub     RedFox     Direct    Apify    Upstream   Seed
    (发现层)   (广度层)   (免费层)  (通用层)  (自有上游) (常备)
```

### 3.1 ChannelSpec（统一契约）

现有 `ChannelSpec` 已经对了，只是太窄（只有 4 个场景、不声明平台）。扩展为：

```ts
export interface ChannelSpec {
  name: string;                          // 'tikhub' | 'redfox' | 'direct_douyin' ...
  /** 这个通道能干什么：平台 × 场景。CollectHub 据此跳过不匹配的通道 */
  supports: Array<{ platform: Platform; scenes: Scene[] }>;
  /** 计费：每次调用的成本上限（元），0 = 免费 */
  costPerCall?: number;
  health(): ChannelHealth;               // 已有：available / reason / fatal / last_ok_at
  run: {
    hot:      (p: Platform, max: number) => Promise<VideoItem[]>;
    search:   (p: Platform, kw: string[], max: number) => Promise<VideoItem[]>;
    accounts: (p: Platform, ids: string[], max: number) => Promise<VideoItem[]>;
    url:      (url: string) => Promise<VideoItem[]>;
    comments: (p: Platform, id: string) => Promise<CommentItem[]>;
    profile:  (p: Platform, id: string) => Promise<ProfileInfo>;
    download: (url: string) => Promise<ResolvedMedia>;
  };
}
```

**能力面不同就自动跳过**：RedFox 不支持「按 aweme_id 拿下载地址」就不实现 `download`，CollectHub 排序时自然过滤掉它，不需要 if/else 特判。

### 3.2 通道优先级（按场景不同，不是全局一条链）

| 场景 | 优先链 | 理由 |
|---|---|---|
| 热榜 | `redfox(hotSpot)` → `tikhub` → `upstream` → `seed` | RedFox 有跨平台聚合榜，TikHub 单平台 |
| 关键词搜索 | `tikhub` → `redfox` → `apify` → `upstream` | TikHub 命名规整、同步 |
| 账号作品 | `tikhub` → `direct` → `redfox` → `upstream` | **直连免费优先**，付费兜底 |
| 链接解析/下载 | `direct` → `tikhub` → `redfox` | 直连已实测无水印，付费只做兜底 |
| 主页信息 | `direct` → `tikhub` → `redfox` | 同上 |
| 评论 | `tikhub` → `redfox` → `apify` | 都需要供应商，直连被 Argus 拦 |
| 公众号/视频号/B站 | `redfox` → `tikhub` | 直连无能力 |

**直连在「抖音 + 免费场景」永远第一**——这是成本纪律，不是技术偏好。

### 3.3 一套配置

`config.registry.ts` 的 `collect` 组重写，从「三个 key」变成「通道开关 + 策略」：

```
collect.vendor.tikhub.key          密钥
collect.vendor.redfox.key          密钥
collect.vendor.apify.token         密钥
collect.vendor.upstream.url/token  密钥
collect.vendor.direct.enabled      直连开关（默认 on）
collect.strategy.daily_budget      日预算（元），超出停止付费通道
collect.strategy.max_per_run       单次抓取上限（已有 SCHEDULE_MAX_ITEMS）
collect.strategy.prefer_free       免费通道优先（默认 on）
collect.cache.ttl_hours            解析结果缓存时长，命中不计费
```

保留兼容：老 key（`TIKHUB_API_KEY` / `APIFY_API_TOKEN` / `VIDEO_INTEL_UPSTREAM_*`）继续读，只是多了一层语义化别名。

### 3.4 计费守卫（当前完全没有）

现在的代码**没有任何地方统计花了多少钱**。¥0.6/次的提文案接口，定时任务跑一轮就可能几十块。三件事：

1. **单次上限**：一次调用 cost > 阈值时要求显式确认（定时任务自动跳过）
2. **日预算**：`collect_spend` 表按天累计，超了只走免费通道
3. **去重缓存**：`resource_resolves` 已经有解析历史，把「同一链接 24h 内不重复解析」扩到全通道，命中直接返回，不计费

### 3.5 数据归属：全站统一按 workspace

现在 `video_intel*` 表都带 `workspace_id`（45 处引用），但 `resource_resolves` / `resource_downloads` 没有。

RedFox 和 TikHub 都是**全局数据源**——同一个赛道词在任何工作台抓回来都是同一批作品。所以：

- **采集结果按 workspace 存**（保持现状，业务层无感）
- **但执行按「全局去重 + 单次抓取」**：一轮定时任务抓一次热榜，分发到多个工作台，而不是每个工作台各抓一次（`schedule.service` 现在**已经这么做了**，通过 `SCHEDULE_WORKSPACES` 限制参与的工作台——这个思路要保留并写进文档）

---

## 4. 为什么不新开项目 / 不照搬 redfox.hk

| 维度 | 新开项目 | 照搬 redfox.hk | 本方案 |
|---|---|---|---|
| 采集数据 | 共享 DB，还是要 API 互调 | 需要重写 25 平台 × 数十接口 | 一个进程内，零网络开销 |
| 配置 | 两份 `.env`、两套 key | 同上 | 一套 `collect.*` |
| 部署 | 多一个服务、多一套日志/监控 | 同 | 不变 |
| 维护 | 两套代码同步演进 | **照搬 = 跟随它的 bug 与反爬变化** | 供应商只是 adapter |
| 扩展新平台 | 跨项目改两处 | 必须照抄它 | 写一个 adapter |

**照搬 redfox.hk 的核心问题是它本身就是「别人的采集结果」**——照搬等于把它的限流、计费、数据质量、接口稳定性全部继承过来，还得自己维护一套爬虫。而现在直连抖音已经实测可用，TikHub 一个 key 覆盖发现层。**买数据 + 少量自采**比**照搬一个数据商**划算得多。

**新开项目的唯一合理场景**是采集量级大到需要独立扩缩容（比如 24h 不间断爬 25 个平台）。当前数据量（`video_intel` 数百条、`sources` 数百条）远没到那个点。留个后门：`CollectHub` 保持无状态、纯函数式，将来要拆可以直接抽成独立服务——**先抽象好，再谈拆分**。

---

## 5. 落地状态（2026-12-16）

阶段一、二已完成并验证，三部分完成：

| 项 | 状态 | 位置 |
|---|---|---|
| `CollectChannel` 契约 + 能力面 | ✅ | `apps/api/src/collect/channel.contract.ts` |
| `CollectHub`（排序/降级/预算/矩阵） | ✅ | `apps/api/src/collect/collect-hub.service.ts` |
| `DirectDouyinAdapter`（免费直连） | ✅ | `apps/api/src/collect/direct-douyin.adapter.ts` |
| `RedFoxAdapter`（前缀查表，11 个端点） | ✅ | `apps/api/src/collect/redfox.adapter.ts` |
| `fromLegacy` 桥（旧通道不改行为） | ✅ | `apps/api/src/collect/bridge.ts` |
| 资源解析/主页采集改走统一层 | ✅ | `resources.service.ts` `collect()` |
| 记账 + 日预算 | ✅ | `collect-ledger.service.ts` + `collect_spend` 表 |
| `GET /system/collect` 通道矩阵 | ✅ | `system.controller.ts` |
| 设置页通道面板 | ✅ | `system/settings.vue` |
| TikHub 改用新契约 | ⬜ 仍为旧 adapter，经 `fromLegacy` 桥接入 | — |

**验证结果（真机）：**

- 主页采集：`睡觉监督提醒 / dy_sjjdtx / 1.8 万粉 / 36 作品`，与改造前完全一致
- 解析下载：8.0 MB 无水印原片，2 档清晰度，走「播放端点」
- 记账：两次调用后 `spent: 0`（直连免费，没误触发付费兜底）
- 通道健康：`direct_douyin 可用`、`redfox/tikhub 未配置`，逐条如实
- e2e：`resolve-mgmt-spec` 18/18、`resources-shared-item-spec` 18/18

**已知遗留（环境问题，与本次改动无关）：**

1. `e2e/run-all.mjs` 用 `spawnSync('ego-browser', ['nodejs'], { input, cwd })`，但 ego 不认 cwd，
   spec 里的 `import './ego-harness.mjs'` 会按错误目录解析，10/16 suite 报 `ERR_MODULE_NOT_FOUND`。
   手动跑要 `ego-browser nodejs < spec.mjs`（stdin 形式）。
2. ego 对 `waitUntil: 'domcontentloaded'` 在 dev server 上容易超时（SSR 首屏 + Vite 编译）。
   改用 `waitUntil: 'load'` 并把 timeout 提到 120s。
3. 同一 ego 实例跑多次会卡死，需要 `pkill -f ego-browser` 重置。
4. `task.page(label)` 只能取已存在的页面，新建要用 `await task.newPage()`。
5. 重启 web dev server 后，`pnpm build` 产出的 `.nuxt` 会覆盖开发缓存，
   需要重新 `pnpm --filter @metadream/web dev` 才恢复正常。

---

## 5.1 原始落地顺序（供后续参考）

### 阶段一：抽象（不动现有行为）

1. `CollectHub` 从 `video-intel.service` 抽出：`channels()` / `pickChannel()` / `startFetch()` 原样搬，加 `supports` 能力面过滤
2. `TikHubAdapter` 补齐 `comments` / `profile` / `download`（已有 5 个方法，只差包装）
3. `DirectDouyinAdapter`：把 `resources/resolvers.ts` 包成一个 adapter（纯搬迁，不改逻辑）
4. 业务层改为注入 `CollectHub`；`video-intel.service` 保留为薄壳，避免一次性大改

### 阶段二：接 RedFox

5. `RedFoxAdapter`：前缀查表（用 `interfaceNo` 做映射，不硬编码路径），实现 `hot` / `search` / `accounts` / `profile`
6. `channelStatus()` 扩 `supports`，设置页按场景显示「谁能干这个活」

### 阶段三：计费与缓存

7. `collect_spend` 表 + 日预算守卫
8. 解析结果全通道缓存（24h）
9. 系统配置页加「通道 × 场景」矩阵，显示每条通道在每类场景下的可用性与单价

### 阶段四：验证

10. 单测：能力面过滤、降级链、预算拦截
11. e2e：资源解析改走 CollectHub 后行为不变
12. 真 key 验证：TikHub / RedFox 各跑一遍热榜 + 搜索 + 账号

---

## 6. 需要用户确认的决策点

1. **RedFox 要不要接**：它的独家价值是公众号/视频号/B站/知乎/小红书主页采集（TikHub 覆盖不全），代价是 ¥0.02–0.6/次 + 前缀查表维护。**建议接，但只接直连和 TikHub 都不覆盖的平台。**
2. **预算阈值**：日预算设多少？建议先 ¥20/天，只放行热榜 + 账号作品两个场景。
3. **数据归属**：RedFox 数据是否要标「来源」徽章在 UI 上展示（之前提过但没批）——现在有了付费供应商，建议标。
