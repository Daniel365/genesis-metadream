# 第二轮返工平台统一消费侧收尾报告（代理 B）

## 目标与范围

本次按 `docs/IMPLEMENTATION_SPEC.md`「第二轮返工 Spec」及 `docs/research/PLATFORM_CATALOG_AUDIT.md` §3/§4/§5，完成需求3 消费侧收口：消费统一 catalog（不重定义平台/比例常量）、修掉 P0「微信视频号」双命中真 bug、统一格式归一与中文文案。仅修改代理 B 独占文件，未触碰 catalog.ts、copilotActions.ts、production.service.ts、cover.service.ts、mcp.service.ts、components/skills/*、components/ui/*、pages/writing.vue，未改 e2e/，未提交 git。

## 修改文件与要点

### API

- `apps/api/src/agentic/agentic.service.ts`
  - 新增并导出 `parsePlatformKeys(input: string): PlatformKey[]`：从统一目录 `PLATFORMS` 的 key/label/shortLabel/aliases 构造正则，别名按长度优先排序并逐条从剩余串剔除；对 ASCII 短别名加词边界避免误命中。「微信视频号」只产出 `['wechat_channels']`，「微信公众号」只产出 `['wechat']`，修复 P0 双命中。
  - `SYSTEM_PROTOCOL` 别名表补齐视频号/B站/快手/微博/知乎等 12 key；`ruleBasedToolCalls` 的 format 归一改经 `normalizePlatform`，停用词表由目录 alias/label/key 动态构造（含词边界）。
  - setFilter 解析按 `platformsFor('sources')` surface 约束：视频号（wechat_channels）不进 sources surface，因此不会被错误加入 sources 筛选；`saved` 虚拟筛选项保留。
- `apps/api/src/agentic/tools.registry.ts`
  - `setFilter.description` 由 `PLATFORMS`/`PLATFORM_KEYS` 生成，enum 与描述同为 12 key；明确「微信视频号/视频号=wechat_channels、微信公众号/微信=wechat、我的收藏=saved」。比例描述由 `RATIOS`/`ratioLabel`/`ratiosFor` 派生，未自建别名表；`normalizeRatio` 别名（wide/cinema→21:9、2:3/3:2 中英文别名）继续来自 catalog，随目录自动生效。
- `apps/api/src/sources/sources.service.ts`
  - 删除本地 `PLATFORMS` 数组，改 import 目录；stats/默认采集规则经 `platformsFor('sources')` 派生；平台展示名改 `platformLabel`。wechat_channels 因目录 surfaces 不含 sources，未擅自加入 sources surface。
- `apps/api/src/workspaces/templates.ts`
  - import `platformLabel`，legacy `xhs` 全部替换为 `xiaohongshu`；补齐视频号/快手/微博/知乎等场景；label/summary 从目录 label 插值。
- `apps/api/src/repurpose/repurpose.service.ts`
  - format 统一走 `normalizePlatform`（`canonicalFormat`），list/detail 去掉 SQL `format IN (?, 'xhs')` 特例，改 JS 侧归一过滤，兼容存量 xhs 读取；新写入一律稳定 key（`wechat`/`xiaohongshu`）。enqueue type 去掉 `'xhs'`，label 由目录插值。
- `apps/api/src/tasks/jobs.service.ts`
  - 实际路径为 `apps/api/src/tasks/jobs.service.ts`（`apps/api/src/jobs/jobs.service.ts` 不存在）；JobType 删除 `'xhs'` 新写入成员，存量 DB 原值仅透传。
- `apps/api/src/settings/settings.controller.ts`
  - 帮助文案 `platformLabel` 插值；新增 `RATIO_HELP`，从 `RATIOS` 反查比例用途，覆盖 9:16/2:3/3:4/4:5/1:1/4:3/3:2/16:9/21:9，修正旧 4:3 归属并补 2:3/3:2/21:9 说明。

### Web

- `apps/web/app/pages/repurpose.vue`
  -  formats/Actions/Panel 标题/空态/记录 Badge 等写死的「公众号长文/小红书图文/微信公众号·图文预览」全部改由 `platformLabel(normalizePlatform(key))` 插值；规则别名归一改为 `normalizePlatform`，删除本地 `formatMap`。
- `apps/web/app/pages/publish.vue`
  - 账号空态与 Dialog 说明由 `platformLabel` 插值；文案与实际只提交 `platform: 'douyin'` 对齐（示例 URL placeholder 保留）。
- `apps/web/app/pages/cover.vue`
  - 已检查：比例选项/说明已由 `RATIOS`、`normalizeRatio`、`ratioLabel` 派生，无需改动。
- `apps/web/app/components/library/shared.ts`
  - `sourceOptions` 从 `platformsFor('library')` 派生；`sourceLabel` 经 `normalizePlatform` 查目录；`sourceColor` 覆盖全 12 key，别名归一走目录。
- `apps/web/app/components/library/LibraryFilterPanel.vue`
  - 删除本地重复 sourceOptions/sourceLabel/sourceColor，统一复用 `./shared`；保留「全部来源」筛选项。
- `apps/web/app/components/library/LibraryBrowser.vue`
  - 删除 `other → '其他'` 特例，统一走 `sourceLabel`。
- `apps/web/app/components/VideoPreview.vue`
  - 实际路径为 `apps/web/app/components/VideoPreview.vue`（不是 `components/preview/VideoPreview.vue`）；`SOURCE_LABELS` 本地中文 map 改为 `platformLabel(normalizePlatform(v))`。
- `apps/web/app/pages/settings.vue`、`billing.vue`、`today.vue`
  - 写死的平台中文名改目录 label 插值；wechat 统一为目录 label「公众号」，other 统一为「其他来源」。

## 验证与自查

- `pnpm --filter @metadream/api build`（tsc -p tsconfig.json）：通过，无错误。
- `pnpm --filter @metadream/web build`（nuxt build）：通过，无错误；仅 `css.devSourcemap` 弃用警告（与本任务无关）。
- lead 集成核查：`parsePlatformKeys('微信视频号')` 实测只输出 `['wechat_channels']`；agentic prompt 别名、tools.registry 描述、templates、library/shared 目录派生、repurpose formatLabel 均已落地。

## 越界项与不确定处

- lead 已核实 `writing.controller.ts:64`、`writing.service.ts:416-417` 无比例硬编码，无需处理。
- `apps/web/app/components/layout` 目录不存在，layout/commands/topbar 范围未发现额外写死平台中文名；未扩展改动范围（lead 要求收尾）。
- e2e 未改：建议 lead 新增断言只锁 key 集合与别名归一（如「微信视频号」→`wechat_channels`、「微信公众号」→`wechat`、xhs→xiaohongshu、PLATFORM_KEYS 长度/集合），不要锁中文文案字面值。
- 未 commit；工作区改动保留供 lead 集成。
