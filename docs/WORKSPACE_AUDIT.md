# 多工作台（Workspace）隔离审计报告

> 审计对象：`metadream-media`（`apps/api` NestJS + `node:sqlite`，`apps/web` Nuxt 4 `ssr: false`）
> 审计方式：静态代码审计 + 运行期数据库抽样（`apps/api/data/app.db`，含 2 个工作台的真实数据）
> 审计范围：数据层、接口层、前端层、工作台级配置、新建流程、生命周期管理
> 结论依据：全部结论均标注 `path:line`。无法从代码中确证的，标注「未发现」。

---

## 一、结论摘要

**一句话结论**：多工作台在**数据表结构**上基本铺好了，但在**读写边界、配置维度、前端状态、生命周期**四个层面都没有真正落地。用户「新建工作台后界面没变化、规则不像按工作台配置」的反馈是准确的，且根因不止一个——是 6 个独立缺陷叠加的结果。

| 能力 | 现状 | 差距 |
|---|---|---|
| 工作台 CRUD | 只有 `GET /workspaces`、`POST /workspaces`（`apps/api/src/workspaces/workspaces.controller.ts:8-12`） | **无删除、无独立重命名、无复制**；重命名只能借 `PUT /:id/profile` 顺带改（`apps/api/src/workspaces/workspaces.service.ts:80-89`） |
| 表结构隔离 | 26 张表中 16 张带 `workspace_id` 列 | 承载工作台级语义的 `invites` 无该列（`apps/api/src/storage/storage.service.ts:231-240`），但代码按该列读写 → 运行期 SQL 必然失败（`apps/api/src/settings/settings.controller.ts:93,100`） |
| 列表类接口隔离 | `sources`/`contents`/`jobs`/`review_accounts`/`cover_projects`/`repurpose_outputs`/`video_intel*` 的 **list** 全部带 `workspace_id` 过滤 | — |
| 详情类接口隔离 | **全部失守**：`sources.detail`、`contents.detail`、`jobs.detail`、`repurpose.detail`、`review.posts` 等只按主键 `id` 查（详见第三节） | 拿到任意 id 即可跨工作台读写；共 **13 处** |
| 积分与账本 | `balances` 是用户级（`storage.service.ts:60-65`），`ledger` 有 `workspace_id` 列却从不按它写 | `charge`/`refund` 硬编码 `DEMO_WORKSPACE_ID`（`apps/api/src/billing/billing.service.ts:168,190`）；`ledger()` 查询不按 ws 过滤（`billing.service.ts:204-205`）→ 所有工作台共用一本账 |
| 模型连接 | 硬编码返回、`saveModel` 直接 `return` 不落库（`workspaces.service.ts:175-183`） | 完全无持久化，更谈不上按工作台 |
| 工作台配色 | **唯一真正隔离并生效的配置**：`profiles.theme` → `usePalette` watch（`apps/web/app/composables/useTheme.ts:85-90`） | — |
| 切换工作台 | 只改内存 ref（`apps/web/app/components/AppSidebar.vue:196-204`），URL 不变 | 已挂载页面靠 `watch` 被动重载，覆盖 8/12 页；对话框/表单内状态不重置 |
| 刷新后保持 | **丢失**。`useState('workspace')` 无持久化（`apps/web/app/composables/useSession.ts:1`），刷新被 `/auth/me` 覆盖为「最早创建的工作台」（`apps/api/src/auth/auth.service.ts:17-20`） | 用户切到工作台 B，刷新即回工作台 A |
| 新建工作台初始化 | 只插 4 张表（`workspaces`/`members`/`profiles`/`editorial_profiles`，`workspaces.service.ts:20-39`） | **无模板/预置概念**；采集种子数据被硬编码写进 demo 工作台（`apps/api/src/video-intel/video-intel.service.ts:53,74,115`），新工作台永远空 |
| 工作台内统计 | **不存在**。无 `GET /workspaces/:id/stats` | 无法在工作台列表/切换器上显示「素材 12 · 稿件 3 · 任务 5」 |
| 越权防护 | **无任何 Guard**（`apps/api/src/auth/auth.module.ts:5` 只注册 controller/service，全项目 grep `UseGuards` 无命中） | `assert()` 只校验工作台存在，不校验归属（`workspaces.service.ts:43-47`） |

### 用户反馈的三条直接归因

1. **「界面看起来没变化」** → `AppSidebar.vue:196-204` 的 `onSwitch` 只做 `workspace.value = found`，不导航、不改 URL、不触发整页重载。`billing`/`referral`/`styles` 三个页面**根本没有** `watch(workspace.id)`，切过去数据纹丝不动。
2. **「规则不像是按工作台重新配置的」** → 只有 `profiles` + `editorial_profiles` 两张表按 ws 存配置；采集平台、单价、复盘权重、封面模板、默认模型、保留天数全部写死在代码里（第五节清单共 24 项）。
3. **「刷新就回去了」** → `layouts/default.vue:159-163` 每次挂载都用 `/auth/me` 覆盖 `workspace`，而 `auth.service.ts:17-20` 的 SQL 是 `ORDER BY w.created_at LIMIT 1`，永远返回最早那个。

---

## 二、数据层审计

### 2.1 表清单（`apps/api/src/storage/storage.service.ts`）

**共 26 张表。带 `workspace_id`：16 张。不带：10 张。**

#### 带 `workspace_id` 列（16 张）

| # | 表名 | 定义行 | `workspace_id` 行 | 语义层级 | 风险 |
|---|---|---|---|---|---|
| 1 | `members` | L27 | L29 | 工作台↔用户 | 低。`removeMember` 的 DELETE 未带 ws（`workspaces.service.ts:171`），但有前置校验兜底 |
| 2 | `profiles` | L34 | L35（PRIMARY KEY） | 工作台配置 | 低。读写均按 ws（`workspaces.service.ts:51,68`） |
| 3 | `editorial_profiles` | L47 | L48（PRIMARY KEY） | 工作台配置 | 低。读写均按 ws（`workspaces.service.ts:95,115-119`） |
| 4 | `ledger` | L67 | L70 | **用户级账目** | **高。列存在但写入恒为 demo ws（`billing.service.ts:168,190`），查询不过滤（`:204-205`）** |
| 5 | `sources` | L131 | L133 | 工作台素材 | **高。list 隔离，detail/toggleSave/extract 不过滤（`sources.service.ts:100,128,155`）** |
| 6 | `contents` | L149 | L151 | 工作台稿件 | **高。detail/saveRevision 不过滤（`writing.service.ts:61,77,80`）** |
| 7 | `jobs` | L163 | L165 | 工作台任务 | **高。detail/cancel 不过滤（`jobs.service.ts:93,99,111`）** |
| 8 | `review_accounts` | L178 | L180 | 工作台复盘账号 | **高。removeAccount/importPosts/posts 不过滤（`review.service.ts:51-52,57,79`）** |
| 9 | `review_posts` | L187 | L190 | 工作台复盘作品 | 中。写入用 `acc.workspace_id`（`review.service.ts:64`），但账号归属可跨 ws 取到 |
| 10 | `cover_projects` | L201 | L203 | 工作台封面项目 | 低。list 与 INSERT 均带 ws（`cover.service.ts:22,77-79`）；但无 detail 接口 |
| 11 | `repurpose_outputs` | L209 | L211 | 工作台一稿多吃 | **高。detail/saveTheme 不过滤（`repurpose.service.ts:47,134`）** |
| 12 | `ip_materials` | L242 | L244 | 工作台 IP 素材 | 低。读写均带 ws（`settings.controller.ts:14,27`） |
| 13 | `video_intel` | L251 | L253 | 工作台视频情报 | 低。全链路带 ws，且有 `idx_video_intel_ws`（L282）与 `UNIQUE(workspace_id,aweme_id)`（L283） |
| 14 | `video_intel_keywords` | L285 | L287 | 工作台采集词 | 低。但**种子只灌 demo ws**（`video-intel.service.ts:74-81`） |
| 15 | `video_intel_accounts` | L294 | L296 | 工作台对标账号 | 低。同上（`video-intel.service.ts:83-90`） |
| 16 | `video_intel_jobs` | L306 | L308 | 工作台采集任务 | **未使用**。全项目仅 schema 定义处出现（grep 仅命中 `storage.service.ts:306`），无任何读写 |

#### 不带 `workspace_id` 列（10 张）

| # | 表名 | 定义行 | 语义层级 | 判定 |
|---|---|---|---|---|
| 1 | `users` | L10 | 用户 | ✅ 合理，全局 |
| 2 | `workspaces` | L18 | 工作台自身 | ✅ 合理 |
| 3 | `balances` | L60 | 用户积分/会员 | ✅ 合理（积分是账户级预付）——但**记账必须按 ws 分**，见 #5 |
| 4 | `products` | L79 | 平台商品 | ✅ 合理，全局 |
| 5 | `orders` | L92 | 用户订单 | ✅ 合理 |
| 6 | `referral_codes` | L103 | 用户邀请码 | ✅ 合理 |
| 7 | `referrals` | L109 | 邀请关系 | ✅ 合理 |
| 8 | `commissions` | L118 | 佣金 | ✅ 合理 |
| 9 | `announcements` | L223 | 平台公告 | ✅ 合理，全局 |
| 10 | `invites` | L231 | **工作台邀请码** | ❌ **隔离漏洞**：语义上是「本空间的邀请码」（`apps/web/app/pages/settings.vue:116` 文案「新用户须先凭邀请码注册，再由拥有者按邮箱加入本空间」），但表无 `workspace_id` 列，而代码按该列读写 |

### 2.2 `invites` 表：schema 与代码的直接冲突（可复现）

```ts
// apps/api/src/storage/storage.service.ts:231-240 —— 8 列，无 workspace_id
CREATE TABLE IF NOT EXISTS invites (
  id TEXT PRIMARY KEY, label TEXT, email TEXT,
  max_uses INTEGER, used INTEGER DEFAULT 0,
  expires_days INTEGER, revoked INTEGER DEFAULT 0, created_at TEXT
);
```

```ts
// apps/api/src/settings/settings.controller.ts:93
return this.db.all('SELECT * FROM invites WHERE workspace_id=? ORDER BY created_at DESC', id);
// apps/api/src/settings/settings.controller.ts:100
'INSERT INTO invites (id,workspace_id,label,email,max_uses,used,expires_days,revoked,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
```

运行期确认（`sqlite3 apps/api/data/app.db "PRAGMA table_info(invites)"`）：

```
0|id|TEXT  1|label|TEXT  2|email|TEXT  3|max_uses|INTEGER
4|used|INTEGER  5|expires_days|INTEGER  6|revoked|INTEGER  7|created_at|TEXT
```

→ 8 列，无 `workspace_id`。`GET /api/workspaces/:id/invites` 会抛 `no such column: workspace_id`，`POST` 同。
该 tab 在前端被硬编码为「仅平台管理员可用」的静态文案（`apps/web/app/pages/settings.vue:144-147`），所以这个 500 一直被掩盖着没人发现。

### 2.3 运行期数据实证

```
workspaces:  f4a0b135053e435cbc28156140a8c8a2 | AI自媒体工作台 | AI自媒体  | plum
             f2cb22e1bb9c381a269d846db        | 测试赛道工作台 | 测试赛道工作台 | plum
                                                          ↑ track 被写成了 name
profiles:    f4a0b1... | 0 | 7 | [] | [] | 1000 | | plum | AI自媒体
             f2cb22... | 0 | 7 | [] | [] | 1000 | | plum | 测试赛道工作台   ← 同 bug
editorial_profiles: 两个工作台都是全空串（account_id / revision 均空）
sources:     f4a0b1... → 47 条    f2cb22... → 34 条
video_intel:            f4a0b1... → 57 条    f2cb22... → 0 条   ← 新工作台没有种子
video_intel_keywords:   f4a0b1... → 2 条     f2cb22... → 0 条
video_intel_accounts:   f4a0b1... → 3 条     f2cb22... → 0 条
ledger:                 f4a0b1... → 2 条     f2cb22... → 0 条
contents / jobs / review_* / cover_projects / repurpose_outputs / ip_materials: 均 0 条
```

`track` 被写成 `name` 的证据在 `apps/api/src/workspaces/workspaces.service.ts:21-29`：

```ts
'INSERT INTO workspaces (id,name,track,theme,owner_id,created_at) VALUES (?,?,?,?,?,?)',
id,     // id
name,   // name
name,   // track  ← 第 3 个占位符应为赛道，实际传了 name
'plum',
DEMO_USER_ID,
now(),
```

---

## 三、接口层审计

### 3.1 全量接口隔离矩阵

图例：✅ 正确按 ws 过滤 ｜ ❌ 无 ws 过滤（跨工作台可读写）｜ ⚪ 全局/用户级（无需 ws）｜ 🅿️ 纯桩（返回常量）

#### workspaces（`apps/api/src/workspaces/workspaces.controller.ts`）

| 方法 | 路径 | 行 | 隔离 | 问题位置 |
|---|---|---|---|---|
| GET | `/workspaces` | L8-9 | ✅ | `service.ts:11` 按 `m.user_id` 过滤 |
| POST | `/workspaces` | L11-12 | ✅ | 但只初始化 4 张表，`service.ts:20-39` |
| GET | `/:id/profile` | L14-15 | ✅ | `service.ts:51` |
| PUT | `/:id/profile` | L17-18 | ✅ | `service.ts:68`；顺带 UPDATE `workspaces` L80-89 |
| GET | `/:id/editorial-profile` | L20-21 | ✅ | `service.ts:95` |
| PUT | `/:id/editorial-profile` | L23-24 | ✅ | `service.ts:115-119` |
| GET | `/:id/members` | L26-27 | ✅ | `service.ts:136` 左右 |
| PUT | `/:id/members` | L29-30 | ✅ | — |
| DELETE | `/:id/members/:mid` | L32-33 | ⚠️ | 查带 ws（`service.ts:169`），**删不带**（`service.ts:171`）——有 owner 校验兜底 |
| GET | `/:id/model` | L35-36 | 🅿️ | **`service.ts:175-178` 硬编码返回 `doubao-seed-2-1-pro-260915`，与 id 无关** |
| PUT | `/:id/model` | L38-39 | 🅿️ | **`service.ts:180-183` 直接 `return`，不落库** |
| GET | `/:id/receipts` | L41-42 | ✅ | `service.ts:187-190` |
| — | **DELETE `/:id`** | — | **缺失** | 无删除工作台接口 |
| — | **PUT `/:id`（重命名）** | — | **缺失** | 只能借 profile 接口 |
| — | **GET `/:id/stats`** | — | **缺失** | 无工作台级统计 |

#### sources（`apps/api/src/sources/sources.controller.ts`）

| 方法 | 路径 | 行 | 隔离 | 问题位置 |
|---|---|---|---|---|
| GET | `/workspaces/:id/sources` | L8-9 | ✅ | `service.ts:56-76` |
| GET | `.../sources/stats` | L11-12 | ✅ | `service.ts:78-93` |
| POST | `.../sources` | L14-15 | ✅ | `service.ts:105-124` |
| GET | `.../sources/:sid` | L17-18 | ❌ | **controller 丢弃 `id`，`detail(@Param('sid'))` → `service.ts:100` `WHERE id = ?`** |
| POST | `.../sources/:sid/save` | L20-21 | ❌ | **`toggleSave(sid)` → `service.ts:128` `UPDATE sources SET saved=? WHERE id=?`** |
| POST | `.../sources/:sid/extract/quote` | L23-24 | ⚪ | 纯计价 |
| POST | `.../sources/:sid/extract` | L26-29 | ❌ | 传了 `id` 给 enqueue（✅），但 `service.ts:137` `this.detail(id)` 取源无 ws、`service.ts:155` UPDATE 无 ws |
| POST | `.../sources/topics/quote` | L31-32 | ⚪ | 纯计价 |
| POST | `.../sources/topics` | L34-35 | ✅ | `service.ts:166-196` |
| POST | `.../sources/collect/quote` | L37-38 | ⚪ | 纯计价 |
| POST | `.../sources/collect` | L40-41 | ⚠️ | 任务带 ws（`service.ts:205-206`），但 **`service.ts:204` `charge('collection', ..., q.credits)` 未传 ws** |

#### writing（`apps/api/src/writing/writing.controller.ts`）

| 方法 | 路径 | 行 | 隔离 | 问题位置 |
|---|---|---|---|---|
| POST | `/workspaces/:id/writing/quote` | L8-9 | ⚪ | 纯计价 |
| POST | `/workspaces/:id/writing` | L11-12 | ⚠️ | INSERT 带 ws（`service.ts:144-147`）、job 带 ws（`:115-116`），但 **`service.ts:107-111` `charge(...)` 无 ws**；`service.ts:101` 原稿查询 `WHERE id = ?` 无 ws |
| GET | `/workspaces/:id/contents` | L14-15 | ✅ | `service.ts:47` |
| GET | `/workspaces/:id/contents/:cid` | L17-18 | ❌ | **`detail(cid)` → `service.ts:61` `WHERE id = ?`** |
| POST | `/workspaces/:id/contents/:cid/revisions` | L20-21 | ❌ | **`saveRevision(cid)` → `service.ts:77` 查 + `:80` `UPDATE ... WHERE id=?`** |

#### tasks / jobs（`apps/api/src/tasks/tasks.controller.ts`）

| 方法 | 路径 | 行 | 隔离 | 问题位置 |
|---|---|---|---|---|
| GET | `/workspaces/:id/jobs` | L8-9 | ✅ | `jobs.service.ts:128-130` |
| GET | `/workspaces/:id/jobs/:jid` | L11-12 | ❌ | **`detail(jid)` → `jobs.service.ts:111` `WHERE id = ?`** |
| POST | `/workspaces/:id/jobs/:jid/cancel` | L14-15 | ❌ | **`cancel(jid)` → `jobs.service.ts:93` 查 + `:99` UPDATE，均无 ws；退分还写进 demo ws（`billing.service.ts:190`）** |

#### settings（`apps/api/src/settings/settings.controller.ts`）

| 方法 | 路径 | 行 | 隔离 | 问题位置 |
|---|---|---|---|---|
| GET | `/workspaces/:id/style-intake` | L12-20 | ✅ | L14 带 ws；但 L17 `LIMIT 0` 恒空、L18 `profile` 硬编码空串 |
| POST | `/workspaces/:id/style-intake` | L22-53 | ✅ | L27 带 ws；L44-51 的 `fields` 是**按文本长度/正则现编的假分析**，不落库 |
| GET | `/workspaces/:id/demands` | L55-58 | 🅿️ | `return []` |
| POST | `/workspaces/:id/demands` | L60-61 | 🅿️ | 不落库，回显 body |
| GET | `/workspaces/:id/derivatives` | L63-64 | 🅿️ | `return []` |
| GET | `/workspaces/:id/packages` | L66-67 | 🅿️ | `return []` |
| GET | `/workspaces/:id/productions` | L69-70 | 🅿️ | `return []` |
| GET | `/workspaces/:id/personal-ip` | L72-75 | 🅿️ | 硬编码 `{configured:false}` |
| GET | `/workspaces/:id/visual-studio/projects` | L77-78 | 🅿️ | `return []` |
| GET | `/workspaces/:id/visual-studio/cover-config` | L80-81 | 🅿️ | 硬编码空数组 |
| GET | `/workspaces/:id/douyin-sync/readiness` | L83-86 | 🅿️ | 硬编码 `{ready:false}` |
| GET | `/workspaces/:id/review-accounts/creator-snapshots` | L88-89 | 🅿️ | `return []` |
| GET | `/workspaces/:id/invites` | L91-94 | ❌ | **表无 `workspace_id` 列 → SQL 直接报错** |
| POST | `/workspaces/:id/invites` | L96-112 | ❌ | **同上，INSERT 引用不存在的列** |
| DELETE | `/workspaces/:id/invites/:iid` | L114-118 | ❌ | `UPDATE invites SET revoked=1 WHERE id=?`，无 ws |
| GET | `/workspaces/:id/announcements` | L120-123 | ⚪ | 全局表，无过滤（合理，但被前端用 `?? 'any'` 兜底，见 `layouts/default.vue:165`） |
| GET | `/workspaces/:id/help` | L125-128 | 🅿️ | 返回全局常量 `HELP`（L131-222），与 id 无关 |

#### review（`apps/api/src/review/review.controller.ts`）

| 方法 | 路径 | 行 | 隔离 | 问题位置 |
|---|---|---|---|---|
| GET | `/workspaces/:id/review-accounts` | L8-9 | ✅ | `service.ts:22` |
| POST | `/workspaces/:id/review-accounts` | L11-12 | ✅ | `service.ts:39` |
| DELETE | `/workspaces/:id/review-accounts/:aid` | L14-15 | ❌ | **`removeAccount(aid)` → `service.ts:51-52` 两条 DELETE 均无 ws，连级联删作品都能跨 ws** |
| GET | `/workspaces/:id/review-accounts/:aid/posts` | L17-18 | ❌ | **`posts(aid)` → `service.ts:79` `WHERE account_id=?`** |
| POST | `/workspaces/:id/review-accounts/:aid/import` | L20-23 | ❌ | **`importPosts(aid)` → `service.ts:57` 查账号无 ws，写入用 `acc.workspace_id`（`:64`）→ 可往别人工作台灌数据** |
| GET | `/workspaces/:id/review-metrics` | L25-28 | ✅ | `service.ts:112-173` 先取本 ws 账号再聚合 |
| GET | `/workspaces/:id/review-calendar` | L30-33 | ✅ | `service.ts:175-194` |
| GET | `/workspaces/:id/review-accounts/plans` | L35-36 | ✅ | `service.ts:200-202` 返回 `[]` |

#### cover（`apps/api/src/cover/cover.controller.ts`）

| 方法 | 路径 | 行 | 隔离 | 问题位置 |
|---|---|---|---|---|
| GET | `/workspaces/:id/video-covers` | L8-9 | ✅ | `service.ts:21-41` |
| POST | `/workspaces/:id/video-covers/titles` | L11-12 | ⚪ | 纯 AI 调用 |
| POST | `/workspaces/:id/video-covers/quote` | L14-15 | ⚪ | 纯计价 |
| POST | `/workspaces/:id/video-covers` | L17-18 | ⚠️ | INSERT 带 ws（`service.ts:77-79`），但 **`service.ts:54` `charge('video_cover', ..., q.credits)` 无 ws** |
| GET | `/workspaces/:id/visual-studio/cover-portraits` | L20-21 | ✅ | `service.ts:90-92` 返回 `[]` |

#### repurpose（`apps/api/src/repurpose/repurpose.controller.ts`）

| 方法 | 路径 | 行 | 隔离 | 问题位置 |
|---|---|---|---|---|
| GET | `/workspaces/:id/repurpose` | L8-9 | ✅ | `service.ts:28-44` |
| POST | `/workspaces/:id/repurpose/quote` | L11-12 | ⚪ | 纯计价（但 xhs 分支 `service.ts:65-66` 算了 `cards` 却传 `images: 0`，少收钱） |
| POST | `/workspaces/:id/repurpose` | L14-15 | ❌ | **`service.ts:72` `SELECT * FROM contents WHERE id = ?` 无 ws → 可把别人工作台的稿件转成本工作台的产出**；`service.ts:75-80` charge 第 4 参传的是 `body.content_id` 不是 ws |
| GET | `/workspaces/:id/repurpose/:rid` | L17-18 | ❌ | **`detail(rid)` → `service.ts:47` `WHERE id = ?`** |
| POST | `/workspaces/:id/repurpose/:rid/theme` | L20-21 | ❌ | **`saveTheme(rid)` → `service.ts:134` `UPDATE ... WHERE id=?`** |
| GET | `/workspaces/:id/repurpose/:rid/preview` | L23-26 | ❌ | **`renderHtml(rid)` → `service.ts:140` 无 ws**（且前端硬编码 `localhost:3101`，见 `apps/web/app/pages/repurpose.vue:169`） |

#### billing（`apps/api/src/billing/billing.controller.ts`）—— 整套不认 workspace

| 方法 | 路径 | 行 | 隔离 | 问题位置 |
|---|---|---|---|---|
| GET | `/billing` | L8-9 | ❌ | **无 ws 参数**。`snapshot()` → `billing.service.ts:41-45` `WHERE user_id = ?` 无 ws 过滤 |
| POST | `/billing/quote` | L11-12 | ⚪ | 纯计价 |
| POST | `/billing/orders` | L14-15 | ⚪ | 用户级，合理 |
| GET | `/billing/orders/:id` | L17-18 | ⚪ | 用户级，合理 |
| POST | `/billing/orders/:id/pay` | L20-21 | ❌ | **`billing.service.ts:139` INSERT ledger 用 `DEMO_WORKSPACE_ID` 常量，充值永远记在 demo 工作台** |
| GET | `/billing/ledger` | L23-24 | ❌ | **`billing.service.ts:204-205` 只 `WHERE user_id=?`（+kind），无 ws** |

**→ 后果**：`apps/web/app/pages/tasks.vue:135` 的「积分消耗与退还」tab 用全局 `/billing`，切工作台后数字不变；`apps/web/app/pages/billing.vue:245` 的账本同理。

#### referral（`apps/api/src/referral/referral.controller.ts`）—— 用户级

| 方法 | 路径 | 行 | 隔离 | 说明 |
|---|---|---|---|---|
| GET | `/billing/referral` | L9-10 | ⚪ | 用户级，合理。但 `referral.service.ts:56` 硬编码旧域名 `https://gxai.sscps.cn/login?ref=`，与 MetaDream 品牌不符 |
| POST | `/billing/referral/bind` | L12-15 | ⚪ | 用户级，合理 |

#### video-intel（`apps/api/src/video-intel/video-intel.controller.ts`）—— **全项目隔离做得最好的模块**

全部 15 个接口（L9-57）均把 `@Param('id')` 透传给 service，service 内部 `feed`(`service.ts:207`)、`saveItems`(`:149-171`)、`startFetch`(`:228-229`)、`jobDetail`(`:288-298`)、`addKeyword`/`updateKeyword`/`deleteKeyword`/`addAccount`/`deleteAccount`(`:300-336`)、`video`(`:338-342`)、`summary`/`breakdown`/`toInspiration`(`:344-373`)、`coverRedirectUrl`(`:375-389`) 全部带 ws。✅

**唯一的破口在初始化，不在接口**：

```ts
// apps/api/src/video-intel/video-intel.service.ts:53
const r = this.saveItems('f4a0b135053e435cbc28156140a8c8a2', items, 'apify');
// apps/api/src/video-intel/video-intel.service.ts:74
const ws = 'f4a0b135053e435cbc28156140a8c8a2';
// apps/api/src/video-intel/video-intel.service.ts:115
const ws = 'f4a0b135053e435cbc28156140a8c8a2';
```

`ensureSeedMeta()`（L73-100）把种子关键词/账号/视频只灌进 demo 工作台；`onModuleInit()`（L42-71）把 Apify/上游抓到的真实数据也写死进 demo 工作台。**新工作台永远 0 条**——运行期数据已证实（`f2cb22... → video_intel 0 条`）。

#### auth（`apps/api/src/auth/auth.controller.ts`）

| 方法 | 路径 | 行 | 隔离 | 问题位置 |
|---|---|---|---|---|
| GET | `/auth/me` | L8-11 | ❌ | **`auth.service.ts:17-20` `ORDER BY w.created_at LIMIT 1` → 永远返回最早创建的工作台。这是刷新丢失的根因** |
| GET | `/auth/status` | L13-16 | ⚪ | — |
| POST | `/auth/login` | L18-21 | ⚪ | — |
| POST | `/auth/logout` | L23-26 | ⚪ | — |
| GET | `/auth/wechat/status` | L28-31 | ⚪ | — |

### 3.2 隔离漏洞汇总（13 处无 ws 过滤的读写）

| # | 位置 | 语句 | 后果 |
|---|---|---|---|
| 1 | `apps/api/src/sources/sources.service.ts:100` | `SELECT * FROM sources WHERE id = ?` | 跨 ws 读素材全文 |
| 2 | `apps/api/src/sources/sources.service.ts:128` | `UPDATE sources SET saved=? WHERE id=?` | 跨 ws 改收藏 |
| 3 | `apps/api/src/sources/sources.service.ts:155` | `UPDATE sources SET fulltext=? WHERE id=?` | 跨 ws 覆盖全文 |
| 4 | `apps/api/src/writing/writing.service.ts:61` | `SELECT * FROM contents WHERE id = ?` | 跨 ws 读稿件 |
| 5 | `apps/api/src/writing/writing.service.ts:77,80` | `SELECT/UPDATE contents ... WHERE id=?` | 跨 ws 改稿件/定稿 |
| 6 | `apps/api/src/writing/writing.service.ts:101` | `SELECT * FROM contents WHERE id = ?`（作为改写原稿） | 跨 ws 拿原稿改写 |
| 7 | `apps/api/src/tasks/jobs.service.ts:93,99,111` | `SELECT/UPDATE jobs ... WHERE id=?` | 跨 ws 读/取消任务 |
| 8 | `apps/api/src/review/review.service.ts:51-52` | `DELETE review_posts/review_accounts ... WHERE id=?` | 跨 ws 删账号及其作品 |
| 9 | `apps/api/src/review/review.service.ts:57` | `SELECT * FROM review_accounts WHERE id=?` | 跨 ws 导入作品（写入 `acc.workspace_id`） |
| 10 | `apps/api/src/review/review.service.ts:79` | `SELECT * FROM review_posts WHERE account_id=?` | 跨 ws 读复盘数据 |
| 11 | `apps/api/src/repurpose/repurpose.service.ts:47` | `SELECT * FROM repurpose_outputs WHERE id = ?` | 跨 ws 读产出 |
| 12 | `apps/api/src/repurpose/repurpose.service.ts:72` | `SELECT * FROM contents WHERE id = ?` | 跨 ws 拿稿件做一稿多吃 |
| 13 | `apps/api/src/repurpose/repurpose.service.ts:134` | `UPDATE repurpose_outputs SET theme=? WHERE id=?` | 跨 ws 改主题 |

加上 4 处**记账串台**：

| # | 位置 | 问题 |
|---|---|---|
| 14 | `apps/api/src/billing/billing.service.ts:168` | `charge` 写 ledger 用 `DEMO_WORKSPACE_ID` |
| 15 | `apps/api/src/billing/billing.service.ts:190` | `refund` 同上 |
| 16 | `apps/api/src/billing/billing.service.ts:139` | `payOrder` 同上 |
| 17 | `apps/api/src/billing/billing.service.ts:204-205` | `ledger()` 查询不过滤 ws |

以及 7 处**调用方未传 ws 给 charge**：`sources.service.ts:204`、`writing.service.ts:107-111`、`cover.service.ts:54`、`repurpose.service.ts:75-80`（传了 content_id 占位）、`jobs.service.ts:105`（经 refund）。

### 3.3 越权与鉴权

- **全项目无 Guard**：`apps/api/src/auth/auth.module.ts:5` 只注册 controller + service，`grep -rn "UseGuards|CanActivate" apps/api/src/` 无命中。
- `WorkspacesService.assert(id)`（`workspaces.service.ts:43-47`）只查 `workspaces` 表存在性，**不校验 `members` 归属**。
- 所有 service 硬编码 `DEMO_USER_ID`（`storage.service.ts:321`）—— 单用户演示态，多租户语义尚未建立。
- `main.ts:30` `new ValidationPipe({ whitelist: false })`：DTO 不裁剪未知字段，body 任意字段直通（`create(name)` 只有 name 一个形参，影响有限，但全局姿态不安全）。

---

## 四、前端层审计

### 4.1 切换工作台的真实行为链路

```
用户点 <select> 选项
  └─ AppSidebar.vue:34 @change="onSwitch"
      └─ AppSidebar.vue:196-204 onSwitch(e)
          ├─ value === '__new__' → navigateTo('/settings')   (L198)  ← 唯一有导航的分支
          └─ found = workspaces.value.find(...)              (L199)
              workspace.value = found                        (L201)  ← 只改内存 ref
              notify(`已切换到「${found.name}」`)              (L202)
```

**没有任何一行代码**：改 URL、`router.push`、`location.reload`、清空各页面缓存、触发全局 reload 事件。

所以切工作台后的实际表现完全取决于**每个页面自己有没有 `watch(() => workspace.value?.id, load)`**。

### 4.2 页面重载覆盖情况（12 个真实页面）

| 页面 | 有 `watch(workspace.id)` | 行号 | 切换后是否重载 |
|---|---|---|---|
| `today.vue` | ✅ | L128 | ✅ |
| `sources.vue` | ✅ | L474 | ✅（`load(); loadVideoIntel();`） |
| `writing.vue` | ✅ | L289 | ✅（`loadContents(); refreshQuote();`） |
| `cover.vue` | ✅ | L171 | ✅ |
| `repurpose.vue` | ✅ | L251 | ✅ |
| `publish.vue` | ✅ | L288 | ✅ |
| `tasks.vue` | ✅ | L149 | ⚠️ 部分：jobs 重载，但 L135 `GET /billing` 是全局账本，数字不变 |
| `settings.vue` | ✅ | L316 | ✅ |
| `billing.vue` | ❌ | — | **❌ 完全不重载**（`load()` 在 L242-252，`onMounted` 在 L275） |
| `referral.vue` | ❌ | — | ❌ 不重载（用户级，可接受） |
| `styles.vue` | ❌ | — | **❌ 且无 `load()`**：`style` 是纯内存 ref（L34），切工作台后仍显示上一个工作台的「风格分析」结果 |
| `help.vue` | ❌ | — | ❌ 不重载（静态文案，可接受） |
| `production.vue` | ❌ | — | 静态占位页，可接受 |
| `index.vue` / `library.vue` / `review.vue` / `angles.vue` | — | — | 纯重定向壳（`index.vue:8`、`library.vue:3`、`review.vue:3`、`angles.vue:3`），无状态 |

**8/12 覆盖，3 个有实质缺陷（billing / styles / tasks 的 billing 部分）。**

### 4.3 状态丢失点（3 个独立丢失路径）

**路径 A：刷新即丢（最严重）**

```ts
// apps/web/app/composables/useSession.ts:1
export const useWorkspace = () => useState<any>('workspace', () => null);
```
`useState` 是 Nuxt 的内存态，**无 localStorage / cookie / sessionStorage 持久化**。

```ts
// apps/web/app/layouts/default.vue:159-163
const session = await api.get<any>('/auth/me');
me.value = session.user;
workspace.value = session.workspace;   // ← 无条件覆盖
```

```ts
// apps/api/src/auth/auth.service.ts:17-20
'SELECT w.id,w.name,m.role FROM workspaces w JOIN members m ON m.workspace_id=w.id WHERE m.user_id=? ORDER BY w.created_at LIMIT 1'
```
→ 每次刷新都回到「最早创建的工作台」。运行期数据里 `f4a0b1...`（`2026-12-12T05:50:13Z`）早于 `f2cb22...`（`2026-12-12T10:41:51Z`），所以刷新永远回 `f4a0b1...`。

**路径 B：页面可能在 layout 之前挂载 → 兜底取错**

```ts
// apps/web/app/composables/useSession.ts:24-31
export const ensureWorkspace = async () => {
  const workspace = useWorkspace();
  if (workspace.value?.id) return workspace.value;
  const list = await api.get<any[]>('/workspaces');
  workspace.value = list?.[0] ?? null;   // ← 也取第一个
};
```
`/workspaces` 返回顺序是 `ORDER BY w.created_at`（`workspaces.service.ts:11`），`list[0]` 同样是最早的工作台。

**路径 C：对话框/表单内状态不重置**

`AppSidebar.vue` 切 ws 只动 `workspace`，不通知任何组件重置局部状态。典型：
- `styles.vue:34` `style` ref 保留上一个工作台的分析结果
- `writing.vue:184-196` 的 `draftText` / `pickedContent` 不清空（`watch` L289 只重载列表和报价）
- `sources.vue` 的筛选器（`typeFilter`/`sourceFilter`/`kindFilter`/`daysFilter`，L307-312）不重置

### 4.4 URL 不变带来的可观测问题

- 工作台不在 URL 里，**无法分享/收藏某个工作台的链接**，刷新即回默认。
- 浏览器前进/后退不感知工作台切换。
- `layouts/default.vue:148-151` 的 `watch(route.path)` 只做关导航 + 滚顶，与 ws 无关。
- `repurpose.vue:169` 的预览 `fetch('http://localhost:3101/api/...')` 绕过 `useApi` 的 `apiBase`（`nuxt.config.ts:30`），生产必失效——与 ws 无关但同属硬编码。

### 4.5 前端配置写死（与 ws 隔离相关的部分）

| 位置 | 内容 | 问题 |
|---|---|---|
| `apps/web/app/pages/settings.vue:174-179` | 4 套配色 `plum/blue/green/amber` | 后端只存 `theme` 字符串，选项清单写死在前端 |
| `apps/web/app/pages/repurpose.vue:113-119` | 5 套排版主题 + 色值 | 与后端 `repurpose.service.ts:12` 的 `THEMES` 重复维护 |
| `apps/web/app/pages/sources.vue:296-305` | 7 个平台筛选 | 与后端 `sources.service.ts:13` 的 `PLATFORMS` 重复 |
| `apps/web/app/pages/sources.vue:364` | 采集平台硬编码 `['douyin','xiaohongshu','wechat']` | 用户无法按工作台选平台 |
| `apps/web/app/pages/billing.vue:207-237` | 14 条价格文案 | 与 `pricing.ts` 双份维护，且 **AI 复盘前端写 15 / 后端 `pricing.ts:14` 是 8** |
| `apps/web/app/pages/billing.vue:160-195` | 5 个 sku 权益文案 | 应从 `products` 表渲染 |
| `apps/web/app/pages/referral.vue:123-129` | 5 档佣金金额 | 应从后端算 |
| `apps/web/app/pages/settings.vue:101` | 默认模型名 `doubao-seed-2-1-pro-260915` | 与 `workspaces.service.ts:177,182` 双写 |
| `apps/web/app/layouts/default.vue:105` | 文案「成稿里保留 30 天」 | 保留天数无对应配置项 |

### 4.6 配色是唯一真正跟着工作台走的东西

```ts
// apps/web/app/composables/useTheme.ts:85-90
watch(() => workspace.value?.theme, (next) => {
  if (next && next !== palette.value) apply(next);
});
```
`workspace.theme` 来自 `profiles.theme`（`workspaces.service.ts:59`），切 ws 时 `AppSidebar` 改了 `workspace.value`，这个 watch 就会触发 `apply()` 写到 `<html data-project-theme>`。**这也是用户觉得「只有颜色变了、别的都没变」的技术原因。**

顺带一个 bug：`usePalette().init()`（`useTheme.ts:65-74`）里
```ts
const fromWorkspace = (workspace.value?.theme as string) || 'plum';
let saved = localStorage.getItem('metadream-palette') ?? '';
apply(fromWorkspace || saved || 'plum');
```
`fromWorkspace` 恒为真（有 `|| 'plum'`），`saved` 永远走不到 → `localStorage['metadream-palette']` 是死代码。

---

## 五、缺失的工作台级配置清单

判定标准：**这项配置如果换一个工作台应该给出不同值，就属于工作台级配置。** 共 24 项，当前只有 2 项（`profiles` / `editorial_profiles`）真的按 ws 存。

| # | 配置项 | 现在写死在哪 | 应该存哪张表 | 影响 |
|---|---|---|---|---|
| 1 | 全部计费单价（14 个 kind） | `apps/api/src/common/pricing.ts:1-15` | `workspace_pricing`（ws, kind, credits） | 所有工作台同一套价，无法给不同赛道设不同价 |
| 2 | 会员写稿价 `MEMBER_PRICE = 2` | `apps/api/src/common/pricing.ts:19` | 同上 | 同上 |
| 3 | `topic_daily` 计价矛盾（PRICES 写 10，quote 返回 0） | `pricing.ts:6` vs `pricing.ts:121-122` | 同上（并修 bug） | 报价与价目表不一致 |
| 4 | AI 复盘价前后端不一致（后端 8 / 前端 15） | `pricing.ts:14` vs `apps/web/app/pages/billing.vue:233` | 同上 | 用户看到的价与实扣不符 |
| 5 | 复盘评分权重 | `apps/api/src/review/review.service.ts:8` | `workspace_settings.review_weights` | 不同赛道对「播放/涨粉/收藏」的重视程度不同，现在无法调 |
| 6 | 复盘分数缩放与分档（`12 + score*85`、80/45 阈值、`enough ≥ 3`） | `review.service.ts:86,94,107` | `workspace_settings.review_scaling` | 同上 |
| 7 | 5 套排版主题（后端） | `apps/api/src/repurpose/repurpose.service.ts:12` + palette `:143-149` | `workspace_themes` | 无法自定义品牌配色 |
| 8 | 5 套排版主题（前端色值） | `apps/web/app/pages/repurpose.vue:113-119` | 从 `/workspaces/:id/themes` 拉 | 双份维护，必然漂移 |
| 9 | 工作台配色 4 选项 | `apps/web/app/pages/settings.vue:174-179` | `workspace_settings.palette_options` | 选项清单不可扩展 |
| 10 | 封面默认画幅 `['3:4']` | `apps/api/src/cover/cover.service.ts:63-67` | `workspace_settings.cover_ratios` | 小红书/视频号默认画幅不同 |
| 11 | 封面 caption 模板 | `cover.service.ts:73` | `workspace_cover_templates` | 无法按工作台定义封面文案风格 |
| 12 | 采集平台清单（后端） | `apps/api/src/sources/sources.service.ts:13` | `workspace_settings.platforms` | 不同工作台做不同平台 |
| 13 | 采集种子标题（5 平台 13 条） | `sources.service.ts:16-31` | `workspace_seed_topics` 或模板 | 新工作台永远拿到同一批 AI 自媒体假数据 |
| 14 | 采集平台清单（前端筛选） | `apps/web/app/pages/sources.vue:296-305` | 从后端拉 | 双份维护 |
| 15 | 采集平台硬编码三平台 | `apps/web/app/pages/sources.vue:364` | 读配置 | 用户选不了平台 |
| 16 | 默认模型名 | `apps/api/src/common/ai.service.ts:41` + `workspaces.service.ts:177,182` + `settings.vue:101` | `workspace_model_config`（ws, base_url, model, api_key_enc） | **模型连接完全不落库**（`workspaces.service.ts:180-183` 直接 return） |
| 17 | AI base_url / api_key | `ai.service.ts:37-43` 读 `process.env` | 同上（加密存） | 全平台共用一把 key，无法按工作台隔离成本 |
| 18 | 每日生成限额 `limit: 5` | `apps/api/src/billing/billing.service.ts:60` | `workspace_settings.daily_limit` | 无法按工作台限流 |
| 19 | 稿件保留天数（文案称 30 天） | `apps/web/app/layouts/default.vue:105`；实际无清理逻辑，仅 `writing.service.ts:47` `LIMIT 100` | `workspace_settings.retention_days` + 定时清理 | 承诺了保留策略但没实现 |
| 20 | 每步 Skill 库 | `apps/api/src/common/ai.service.ts:11` 有 `skills?: string[]` 字段、`writing.service.ts:21,142` 透传，但 **`promptFor()`（`ai.service.ts:83-97`）根本没用 `skills`** | `workspace_skills`（ws, step, name, prompt_fragment） | Skill 库是个空壳，前端也没有任何 skill 入口（grep `skill` 在 `apps/web` 零命中） |
| 21 | 发布渠道开关 | 未发现（`apps/web/app/components/AppSidebar.vue:161` 的 `/production` 是 `disabled: true`） | `workspace_channels` | 无发布渠道概念 |
| 22 | 返佣费率 20%/10%、冻结 15 天、窗口 90 天 | `apps/api/src/referral/referral.service.ts:8-11` | 平台级可保留全局 | 可接受 |
| 23 | 返佣链接域名（旧域名 `gxai.sscps.cn`） | `referral.service.ts:56` | 平台配置 | 品牌不一致 |
| 24 | 帮助文案 `HELP`（9 目录 + 5 FAQ + 8 篇） | `apps/api/src/settings/settings.controller.ts:131-222` | 平台级可保留 | 可接受，但里面的计费描述与代码不一致 |

**结论**：真正需要「按工作台配置」的至少 19 项（#1-#21 去掉 #22-#24），当前实现 0 项（配色 `theme` 算半个，只影响强调色）。

---

## 六、新建工作台的现状与应有流程

### 6.1 现状：4 张表 + 零初始化

```ts
// apps/api/src/workspaces/workspaces.service.ts:17-41
create(name: string) {
  const id = Math.random().toString(16).slice(2) + Date.now().toString(16);
  this.db.tx(() => {
    this.db.run('INSERT INTO workspaces (...) VALUES (?,?,?,?,?,?)', id, name, name, 'plum', DEMO_USER_ID, now());  // L21-29（track=name bug）
    this.db.run('INSERT INTO members (...) VALUES (?,?,?,?)', ..., id, DEMO_USER_ID, 'owner');                      // L30-36
    this.db.run('INSERT INTO profiles (workspace_id, track) VALUES (?,?)', id, name);                                // L37
    this.db.run('INSERT INTO editorial_profiles (workspace_id) VALUES (?)', id);                                     // L38
  });
  return { id, name, role: 'owner' };                                                                                // L40
}
```

插入的 4 张表：`workspaces`、`members`、`profiles`、`editorial_profiles`。

**没有初始化的**（对照第二节表清单）：

| 表 | 新工作台状态 | 期望 |
|---|---|---|
| `sources` | 0 条 | 靠 `ensureSeed(workspaceId)` 懒加载（`sources.service.ts:257-288`）——**这个做对了**，运行期证实新 ws 有 34 条 |
| `video_intel` | **0 条** | ❌ 种子写死 demo ws（`video-intel.service.ts:74`），不懒加载 |
| `video_intel_keywords` | **0 条** | ❌ 同上（`:75-81`） |
| `video_intel_accounts` | **0 条** | ❌ 同上（`:83-90`） |
| `contents` | 0 条 | 正常（用户自己写） |
| `jobs` | 0 条 | 正常 |
| `review_accounts` | 0 条 | 正常（用户自己绑） |
| `cover_projects` | 0 条 | 正常 |
| `repurpose_outputs` | 0 条 | 正常 |
| `ip_materials` | 0 条 | 正常 |
| `ledger` | 0 条 | ❌ 后续所有记账仍写进 demo ws（`billing.service.ts:168`） |
| `invites` | 不可用 | ❌ 表无 ws 列 |

### 6.2 没有「模板 / 预置」概念

全项目 grep `template`/`preset`/`template_id` 在 `apps/api/src` 里只命中 AI prompt 模板（`ai.service.ts:99` `template()`）与 `repurpose` 的排版主题，**没有任何「工作台模板」的数据结构或代码路径**。

具体缺失：
- 无 `workspace_templates` 表
- 无 `POST /workspaces { template_id }` 参数（`workspaces.controller.ts:12` 只接 `{ name }`）
- 无「从现有工作台复制配置」的能力
- 无行业预置（如「AI 自媒体」「美妆」「职场」各一套默认赛道/关键词/平台/价格/主题）

### 6.3 新建后前端没有引导

```ts
// apps/web/app/pages/settings.vue:304-314
const createWorkspace = async () => {
  const ws = await api.post('/workspaces', { name: newWorkspaceName.value.trim() });
  workspace.value = ws;              // 只切内存
  newWorkspaceName.value = '';
  notify(`已创建「${ws.name}」`);
  await load();                      // 只重载 settings 页自己的数据
};
```

- 无导航、无 onboarding、无「下一步去设置赛道/关键词/平台」的引导
- 其他已挂载页面不重载（`settings.vue` 的 `watch` L316 因为 `workspace.value` 换对象会触发 `load()`，但别的页面各自 watch 各自跑，`billing`/`styles` 不跑）
- 入口只有一个：`settings.vue:148-153` 的「创建另一个空间」表单。侧栏的 `＋ 新建工作台`（`AppSidebar.vue:37`）只是 `navigateTo('/settings')`（L198）
- 创建表单只有一个「空间名称」字段（`settings.vue:150`），无赛道、无平台、无模板选择

### 6.4 应有流程（设计建议）

```
① 入口：侧栏 ＋ 新建 → 打开创建向导（Dialog，不是跳 /settings）
② 向导第一步：名称 + 赛道（track）
③ 向导第二步：选模板
     ├─ 空白工作台（全默认）
     ├─ 从现有工作台复制（选一个源 ws，复制 profiles / editorial_profiles / keywords / platforms / pricing override）
     └─ 行业预置（AI自媒体 / 美妆 / 职场 / 知识付费 …）
④ 向导第三步：确认将要初始化的内容（素材种子 N 条、视频情报关键词 M 个、对标账号 K 个、主题配色）
⑤ 提交 POST /workspaces { name, track, template_id, copy_from? }
     → 事务内：workspaces + members + profiles + editorial_profiles
                + workspace_settings（从模板展开）
                + video_intel_keywords / video_intel_accounts（从模板展开）
                + sources 种子（可选，或懒加载）
⑥ 返回 { id, name, role, initialized: {...} }
⑦ 前端：workspace.value = ws → 写入 localStorage → navigateTo('/today') → toast「已创建，去设置赛道」
⑧ 首次进入空工作台时，today 页显示引导卡：设置赛道 → 配关键词 → 绑对标账号
```

---

## 七、改造方案

工作量单位：**人日**（1 人日 ≈ 6 小时有效编码 + 自测）。P0 合计约 **6.5 人日**，P1 约 **8 人日**，P2 约 **6 人日**。

### P0 —— 不修就等于功能不存在（必须先做）

| # | 项 | 改哪个文件 | 加哪张表/字段 | 接口签名 | 前端改动点 | 工作量 |
|---|---|---|---|---|---|---|
| P0-1 | **修复刷新丢失**：`/auth/me` 接受并回显当前 ws；前端持久化 ws id | `apps/api/src/auth/auth.service.ts:9-26`、`apps/api/src/auth/auth.controller.ts:8-11`、`apps/web/app/layouts/default.vue:159-163`、`apps/web/app/composables/useSession.ts:1-31` | 无需新表（用 localStorage + 请求头） | `GET /auth/me` 读 `X-Workspace-Id` 头或 `?workspace_id=`，校验 membership 后返回该 ws；否则回落第一个 | `useWorkspace()` 改为读写 `localStorage['metadream-workspace-id']`；`default.vue` 挂载时把本地 id 带给 `/auth/me`；`AppSidebar.onSwitch` 写 localStorage | 1.5 |
| P0-2 | **修复切换不重载**：`onSwitch` 改成有副作用的切换（导航 + 广播） | `apps/web/app/components/AppSidebar.vue:196-204` | — | — | `onSwitch` 内：写 localStorage → `workspace.value = found` → `navigateTo(route.fullPath, { replace: true })` 强制重挂载，或用 `useState('ws-revision')` 自增 + 各页 watch 它 | 0.5 |
| P0-3 | **补齐 13 处详情接口的 ws 过滤** | `apps/api/src/sources/sources.service.ts:99-103,126-130,136-160`；`apps/api/src/sources/sources.controller.ts:17-21`；`apps/api/src/writing/writing.service.ts:60-89,101`；`apps/api/src/writing/writing.controller.ts:17-21`；`apps/api/src/tasks/jobs.service.ts:92-125`；`apps/api/src/tasks/tasks.controller.ts:11-15`；`apps/api/src/review/review.service.ts:50-110`；`apps/api/src/review/review.controller.ts:14-23`；`apps/api/src/repurpose/repurpose.service.ts:46-61,72,133-137`；`apps/api/src/repurpose/repurpose.controller.ts:17-26` | — | 所有 detail/save/remove 签名改为 `(workspaceId, id)`；controller 透传 `@Param('id')`；SQL 加 `AND workspace_id=?` | 各页面调用方补上 `id`（已经是 `/workspaces/${id}/...` 路径，只改后端签名即可） | 2.0 |
| P0-4 | **账本按工作台隔离** | `apps/api/src/billing/billing.service.ts:139,152-200,202-214`；`apps/api/src/billing/billing.controller.ts:8-24`；`apps/api/src/sources/sources.service.ts:204`；`apps/api/src/writing/writing.service.ts:107-111`；`apps/api/src/cover/cover.service.ts:54`；`apps/api/src/repurpose/repurpose.service.ts:75-80`；`apps/api/src/tasks/jobs.service.ts:105` | `ledger.workspace_id` 已存在，只需正确写入 | `charge(kind, label, credits, { workspaceId, reference })`；`refund(...)` 同；`ledger(workspaceId, kind?)`；`snapshot(workspaceId)`；`GET /billing?workspace_id=` 或改 `GET /workspaces/:id/billing` | `billing.vue:245` 改 `GET /workspaces/${id}/billing`；`tasks.vue:135` 同；`layouts/default.vue:168` 同 | 1.5 |
| P0-5 | **新建工作台补齐初始化**（至少 video-intel 种子 + 配置行） | `apps/api/src/workspaces/workspaces.service.ts:17-41`；`apps/api/src/video-intel/video-intel.service.ts:53,73-100,114-147` | 新增 `workspace_settings`（见 P1-1） | `POST /workspaces { name, track?, template_id? }` → 事务内插 workspaces/members/profiles/editorial_profiles/workspace_settings/video_intel_keywords/video_intel_accounts；返回 `{ id, name, role, initialized }` | `settings.vue:304-314` 加 track 输入 + 创建后 `navigateTo('/today')` + 引导 toast | 1.0 |

**P0 关键实现提示**

P0-1 的 SQL 改法（`auth.service.ts:17-20`）：

```ts
// 现在：永远第一个
'SELECT w.id,w.name,m.role FROM workspaces w JOIN members m ON m.workspace_id=w.id WHERE m.user_id=? ORDER BY w.created_at LIMIT 1'
// 改为：优先用请求指定，且必须校验 membership
const preferred = this.db.get(
  'SELECT w.id,w.name,m.role FROM workspaces w JOIN members m ON m.workspace_id=w.id WHERE m.user_id=? AND w.id=?',
  userId, requestedId,
);
const ws = preferred ?? this.db.get('... ORDER BY w.created_at LIMIT 1', userId);
```

P0-3 的通用改法：把每个 service 的 `detail(id)` 改成 `detail(workspaceId, id)`，SQL 从 `WHERE id = ?` 改为 `WHERE id = ? AND workspace_id = ?`。13 处位置已在 3.2 表格列全。

P0-5 的 `ensureSeedMeta` 改法（`video-intel.service.ts:73-100`）：把 `const ws = 'f4a0...'` 改为参数 `private ensureSeedMeta(ws: string)`，在 `onModuleInit` 里遍历所有 workspaces 各灌一次；`saveUpstreamItems(items, ws)` 同理（`:114-147`）。

### P1 —— 配置维度真正落地

| # | 项 | 改哪个文件 | 加哪张表/字段 | 接口签名 | 前端改动点 | 工作量 |
|---|---|---|---|---|---|---|
| P1-1 | 新增 `workspace_settings` 表，收拢所有工作台级配置 | 新建 `apps/api/src/storage/migrations/002_workspace_settings.sql`；`storage.service.ts` SCHEMA 追加 | `workspace_settings(workspace_id PK, platforms TEXT, cover_ratios TEXT, cover_templates TEXT, daily_limit INTEGER, retention_days INTEGER, review_weights TEXT, review_scaling TEXT, seed_topics TEXT, palette_options TEXT, channels TEXT, updated_at TEXT)` | `GET/PUT /workspaces/:id/settings` | 新增「工作台配置」tab；`sources.vue`/`cover.vue`/`billing.vue` 从配置渲染 | 1.5 |
| P1-2 | 单价按工作台可覆盖 | `apps/api/src/common/pricing.ts:1-19`；`billing.service.ts` | `workspace_pricing(workspace_id, kind, credits, PRIMARY KEY(workspace_id, kind))` | `GET/PUT /workspaces/:id/pricing`；`quote()` 加 `overrides` 参数 | `billing.vue:207-237` 的价格文案改为从接口渲染（顺带修 #4 AI 复盘 8/15 矛盾） | 1.5 |
| P1-3 | 模型连接落库（含加密 key） | `apps/api/src/workspaces/workspaces.service.ts:175-183`；`apps/api/src/common/ai.service.ts:37-43` | `workspace_model_config(workspace_id PK, base_url, model, api_key_enc, updated_at)` | `GET /workspaces/:id/model` 真读；`PUT` 真写；`POST /workspaces/:id/model/test` 连通性测试 | `settings.vue:96-113` 服务连接 tab 改成可编辑表单 | 1.5 |
| P1-4 | `invites` 表补 `workspace_id` 列 | `apps/api/src/storage/storage.service.ts:231-240`；`apps/api/src/settings/settings.controller.ts:91-118` | `ALTER TABLE invites ADD COLUMN workspace_id TEXT` + 索引 | `GET/POST/DELETE /workspaces/:id/invites`（修 DELETE 加 ws） | `settings.vue:144-147` 放开邀请码 tab（现在硬编码「非管理员」） | 0.5 |
| P1-5 | Skill 库按工作台、按步骤配置 | `apps/api/src/common/ai.service.ts:83-97`（`promptFor` 真正用 `skills`）；`apps/api/src/writing/writing.service.ts:142` | `workspace_skills(workspace_id, step, name, prompt_fragment, enabled)` | `GET/PUT /workspaces/:id/skills` | `writing.vue` 加 skill 多选；`settings.vue` 加 skill 管理 | 1.5 |
| P1-6 | 工作台级统计 | 新建 `apps/api/src/workspaces/workspaces-stats.service.ts` | 无需新表（聚合查询） | `GET /workspaces/:id/stats` → `{ sources, contents, jobs, cover_projects, repurpose_outputs, credits_used_30d }` | `AppSidebar.vue:36` 选项后显示 `· 素材 12/稿件 3`；`settings.vue` 加统计卡 | 1.0 |
| P1-7 | 删除 / 重命名工作台 | `apps/api/src/workspaces/workspaces.controller.ts`（加 2 条路由）；`workspaces.service.ts` | — | `DELETE /workspaces/:id`（软删：`workspaces.deleted_at`）；`PUT /workspaces/:id { name }` | `settings.vue` 危险区；`AppSidebar` 下拉加「管理」入口 | 0.5 |

**P1-1 的 `workspace_settings` 建表 SQL 建议**

```sql
CREATE TABLE IF NOT EXISTS workspace_settings (
  workspace_id TEXT PRIMARY KEY,
  platforms TEXT DEFAULT '["douyin","xiaohongshu","wechat"]',
  cover_ratios TEXT DEFAULT '["3:4"]',
  cover_templates TEXT DEFAULT '[]',
  daily_limit INTEGER DEFAULT 5,
  retention_days INTEGER DEFAULT 30,
  review_weights TEXT DEFAULT '{"plays":0.35,"fans":0.25,"likes":0.2,"saves":0.15,"comments":0.05}',
  review_scaling TEXT DEFAULT '{"base":12,"span":85,"high":80,"normal":45,"min_rows":3}',
  seed_topics TEXT DEFAULT '{}',
  palette_options TEXT DEFAULT '["plum","blue","green","amber"]',
  channels TEXT DEFAULT '[]',
  updated_at TEXT
);
```

### P2 —— 体验与长期可维护

| # | 项 | 改哪个文件 | 加哪张表/字段 | 接口签名 | 前端改动点 | 工作量 |
|---|---|---|---|---|---|---|
| P2-1 | 工作台进 URL（`/w/:wid/today`），刷新/分享/后退全解决 | `apps/web/app/pages/**`（全部）+ `apps/web/app/middleware/workspace.ts`（新建） | — | — | 路由加前缀，`useWorkspace` 从 `route.params.wid` 派生；`onSwitch` 改 `navigateTo` 换 wid 段 | 2.0 |
| P2-2 | 工作台模板 / 行业预置 | 新建 `apps/api/src/workspaces/templates/*.json`；`workspaces.service.ts:17-41` | `workspace_templates(id, name, industry, payload JSON)` | `GET /workspace-templates`；`POST /workspaces { template_id }`；`POST /workspaces { copy_from }` | 创建向导 Dialog（3 步） | 2.0 |
| P2-3 | 统一配置下发：一次拿全工作台配置，避免每页各拉各的 | 新建 `GET /workspaces/:id/bootstrap` | — | 返回 `{ profile, settings, pricing, model, skills, stats }` | 各页 `load()` 改为读 `bootstrap` 缓存 | 1.0 |
| P2-4 | 前端硬编码清单外置（主题色值/平台清单/佣金档位/权益文案） | `apps/web/app/pages/repurpose.vue:113-119`、`sources.vue:296-305,364`、`billing.vue:160-195,207-237`、`referral.vue:123-129` | 复用 P1-1 / P1-2 | — | 全部改为接口渲染 | 1.0 |

**P0 改造顺序建议**：P0-1（刷新）→ P0-2（切换）→ P0-4（账本）→ P0-3（13 处过滤）→ P0-5（新建初始化）。
理由：前两项是用户「界面没变化」的可见症状，改完立刻可感知；P0-4 与 P0-3 会改签名，放一起做一次回归；P0-5 依赖 P1-1 的表结构，可以先插最小行（`INSERT INTO workspace_settings (workspace_id) VALUES (?)`）占位。

---

## 八、验收清单

> 每条都可勾选、可复现。执行前 `pnpm dev` 起 API(3101) + Web(3100)。
> 造数：已有两个工作台 —— A = `f4a0b135053e435cbc28156140a8c8a2`（AI自媒体工作台，最早），B = `f2cb22e1bb9c381a269d846db`（测试赛道工作台）。

### 8.1 前端状态与切换

- [ ] **A1 刷新保持**：切到 B → F5 → 仍停在 B（`AppSidebar` 下拉显示 B、`AppTopbar` 显示 B 的名称）
- [ ] **A2 切换有可观测副作用**：切到 B 时，`/billing` 页的账本条目变化（当前应为「不变化」→ 修好后应变化）
- [ ] **A3 切换后 styles 页清空**：在 A 点「分析风格」拿到结果 → 切到 B → `styles.vue` 的风格字段为空（当前 bug：仍显示 A 的结果）
- [ ] **A4 切换后 tasks 的积分区变化**：A 有 2 条 ledger → 切 B → 账本区应为空
- [ ] **A5 表单状态重置**：在 `writing.vue` 输入草稿文本 → 切 ws → 草稿区清空（或明确提示「草稿不跨工作台」）
- [ ] **A6 配色跟随**：A 设 `plum`、B 设 `blue` → 切换时 `<html data-project-theme>` 跟着变（当前已通过）
- [ ] **A7 URL 携带 ws**（P2-1 后）：切到 B 后 URL 变成 `/w/f2cb22.../today`；直接粘贴该 URL 打开即进 B

### 8.2 数据隔离（跨工作台越权）

用 A 的 id 请求 B 的资源，应返回 404：

- [ ] **B1** `GET /api/workspaces/{A}/sources/{B的素材id}` → 404（当前返回 200 + B 的数据）
- [ ] **B2** `POST /api/workspaces/{A}/sources/{B的素材id}/save` → 404（当前改成功）
- [ ] **B3** `GET /api/workspaces/{A}/contents/{B的稿件id}` → 404
- [ ] **B4** `POST /api/workspaces/{A}/contents/{B的稿件id}/revisions` → 404
- [ ] **B5** `GET /api/workspaces/{A}/jobs/{B的任务id}` → 404
- [ ] **B6** `POST /api/workspaces/{A}/jobs/{B的任务id}/cancel` → 404
- [ ] **B7** `DELETE /api/workspaces/{A}/review-accounts/{B的账号id}` → 404，且 B 的作品未被删
- [ ] **B8** `GET /api/workspaces/{A}/review-accounts/{B的账号id}/posts` → 404
- [ ] **B9** `POST /api/workspaces/{A}/review-accounts/{B的账号id}/import` → 404，且 B 的作品数不变
- [ ] **B10** `GET /api/workspaces/{A}/repurpose/{B的产出id}` → 404
- [ ] **B11** `POST /api/workspaces/{A}/repurpose/{B的产出id}/theme` → 404
- [ ] **B12** `GET /api/workspaces/{A}/repurpose/{B的产出id}/preview` → 404
- [ ] **B13** `POST /api/workspaces/{A}/repurpose { content_id: B的稿件id }` → 404 或拒绝

### 8.3 账本与积分

- [ ] **C1** 在 B 里写一篇稿 → `ledger` 新增行的 `workspace_id` 是 B 的 id（当前恒为 A）
- [ ] **C2** `GET /api/workspaces/{B}/billing` 的 ledger 只含 B 的条目
- [ ] **C3** 在 B 充值 → ledger 记 B
- [ ] **C4** 在 B 取消任务 → 退分记 B
- [ ] **C5** A 与 B 的「今日已用 / 限额」各自独立（`daily.used` 不再是恒 0、`limit` 可配）
- [ ] **C6** `balances.credits` 仍是账户级共享（这是设计，不应被改成按 ws 分）

### 8.4 新建工作台

- [ ] **D1** 新建 C → `workspaces`/`members`/`profiles`/`editorial_profiles`/`workspace_settings` 五行齐备
- [ ] **D2** 新建 C 后 `workspaces.track` **等于所选赛道**，不等于 name（当前 bug）
- [ ] **D3** 新建 C 后 `video_intel_keywords` / `video_intel_accounts` 有模板展开的行（当前 0 行）
- [ ] **D4** 新建 C 后 `video_intel` feed 非空（或首次进入时懒加载，与 A 同等）
- [ ] **D5** 新建 C 后自动跳转 `/today`，并显示引导（设置赛道 / 配关键词 / 绑账号）
- [ ] **D6** 新建 C 后立刻刷新，仍停在 C
- [ ] **D7** 用模板创建 D（`template_id` 或 `copy_from: A`）→ D 的 platforms/pricing/theme/keywords 与 A 一致
- [ ] **D8** 创建失败（重名/超长）时事务回滚，不留半截数据

### 8.5 生命周期

- [ ] **E1** `PUT /api/workspaces/{id} { name }` 改名成功，`profiles`/`editorial_profiles` 不受影响
- [ ] **E2** 改名后侧栏下拉立即显示新名
- [ ] **E3** `DELETE /api/workspaces/{id}` 软删：列表不再出现，数据仍在库
- [ ] **E4** 删除唯一/owner 工作台被拒绝（400）
- [ ] **E5** 删除当前工作台后，自动切到另一个可用工作台，不白屏
- [ ] **E6** `GET /api/workspaces/{id}/stats` 返回该 ws 的 sources/contents/jobs 计数，且与直接 SQL 一致
- [ ] **E7** 侧栏下拉显示每个工作台的统计数字（P1-6 后）

### 8.6 配置维度

- [ ] **F1** A 把单价 `rewrite` 改成 10 → A 的报价 10，B 仍 4
- [ ] **F2** A 的 `platforms` 只开 `douyin` → A 的采集只跑抖音，B 不变
- [ ] **F3** A 的 `cover_ratios` 设 `['1:1','3:4']` → A 的封面出 2 张，B 仍 1 张
- [ ] **F4** A 的 `daily_limit` 设 20 → A 的 `daily.limit` 是 20，B 是 5
- [ ] **F5** A 的 `review_weights` 改权重 → A 的 `review-metrics` 分数变化，B 不变
- [ ] **F6** A 配自有 `base_url`+`model` → `GET /workspaces/{A}/model` 返回 A 的配置；重启 API 后仍在（当前 `saveModel` 不落库）
- [ ] **F7** A 的 `retention_days` 设 7 → 7 天前的稿件被清理任务删除，B 不受影响
- [ ] **F8** A 配 skill → A 的写稿 prompt 里出现该 skill 片段（当前 `promptFor` 不读 skills）

### 8.7 回归（不能改坏的）

- [ ] **G1** 单工作台用户（只有 A）一切照旧，无额外空态/报错
- [ ] **G2** `GET /api/workspaces` 仍返回 `[{id,name,role}]` 结构（`AppSidebar.vue:36` 依赖）
- [ ] **G3** `invites` 相关接口不再 500（P1-4 后）
- [ ] **G4** `sources` 懒加载种子仍工作：新 ws 首次进 `/sources` 有数据（当前已通过，别改坏）
- [ ] **G5** `video-intel` 15 个接口的隔离不退化（当前是唯一做对的模块）
- [ ] **G6** `video_intel_jobs` 表：要么接上读写，要么在 schema 里标注废弃（当前是死表）

---

## 附：审计中顺带发现的非隔离缺陷

| 位置 | 问题 |
|---|---|
| `apps/api/src/workspaces/workspaces.service.ts:25` | 新建工作台 `track` 被写成 `name`（运行期已证实） |
| `apps/api/src/common/pricing.ts:6` vs `:121-122` | `topic_daily` 在 `PRICES` 是 10，`quote` 返回 0 |
| `apps/api/src/common/pricing.ts:14` vs `apps/web/app/pages/billing.vue:233` | AI 复盘后端 8 / 前端 15 |
| `apps/api/src/repurpose/repurpose.service.ts:65-66` | 算了 `cards` 却传 `images: 0`，小红书少收配图费 |
| `apps/web/app/composables/useTheme.ts:66-73` | `fromWorkspace` 恒真，`localStorage['metadream-palette']` 是死代码 |
| `apps/web/app/pages/repurpose.vue:169` | 预览 `fetch('http://localhost:3101/...')` 硬编码，生产失效 |
| `apps/api/src/settings/settings.controller.ts:44-51` | `style-intake` 的 `fields` 是按文本长度/正则现编的假分析 |
| `apps/api/src/review/review.service.ts:151` | `completion` 硬编码 `0.34` |
| `apps/api/src/review/review.service.ts:166-170` | `audience` 硬编码人群画像，`previous: null` |
| `apps/api/src/settings/settings.controller.ts:17` | `styles` 用 `LIMIT 0`，永远返回空 |
| `apps/api/src/storage/storage.service.ts:306-315` | `video_intel_jobs` 表无任何读写 |
| `apps/api/src/main.ts:30` | `ValidationPipe({ whitelist: false })`，DTO 不裁剪未知字段 |
| `apps/api/src/auth/auth.module.ts:5` | 全项目无 Guard，`assert()` 不校验归属 |
| `apps/api/src/referral/referral.service.ts:56` | 返佣链接用旧域名 `gxai.sscps.cn` |
