# 平台选项与视频/封面比例统一维护 · 可执行调研方案

> 调研范围：`apps/web`（Nuxt 前端）+ `apps/api`（NestJS API）。本文所有"现状"结论均来自实际 grep/read 的代码与行号，未做推测；"建议/方案"部分才是设计草案。
> 关联需求：需求3「各大媒体平台选项统一维护」、需求5「视频比例与封面比例统一维护」。
> 本轮只产出文档，未改动任何产品代码。

---

## 一、结论先行

1. **平台没有单一数据源，且 `wechat` 这个 key 存在语义分裂**：在素材/选题侧它代表「微信公众号」（`useSourcesFilter.ts:32`、`library/shared.ts:31`），在工作台规则面板里它代表「视频号」（`WorkspaceRulesPanel.vue:284`），在一稿多吃里它代表「公众号长文」（`repurpose.vue:114`），而合规引擎另起 `wechat_channels` 表示视频号（`compliance.rules.ts:20,27`）。同一 key 至少承载 3 种语义，是本次统一要解决的头号问题。
2. **平台清单数量与顺序四处不一致**：合规 7 个（含 B站/快手/微博/知乎 + 视频号）、选题 7 个（含 x/youtube/saved，无 B站/快手/微博/知乎）、素材库 7 个（含 B站，无 saved）、规则面板 5 个、一稿多吃 2 个。顺序也互相打架（x 与 youtube 在选题侧和素材库侧相反）。
3. **中文别名归一化写了 4 遍**：`useSourcesFilter.ts:118-126`、`useAgenticCopilot.ts:615-618`、`tools.registry.ts:90`、`agentic.service.ts:63`，各写各的，新增平台必须四处同步，漏一处副驾就识别不了。
4. **比例的最大问题是"规则集"与"页面可选集"对不上**：工作台规则允许 `3:4 / 9:16 / 1:1 / 16:9`（`WorkspaceRulesPanel.vue:289`），封面页却只有 `3:4 / 4:3` 两个按钮，并用 `cover.vue:115-120` 的硬编码把 `9:16→3:4`、`1:1/16:9→4:3`。**`4:3` 从来不是规则表里的合法值，却被提交给 API**（`cover.vue:186` → `cover.service.ts:63-67`）。这是明确的语义 bug，不是设计取舍。
5. **成片比例被二元写死**：前端 `production.vue:30,150`、API `production.service.ts:14,117`、Agentic `tools.registry.ts:68-70`、`mcp.service.ts:192`、`agentic.service.ts:649`、`copilotActions.ts:376` 全是 `9:16 / 16:9` 二选一（或三元强转），加任何新比例要改 6+ 处。
6. **建议**：新建共享常量包 `packages/shared`（当前 pnpm-workspace.yaml 只有 `apps/*`，需扩展），平台表 + 比例表各一份，前端 composable 与 API 都从它派生；合规侧的 `/compliance/meta`（`compliance.controller.ts:10-17` → `CompliancePanel.vue:153`）已是"服务端单一来源"的正确范式，可作为统一方案的样板推广。
7. 统一后必须守住的兼容底线：`xhs ↔ xiaohongshu`、`wechat ↔ 公众号长文/wechat_channels ↔ 视频号`、`saved` 虚拟项、各平台别名、已有 workspace_settings 里存的历史 key。

---

## 二、需求3 现状取证：平台选项散落清单

### 2.1 逐处 key / label / 顺序 / 图标 / 用途

| # | 文件:行号 | 定义形式 | key 列表（按原顺序） | label 文案 | 图标/颜色 | 用途 |
|---|---|---|---|---|---|---|
| P1 | `apps/web/app/composables/useSourcesFilter.ts:29-37` | `SOURCE_PLATFORMS` 常量 | `douyin, xiaohongshu, wechat, x, youtube, other, saved` | 抖音/小红书/**微信公众号**/X/YouTube/其他来源/我的收藏 | 无 | 选题页筛选抽屉、chip 文案（`:185-186 platformLabel`） |
| P2 | `apps/web/app/composables/useSourcesFilter.ts:118-126` | `platformMap` 别名表 | 同上 + `redbook, 微信, weixin, 推特, twitter, yt, 其他, 收藏…` | — | 无 | 副驾参数归一化 |
| P3 | `apps/web/app/composables/useAgenticCopilot.ts:615-618` | `platformTable` 二维表 | `抖音→douyin, 小红书→xiaohongshu, 微信→wechat, 公众号→wechat, youtube→youtube, 推特→x, x→x` | 同上 | 无 | 自然语言 → setFilter 平台参数 |
| P4 | `apps/api/src/agentic/tools.registry.ts:67` | `PLATFORM_KEYS` | `douyin, xiaohongshu, wechat, x, youtube, other, saved` | 无（description 里写别名，`:90`） | 无 | tool calling 白名单（`:95-98,118`） |
| P5 | `apps/api/src/agentic/agentic.service.ts:63` | prompt 文本规则 | `抖音→douyin, 小红书→xiaohongshu, 微信→wechat, 推特/X→x, YouTube→youtube` | — | 无 | 告诉模型平台 key 映射 |
| P6 | `apps/api/src/compliance/compliance.rules.ts:20` | `COMPLIANCE_PLATFORMS` | `douyin, xiaohongshu, wechat_channels, bilibili, kuaishou, weibo, zhihu` | — | 无 | 合规平台全集 / 规则过滤 |
| P7 | `apps/api/src/compliance/compliance.rules.ts:24-32` | `PLATFORM_LABEL` | 同 P6 | 抖音/小红书/**视频号**/B站/快手/微博/知乎 | 无 | `/compliance/meta` 输出（P8） |
| P8 | `apps/api/src/compliance/compliance.rules.ts:550-608` | `PLATFORM_OVERRIDES` | 同 P6（7 个） | — | 无 | 平台差异化等级覆盖 |
| P9 | `apps/api/src/compliance/compliance.controller.ts:10-17` | `GET /compliance/meta` | 由 P6+P7 生成 | 同 P7 | 无 | 前端 `CompliancePanel.vue:104-105,153` 动态拉取 |
| P10 | `apps/web/app/components/library/shared.ts:28-36` | `sourceOptions` | `douyin, xiaohongshu, wechat, bilibili, youtube, x, other` | 抖音/小红书/**微信公众号**/B站/YouTube/X/其他 | 无 | 素材库筛选（`:38 sourceLabel`） |
| P11 | `apps/web/app/components/library/shared.ts:40-43` | `sourceColor` | 同 P10（少 1 个 other 有值） | — | `bg-rose-400 / bg-red-400 / bg-emerald-400 / bg-sky-400 / bg-red-500 / bg-foreground / bg-muted-foreground` | 素材库 chip 圆点 |
| P12 | `apps/web/app/components/library/LibraryFilterPanel.vue:137-146` | `sourceOptions`（**P10 的复制品**） | `all, douyin, xiaohongshu, wechat, bilibili, youtube, x, other` | 抖音/小红书/**微信公众号**/B站/YouTube/X/其他 | 无 | 素材库筛选面板 |
| P13 | `apps/web/app/components/library/LibraryFilterPanel.vue:188-191` | `sourceColor`（**P11 的复制品**） | 同 P10 | — | 同 P11 | 同上 |
| P14 | `apps/web/app/lib/sourceInsights.ts:41-48` | `PLATFORM_GRADIENTS` | `douyin, xiaohongshu, wechat, x, youtube, other` | — | `linear-gradient(...)` 6 组 | 无封面时的占位底色（`:51-52`） |
| P15 | `apps/web/app/components/WorkspaceRulesPanel.vue:281-287` | `platformOptions` | `douyin, xiaohongshu, wechat, x, youtube` | 抖音/小红书/**视频号**/X/YouTube | 无 | 工作台采集平台勾选（`:85-97`） |
| P16 | `apps/web/app/components/WorkspaceRulesPanel.vue:290-293` | `formatOptions` | `wechat, xhs` | 公众号长文/小红书图文 | 无 | 一稿多吃格式勾选 |
| P17 | `apps/web/app/pages/repurpose.vue:113-116` | `formats` | `wechat, xiaohongshu` | 公众号长文/小红书图文 | 无 | 一稿多吃 Tab（`:125 format`） |
| P18 | `apps/web/app/pages/repurpose.vue:144-145` | `formatMap` | `xhs→xiaohongshu, wechat→wechat, xiaohongshu→xiaohongshu` | — | 无 | **补丁**：规则里写 xhs，页面用 xiaohongshu |
| P19 | `apps/web/app/pages/publish.vue:29,152,312` | 文本 + 提交写死 | 文案「抖音/小红书/视频号」，提交 `platform: 'douyin'` | 抖音/小红书/视频号 | 无 | 复盘账号添加（无平台选择 UI） |
| P20 | `apps/api/src/workspaces/templates.ts:84,113,142,171,200` | 模板 `collect.platforms` | 各模板分别取 `douyin/xhs(×)/wechat/x/youtube` 子集 | — | 无 | 工作台模板默认采集平台 |
| P21 | `apps/api/src/workspaces/templates.ts:102,131,160,189,218` | 模板 `repurpose.formats` | `wechat,xhs` / `xhs` / `wechat` / `xhs,wechat` / `wechat` | — | 无 | 工作台模板默认一稿多吃格式 |
| P22 | `apps/api/src/sources/sources.service.ts:20` | `PLATFORMS` | `douyin, xiaohongshu, wechat, x, youtube, other, saved` | — | 无 | 素材统计 `countByPlatform` |
| P23 | `apps/api/src/sources/sources.service.ts:671` | `platformName` 内联 map | `douyin, xiaohongshu, wechat, x, youtube` | 抖音/小红书/**公众号**/X/YouTube | 无 | 热点描述文案 |
| P24 | `apps/api/src/review/review.service.ts:42,47` | 默认值 | fallback `'douyin'` | — | 无 | 复盘账号 platform 默认 |
| P25 | `apps/web/app/pages/sources.vue:120,435` | 消费 P1 | — | 通过 `platformLabel` | — | 只消费，不定义 |
| P26 | `apps/web/app/components/CompliancePanel.vue:153` | 消费 P9 | — | 由 API 提供 | — | 唯一走服务端单一来源的 UI ✅ |

### 2.2 不一致点归纳

1. **key 语义漂移（P0）**
   - `wechat`：P1/P10/P12 = 微信公众号；P15 = 视频号；P17 = 公众号长文（产出格式）；P5 = 微信泛称；P23 = 公众号。
   - `wechat_channels`（合规）= 视频号，与 P15 的 `wechat` 冲突。
   - `xhs`（P16/P21）vs `xiaohongshu`（P1/P10/P17）靠 P18 补丁对齐。
2. **数量/覆盖不一致**：
   - 合规独有：`wechat_channels, bilibili, kuaishou, weibo, zhihu`（5 个，前 4 个在素材侧完全缺席）。
   - 选题/agentic 独有：`x, youtube, saved, other`。
   - 素材库独有：`bilibili`。
   - `saved` 是"我的收藏"虚拟项，不是平台，却和平台混在同一枚举（P1/P4/P22）。
3. **顺序不一致**：P1 是 `…wechat,x,youtube,other,saved`；P10/P12 是 `…wechat,bilibili,youtube,x,other` —— `x` 与 `youtube` 位置相反。P6 是 `…wechat_channels,bilibili,kuaishou,weibo,zhihu`。
4. **label 文案不一致**：`wechat` 出现「微信公众号」「视频号」「公众号」「微信」四种叫法；`other` 出现「其他来源」「其他」；`saved` 出现「我的收藏」「收藏」。
5. **图标/颜色散落且口径不同**：只有颜色没有图标；P11/P13 是 tailwind class，P14 是 CSS gradient，二者互不引用；P14 缺 `bilibili`，导致 B站素材占位色走 `other` 兜底。
6. **别名表重复 4 处**（P2/P3/P4 描述/P5），无共享来源。
7. **发布能力无字段**：`supportPublish` 从未被表达；P19 复盘账号只支持 `douyin` 且无选择 UI，文案却声称支持 3 个平台。

---

## 三、需求5 现状取证：比例散落清单

### 3.1 逐处比例值与用途

| # | 文件:行号 | 比例值 | 用途 |
|---|---|---|---|
| R1 | `apps/web/app/pages/production.vue:3` | `9:16 / 16:9` | 页头描述文案 |
| R2 | `apps/web/app/pages/production.vue:30` | `9:16 竖版 / 16:9 横版` | Segmented 画幅选择（仅 2 项） |
| R3 | `apps/web/app/pages/production.vue:131,150` | `form.ratio = '9:16'` | 表单默认值 / Job 类型字段 |
| R4 | `apps/web/app/pages/cover.vue:63` | `3:4 竖版 / 4:3 横版` | Segmented 画幅选择（仅 2 项） |
| R5 | `apps/web/app/pages/cover.vue:72` | `16:9` | SkeletonCards 骨架比例（写死，与当前选择无关） |
| R6 | `apps/web/app/pages/cover.vue:76,83` | `3:4→1080×1440 / 4:3→1440×1080` | 预览 aspect class / 尺寸 Badge |
| R7 | `apps/web/app/pages/cover.vue:108,115-120` | `3:4` 默认；注释声明规则集 `3:4/9:16/1:1/16:9`；watch 把 `9:16→3:4`、其余→`4:3` | **规则集到页面集的硬编码映射** |
| R8 | `apps/web/app/pages/cover.vue:186` | `ratio: ratio.value` | 提交给 `/video-covers`（可能提交 `4:3`） |
| R9 | `apps/web/app/components/WorkspaceRulesPanel.vue:289,297` | 规则全集 `['3:4','9:16','1:1','16:9']`，默认 `['3:4']` | 工作台封面默认画幅（`:164-176,359-364`） |
| R10 | `apps/web/app/components/VideoPreview.vue:20-22,142-160` | `9/16` 占位、`clamp(0.4, 2.6)`、metadata 真实 w/h | 播放器按真实宽高比渲染 |
| R11 | `apps/web/app/components/ui/MediaCard.vue:59,65,71` | union `9:16 / 4:5 / 16:9`，默认 `9:16` | 通用媒体卡 aspect class |
| R12 | `apps/web/app/components/ui/SkeletonCards.vue:24,27,30-31` | union `9:16 / 4:5 / 16:9`，默认 `9:16` | 骨架卡 aspect class |
| R13 | `apps/web/app/components/sources/SourceBoardCard.vue:7,10` | `3/4` | 选题看板封面（`aspect-[3/4]`） |
| R14 | `apps/web/app/components/library/LibraryAssetCard.vue:16-17` | `3/4` | 素材卡封面（`aspect-[3/4]`） |
| R15 | `apps/api/src/production/production.service.ts:14` | union `9:16 / 16:9` | `CreateProductionDto.ratio` 类型 |
| R16 | `apps/api/src/production/production.service.ts:117` | `body.ratio === '16:9' ? '16:9' : '9:16'` | 服务端二元强转（非法值静默降级） |
| R17 | `apps/api/src/cover/cover.service.ts:32` | fallback `'3:4'` | 历史 cover 行缺省比例 |
| R18 | `apps/api/src/cover/cover.service.ts:63-67` | `body.ratios ?? [body.ratio] ?? ['3:4']` | 封面任务比例列表，无白名单校验 |
| R19 | `apps/api/src/workspaces/templates.ts:32` | `CoverRules.ratios: string[]` | 规则类型（无枚举约束） |
| R20 | `apps/api/src/workspaces/templates.ts:101,130,159,188,217` | `['3:4','9:16','1:1'] / ['3:4'] / ['16:9'] / ['9:16'] / ['3:4']` | 5 套模板默认封面比例 |
| R21 | `apps/api/src/agentic/tools.registry.ts:68-70,267` | `PRODUCTION_RATIO enum ['9:16','16:9']` | produceVideo 参数白名单 |
| R22 | `apps/api/src/mcp/mcp.service.ts:192` | `args.ratio === '16:9' ? '16:9' : '9:16'` | MCP 入口二元强转 |
| R23 | `apps/api/src/agentic/agentic.service.ts:649` | `/16[:：]9/ → '16:9' : '9:16'` | 自然语言解析比例 |
| R24 | `apps/web/app/composables/copilotActions.ts:376` | `value(params.ratio) === '16:9' ? '16:9' : '9:16'` | 前端副驾 produceVideo 二元强转 |
| R25 | `apps/api/src/settings/settings.controller.ts:190` | `3:4 竖版用于抖音、小红书；4:3 横版用于视频号封面和公众号头图` | 帮助中心文案 |
| R26 | `e2e/ego-spec-1213.js:298,309,322` | `9:16` | 副驾链路 e2e 断言（改白名单时需保留） |

### 3.2 比例口径冲突

1. **封面规则集 ≠ 封面页面集**：规则 `3:4/9:16/1:1/16:9`（R9）vs 页面 `3:4/4:3`（R4），中间靠 R7 映射，`4:3` 不在规则集里却出现在提交数据（R8）与帮助文案（R25）。
2. **成片只有 2 选，且 5 处独立二元强转**：R2/R15/R16/R21/R22/R23/R24 —— 任何新比例（如 3:4 竖版成片、1:1 方形）会被静默吞掉。
3. **UI 比例 union 三套口径**：`9:16/4:5/16:9`（R11/R12）、`3:4/4:3`（R4）、`3:4/9:16/1:1/16:9`（R9）—— 没有共同来源，Tailwind `aspect-[x/y]` 类名散落在 R6/R10/R13/R14。
4. **尺寸标注只覆盖 2 种**（R6），新增比例无处取像素尺寸。
5. **R5 骨架比例写死 `16:9`**，与用户选中的封面比例脱节。

---

## 四、建议统一清单

### 4.1 平台统一表（建议值）

> key 决策原则：**保留存量数据 key 不变，新增缺失平台，消除 `wechat` 语义分裂**。`wechat` 继续表示「微信公众号」（因为素材表 sources.platform 存量数据如此，P1/P10/P23 一致），「视频号」统一用 `wechat_channels`（对齐合规侧 P6）。`saved` 降级为虚拟项、不进平台主表。

| order | key | label / shortLabel | aliases | color | gradient | kind | surfaces | 支持发布 | 常用比例 | 备注 |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `douyin` | 抖音 / 抖音 | 抖音、tiktok、dy | `#111827`/`#3f3f46` | 暗灰渐变 | source+publish | sources,library,compliance,repurpose,agentic | ✅ | `9:16` | P19 现唯一支持发布 |
| 2 | `xiaohongshu` | 小红书 / 小红书 | 小红书、redbook、xhs、红书 | `#be123c`/`#f43f5e` | 玫红渐变 | source+publish | 全场景 | ✅ | `3:4`,`1:1` | 统一 `xhs`→此 key，P18 补丁可删 |
| 3 | `wechat` | 微信公众号 / 公众号 | 微信、微信公众号、weixin、mp.weixin | `#065f46`/`#10b981` | 翠绿渐变 | source+publish | sources,library,repurpose,agentic | ✅ | `1:1`,`2.35:1` | 修正 P15 的错误 label |
| 4 | `wechat_channels` | 视频号 / 视频号 | 视频号、微信视频号、channels | `#07c160` | 翠绿渐变 | source+publish | compliance,rules,publish | ✅ | `9:16` | 新增；与 `wechat` 彻底分开 |
| 5 | `bilibili` | B站 / B站 | B站、哔哩哔哩、bilibili、b23 | `#00a1d6` | 蓝色渐变 | source+publish | library,compliance | ✅ | `16:9` | 素材侧现缺（P10 有、P1 无） |
| 6 | `kuaishou` | 快手 / 快手 | 快手、kuaishou、ks | `#ff4906` | 橙色渐变 | source+publish | compliance | ✅ | `9:16` | 新增到统一表 |
| 7 | `weibo` | 微博 / 微博 | 微博、weibo | `#e6162d` | 红色渐变 | source+publish | compliance | ✅ | `16:9`,`1:1` | 新增 |
| 8 | `zhihu` | 知乎 / 知乎 | 知乎、zhihu | `#0066ff` | 蓝色渐变 | source+publish | compliance | ✅ | `16:9` | 新增 |
| 9 | `x` | X / X | X、推特、twitter、x.com | `#0f172a`/`#334155` | 深灰渐变 | source | sources,library,agentic | ⭕ | `16:9` | 无发布能力 |
| 10 | `youtube` | YouTube / YT | YouTube、yt、油管 | `#7f1d1d`/`#dc2626` | 红色渐变 | source | sources,library,agentic | ⭕ | `16:9` | 无发布能力 |
| 11 | `other` | 其他来源 / 其他 | 其他、其他来源、unknown | `#312e81`/`#6366f1` | 靛蓝渐变 | source | 全场景 | ⭕ | — | 兜底 |
| — | `saved` | 我的收藏 | 收藏、saved | — | — | **virtual** | sources,agentic | ⭕ | — | 不进平台主表，单独 `VIRTUAL_FILTERS` |

> 上表 color/gradient 在存量代码里有据可查的用原值（P11/P14）：douyin/xiaohongshu/wechat/x/youtube/other；bilibili 用 P11 的 `bg-sky-400` 对应蓝；其余平台取品牌主色作为新增建议，需设计确认。

### 4.2 比例统一表（建议值）

> 覆盖用户点名的市面主流平台标准 + 现有代码里已在用的值，按用途分类。`category` 决定它出现在哪个选择器：成片（production）/ 封面（cover）/ 图文（repurpose）/ 头图（header）。

| key | label | 宽×高 | category | 适用平台 | 说明 |
|---|---|---|---|---|---|
| `9:16` | 9:16 竖版 | 1080×1920 | video, cover, graphic | 抖音、视频号、快手、小红书 | 短视频主战场；现 R2/R4/rules 都有 |
| `3:4` | 3:4 竖版 | 1080×1440 | cover, graphic | 小红书、抖音 | 现封面默认（R6/R7/R17） |
| `4:5` | 4:5 竖版 | 1080×1350 | graphic, cover | 小红书、微博 | 现 MediaCard/SkeletonCards 已用（R11/R12） |
| `1:1` | 1:1 方形 | 1080×1080 | cover, graphic | 小红书、微博、公众号 | 现 rules 有（R9）；公众号封面方形 |
| `16:9` | 16:9 横版 | 1920×1080 | video, cover, header | B站、微博、知乎、公众号头图 | 现 R2/R9 都有 |
| `4:3` | 4:3 横版 | 1440×1080 | cover, graphic | 视频号封面、公众号头图 | **保留**：兼顾现 R4/R6/R25 存量；标注为 legacy 兼容项 |
| `2.35:1` | 2.35:1 宽幅 | 900×383 | header | 微信公众号封面 | 新增：公众号封面标准宽幅 |
| `1:1` 头图 | 见上方 `1:1` | 1080×1080 | header | 公众号 | 复用，不重复定义 |

> 约束建议：`production` 只允许 `category ⊇ video` 的比例（当前只有 9:16、16:9，未来可加 3:4 竖版成片）；`cover` 允许 `category ⊇ cover`；`repurpose` 图卡允许 `graphic`；预览卡按 `graphic` + `cover`。选择器直接由 category 过滤，不再写死数组。

---

## 五、统一数据源 TypeScript 类型定义草案

> 落位建议：`packages/shared/src/platforms.ts`、`packages/shared/src/ratios.ts`、`packages/shared/src/index.ts`。`pnpm-workspace.yaml` 增加 `packages/*`；`apps/web` 与 `apps/api` 各加一条 workspace 依赖。若第一阶段不想动 workspace，退而求其次：web 放 `apps/web/app/constants/platforms.ts` + `ratios.ts`，API 放 `apps/api/src/common/constants/`，并在 CI 加一致性校验脚本（见 §6.3）。

```ts
// packages/shared/src/platforms.ts
export type PlatformKind = 'source' | 'publish' | 'virtual';
export type PlatformSurface =
  | 'sources' | 'library' | 'compliance' | 'repurpose' | 'review' | 'agentic' | 'rules';

export interface PlatformDef {
  /** 全局唯一稳定 key；存量数据 key 保持不变 */
  key: string;
  /** 默认中文短名，用于 chip / tab / 报告 */
  label: string;
  /** 紧凑场景标签（可选，缺省用 label） */
  shortLabel?: string;
  /** 中文/英文别名，NL 归一化唯一来源 */
  aliases: readonly string[];
  /** 品牌主色（hex） */
  color: string;
  /** 占位封面渐变（CSS background-image），可选 */
  gradient?: string;
  /** 迁移期兼容：素材库 chip 的 tailwind class */
  legacyDotClass?: string;
  /** 平台语义分类；virtual 不进平台主选择列表 */
  kind: PlatformKind;
  /** 出现在哪些业务面，前端选择器据此过滤 */
  surfaces: readonly PlatformSurface[];
  /** 是否可作为发布/复盘账号目标 */
  supportPublish: boolean;
  /** 是否参与违禁词平台差异化规则 */
  supportCompliance: boolean;
  /** 一稿多吃产出格式 key（仅 repurpose 面用），如 wechat→'wechat' */
  repurposeFormat?: string;
  /** 该平台常用比例 key（引用 RatioDef.key） */
  defaultRatios: readonly string[];
  /** 展示顺序，越小越靠前 */
  order: number;
}

export const PLATFORMS: readonly PlatformDef[] = [/* 见 §4.1 表 */] as const;

export type PlatformKey = (typeof PLATFORMS)[number]['key'];

/** 唯一别名归一入口：替代 P2/P3/P4/P5 四份手写表 */
export function normalizePlatform(input: string): PlatformKey | undefined {
  const v = String(input ?? '').trim().toLowerCase();
  return PLATFORMS.find(
    (p) =>
      p.key === v ||
      p.label.toLowerCase() === v ||
      p.shortLabel?.toLowerCase() === v ||
      p.aliases.some((a) => a.toLowerCase() === v),
  )?.key;
}

export function platformsFor(surface: PlatformSurface): PlatformDef[] {
  return PLATFORMS.filter((p) => p.kind !== 'virtual' && p.surfaces.includes(surface));
}
```

```ts
// packages/shared/src/ratios.ts
export type RatioCategory = 'video' | 'cover' | 'graphic' | 'header';

export interface RatioDef {
  /** 稳定 key，格式 `w:h` */
  key: string;
  label: string;
  width: number;
  height: number;
  /** 允许出现在哪些选择器 */
  category: readonly RatioCategory[];
  /** 适用平台 key（引用 PlatformDef.key） */
  platforms: readonly string[];
  /** 旧数据兼容：该 key 是历史遗留值 */
  legacy?: boolean;
}

export const RATIOS: readonly RatioDef[] = [/* 见 §4.2 表 */] as const;

export function ratiosFor(category: RatioCategory): RatioDef[] {
  return RATIOS.filter((r) => r.category.includes(category));
}

export function ratioOptions(category: RatioCategory) {
  return ratiosFor(category).map((r) => ({ key: r.key, label: r.label }));
}

/** Tailwind aspect class 唯一生成处，替代 R6/R11/R12/R13/R14 散落的类名 */
export function aspectClass(key: string): string {
  const r = RATIOS.find((x) => x.key === key);
  return r ? `aspect-[${r.width}/${r.height}]` : 'aspect-video';
}

/** 兼容旧规则值：9:16→3:4、1:1/16:9→4:3 的映射收敛为一处（先保留，后续灰度移除） */
export const LEGACY_COVER_RATIO_MAP: Record<string, string> = {
  '9:16': '3:4',
  '1:1': '4:3',
  '16:9': '4:3',
};
```

```ts
// apps/web/app/composables/usePlatforms.ts（前端消费层）
import { PLATFORMS, platformsFor, normalizePlatform, type PlatformSurface } from '@metadream/shared';
export function usePlatforms(surface: PlatformSurface) {
  const options = computed(() => platformsFor(surface).map((p) => ({
    key: p.key, label: p.label, value: p.key, color: p.color,
  })));
  const labelOf = (key: string) => PLATFORMS.find((p) => p.key === key)?.label ?? key;
  const colorClassOf = (key: string) => PLATFORMS.find((p) => p.key === key)?.legacyDotClass ?? 'bg-muted-foreground';
  return { options, labelOf, colorClassOf, normalizePlatform };
}
```

---

## 六、逐文件改造清单

### 6.1 需求3：平台统一改造

| 序 | 文件 | 动作 | 具体改动 |
|---|---|---|---|
| 1 | `pnpm-workspace.yaml` | 增 | `packages/*`；新增 `packages/shared/{package.json,tsconfig.json,src/index.ts,src/platforms.ts,src/ratios.ts}` |
| 2 | `apps/web/package.json`、`apps/api/package.json` | 改 | 增加 `"@metadream/shared": "workspace:*"` 依赖 |
| 3 | `apps/web/app/composables/useSourcesFilter.ts` | 改 | 删 `SOURCE_PLATFORMS`（`:29-37`）、删 `platformMap`（`:118-126`），改用 `usePlatforms('sources')` + `normalizePlatform`；`platformLabel`（`:185-186`）改调 `labelOf`；`saved` 走 `VIRTUAL_FILTERS` 分支 |
| 4 | `apps/web/app/composables/useAgenticCopilot.ts` | 改 | `platformTable`（`:615-618`）替换为 `PLATFORMS.filter(surfaces 含 agentic)` 生成；`text.includes(label)` 改为遍历 `aliases` |
| 5 | `apps/web/app/components/WorkspaceRulesPanel.vue` | 改 | `platformOptions`（`:281-287`）改用 `usePlatforms('rules')`；**修正 `wechat` 的 label 从「视频号」为「微信公众号」**，视频号另用 `wechat_channels`；`formatOptions`（`:290-293`）改用 repurpose format 来源，消除 `xhs` |
| 6 | `apps/web/app/components/library/shared.ts` | 改 | `sourceOptions`（`:28-36`）、`sourceLabel`（`:38`）、`sourceColor`（`:40-43`）改由共享表派生，保留导出名兼容调用方 |
| 7 | `apps/web/app/components/library/LibraryFilterPanel.vue` | 改 | 删本地重复的 `sourceOptions`（`:137-146`）与 `sourceColor`（`:188-191`），import 自 `library/shared.ts` |
| 8 | `apps/web/app/lib/sourceInsights.ts` | 改 | `PLATFORM_GRADIENTS`（`:41-48`）替换为共享表 `gradient`，补 `bilibili` |
| 9 | `apps/web/app/pages/repurpose.vue` | 改 | `formats`（`:113-116`）改由共享表 `repurposeFormat` 派生；删 `formatMap`（`:144-145`）；`format.value === 'wechat'` 判断（`:25,50,78,214`）改用 `repurposeFormat` 字段 |
| 10 | `apps/web/app/pages/publish.vue` | 改 | 添加账号 Dialog（`:152-157`）增加平台 Select（选项来自 `platformsFor('review').filter(supportPublish)`）；`:312` 的 `platform: 'douyin'` 改为 `newPlatform.value` |
| 11 | `apps/web/app/components/CompliancePanel.vue` | 保留 | 已是服务端单一来源（`:153`），仅把 API 的 label 换成共享表 label，避免双源 |
| 12 | `apps/api/src/compliance/compliance.rules.ts` | 改 | `COMPLIANCE_PLATFORMS`（`:20`）、`PLATFORM_LABEL`（`:24-32`）改为从共享表 `filter(supportCompliance)` 派生；`PLATFORM_OVERRIDES`（`:550-608`）key 保持 `wechat_channels` 不动 |
| 13 | `apps/api/src/agentic/tools.registry.ts` | 改 | `PLATFORM_KEYS`（`:67`）改为共享表派生；`:90` description 的别名文案改为由 `aliases` 自动生成，杜绝手写漂移 |
| 14 | `apps/api/src/agentic/agentic.service.ts` | 改 | `:63` prompt 里的平台映射改为从共享表注入 |
| 15 | `apps/api/src/sources/sources.service.ts` | 改 | `PLATFORMS`（`:20`）改为共享表（排除 virtual）；`:671 platformName` 改用共享 `labelOf` |
| 16 | `apps/api/src/workspaces/templates.ts` | 改 | 模板 `collect.platforms`（`:84,113,142,171,200`）把 xhs 归一为 xiaohongshu，补 `wechat_channels` 需评估存量数据；`repurpose.formats`（`:102,131,160,189,218`）xhs→xiaohongshu |
| 17 | `apps/api/src/review/review.service.ts` | 改 | `:42,47` fallback `'douyin'` 改为共享常量默认值 |
| 18 | `apps/api/src/compliance/compliance.controller.ts` | 改 | `:14` 直接输出共享表（含 aliases/color 可选），保持前端零改动即可升级 |

### 6.2 需求5：比例统一改造

| 序 | 文件 | 动作 | 具体改动 |
|---|---|---|---|
| 1 | `apps/web/app/composables/useRatios.ts`（新增） | 增 | 封装 `ratiosFor(category)`、`aspectClass(key)`、`labelOf(key)`、legacy 映射 |
| 2 | `apps/web/app/pages/production.vue` | 改 | `:30` Segmented 改 `:options="ratioOptions('video')"`；`:150` 默认值取共享默认；`:3` 描述文案由表生成 |
| 3 | `apps/web/app/pages/cover.vue` | 改 | `:63` Segmented 改 `ratioOptions('cover')`；删 `:115-120` 硬编码映射，改调 `LEGACY_COVER_RATIO_MAP`；`:72` 骨架比例跟随 `ratio`；`:76,83` aspect class 与尺寸改由 `RATIOS` 查表；`:186` 提交值校验白名单 |
| 4 | `apps/web/app/components/WorkspaceRulesPanel.vue` | 改 | `:289` `ratioOptions` 改 `ratiosFor('cover')` 的 key 列表；`:297` 默认值来自共享表 |
| 5 | `apps/web/app/components/ui/MediaCard.vue`、`SkeletonCards.vue` | 改 | `:59/:24` 的 union 改为 `string`，`ratioClass`（`:71/:30-31`）改 `aspectClass(props.ratio)` |
| 6 | `apps/web/app/components/sources/SourceBoardCard.vue`、`library/LibraryAssetCard.vue` | 改 | `:10/:17` 的 `aspect-[3/4]` 改 `:class="aspectClass('3:4')"`（集中到一处） |
| 7 | `apps/web/app/components/VideoPreview.vue` | 改 | `:145,160` 占位比例 `9/16` 改为从共享表读取 `9:16` 的 width/height；`:157 clamp` 阈值可保留 |
| 8 | `apps/api/src/production/production.service.ts` | 改 | `:14` DTO 类型改 `string`；`:117` 二元强转改为共享表 `ratiosFor('video')` 白名单校验，非法值 400 而非静默降级 |
| 9 | `apps/api/src/cover/cover.service.ts` | 改 | `:32,63-67` fallback 与白名单改用共享表；过滤掉不在 `RATIOS` 里的 key |
| 10 | `apps/api/src/workspaces/templates.ts` | 改 | `:32` `CoverRules.ratios` 类型可加注释指向共享表；`:101,130,159,188,217` 值全部在表内（`16:9`/`3:4`/`9:16`/`1:1` 均合法） |
| 11 | `apps/api/src/agentic/tools.registry.ts` | 改 | `:68-70` `PRODUCTION_RATIO` enum 改由 `ratiosFor('video')` 生成 |
| 12 | `apps/api/src/mcp/mcp.service.ts`、`agentic/agentic.service.ts`、`apps/web/app/composables/copilotActions.ts` | 改 | `:192`/`:649`/`:376` 三处二元强转统一改调共享 `normalizeRatio`，避免新增比例被吞 |
| 13 | `apps/api/src/settings/settings.controller.ts` | 改 | `:190` 帮助文案改为从比例表 label + 平台 label 拼装 |
| 14 | `e2e/ego-spec-1213.js` | 改 | `:298,309,322` 断言保留（9:16 仍为默认），补充新增比例的解析 case |

### 6.3 迁移顺序（建议分 3 个 PR）

1. **PR1 · 建源**：加 `packages/shared`，写入两张表 + 类型 + helper，不改任何页面。补单测：`normalizePlatform` 覆盖全部 alias、两张表 key 唯一、`aspectClass` 输出正确。
2. **PR2 · 前端收口**：按 §6.1 的 1–11、§6.2 的 1–8 改前端；重点验证 repurpose `xhs` 补丁删除后仍能消费存量 workspace_settings。
3. **PR3 · API 对齐 + 灰度**：按 §6.1 的 12–18、§6.2 的 9–14 改 API；把三元/二元强转改为白名单校验（先 warn 日志，再 400）；CI 加一致性校验：扫描 `apps/**` 里残留的硬编码平台数组/比例数组，命中即失败。

---

## 七、验收要点

### 平台统一
- [ ] 全仓库 grep `xhs` 仅剩：存量数据兼容层（`LEGACY_PLATFORM_ALIASES`）与 e2e 夹具，业务代码零裸用。
- [ ] 全仓库 grep 平台数组字面量（如 `['douyin','xiaohongshu'`）仅出现在 `packages/shared/src/platforms.ts`。
- [ ] `wechat` label 在所有 UI 一致为「微信公众号」；「视频号」统一为 `wechat_channels`，规则面板不再把 wechat 显示成视频号。
- [ ] 新增平台（如 `kuaishou`）只需改 1 处常量，即可出现在合规 UI、agentic 工具 schema、prompt 别名识别、帮助文案。
- [ ] `/compliance/meta` 返回的平台清单与共享表一致；`CompliancePanel` 不再自带本地清单。
- [ ] `saved` 不作为平台出现在发布账号选择里。
- [ ] 存量 workspace_settings（含 `xhs`、`wechat`）加载后 UI 仍正确显示，不丢勾选。

### 比例统一
- [ ] 封面页、规则面板、模板默认值三者的可选比例集合完全一致，且都来自 `ratiosFor('cover')`。
- [ ] 封面页不再出现"规则里 4 种、页面 2 种"的映射注释；`4:3` 明确标为 legacy 兼容值。
- [ ] 成片比例新增到表后，前端 Segmented、API DTO 校验、Agentic tool enum、MCP 入口、自然语言解析 5 处同步生效，无需改业务代码。
- [ ] 所有比例选择器的 label 含中文说明与宽高（如「9:16 竖版 · 1080×1920」），尺寸由表提供。
- [ ] 预览/卡片/骨架的 aspect class 由 `aspectClass()` 统一生成，代码里无散落 `aspect-[3/4]` 之类硬编码。
- [ ] API 对非法 ratio 返回明确错误，不再静默降级为 9:16。
- [ ] e2e `ego-spec-1213.js` 原有 9:16 链路保持绿，补充封面比例切换与新增比例的用例。

### 通用
- [ ] 本轮未改产品代码，仅新增本文档；改造由后续 PR 执行。
- [ ] 所有改造 PR 附 grep 证据（改造前/后），证明单一数据源生效。
