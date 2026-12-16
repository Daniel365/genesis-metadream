# 复刻 RedFoxHub 立项文档

> 目标：做一个新媒体数据 API 平台，对标 redfox.hk。
> 本文档基于 2026-12-16 对 redfox.hk 的实测拆解，所有结构都是真读出来的。

---

## 0. 先说清楚：你要复刻的是哪一层

redfox.hk 不是一个东西，是**三层叠起来的产品**。三层的难度差了一个数量级，混在一起谈「复刻」会严重误判工作量。

```
┌─────────────────────────────────────────────────┐
│  第三层  Skills 广场（133 个技能）                │
│  SKILL.md + 薄脚本，调用自家 API                  │
│  难度：低。纯文本工程 + 脚本包装                   │
├─────────────────────────────────────────────────┤
│  第二层  计费与账户体系                            │
│  阶梯定价 / 用量统计 / API Key 管理                │
│  难度：中。纯业务逻辑，无外部依赖                   │
├─────────────────────────────────────────────────┤
│  第一层  数据 API（25 平台 × 数十接口）            │
│  真正去各平台拿数据                               │
│  难度：高。这是全部难点所在                        │
└─────────────────────────────────────────────────┘
```

**复刻的成败 100% 取决于第一层。** 后两层是工程量的堆积，第一层是能不能拿到数据的问题。

---

## 1. RedFoxHub 实测拆解

### 1.1 产品线

| 板块 | 路径 | 内容 |
|---|---|---|
| API 文档 | `/apis` | 25 个平台，按平台分接口 |
| Skills 广场 | `/skills` | 133 个技能包，GitHub 开源 |
| MCP 服务 | `/mcp` | 把 API 包成 MCP 工具给 AI 用 |
| 企业服务 | `/enterprise` | 定制方案 |
| 价格 | `/pricing` | 三档：免费 / 按量 / 企业 |

### 1.2 API 层：25 个平台

实测从 `GET /story/web/api/doc/platforms` 读到（公开可读，无需鉴权）：

```
抖音 douyin            online   17 个接口
小红书 xiaohongshu     online   19 个接口
公众号 gongzhonghao    online
视频号 shipinhao       online
快手 kuaishou          online
哔哩哔哩 bilibili      online
今日头条 jinritoutiao  online
多平台热点 all         online   3 个（聚合热榜）
工具 tool              online
AI搜索 tool-ai-search  online
TikTok tool-tiktok     online
X(Twitter)             online
Youtube                online
Instagram              online
facebook               online
汽车之家 qichezhijia   online
懂车帝 dongchedi       online
易车 yiche             online
微博 weibo             online
百家号 baijiahao       online
知乎 zhihu             online
沃尔玛 walmart         online
亚马逊 amazon          online
蒲公英 pugongying      offline  （仅企业）
红狐余额 redfox        online   （自身管理接口）
```

### 1.3 接口形态

**全部 `POST`，路径 `/story/api/<前缀>/<方法名>`，鉴权头 `X-API-KEY`。**

前缀毫无规律，这是复刻时必须注意的点：

```
/story/api/dyData/searchUser              抖音·搜账号（优质库）
/story/api/dy/data/searchAccount          抖音·搜账号（广域库）
/story/api/dyData/queryWorkList           抖音·账号作品（优质库）
/story/api/dy/data/listWorkByAccount      抖音·账号作品（广域库）
/story/api/dy/search/likesRank            抖音·每日热门作品榜
/story/api/xhsUser/searchUser             小红书·搜账号
/story/api/parseWork/videoDownload/douyin 去水印下载
/story/api/cozeSkill/getLowPowderExplosiveArticle  小红书黑马爆文榜
/story/api/hotSpot/getListByPlatform      各平台热点榜
/story/api/bili/userSearch                B站·搜账号
```

**三个必须注意的坑：**

1. **同一能力有两套接口**：「优质库」（T+1，数据清洗过）和「广域库」（更全但质量差）
2. **部分接口是两段式异步**：submit 拿任务号，result 查询（result 通常 0 元）
3. **返回统一 envelope**：`{code: 2000, msg, data}`，`code` 不是 HTTP 状态码

### 1.4 Skills 层：133 个技能包

GitHub：`redfox-data/redfox-community`（477 star，66 fork，Python）

每个 skill 的目录结构：

```
skills/bilibili-keywords-accounts/
├── SKILL.md          2123b   技能定义（YAML frontmatter + 说明）
├── README.md         3952b   中文文档
├── README.en.md      4528b   英文文档
├── scripts/
│   └── search_bili_user.py   5050b  调用自家 API 的薄脚本
└── references/               参考资料
```

**SKILL.md 的格式：**

```markdown
---
name: bilibili-keywords-accounts
description: B站关键词搜账号工具。根据用户输入的关键词查询B站相关账号……
---

# B站关键词搜账号

## 📝 简介
## ✨ 功能特性
## 🔑 鉴权
### 获取 API Key
### 配置 API Key
...
```

**关键发现：脚本是纯薄包装。**

读了 `search_bili_user.py` 的完整实现——只有 60 行，就是「读环境变量里的 API Key → 发一个 POST → 格式化输出」。真正的数据能力全在后端 API。

这意味着：**Skills 层可以完全复刻，而且不需要任何数据能力。** 它只是把 API 文档翻译成 AI 能读的 SKILL.md。

### 1.5 计费模型

实测从 `/pricing` 读到：

| 档位 | 累计调用量 | 优质数据单价 | 实时数据单价 | 折扣 |
|---|---|---|---|---|
| 1 | 0 – 1,000 | ¥0.04 | ¥0.06 | — |
| 2 | 1,000 – 5,000 | ¥0.036 | ¥0.054 | -10% |
| 3 | 5,000 – 10,000 | ¥0.032 | ¥0.048 | -20% |
| 4 | 10,000 – 20,000 | ¥0.028 | ¥0.042 | -30% |
| 5 | 20,000 – 30,000 | ¥0.024 | — | -40% |
| 6 | 30,000+ | ¥0.02 | ¥0.03 | -50% |

**规则：** 按账户下**所有接口的累计调用量**合计判定档位，跨档后新产生的调用按新档单价计费。

三档方案：免费（注册送额度）/ 按量付费 / 企业定制。

---

## 2. 复刻路线：三层分三阶段

### 阶段一：Skills 层先行（1–2 周）

**为什么先做这个：它不依赖数据能力，可以独立跑通并验证产品形态。**

工作内容：

1. 定义 SKILL.md 规范（照 redfox 的 YAML frontmatter 格式）
2. 写 20–30 个 skill 覆盖核心场景（选题、扒爆款、账号分析）
3. 每个 skill 配一个薄脚本，调用**我们自己的** API

**这一阶段结束时你有一个能看的产品，虽然背后数据还是我们现有的那点能力。**

### 阶段二：API 层攻坚（这是真正的工作量）

**按平台难度分三批：**

#### 第一批：抖音（已有基础）

我们已经实测通过的能力（详见 [COLLECT_SELFHOST.md](./COLLECT_SELFHOST.md)）：

| 能力 | 状态 | 实现方式 |
|---|---|---|
| 热榜 TOP50 | ✅ 免签名 | `aweme/v1/web/hot/search/list/` |
| 单条作品全字段 | ✅ 免签名 | 分享页 `_ROUTER_DATA` |
| 去水印原片 | ✅ 免签名 | `play_addr.uri` → play 端点 |
| 账号资料 | ✅ 免签名 | `web/api/v2/user/info/` |
| 关键词搜索 | ❌ 需签名 | 返回 200 空列表 |
| 账号作品列表 | ❌ 需签名 | 403 Argus |
| 评论 | ❌ 需签名 | 200 空响应体 |

**要做成 API 产品，搜索和作品列表必须有。** 三个选择：
- 逆向签名（成本极高，且抖音改版就废）
- 浏览器池跑签名（能work，维护成本高）
- 先接第三方（TikHub/RedFox），自己只做热榜和解析

#### 第二批：B站 / 微博 / 知乎 / 快手

这几个平台的反爬强度中等，有公开的 web API，社区方案多。工作量大约是抖音的 60%。

#### 第三批：小红书 / 公众号 / 视频号

**这三个是最难的：**
- 小红书：x-s / x-t 签名，风控严格
- 公众号：文章数据要登录态，历史文章要特定接口
- 视频号：没有公开 web 接口，只能走微信生态

redfox 这三个都有接口，说明他们做了大量逆向工作。**这批次不建议自己做，接第三方更划算。**

### 阶段三：计费与账户体系

纯业务逻辑，没有技术风险：

- API Key 生成 / 吊销
- 用量统计（按接口累计）
- 阶梯定价计算
- 余额扣减 / 充值
- 调用日志

---

## 3. 技术架构

### 3.1 服务拆分

```
┌──────────────────────────────────────────────┐
│  Web 前端（文档站 + 控制台）                    │
├──────────────────────────────────────────────┤
│  API 网关                                      │
│  · 鉴权（X-API-KEY）                          │
│  · 计费（前置扣费 / 后置统计）                  │
│  · 限流                                        │
│  · 路由到适配器                                 │
├──────────────────────────────────────────────┤
│  平台适配器层                                   │
│  抖音 / 小红书 / B站 / ……                      │
│  每个适配器：签名 / 解析 / 归一                  │
├──────────────────────────────────────────────┤
│  数据层                                        │
│  · 缓存（同一请求 N 分钟内复用）                │
│  · 优质库（T+1 快照）                          │
│  · 用量记录                                     │
└──────────────────────────────────────────────┘
```

### 3.2 关键设计：复用现有采集层

metadream 里已经有的 `packages/collect-core`（见 [COLLECT_CORE_PROJECT.md](./COLLECT_CORE_PROJECT.md)）**直接可以当适配器层的基础**：

```ts
// 现有契约，原样可用
interface CollectChannel {
  name: string;
  supports: Array<{ platform: Platform; scenes: Scene[] }>;
  costPerCall?: number;
  health(): ChannelHealth;
  run: { hot, search, accounts, url, comments, profile, download };
}
```

新平台的接入 = 写一个新的 `CollectChannel` 实现。降级、预算、能力面过滤全部继承。

**这不是巧合**——现有采集层就是按「多平台 × 多场景」设计的。

### 3.3 计费要点

```ts
// 前置检查（不能超卖）
const tier = tierOf(totalCalls);          // 按累计调用量定档
const price = PRICE[tier][dataType];      // 优质库 / 实时库不同价
if (balance < price) throw new Error('余额不足');
await deduct(userId, price);              // 扣费
await incrementUsage(userId);             // 累计量 +1
// 调用失败要退款
```

**redfox 的定价规则里有个细节**：跨档后「新产生的调用」按新档计费，不是整批重算。实现时要注意累计量的原子性。

---

## 4. 成本估算

### 4.1 自研成本

| 平台 | 逆向工作量 | 维护成本 |
|---|---|---|
| 抖音（免签名部分） | 已完成 | 低 |
| 抖音（签名部分） | 高 | **高，改版就废** |
| B站 / 微博 / 知乎 | 中 | 中 |
| 小红书 | 高 | 高 |
| 公众号 / 视频号 | 很高 | 很高 |

### 4.2 混合方案（推荐）

```
自研：抖音热榜 + 单条解析 + 去水印下载 + 账号资料   ← 免费，已实测
接入：TikHub（多平台搜索/作品）                    ← ¥0.02/次
接入：RedFox（公众号/视频号/小红书深度）           ← ¥0.06/次
自建：计费 / 账户 / 文档 / Skills / MCP            ← 差异化所在
```

**这样做的逻辑：**
- 免费能力自己拿（成本 0，且已验证）
- 难的平台花钱买（¥0.02–0.06/次，转手卖 ¥0.04–0.08）
- 把精力放在产品层（文档、Skills、MCP、计费）——这才是护城河

**毛利估算：** 卖 ¥0.06/次，买 ¥0.04/次，毛利率 33%。如果自研覆盖了抖音，那部分毛利接近 100%。

---

## 5. 差异化：凭什么别人用你的而不是 redfox

redfox 已经很成熟了（477 star 的开源社区、133 个 skill）。**正面硬刚没意义**，要找它没做好的地方：

| 方向 | redfox 的弱点 | 机会 |
|---|---|---|
| **中文文档质量** | 它的 API 文档是公开 JSON，但说明文字少 | 做更好的文档 + 可交互调试 |
| **免费额度** | 注册送额度，但不多 | 给更大的免费额度，做开发者口碑 |
| **垂直场景** | 25 个平台什么都做 | 只做 1–2 个平台做深（比如只做抖音选题） |
| **私有化部署** | 它只做 SaaS | 提供私有化，卖给有数据合规要求的企业 |
| **MCP 体验** | 有，但配置麻烦 | 一键接入，开箱即用 |

**最值得做的：只做一个垂直场景，做穿。** 比如「抖音选题 + 对标账号」，把这条链路的体验做到极致，而不是铺 25 个平台。

---

## 6. 我的建议

### 如果目标是「做一个能卖的数据平台」

**不建议全量复刻 25 个平台。** 那是 redfox 做了几年的事，而且它自己也在持续逆向维护。

**建议的最小可行产品：**

1. **只做抖音**，覆盖选题需要的完整链路：热榜 → 关键词搜索 → 作品详情 → 评论
2. 签名问题用「浏览器池」解决（见 COLLECT_SELFHOST.md 路线 B）
3. Skills 层做 20 个高质量技能（选题、扒爆款、账号诊断）
4. MCP 一键接入
5. 定价：比 redfox 便宜 30%，或者给更大的免费额度

**这个 MVP 的可行性远高于铺 25 个平台。**

### 如果目标只是「给自己用」

那**不需要做成产品**。现有的 `collect-core` 加上 CLI 和 MCP 就够用了，不需要账户体系、计费、文档站。

**文档站和计费系统是给「外部用户」的，内部用反而增加负担。**

---

## 7. 需要你定的事

1. **给谁用？** 对外卖 / 内部自用 —— 这决定了要不要做计费、账户、文档站
2. **做几个平台？** 全量 25 个 / 只做抖音 / 抖音 + 小红书
3. **签名怎么解决？** 浏览器池 / 接第三方 / 只做免签名的部分
4. **差异化在哪？** 凭什么用户选你不选 redfox

---

## 8. 参考资料

- [COLLECT_PLATFORM.md](./COLLECT_PLATFORM.md) — 统一采集层设计
- [COLLECT_SELFHOST.md](./COLLECT_SELFHOST.md) — 自建 vs 第三方实测评估
- [COLLECT_CORE_PROJECT.md](./COLLECT_CORE_PROJECT.md) — 采集内核抽包方案
- redfox 文档站：`https://redfox.hk/apis`
- redfox Skills 仓库：`https://github.com/redfox-data/redfox-community`
