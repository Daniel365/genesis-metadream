# 违禁词高亮 / 改写异步 与 一稿多吃全异步化 · 代码取证与可执行方案

> 调研范围：`apps/web/app/{components/CompliancePanel.vue,composables/useCompliance.ts,pages/writing.vue,pages/repurpose.vue,pages/tasks.vue,components/ProgressCenter.vue}` + `apps/api/src/{compliance,writing,repurpose,tasks,common/ai.service.ts,library}`
> 取证日期：2026-12-15 · 方式：逐文件 grep/read，结论均带文件:行号 · 本文只做调研，不改产品代码

---

## 零、结论先行（逐条回答原话）

### 需求 2 · 违禁词高亮 / 直接改 / 改写异步

**① 高亮现在做到哪一步、要不要补？**

- **做到「列表告警」，没做到「正文高亮」。** `CompliancePanel.vue:41-63` 把命中渲染成 `<ul><li>`，展示等级、`word`、`第 {{ h.index + 1 }} 字`、suggestion；正文编辑区 (`writing.vue:132` 的 Textarea、对照区 `:140` 的 `<pre>{{ result.body }}</pre>`) 是**纯文本原样渲染**，没有任何 `<mark>` 或分段包裹。全仓 grep `highlight|mark|v-html` 在违禁词链路无命中。
- **数据已经齐了，补高亮是纯前端渲染活。** `useCompliance.ts:8-9` 的 `ComplianceHit` 带 `index`/`length`，后端 `compliance.service.ts:283-295` 的 `push()` 已用 `toOriginalSpan(norm.map, start, end)` 把坐标映射回**原文**（抗干扰/繁简归一后仍正确，见 `:242-244`）。**要补，成本低、收益高。**
- **「有违禁词直接改了」目前没有。** `compliance.controller.ts:39-76` 全部路由只有 meta / rules / check / check-content / stats / rules 增删；全仓 grep `compliance.*rewrite|rewrite.*compliance|/compliance/(rewrite|fix)` **零匹配**。现在只给 `suggestion` 文案 (`CompliancePanel.vue:60`) + 定稿门禁 (`writing.vue:355-365`, `:156`)。

**② 「开始改写」现在同步还是异步、跳出页面结果会不会丢？**

- **后端已经是异步 job**：`writing.service.ts:193` 走 `jobs.enqueue({type:'writing'|'writing_variants', ...})`，job 落 `jobs` 表 (`jobs.service.ts:40-55`)，执行体 `:60-120` 完成后 `UPDATE jobs SET result` (`:71-77`)。前端 `writing.vue:100` 点「开始改写」→ `start()` (`:334-353`) POST `/writing` 拿 `job_id` → `waitJob()` (`:301-318`) 页面内轮询 40×350ms≈14s。
  - 补充：`start()` 里 `if (res.variants)` 分支实际走不到——`POST /writing` 只返回 `{job_id,credits,breakdown,content_id}` (`writing.service.ts:239`)，三版也是在 job.result 里，所以**三版同样异步**。
- **结果后端不丢，前端当前视图会丢。**
  - 不丢的证据：job.result 持久化 (`jobs.service.ts:71-77`)；单篇改写另写 `contents` 表 (`writing.service.ts:223-235`)，可从 `/writing` 历史稿件重新打开 (`writing.vue:447-454`)；任务中心 `tasks.vue` 可查。
  - 会丢的证据：`result` 是组件内存 ref (`writing.vue:247`)，`waitJob` 是页面内 setTimeout 循环 (`:301-318`)，组件卸载即停。用户跳页后回来 `result=null`，页面显示「选择改稿目的，点击开始改写」——**体验上等同于丢了**。而 `tasks.vue` 仅 `onMounted` 拉取一次 (`:168-169`)，无自动轮询，任务状态也不实时。

**③ 有必要进异步任务吗？——明确判断：混合，且现状方向正确，别改成同步。**

- **违禁词检测：保持同步。** AC 自动机 + 实例级 Trie 缓存 (`compliance.service.ts:18-21,77-83`)，本地纯计算、无积分、毫秒级（复核报告 `banned-words-implementation-review.md:14` 实测 1600 字全平台 5.1ms）。进 job 反而增加复杂度。
- **成稿改写：保持异步，本来就是异步。** 耗时不确定：`ai.service.ts` 的 `write()`→`chat()` (`:218-229`, `:110-143`) 优先本机 codex CLI，默认超时 **90 秒** (`:54,79`)，其次云端 fetch (`:125-136`，无显式超时)，最后模板兜底 (`:228`)；输入上限 8000 字 (`writing.vue:41`)。前端只锁按钮不阻塞主线程，但用户被困在页面 14s 轮询窗口（而 codex 可达 90s，窗口根本不够）。
- **真正要补的不是「进异步」，而是「异步结果跨页面可恢复」**：jobId 持久化 + 任务中心实时回显 + 回跳结果页。这是下面改造清单的主线。

### 需求 4 · 一稿多吃全量异步

**① 「只有公众号异步、别的同步」的代码事实？**

- **与代码不符：后端两个平台都已是异步 job。** `repurpose.service.ts:85` 一次 `jobs.enqueue` 覆盖全部分支；`repurpose.controller.ts:14-15` 只有 `POST /repurpose` 一个入口；前端 `repurpose.vue:208-222` 的 `generate()` 对两种 format 都是 POST → `waitJob` (`:224-246`)。
- 平台只有两个：`repurpose.vue:113-116` = `wechat`(公众号) / `xiaohongshu`(小红书)。没有别的平台，谈不上"别的同步"。

**② 公众号异步到底有什么问题（能定位就定位）？——定位到 5 个，其中 2 个是硬 bug。**

1. **【硬 bug】format key 前后端不一致，小红书被当成公众号生成。** 前端传 `format: 'xiaohongshu'` (`repurpose.vue:113-116,214`)；后端只认 `'xhs'`——`repurpose.service.ts:87` 判 `body.format === 'xhs' ? 'xhs' : 'deep_article'`，`:92` 判 `if (body.format === 'xhs')` 才走 `xhsCards`，`quoteFor():66` 同样只认 `'xhs'`。结果：小红书请求走 `longArticle()` (`:109`)、type 记成 `deep_article`、按公众号长文生成与计费。前端 `formatMap` (`repurpose.vue:145`) 只用于读 settings，**没用于请求体**。
2. **【硬 bug】两套任务系统割裂，进度中心看不到一稿多吃任务。** 生成任务在 `jobs` 表 (`jobs.service.ts:40-55`，持久化)；而 `ProgressCenter.vue:165` 拉的是 `/library/tasks`，数据源是 `library.service.ts:342-344` 的**内存 taskMap**（type 仅 import/analysis/render，见 `:6-7`，进程重启即丢）。`ProgressCenter.vue:105-117` 的 kindMap 虽列了 `writing`/`deep_article`/`xhs` 等名字，但那个接口根本不会返回这些 type。**用户点完生成，顶部进度中心毫无反应。**
3. `repurpose.vue:224-246` 的 `waitJob` 轮询 60×400ms=24s，**没有超时提示**（对比 `writing.vue:317` 有 notify），且离开页面即停，结果视图丢失（同需求 2）。
4. `tasks.vue:168-169` 任务中心无自动刷新，只看得到进页面那一刻的状态。
5. `repurpose.vue:196` 预览 URL 硬编码 `http://localhost:3101/api/...`，非本机部署必挂；`:34` 的「定稿版本」Select 永久 disabled 写死 none，功能残缺；`:89` 面板标题写死「公众号长文任务记录」却混装小红书。

**③ 「一稿多吃全部进异步任务」是否合理？——合理，而且后端已经做到了；缺的是统一收口。**

- 现状已经是「所有平台都异步」，所以目标是**收敛成一条统一异步管线**，而不是"把同步改异步"：一个 `repurpose` job type + 规范化 format + 统一 payload/result 契约 + 进度与结果统一回显到任务中心。
- 落地后可顺带修复上述 5 个问题，并把任务中心 (`tasks.vue:112-123` 已有 `deep_article`/`xhs`→`/repurpose` 映射) 作为跨页面恢复入口。

---

## 一、现状取证清单（文件:行号）

### 需求 2 · 违禁词

| 取证点 | 位置 | 事实 |
|---|---|---|
| 命中列表 UI | `apps/web/app/components/CompliancePanel.vue:41-63` | `<ul><li>` 展示 level/label/word/`第 {{h.index+1}} 字`/suggestion，最多 12 条；无正文段落切分 |
| 自动检测 | `CompliancePanel.vue:121-159` | `run()` 调 `api.check`，正文变化 600ms 防抖，平台变化 immediate，onMounted 跑一次 |
| 暴露结果 | `CompliancePanel.vue:165` | `defineExpose({ run, report })` —— 父组件已能拿到 hits，可直接复用做高亮 |
| 结果正文渲染 | `apps/web/app/pages/writing.vue:132,140` | 编辑态 Textarea / 对照态 `<pre>{{result.body}}</pre>`，均纯文本 |
| 检测对象 | `writing.vue:148-150,358-362` | `complianceText` = 有结果查改写结果，无结果查原稿；有结果前也能看到风险 |
| 定稿门禁 | `writing.vue:154-157,355-365` | `canFinal` 由 `verdict !== 'blocked'` 控制 |
| Hit 类型含 offset | `apps/web/app/composables/useCompliance.ts:2-12` | `index:number; length:number`，前端类型已就位 |
| 后端命中坐标 | `apps/api/src/compliance/compliance.service.ts:283-295` | `toOriginalSpan(norm.map,...)` 映射回原文坐标，`length=Math.max(1,e-s)` |
| 检测接口 | `apps/api/src/compliance/compliance.controller.ts:39-60` | `POST /check`、`POST /check-content/:cid`，platforms 逗号分隔 |
| 检测返回结构 | `compliance.service.ts:126-197` | `{textLength,hits,summary{block,warn,info,total},byPlatform,verdict}`，并落 `compliance_checks` |
| 无改写接口 | `compliance.controller.ts:39-76` + 全仓 grep | 只有检测/规则/统计，无 rewrite/fix |
| 改写入口 | `writing.vue:100,334-353` | 点按钮→`start()`→`waitJob(id,res.job_id)` |
| 后端改写 job | `apps/api/src/writing/writing.service.ts:166-240` | `jobs.enqueue` at `:193`，`ai.write()` at `:213`，写 contents at `:223-235` |
| AI 链路 | `apps/api/src/common/ai.service.ts:218-229,110-143,54,79,125-136` | codex CLI 超时 90s → 云端 fetch → 模板兜底 |
| job 持久化 | `apps/api/src/tasks/jobs.service.ts:31-120,142-181` | 落 jobs 表、setImmediate 执行、失败/取消自动退分、detail/list 可查 |
| 任务中心 | `apps/web/app/pages/tasks.vue:112-123,140-169` | RESULT_LINK 已含 writing/writing_variants；仅单次 load |

### 需求 4 · 一稿多吃

| 取证点 | 位置 | 事实 |
|---|---|---|
| 平台清单 | `apps/web/app/pages/repurpose.vue:113-116` | 仅 wechat / xiaohongshu 两个 |
| 生成调用 | `repurpose.vue:208-222` | `POST /repurpose { format:'wechat'\|'xiaohongshu', ... }` → `waitJob` |
| format 映射缺失 | `repurpose.vue:145,151-158` | `formatMap` 只用于读 workspace settings，未用于请求体 |
| 后端入口 | `apps/api/src/repurpose/repurpose.controller.ts:8-26` | list / quote / start / detail / theme / preview |
| **统一 enqueue** | `apps/api/src/repurpose/repurpose.service.ts:73-134` | `:85` 一次 enqueue 两格式；type `:87` = xhs\|deep_article；run 内 `:92`/`:108` 分支 |
| **format 判定 bug** | `repurpose.service.ts:66,87,92` | 只认 `'xhs'`，前端传 `'xiaohongshu'` |
| 生成实现 | `apps/api/src/common/ai.service.ts:331-359,377-389` | `longArticle()`（公众号）与 `xhsCards()`（小红书，实际是切段落不调模型） |
| 轮询无超时 | `repurpose.vue:224-246` | 60×400ms，无 notify 超时；`writing.vue:317` 有 |
| 进度中心数据源 | `apps/web/app/components/ProgressCenter.vue:162-172` | 拉 `/library/tasks` |
| library 内存任务 | `apps/api/src/library/library.service.ts:6-7,29-34,342-363` | type=import/analysis/render，内存 taskMap，带 progress |
| 两套系统割裂 | 对比 `jobs.service.ts:9-18` 与 `library.service.ts:6-7` | JobType 有 deep_article/xhs，library 没有；ProgressCenter kindMap 白列 |
| 任务中心无刷新 | `tasks.vue:168-169` | 只 onMounted + watch workspace |
| 预览硬编码 | `repurpose.vue:196` | `http://localhost:3101/api/...` |
| 已有跳转映射 | `tasks.vue:112-123` | `deep_article`/`xhs`/`repurpose` → `/repurpose` |

---

## 二、技术判断与理由

### 2.1 高亮必须做，且只能用「原文 offset 回切」而不是「关键词 replace 全文」

- 后端已经把归一化后的命中位置**反算回原文坐标** (`compliance.service.ts:284`)，这是唯一可靠的锚点。
- 反例：用 `text.split(word).join('<mark>...')` 会把同名词全标红，且繁简/拆字/引号语境下降级的 hit (`compliance.service.ts:390-427`) 会被错误标成违规。
- 正确做法：按 `hits` 的 `index` 升序排序，跳过重叠，切 `[0,s)` / `[s,s+len)` / … 交替渲染 `<span>` / `<mark>`。编辑态给开关，避免 mark 干扰 textarea 的 v-model。

### 2.2 「直接改」建议做「一键替换」而非「全自动改」

- `ComplianceHit.suggestion` 是自然语言建议 (`compliance.service.ts:407,421,425`)，不是可直接替换的词；引擎本身**没有语义改写能力**，只做规则匹配。
- 全自动替换会改坏原意（如"冠军"在"奥运冠军"里被改成别的词），且会把已被语境降级的 info 也改掉。
- 如果确实要"一键改"，两条路：① 规则替换：suggestion 里若给出明确替换词则本地替换（无积分、毫秒级，同步即可）；② 语义改写：复用 `ai.polish()` (`ai.service.ts:150-202`，短文本、8s 超时、云端/规则兜底)，短文本同步可接受，但这就属于"改写"而非"合规修复"，要与成稿改写区分计费和入口。

### 3.3 异步的边界划清

- **进 job 的判据**：耗时 > 1s 或不确定 + 有积分 + 需要跨页面恢复。改写（codex 可达 90s）、一稿多吃（长文+配图）符合。
- **不该进 job 的**：违禁词检测（本地 O(N)、5ms、无积分）、一键替换（纯字符串操作）。
- `ProgressCenter.vue` 与 `jobs` 两套系统必须二选一或打通，否则"统一异步化"只做了一半。推荐以 `jobs` 表为唯一事实源，ProgressCenter 改读 jobs。

---

## 三、逐文件改造清单

### 需求 2 · 高亮与修复

| 文件 | 动作 |
|---|---|
| `apps/web/app/components/ComplianceHighlight.vue`（新增） | props `{ text: string; hits: ComplianceHit[]; editable?: boolean }`；按 `index` 排序、合并重叠，交替渲染文本段与 `<mark :class="levelClass(h.level)">`；点击命中项 emit `locate` 供滚动定位。 |
| `apps/web/app/components/CompliancePanel.vue` | 命中项改为可点击，`emit('locate', h)`；父组件可通过已有 `defineExpose({report})` 取 hits；列表加"定位到正文"按钮。 |
| `apps/web/app/pages/writing.vue` | 对照态 `:140` 的 `<pre>` 换成 `<ComplianceHighlight :text="result.body" :hits="report.hits" />`；编辑态 `:132` 提供「显示高亮 / 继续编辑」开关，避免改正文时 offset 漂移。 |
| `apps/web/app/composables/useCompliance.ts` | 新增 `ComplianceRewriteResult` 类型与 `rewrite(wsId, text, hits)` 方法；不必改 `ComplianceHit`（字段已齐）。 |
| `apps/api/src/compliance/compliance.controller.ts` | 新增 `POST /workspaces/:id/compliance/rewrite`（规则建议词替换，或短文本 `ai.polish`），不消耗积分；**不进 job**（短平快）。 |
| `apps/api/src/compliance/compliance.service.ts` | 加 `rewrite()`：按 hits 倒序替换避免 offset 漂移；`suggestion` 无明确替换词时保留原文并返回 `skipped` 列表让用户手改。 |

### 需求 4 · 一稿多吃统一异步

| 文件 | 动作 |
|---|---|
| `apps/api/src/repurpose/repurpose.service.ts` | ① format 归一化：`xiaohongshu→xhs`、`wechat→wechat`，`quoteFor()`/`start()` 统一用 canonical format；② job type 统一为 `repurpose`，payload 带 `format`，result 固定 `{output_id,format,title}`；③ 去掉 `body.format==='xhs'` 的散落判断。 |
| `apps/api/src/tasks/jobs.service.ts` | `JobType` 增 `'repurpose'`（保留 `deep_article`/`xhs` 兼容）；可选：job 表加 `progress` 字段供进度中心显示百分比。 |
| `apps/web/app/pages/repurpose.vue` | ① 请求传 canonical format；② `waitJob` 抽公共 composable；③ 提交后把 `jobId` 写入 URL query 或 localStorage，进来先查 job 状态恢复结果；④ 预览 URL 去掉 `http://localhost:3101` 硬编码，走 `useApi()` 相对路径；⑤ 定稿版本 Select 接真实版本或移除占位；⑥ 面板标题改「一稿多吃任务记录」。 |
| `apps/web/app/composables/useJobPolling.ts`（新增） | 统一轮询：超时 notify、失败/取消退分提示、跨页面恢复（按 jobId 查 detail）、可取消；writing/repurpose 共用。 |
| `apps/web/app/pages/tasks.vue` | 加自动刷新（`setInterval 3s`，`onBeforeUnmount` 清理）；RESULT_LINK 补 `repurpose`；结果预览对 `repurpose` 展示 output 详情而非裸 JSON。 |
| `apps/web/app/components/ProgressCenter.vue` | 数据源从 `/library/tasks` 改为 `/workspaces/:id/jobs`（唯一权威）；kindMap 补 `xhs`/`repurpose`/`review`/`cover`；取消改调 `POST /workspaces/:id/jobs/:jid/cancel`。 |
| `apps/api/src/library/library.service.ts` | 过渡期保留 taskMap（素材导入用），长期让 `/library/tasks` 聚合 jobs 表，避免两套任务源并存。 |

---

## 二、验收要点

**需求 2 · 高亮**
1. 成稿页造一篇含「最好/保证有效/微信号」的稿子，改稿后正文中这些词出现彩色 `<mark>`，位置与列表的「第 N 字」一致；繁体「最優」、拆字「最1好」同样高亮且坐标不偏。
2. 点命中项能滚动/定位到正文对应位置；编辑态开关切换后 offset 不串位。
3. 改写结果出来后高亮对象自动从原稿切到改写结果（`writing.vue:358-362` 已实现此逻辑，回归验证）。
4. 一键替换（若做）：必拦词替换后重新检测 verdict 变 `pass`/`review`，`canFinal` 解禁。

**需求 2 · 异步不丢**
5. 点「开始改写」后立刻跳 `/tasks`，任务完成后能看到结果、点「查看结果」能回 `/writing` 并从历史打开稿件；积分扣退记录正确。
6. 断网/刷新页面后凭 jobId 能恢复结果；失败任务自动退分且状态为 failed（`jobs.service.ts:90-116`）。

**需求 4 · 一稿多吃**
7. 点「生成小红书图文」，job type 为 `repurpose`(或 `xhs`)、产出 `xhsCards` 卡片（heading+text），**不是**公众号长文；计费走小红书档。
8. 公众号、小红书任务的进度都能在顶部 ProgressCenter 与 `/tasks` 看到，3 秒内状态刷新；取消任务走 jobs cancel 且退分。
9. 预览 HTML 在非 localhost 域名下正常加载；刷新/跳页后按 jobId 恢复结果详情页。
10. 历史记录列表 format badge 与实际产物一致（公众号长文 / 小红书图文）。

---

## 三、给决策的一句话

**高亮要补、检测保持同步、改写保持异步；一稿多吃后端早已统一异步，真正要修的是小红书 format 映射 bug + 两套任务系统割裂 + 跨页面结果恢复。按上面清单改完，「跳出页面结果就没了」和「只有公众号异步」这两个体感问题会同时消失。**
