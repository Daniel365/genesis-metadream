# 视频情报系统逆向分析与 media-work 接入方案

> 调研对象：`https://ai.shunchi.vip/`（自媒体矩阵工作台）
> 调研日期：2026-12-12
> 目标：确认部署归属、还原视频情报获取逻辑、判断抖音开放平台权限情况、给出接入当前 `media-work` 的方案。

---

## 0. 结论摘要（先看这里）

| 问题 | 结论 | 置信度 |
|---|---|---|
| 是不是部署在阿里云 | **源站在阿里云**：`ai.shunchi.vip` A 记录 `39.105.40.172`，该 IP 属 APNIC `ALISOFT`（Aliyun Computing）段 `39.96.0.0–39.108.255.255`，ipinfo 标注 `AS37963 杭州阿里巴巴广告有限公司`，北京。前面挂了 **Caddy 反代**（响应头 `via: 1.1 Caddy`），源站 `nginx/1.27.5`。域名注册/DNS 在**腾讯云 DNSPod**，证书是 Let's Encrypt。 | 高 |
| 视频情报怎么来的 | **四种采集源 + 异步任务 + 本地入库 + AI 后处理**：今日热门榜、领域关键词、跟踪账号、粘贴链接。后端抓取后落库，前端从 `/video-intel/feed` 一次拉全量分组。AI 后处理用 DeepSeek（`deepseek-chat`）+ Whisper（`tiny`）做摘要/拆解/热评/转灵感/生成草稿。 | 高（前端与接口实测） |
| 是否拿到抖音开放平台权限 | **大概率没有走官方 OpenAPI**，更像接了第三方数据采集/舆情服务或自建采集器。证据：`settings/status` 的 `accounts` 为空（无 OAuth 授权账号）；`stats.plays` 恒为 0、`follower_count` 多为 0（官方 `/video/list/` 会返回 `play_count`）；有全站热榜和任意关键词搜索（官方 OpenAPI 只支持查授权账号自己的视频）；封面 URL 带 `PackSourceEnum_SEARCH_VID`/`AWEME_DETAIL`，视频是带签名的 web 端 CDN 直链。 | 中高 |
| 第三方怎么对接 | 三条可行路径：① 把目标站当作上游 API，用其账号 token 做适配器接入（最快，但依赖对方、稳定性差）；② 自建采集层（复刻其数据模型与抓取策略）；③ 接抖音开放平台官方 OpenAPI（只能拿授权账号自有数据，做不了热榜/关键词）。**推荐①③组合：先用适配器打样，再自建采集层 + 官方 OpenAPI 双通道。** | — |

---

## 1. 部署归属证据链

### 1.1 DNS / IP / ASN

```
$ dig +short ai.shunchi.vip A
39.105.40.172

$ whois 39.105.40.172
inetnum: 39.96.0.0 - 39.108.255.255
netname: ALISOFT
descr:   Aliyun Computing Co., LTD
country: CN

$ curl https://ipinfo.io/39.105.40.172/json
"org": "AS37963 Hangzhou Alibaba Advertising Co.,Ltd."
"city": "Beijing"
```

### 1.2 HTTP 指纹

```
HTTP/2 200
server: nginx/1.27.5
via: 1.1 Caddy
content-type: text/html
etag: "6aaf2c86-19c"
last-modified: Sun, 20 Sep 2026 00:44:54 GMT
```

- 静态前端：`/assets/index-DitAul-1.js`（1.5M，React + antd + axios SPA，单页 `div#root`）。
- API：`/api/v1/**`，响应头 `server: uvicorn`，错误格式 FastAPI 风格 `{"detail":"..."}` → **后端是 FastAPI（Python），不是 Node**。
- 反代链：客户端 → **Caddy**（TLS  termination，Let's Encrypt 证书 `CN=ai.shunchi.vip`，有效期 2026-11-01 ~ 2027-01-30）→ 源站 **nginx** → **uvicorn（FastAPI）**。
- 直连 IP 的 443 报 `tlsv1 alert internal error`（SNI 不匹配），HTTP 80 返回 302 → 进一步确认靠域名 + Caddy 才能正常访问。
- 域名 `shunchi.vip` 2026-08-25 注册，注册商 DNSPod，NS 为 `alvis.dnspod.net` / `down.dnspod.net`（腾讯云）。

**判定**：源站算力在阿里云 ECS（北京），域名与 DNS 在腾讯云 DNSPod。属于典型的「阿里云服务器 + 腾讯云域名解析 + Caddy 反代」混合部署。

---

## 2. 系统架构还原

```
浏览器 (React SPA, antd)
   │  axios, baseURL=/api/v1, Bearer <mw_token> (localStorage)
   ▼
Caddy (TLS / 反代)   ← Let's Encrypt
   ▼
nginx 1.27.5 (静态资源 + 反代)
   ▼
FastAPI (uvicorn)  /api/v1
   ├── Auth: POST /auth/login (form: username/password) → access_token(JWT)
   ├── VideoIntel: 采集任务 / 情报流 / AI 拆解 / 封面代理
   ├── DeepSeek: https://api.deepseek.com  (deepseek-chat)
   ├── Whisper:   本地 tiny 模型 (语音转写)
   ├── SQLite/DB: 视频、关键词、账号、选题、知识库、任务
   └── 其他: analytics / topics / knowledge / agent / content / publish / settings
```

关键运行配置（来自 `/api/v1/settings/status` 实测）：

```json
{
  "user": {"id": 1, "email": "admin@example.com"},
  "deepseek": {"configured": true, "model": "deepseek-chat", "base_url": "https://api.deepseek.com"},
  "whisper": {"model": "tiny"},
  "accounts": [],
  "tags": []
}
```

前端 bundle 里的提示文案印证了部署方式：
- `DeepSeek API Key 未配置——请在服务器 .env 中设置 DEEPSEEK_API_KEY 后重启 API 容器`
- `small 适合 2C4G 服务器；如需更快可改 WHISPER_MODEL_SIZE=base`
- `docker compose restart api`

→ 后端跑在 Docker 容器里，Key 放服务端环境变量。

---

## 3. 视频情报获取逻辑（核心）

### 3.1 采集入口（四种来源）

前端「手动抓取视频」弹窗有四个 Tab，对应四个后端接口：

| Tab | 接口 | 请求体 | 说明 |
|---|---|---|---|
| 今日热门 | `POST /video-intel/fetch/hot-board` | `{max_items: 10}` | 抓「领域关键词相关的最新热门视频」，最多 10 条 |
| 领域关键词 | `POST /video-intel/fetch/keywords` | `{keywords: string[], max_items: 10}` | 勾选已配置关键词，每个关键词最多 10 条 |
| 跟踪账号 | `POST /video-intel/fetch/accounts` | `{account_ids: number[], max_items: 10}` | 需抖音主页链接（含抖音用户 ID），每账号最多 10 条 |
| 粘贴链接 | `POST /video-intel/fetch/url` | `{url: string}` | `https://v.douyin.com/xxxx` 或 `https://www.douyin.com/video/xxxx`，单独收录，标注「0 成本」 |

弹窗底部规则文案：`每次抓取每来源最多 10 条；同一关键词/账号 10 分钟内不重复抓取。`
→ 服务端有 **limit 上限** 和 **10 分钟幂等去重窗口**。

### 3.2 异步任务模型

所有抓取都是异步 job：

```
POST /video-intel/fetch/*  →  {job_id}
前端每 2.5s 轮询 GET /video-intel/fetch/status/{job_id}
   status == "done"  → result: {added, total, error?} （数组或单条）
   status == "error" → {error}
```

轮询实现（前端 bundle 原文）：

```js
function Lce(e, t, n) {
  const r = setInterval(async () => {
    const {data: o} = await Pe.get(`/video-intel/fetch/status/${e}`);
    if (o.status === "done") { clearInterval(r); t(o.result); }
    if (o.status === "error") { clearInterval(r); n(o.error || "抓取失败"); }
  }, 2500);
  return r;
}
```

### 3.3 情报流数据结构（`/api/v1/video-intel/feed` 实测）

```json
{
  "hot_board": [ <VideoItem> × 10 ],
  "keyword_groups": { "AI 自动化": [...], "企业工作台": [...] },
  "keywords": [{"id":2,"keyword":"AI 自动化","category":null,"enabled":true}, ...],
  "accounts_videos": [ <VideoItem> × 6 ],
  "accounts": [{"id":1,"name":"曲率出逃","url":"...","external_uid":"...","followers":null,"note":"","last_fetched_at":"..."}, ...],
  "updated_at": "..."
}
```

`VideoItem` 字段（实测样例）：

```json
{
  "id": 61,
  "aweme_id": "7670015577763162225",
  "source": "hot_board",              // hot_board | keyword | account | url
  "account_id": null, "account_name": null,
  "keyword": null, "category": null,
  "url": null,
  "cover_url": "https://p5-ex-gddgtc-sign.douyinpic.com/...PackSourceEnum_SEARCH_VID...",
  "video_url": "https://v5-dy-ov-experiment.zjcdn.com/...video_mp4...",
  "desc": "V3.0版本，这才是我心目中的工作台 #ai #工作台 #工作流 #自动化办公",
  "author": {
    "nickname": "我属羊",
    "unique_id": "2982356077517048",
    "sec_uid": "MS4wLjABAAAA...",
    "follower_count": 0,             // 多数为 0
    "avatar_url": "https://p3.douyinpic.com/aweme/100x100/..."
  },
  "stats": {"plays": 0, "likes": 7239, "comments": 1134, "shares": 1599, "collects": 4439},
  "duration": 23,
  "hashtags": ["#ai", "#工作台", "#工作流", "#自动化办公"],
  "status": "new",                    // new → summarized / broken_down
  "fetched_at": "2026-12-04T08:18:41.200476+00:00"
}
```

### 3.4 AI 后处理链路

| 操作 | 接口 | 说明 |
|---|---|---|
| AI 摘要 | `POST /video-intel/videos/:id/summary` | DeepSeek 生成内容摘要 |
| AI 拆解 | `POST /video-intel/videos/:id/breakdown` | 拆解结构、开场钩子、选题特征 |
| 抓热评 | `POST /video-intel/videos/:id/fetch-comments` | 前端文案：`点「抓取热评」看观众反应`、`该视频暂无评论可抓取` |
| 转知识 | `POST /video-intel/videos/:id/summary/to-knowledge` | 写入知识库 |
| 转灵感 | `POST /video-intel/videos/:id/breakdown/to-inspiration` | 写入选题/灵感 |
| 生成草稿 | `POST /video-intel/videos/:id/generate-draft` | 基于拆解生成口播稿 |

状态机：`new` →（摘要）→ `summarized` →（拆解）→ `broken_down`。

其他相关：
- `GET /video-intel/cover/:id`、`GET /video-intel/stream/:id`：后端代理封面与视频，前端 img/video 直连这两个路径（隐藏真实 CDN 签名直链，也便于鉴权）。
- 语音转写：Whisper tiny，生成的 transcript 供摘要/拆解使用。
- `GET /video-intel/generate/assets`、`/generate/tasks`：二次创作（剪辑成片）产物。

### 3.5 完整数据流

```
用户在前端配置关键词/账号，或点「抓取今日热门」/粘贴链接
   ↓ POST /video-intel/fetch/{source}  (带 10 分钟去重 + max_items=10)
服务端采集器拉取抖音数据（热榜/搜索/账号作品/单链接解析）
   ↓ 解析出 aweme_id、author、stats、cover_url、video_url、hashtags
落库（VideoItem，status=new）
   ↓ 返回 job_id，前端轮询 status
用户点「AI 摘要 / AI 拆解 / 抓热评」
   ↓ 下载 video_url → Whisper 转写 → DeepSeek 摘要/拆解
   ↓ 回写 summary / breakdown，status 流转为 summarized / broken_down
用户点「转灵感 / 转知识 / 生成草稿」
   ↓ 写入 topics / knowledge / 草稿
进入「我的旅程 → 选题 → 写稿 → 发布 → 复盘」主链路
```

---

## 4. 是否拿到抖音开放平台权限

### 4.1 官方 OpenAPI 的能力边界

以[查询授权账号视频列表](https://open.douyin.com/platform/resource/docs/openapi/video-management/douyin/search-video/account-video-list/)为例：

- `GET /video/list/?open_id=...&cursor=0&count=10`，请求头 `access-token: act.xxx`（OAuth 用户授权 token）。
- 需要 `video.list` scope，且要申请权限、需要用户授权。
- 返回字段含 `play_count`（播放量）、`digg_count`、`comment_count`、`share_count`、`create_time`、`share_url`。
- **只能查授权账号自己的视频**，不支持全站热榜和任意关键词搜索。

### 4.2 目标站数据与官方 OpenAPI 的偏差

| 观察点 | 目标站实测 | 官方 OpenAPI | 推断 |
|---|---|---|---|
| 授权账号 | `settings/status.accounts = []`，无 OAuth 绑定 | 必须有 `open_id` + `access-token` | 没走官方授权链路 |
| 播放量 | `stats.plays` 恒为 0 | 返回 `play_count` | 数据源不是官方 |
| 粉丝数 | 多数 `follower_count: 0`（个别有值） | 用户信息接口可拿 | 非官方，字段部分缺失 |
| 全站热榜 | 有「今日热门」 | 官方无此能力 | 只能来自第三方/自建采集 |
| 关键词搜索 | 有「领域关键词」抓取 | 官方无此能力 | 同上 |
| 用户标识 | `sec_uid`、`unique_id` | 官方是 `open_id` | web 端采集特征 |
| 封面签名 | `PackSourceEnum_SEARCH_VID`、`AWEME_DETAIL` | 官方封面是 `p3-dy.byteimg.com` | 来自搜索/详情接口采集 |
| 视频直链 | `douyinvod.com`/`zjcdn.com` 带 `dy_q`、`l=` 时间戳签名 | 官方不直接给 CDN 直链 | web 端视频地址特征 |

### 4.3 判断

**结论：目标站大概率没有抖音开放平台的官方数据权限，视频情报来自第三方数据采集/舆情服务或自建采集器。**

- 它确实「拿到了抖音数据」，但路径是 web 端采集（热榜、搜索、账号作品、链接解析），不是 OAuth 授权的 OpenAPI。
- 唯一与官方沾边的可能是：其账号追踪/发布模块未来可能接了开放平台。但从 `accounts: []` 和现有数据结构看，当前视频情报链路没有使用官方权限。
- 数据质量特征（播放量缺失、粉丝数大量为 0）也符合第三方采集的短板。

---

## 5. 第三方对接方式

如果要把目标站当作「第三方视频情报供应商」接入，有三种路径：

### 路径 A：把目标站当上游 API（适配器模式，最快打样）

```ts
// 上游：https://ai.shunchi.vip/api/v1
// 认证：Bearer token（目标站自有账号，localStorage.mw_token）
const upstream = axios.create({
  baseURL: 'https://ai.shunchi.vip/api/v1',
  timeout: 30000,
  headers: { Authorization: `Bearer ${VIDEO_INTEL_UPSTREAM_TOKEN}` },
});
```

- 优点：不用自建采集，直接复用其热榜/关键词/账号/链接解析和 AI 拆解。
- 缺点：依赖对方账号与服务可用性；token 属于对方，需对方授权；对方接口随时可能变；数据主权不在我方。
- 适用：POC 验证、内部演示。

### 路径 B：自建采集层（推荐中长期）

复刻其数据模型与抓取策略，我方自己抓数据：
- 采集方式：浏览器自动化（ego lite / Playwright）访问抖音 web 端，或从第三方数据供应商（舆情 API）拉取。
- 需处理：登录态、滑块/验证码、签名参数、限速、去重。
- 优点：数据自主、可控、可定制。
- 缺点：维护成本高，反爬对抗持续投入。

### 路径 C：抖音开放平台官方 OpenAPI（补自有账号数据）

- 申请移动/网站应用，走 OAuth 拿 `open_id` + `access-token`，申请 `video.list` 等 scope。
- 只能拿授权账号自己的视频与实时数据（含 `play_count`）。
- 适合做「我方账号作品的精准复盘」，补第三方采集缺失的播放量/粉丝数。
- 不适合做全站热榜/关键词发现。

**推荐组合**：路径 A 快速打样 → 路径 B 自建采集层成为主数据源 → 路径 C 补自有账号官方数据。三者统一成同一个 `VideoItem` 内部模型。

---

## 6. 接入 media-work 的方案

### 6.1 现状

当前 `media-work` 实际代码在 `metadream-media/`：
- 前端：Nuxt 4（`apps/web`），页面在 `apps/web/app/pages/`，如 `sources.vue`、`settings.vue`。
- 后端：NestJS 11（`apps/api`），模块化：`StorageModule`、`SourcesModule`、`BillingModule`、`TasksModule`、`SettingsModule` 等。
- 存储：`node:sqlite`，库在 `apps/api/data/app.db`，表结构见 `apps/api/src/storage/storage.service.ts`。
- 素材表 `sources` 现有字段：`id, workspace_id, platform, title, author, url, kind, fans, likes, published_at, fulltext, saved, created_at`。
- 前端「选题」页已有平台 Tab（抖音/小红书/视频号等）、`按规则采集`、每日选题推荐，但采集是**种子数据演示**（`SourcesService.ensureSeed()`），没有真实抓取。

### 6.2 接入架构

```
media-work (metadream-media) 新增 VideoIntelModule
┌─────────────────────────────────────────────────────────┐
│ apps/web  pages/sources.vue 增加「视频情报」Tab          │
│   - 今日热门 / 关键词 / 跟踪账号 / 粘贴链接               │
│   - AI 摘要 / 拆解 / 转灵感（复用现有写稿链路）           │
└───────────────────────────┬─────────────────────────────┘
                            │ /api/workspaces/:id/video-intel/*
┌───────────────────────────▼─────────────────────────────┐
│ apps/api/src/video-intel/  (新增模块)                    │
│   VideoIntelController / VideoIntelService               │
│   CollectorAdapter (A/B/C 三通道，统一 VideoItem)         │
│   AiProcessor (复用 AiService, DeepSeek)                  │
└──────────────┬──────────────┬──────────────┬─────────────┘
               │              │              │
      [A 目标站API]   [B 自建采集]   [C 开放平台OpenAPI]
```

### 6.3 数据模型（新增表，不碰现有 sources）

在 `storage.service.ts` 的 `SCHEMA` 追加：

```sql
CREATE TABLE IF NOT EXISTS video_intel (
  id TEXT PRIMARY KEY,
  workspace_id TEXT,
  aweme_id TEXT,
  source TEXT,              -- hot_board | keyword | account | url
  account_id TEXT,
  account_name TEXT,
  keyword TEXT,
  category TEXT,
  url TEXT,
  cover_url TEXT,
  video_url TEXT,
  title TEXT,               -- desc
  author_nickname TEXT,
  author_unique_id TEXT,
  author_sec_uid TEXT,
  author_followers INTEGER DEFAULT 0,
  plays INTEGER DEFAULT 0,
  likes INTEGER DEFAULT 0,
  comments INTEGER DEFAULT 0,
  shares INTEGER DEFAULT 0,
  collects INTEGER DEFAULT 0,
  duration INTEGER,
  hashtags TEXT DEFAULT '[]',
  status TEXT DEFAULT 'new',-- new | summarized | broken_down
  summary TEXT,
  breakdown TEXT,
  fetched_at TEXT,
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_video_intel_ws ON video_intel(workspace_id, source);
CREATE UNIQUE INDEX IF NOT EXISTS idx_video_intel_aweme ON video_intel(workspace_id, aweme_id);

CREATE TABLE IF NOT EXISTS video_intel_keywords (
  id TEXT PRIMARY KEY, workspace_id TEXT, keyword TEXT, category TEXT,
  enabled INTEGER DEFAULT 1, created_at TEXT
);
CREATE TABLE IF NOT EXISTS video_intel_accounts (
  id TEXT PRIMARY KEY, workspace_id TEXT, name TEXT, url TEXT,
  external_uid TEXT, followers INTEGER, note TEXT, last_fetched_at TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS video_intel_jobs (
  id TEXT PRIMARY KEY, workspace_id TEXT, status TEXT, -- pending|done|error
  source TEXT, result TEXT, error TEXT, created_at TEXT, updated_at TEXT
);
```

### 6.4 后端 API 设计（NestJS）

在 `apps/api/src/video-intel/` 新建模块，注册到 `app.module.ts`：

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/workspaces/:id/video-intel/feed` | 返回 hot_board / keyword_groups / accounts_videos / keywords / accounts / updated_at |
| POST | `/api/workspaces/:id/video-intel/keywords` | 增关键词 |
| PATCH/DELETE | `/api/workspaces/:id/video-intel/keywords/:kid` | 改/删关键词 |
| POST | `/api/workspaces/:id/video-intel/accounts` | 增跟踪账号 |
| DELETE | `/api/workspaces/:id/video-intel/accounts/:aid` | 删账号 |
| POST | `/api/workspaces/:id/video-intel/fetch/hot-board` | `{max_items}` → `{job_id}` |
| POST | `/api/workspaces/:id/video-intel/fetch/keywords` | `{keywords, max_items}` → `{job_id}` |
| POST | `/api/workspaces/:id/video-intel/fetch/accounts` | `{account_ids, max_items}` → `{job_id}` |
| POST | `/api/workspaces/:id/video-intel/fetch/url` | `{url}` → `{job_id}` |
| GET | `/api/workspaces/:id/video-intel/fetch/status/:jid` | `{status, result, error}` |
| POST | `/api/workspaces/:id/video-intel/videos/:vid/summary` | AI 摘要 |
| POST | `/api/workspaces/:id/video-intel/videos/:vid/breakdown` | AI 拆解 |
| POST | `/api/workspaces/:id/video-intel/videos/:vid/to-inspiration` | 转选题（写入现有 topics 流程） |
| GET | `/api/workspaces/:id/video-intel/cover/:vid` | 封面代理 |
| GET | `/api/workspaces/:id/video-intel/stream/:vid` | 视频流代理 |

采集适配器接口（统一内部模型）：

```ts
export interface VideoItem {
  aweme_id: string;
  source: 'hot_board' | 'keyword' | 'account' | 'url';
  account_id?: string | null;
  account_name?: string | null;
  keyword?: string | null;
  url?: string | null;
  cover_url: string;
  video_url: string;
  title: string;
  author: { nickname: string; unique_id: string; sec_uid: string; followers: number; avatar_url: string };
  stats: { plays: number; likes: number; comments: number; shares: number; collects: number };
  duration?: number | null;
  hashtags: string[];
  fetched_at: string;
}
export interface CollectorAdapter {
  fetchHotBoard(max: number): Promise<VideoItem[]>;
  fetchByKeywords(kws: string[], max: number): Promise<VideoItem[]>;
  fetchByAccounts(ids: string[], max: number): Promise<VideoItem[]>;
  fetchByUrl(url: string): Promise<VideoItem>;
}
```

三个实现：`UpstreamApiAdapter`（路径 A）、`SelfCollectAdapter`（路径 B）、`OpenApiAdapter`（路径 C），通过配置切换或并存。

复用现有能力：
- AI 后处理直接调现有 `AiService`（`apps/api/src/common/ai.service.ts`，已支持 `OPENAI_BASE_URL`/`OPENAI_API_KEY`/`OPENAI_MODEL`，默认 `doubao-seed-2-1-pro-260915`），给它加 `summary`/`breakdown` 的 prompt 模板即可。
- 转灵感/写稿复用 `SourcesService` 和 `WritingService`，避免重复造轮子。
- 计费可复用 `BillingService`，采集按请求次数、AI 处理按次计入 `PRICES`（`apps/api/src/common/pricing.ts`）。

### 6.5 前端改造（`apps/web/app/pages/sources.vue`）

- 在现有平台 Tab 旁增加「视频情报」入口，复用 `useApi` composable。
- 四个采集 Tab + 关键词/账号管理弹窗 + 卡片列表（封面、标题、作者、四指标、AI 摘要/拆解按钮）。
- 异步任务轮询：`setInterval` 调 `/fetch/status/:jid`，done 后刷新 feed。
- 封面/视频走后端代理路径，前端不直接引用抖音 CDN。
- 「转灵感」按钮跳 `/writing?topic=<拆解出的选题>`，接上现有写稿链路。

### 6.6 分阶段落地

| 阶段 | 目标 | 产出 |
|---|---|---|
| P0（1~2 天） | 打样验证 | 路径 A 适配器 + 新表 + feed 接口 + 简单列表页，跑通「抓取→入库→展示」 |
| P1（3~5 天） | AI 后处理 | 摘要/拆解/转灵感，复用 AiService 与 WritingService |
| P2（1~2 周） | 数据自主 | 路径 B 自建采集器（ego lite/Playwright），替换上游依赖；加 10 分钟去重与 max_items 限流 |
| P3（按需） | 官方数据 | 路径 C 接入抖音开放平台，补自有账号播放量/粉丝数，用于复盘 |
| P4 | 产品化 | 计费接入、任务中心、错误重试、数据导出 |

---

## 6.5 P0 已落地实现记录（2026-12-12 完成并验证）

> 方案已真正接进 `metadream-media` 并跑通：`pnpm dev` 后 API :3001 / Web :3000 同时启动，video-intel 全套接口与前端「视频情报」Tab 可用。以下为实际改动清单与验证结果。

### 已改动文件

| 文件 | 改动 |
|---|---|
| `apps/api/src/storage/storage.service.ts` | SCHEMA 追加 4 张表：`video_intel`（36 字段 + `idx_video_intel_aweme` 唯一索引 + `idx_video_intel_ws` 索引）、`video_intel_keywords`、`video_intel_accounts`、`video_intel_jobs`。不碰现有 `sources` 表。 |
| `apps/api/src/video-intel/video-intel.adapter.ts` | 新增。定义 `VideoSource` / `VideoItem` / `CollectorAdapter`；`SeedFixtureAdapter`（默认，读 `data/video-intel-seed.json`，即调研时抓的真实 feed 快照）；`UpstreamApiAdapter`（配 `VIDEO_INTEL_UPSTREAM_URL` + `VIDEO_INTEL_UPSTREAM_TOKEN` 后启用，POST + 轮询任务）。 |
| `apps/api/src/video-intel/video-intel.service.ts` | 新增。构造期选 adapter；`implements OnModuleInit`，在 `onModuleInit()` 里做种子落库（避开 `StorageService` 未初始化问题）；提供 feed / 四种 fetch / job 状态 / 关键词与账号增删 / summary / breakdown / toInspiration / cover。 |
| `apps/api/src/video-intel/video-intel.controller.ts` | 新增。`@Controller('workspaces/:id/video-intel')`，14 条路由。 |
| `apps/api/src/video-intel/video-intel.module.ts` | 新增。imports `[TasksModule]`，注册 service 与两个 adapter。 |
| `apps/api/src/app.module.ts` | 注册 `VideoIntelModule`。 |
| `apps/api/data/video-intel-seed.json` | 从 `_recon_ai_shunchi/_video-intel_feed.json` 复制，65KB，含热榜 10 / 关键词 2 组各 10 / 账号 6 / 关键词 2 / 对标账号 3。 |
| `apps/web/app/pages/sources.vue` | Tab 栏新增「视频情报」；四个子视图（今日热榜/关键词/账号作品/链接解析）、四个采集入口、任务状态提示、视频卡片（封面/标题/点赞评论粉丝）、摘要/拆解详情抽屉、转选题按钮。 |

### 接口清单（均已实测）

```
GET  /api/workspaces/:id/video-intel/feed
POST /api/workspaces/:id/video-intel/fetch/hot-board      { max_items }
POST /api/workspaces/:id/video-intel/fetch/keywords       { keywords: [], max_items }
POST /api/workspaces/:id/video-intel/fetch/accounts       { account_ids: [], max_items }
POST /api/workspaces/:id/video-intel/fetch/url            { url }
GET  /api/workspaces/:id/video-intel/fetch/status/:jid
POST /api/workspaces/:id/video-intel/keywords             { keyword, category?, enabled? }
PATCH/DELETE /api/workspaces/:id/video-intel/keywords/:kid
POST /api/workspaces/:id/video-intel/accounts             { name, url?, external_uid?, followers? }
DELETE /api/workspaces/:id/video-intel/accounts/:aid
POST /api/workspaces/:id/video-intel/videos/:vid/summary
POST /api/workspaces/:id/video-intel/videos/:vid/breakdown
POST /api/workspaces/:id/video-intel/videos/:vid/to-inspiration
GET  /api/workspaces/:id/video-intel/cover/:vid
```

### 验证结果（2026-12-12 10:08，workspace `f4a0b135053e435cbc28156140a8c8a2`）

- 构建：`npx tsc -p tsconfig.json --noEmit` 通过（EXIT 0）；`pnpm dev` 下 Nest 全部模块加载成功、14 条 video-intel 路由全部映射、SQLite 就绪。
- 修复记录：首版在构造函数里调 `ensureSeedMeta()` 报 `TypeError: Cannot read properties of undefined (reading 'prepare')`（StorageService 的 `onModuleInit` 尚未执行），改为 `implements OnModuleInit` 后解决。
- `GET feed`：`adapter=seed_fixture`，hot_board 10 / keyword_groups（企业工作台 9、AI 自动化 9）/ accounts_videos 6 / keywords 2 / accounts 3，共 34 条。
- 采集链路：`POST fetch/hot-board {"max_items":5}` → `{"job_id":…}` → 轮询 `fetch/status/:jid` 返回 `status:"done", result:{added:0,total:34}`（种子去重正常）。
- AI 增强：对首条视频 `POST summary` / `breakdown` 正常返回（无 DeepSeek key 时用【演示摘要】/【演示拆解】模板兜底）；`POST to-inspiration` 返回 `content_id`，已写入 `contents` 表（`mode='inspiration'`）。
- 前端：`GET /sources` HTTP 200；ego lite 实测点击「视频情报」Tab 后卡片列表、封面、摘要/拆解详情抽屉、生成按钮全部正常渲染，详情区显示真实视频数据（标题、点赞 7.4 万、评论 1406 等）。
- UI 截图：`docs/video-intel-ui.png`。

### 当前适配器状态与切换

- 默认 `seed_fixture`（离线演示，零外部依赖），来源为调研时的真实抓取快照 —— 项目开箱即可看到视频情报。
- 接目标站上游：设置环境变量 `VIDEO_INTEL_UPSTREAM_URL`（形如 `https://ai.shunchi.vip/api/v1`）与 `VIDEO_INTEL_UPSTREAM_TOKEN`，重启后 adapter 自动切换为 `upstream_api`，走路径 A。
- 接自建采集（路径 B）：实现 `CollectorAdapter` 接口替换 adapter 注册即可，其余 service/controller/前端不变。

---

## 7. 风险与注意事项

1. **上游依赖风险（路径 A）**：目标站 token 属对方账号，需对方明确授权；接口无 SLA，随时可能变更或不可用。仅建议用于 POC。
2. **采集稳定性（路径 B）**：抖音 web 端有登录态、滑块、签名参数与反爬，需持续维护；务必做限速与去重，避免账号/IP 风险。
3. **官方权限（路径 C）**：`video.list` 需要申请 scope 且只覆盖授权账号自有数据，无法替代热榜/关键词发现。
4. **数据字段缺失**：第三方采集的 `plays`、`follower_count` 大量为 0，做「低粉爆款」判断时（`SourcesService.isLowFans()` 依赖 `fans`、`likes`）要容忍缺失或走官方数据兜底。
5. **鉴权隔离**：`video-intel/*` 必须挂在 workspace 维度下，复用现有鉴权，避免跨workspace 数据串用。
6. **封面/视频代理**：后端代理要对 `cover_url`/`video_url` 做白名单或有效期内重取，避免签名过期导致 403。

---

## 8. 附录：关键接口与证据文件

- 目标站前端 bundle：`_recon_ai_shunchi/app.js`（本地已下载，1.5M）
- 实测接口响应：`_recon_ai_shunchi/_video-intel_feed.json`、`_settings_status.json`、`_analytics_overview.json` 等
- 首页截图：`_recon_ai_shunchi/home.png`
- 抖音开放平台文档：
  - [查询授权账号视频列表](https://open.douyin.com/platform/resource/docs/openapi/video-management/douyin/search-video/account-video-list/)（scope `video.list`，`GET /video/list/`，返回 `play_count`）
  - [视频数据接入方案](https://developer.open-douyin.com/docs/resource/zh-CN/dop/ability/open-data/video-data-solution)
- 现有项目关键文件：
  - `metadream-media/apps/api/src/app.module.ts`（模块注册）
  - `metadream-media/apps/api/src/storage/storage.service.ts`（表结构）
  - `metadream-media/apps/api/src/sources/sources.service.ts`（现有采集与低粉爆款规则）
  - `metadream-media/apps/api/src/common/ai.service.ts`（AI 调用）
  - `metadream-media/apps/api/src/common/pricing.ts`（计费）
  - `metadream-media/apps/web/app/pages/sources.vue`（选题页）
  - `metadream-media/docs/TECH.md`（技术设计）
