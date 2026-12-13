# 进度中心统一规划（PROGRESS CENTER PLAN）

> 目标：把「导入素材 / 口播转写 / 成稿分析 / 成片渲染 / 发布」这些异步任务的进度，收口到顶栏一个入口、一套模型、一个轮询 hook。
> 本轮只写方案，不动 `components/ProgressCenter.vue` 与后端。

## 1. 现状

### 1.1 前端

- 进度中心 `apps/web/app/components/ProgressCenter.vue`（193 行）**只在 `AppTopbar.vue:72` 渲染**（`<ProgressCenter />`），是顶栏右侧一颗下拉按钮，内部自持 `open` / `tasks` / `refresh()`，只 `defineExpose({ refresh })`，**没有受控 props、没有 emit**，别处无法从代码里把它打开。
- 数据源单一：`refresh()` 只打 `GET /api/library/tasks`（`ProgressCenter.vue:167`），拿到的全是 library 任务；顶栏角标 `runningCount` 也只统计这一份。
- 页面各自为政的轮询共三处：
  - `apps/web/app/pages/sources.vue:584` —— 转写（`extractTranscript`，函数起于 `:582`）：`for (let i = 0; i < 180; i++) { await new Promise((r) => setTimeout(r, 2000)); ... }`（固定 2s，最多 6 分钟，阻塞式 for 循环，页面切走后仍在跑）
  - `apps/web/app/pages/sources.vue:643` —— 热点/视频情报采集（`viFetch`，函数起于 `:635`）：`for (let i = 0; i < 30; i++) { await new Promise((r) => setTimeout(r, 1000)); ... }`（固定 1s，最多 30s）
  - `apps/web/app/pages/production.vue:218` + `:221` —— 成片渲染：`let timer` / `timer = setInterval(() => { if (jobs.value.some(...)) void reload(); }, 3000)`，`onUnmounted` 清理（`:225`）
- 三处节奏不一（2s / 1s / 3s）、失败处理不一（抛错 / 静默 / 无）、页面隐藏时都不暂停。

### 1.2 后端

- 只有 `apps/api/src/library/library.controller.ts` 暴露 `GET /library/tasks`、`POST /library/tasks/:id/cancel`；任务模型 `LibraryTask{ id, type: 'import'|'analysis'|'render', name, status: 'queued'|'running'|'done'|'error'|'cancelled', progress, createdAt, updatedAt, itemId?, error? }`。
- **缺**成稿分析（workspace jobs）、成片渲染（production jobs）、口播转写（extract job）、采集（video-intel job）的统一视图：这些任务的真实状态分散在 `/workspaces/:id/jobs/:jobId`、`/workspaces/:id/video-intel/fetch/status/:jobId`、`/workspaces/:id/production/jobs` 等不同接口，字段名也不一致（`status: success|failed` vs `done|error` vs `queued|running|done`）。

## 2. 设计

### 2.1 统一任务模型

```ts
// apps/web/app/types/job.ts
export type JobKind = 'import' | 'transcribe' | 'analysis' | 'render' | 'publish';
export type JobStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled';

export interface Job {
  id: string;              // 全局唯一，建议 `${kind}:${rawId}`
  kind: JobKind;
  title: string;           // 「导入 3 条素材」「《xxx》成稿分析」
  status: JobStatus;
  progress?: number;       // 0–100，未知则 undefined（UI 显示不确定进度条）
  step?: string;           // 当前步骤文案：「解析封面」「第 2/5 段」
  steps?: { key: string; label: string; status: JobStatus }[];  // 有序步骤清单
  startedAt: string;
  updatedAt: string;
  error?: string;
  retryable: boolean;
  href: string;            // 深链，如 `/tasks?job=import:42`
}
```

适配层：`apps/web/app/composables/useJobs.ts` 负责把各后端接口的返回**归一化**成 `Job`（`success→done`、`failed→error`、`processing→running`），页面与顶栏只认 `Job`。

### 2.2 单一轮询 hook `useJobPolling`

`apps/web/app/composables/useJobPolling.ts`：

```ts
useJobPolling({
  key: 'library-tasks',          // 去重键，同 key 复用同一轮询
  fetcher: () => api.get('/library/tasks'),
  interval: 2000,                // 起始 2s
  maxInterval: 8000,             // 指数退避上限
  maxConcurrent: 3,              // 同时最多 3 个轮询器
  pauseWhenHidden: true,
})
```

规则：

1. **起始 2s**，每次无状态变化则 `interval * 1.5` 退避，封顶 **8s**；一旦有新任务或状态变化立刻回到 2s。
2. **页面隐藏暂停**：监听 `document.visibilitychange`，`hidden` 时停表，`visible` 时立即补一次拉取再恢复。
3. **并发上限**：全局注册表（`useState<Map<string, Poller>>`），超过 `maxConcurrent` 的排队，不做无上限并行。
4. **失败保留 1 条重试**：单次请求失败不丢弃任务，标记 `status: 'error'` 且 `retryable: true`，保留在列表里，提供「重试」按钮；连续 3 次失败停止轮询并把该 job 标红。
5. **卸载即停**：`onScopeDispose` 清定时器，避免 sources/production 那种「页面切走还在 for 循环里 sleep」。

### 2.3 顶栏 ProgressCenter

- 汇总徽标：`runningCount` 取**全部 kind** 的进行中任务数（现在只算 library）。
- 点开是**分组抽屉**（仍是顶栏下拉，宽度从 420px 放宽到 480px）：
  - 顶部两个 tab：**进行中** / **最近完成**（默认进行中；完成态保留最近 20 条）。
  - 主体按 `kind` 分组，组头显示图标 + 中文名 + 计数（复用现有 `kindMap`，补 `transcribe`/`publish`）。
  - 每条：标题、步骤条（有 `steps` 时画 5 段细条，否则单条 `progress`）、耗时、失败原因、`重试` / `取消` / `查看`。
- 空态：进行中 tab 空 → 「当前没有进行中的任务」+ 一句「导入素材、生成成稿或渲染成片时会出现在这里」。
- 深链：点「查看」→ `/tasks?job=<id>`；`pages/tasks.vue` 读 `route.query.job` 高亮对应条目并滚入视口。

### 2.4 从别处打开进度中心

`ProgressCenter.vue` 目前不可控，本轮新建了 `apps/web/app/composables/useProgressCenter.ts`：

- `requestOpenProgressCenter()`：写共享 state `progress-center-pending-open` 并派发 `window` 自定义事件 `metadream:progress-center-open`。
- `openProgressCenter()`：优先用事件/state 通知；同时兜底 `document.querySelector('button[aria-label="任务进度中心"]')?.click()`，找不到顶栏按钮时 `navigateTo('/tasks')`。

**后续（P1）**：给 `ProgressCenter.vue` 加受控入口——`const { pending } = useProgressCenter(); watch(pending, ...)`，收到信号就 `open.value = true; void refresh()`，然后删掉 DOM 兜底。

### 2.5 迁移三处轮询

| # | 文件 | 行 | 现在 | 迁移后 |
|---|---|---|---|---|
| 1 | `apps/web/app/pages/sources.vue` | 582–597（`for` 在 584） | `for i<180` + `setTimeout 2000`，阻塞 | 提交后注册 job（kind `transcribe`），交给 `useJobPolling`；页面只 `watch` 该 job 状态，`done` 时填 `transcriptText` |
| 2 | `apps/web/app/pages/sources.vue` | 635–655（`for` 在 643） | `for i<30` + `setTimeout 1000` | 同上，kind `import`（采集归类到素材导入），`done` 后 `loadVideoIntel()` |
| 3 | `apps/web/app/pages/production.vue` | 218–225 | `setInterval 3000` | 删除 timer，改为 `useJobPolling({ key: 'production-jobs', fetcher: reload, interval: 3000 })`，由 hook 统一管可见性与清理 |

具体改法（步骤清单）：

1. 新增 `apps/web/app/types/job.ts`（模型）与 `apps/web/app/composables/useJobPolling.ts`（轮询）。
2. 新增 `apps/web/app/composables/useJobs.ts`：`registerJob(raw)` / `patchJob(id, patch)` / `normalize(raw, kind)`，内部用 `useState<Job[]>('jobs-registry')`。
3. `ProgressCenter.vue` 的 `refresh()` 改为读 `useJobs()` 的聚合结果（不再自己 `api.get('/library/tasks')`），保留现有渲染结构。
4. `pages/sources.vue` 的 `extractTranscript()`（582–612 行）删掉 for 循环，改为 `const job = registerJob(...)`；`watch(job, ...)` 收结果。
5. `pages/sources.vue` 的 `viFetch()`（635–657 行）同上。
6. `pages/production.vue` 删 `let timer` / `setInterval` / `onUnmounted` 三处，改一行 `useJobPolling`。
7. `pages/library.vue` 导入抽屉提交后 `registerJob` 一批 import 任务（本轮已改为只提示「进度见右上角」，接上 registry 后即为真进度）。

## 3. 排期

### P0（本轮已做 / 立即可做）

- [x] `useProgressCenter.ts`：提供 `openProgressCenter()`，导入抽屉「查看进度」可点。
- [x] 导入抽屉不再伪造逐条进度（删除原 `delay(420 + Math.random()*380)` 假解析），提交后只提示「已提交 N 条，进度见右上角」。
- [x] 素材库页面移除内嵌 `ProgressCenter`，进度统一只在顶栏。
- [ ] `types/job.ts` + `useJobPolling.ts` 骨架（纯前端，不动后端）。

### P1

- [ ] `ProgressCenter` 改为受控（消费 `pending` 信号），删 DOM 兜底。
- [ ] 迁移 `sources.vue:584`、`sources.vue:643`、`production.vue:221` 三处轮询到 `useJobPolling`。
- [ ] 顶栏抽屉加「进行中 / 最近完成」两个 tab 与按 kind 分组。
- [ ] `/tasks?job=` 深链高亮。

### P2

- [ ] 后端 `GET /api/jobs`（跨模块聚合）+ `JobKind` 统一枚举，前端去掉多接口适配。
- [ ] 任务持久化与跨设备恢复（刷新页面后仍在）。
- [ ] 失败自动重试策略（`retryable` 指数重试 2 次）。
- [ ] 桌面通知（Notification API）在 `done`/`error` 时提醒。

## 4. 验收清单

- [ ] 顶栏进度徽标数字 = 全站进行中任务总数（导入 + 转写 + 分析 + 渲染 + 发布），与 `/tasks` 页一致。
- [ ] 打开任意页面，轮询不超过 3 个并发；切到后台标签页后网络请求停止（DevTools Network 可验证），切回立即恢复。
- [ ] 连续失败 3 次的 job 不再自动轮询，列表保留该条并显示「重试」。
- [ ] 导入抽屉提交 20 条链接：抽屉内不出现进度条、不轮询；提示「已提交 20 条，进度见右上角」；点「查看进度」顶栏抽屉展开并出现对应 import 任务。
- [ ] `sources.vue` 转写过程中切走页面再回来，转写结果仍能正确落到 `transcriptText`（不依赖页面存活）。
- [ ] `production.vue` 无残留 `setInterval`（`grep -n "setInterval" apps/web/app/pages/production.vue` 为空）。
- [ ] 深链 `/tasks?job=import:42` 打开后对应条目高亮并在视口内。
- [ ] `NUXT_IGNORE_LOCK=1 pnpm --filter @metadream/web build` 通过。
