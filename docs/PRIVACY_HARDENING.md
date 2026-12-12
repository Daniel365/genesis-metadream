# 工作台隔离 / 权限加固记录

## 背景
单用户演示系统里所有工作台都归同一身份，原先业务 service 虽然按 `workspace_id` 过滤明细，但：
- 路由入口没校验「当前用户是否有权访问这个工作台 id」；
- 少数 controller 丢弃路由里的 `:id`，内部调用也没透传 `workspaceId`；
- 积分流水（ledger）和模型配置没按工作台隔离/落库。

## 本轮改动（apps/api）
1. **全局归属守卫**：新增 `src/common/workspace.guard.ts`，`APP_GUARD` 全局注册。所有 `/api/workspaces/:id/*` 路由校验 `members(workspace_id, DEMO_USER_ID)` 是否存在，无权返回 403。`workspaces/templates` 目录、`billing`/`auth`/`referral` 等非工作台区路由不受影响。多用户接入只需替换 `DEMO_USER_ID` 为真实身份。
2. **补齐 ws 过滤的漏网点**：
   - `sources.service.ts` create 返回改 `detail(id, workspaceId)`；
   - `jobs.service.ts` cancel 的两处 `detail(id)` 补 `workspaceId`；
   - `repurpose.service.ts` `saveTheme`/`renderHtml` 补 `workspaceId` 参数，`UPDATE ... WHERE id=? AND workspace_id=?`；
   - `repurpose.controller.ts` theme/preview 把 `:id` 传给 service；
   - `settings.controller.ts` 撤销邀请加 `AND workspace_id=?`。
3. **积分流水按台隔离**：`BillingService.snapshot(workspaceId?)` 的 ledger 查询加 `workspace_id=?`；`GET /api/billing?workspace_id=` 支持按台筛选。余额/会员仍是全局的（同一用户），流水分开。
4. **模型配置真正落库**：`workspace_settings` 加 `model_config TEXT DEFAULT '{}'`（含老库 ALTER 迁移）；`model()`/`saveModel()` 改为读写 JSON，key 不回传（`api_key_set` 布尔），默认 `doubao-seed-2-1-pro-260915`。

## 前端（apps/web）
- `pages/billing.vue` / `layouts/default.vue` / `pages/tasks.vue`：所有 `/billing` 拉取带 `?workspace_id=`，切换工作台后流水跟着换。

## 验证证据
- `apps/api`: `npx tsc -p tsconfig.json --noEmit` → exit 0。
- API 已重新 build 并重启（`node dist/main.js`，PID 见运行日志 /tmp/metadream-api.log）。
- 归属守卫冒烟：
  - `GET /api/workspaces/DEADBEEF…/sources` → **403** `无权访问该工作台`
  - `GET /api/workspaces/f4a0b135…/sources` → **200**
  - 跨台取素材：A 台的 source id 用 B 台路径访问 → **404** `素材不存在`
- 模型配置：`PUT /model`（ws A）写入后读回一致、ws B 仍是默认（`configured:false`），测试后已还原。
- 账本：`GET /api/billing?workspace_id=B` 的 ledger 为 0 条，A 台为 5 条。
- ego-browser 回归： `/` `/sources` `/writing` `/cover` `/repurpose` `/tasks` `/billing` `/settings` `/today` 均无 JS 报错/越权提示，截图 `/tmp/regression-final.png`。

## 遗留
- 单用户演示系统里所有台都是同一 DEMO_USER_ID 的成员，所以「跨台访问其他真实用户数据」暂不成立；Guard 的价值在于接多用户后立刻生效，以及阻断纯 id 猜测访问不存在/未加入的台。
- 若后续要做「成员角色权限（owner/editor/viewer）」，可在 Guard 里扩展 members.role。
