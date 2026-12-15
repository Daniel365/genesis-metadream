# 需求3「各大媒体平台选项统一维护 · 一稿多吃复用 · 文案统一」完成度审计

> 调研子代理产出，仅调研与文档，未改动任何代码。
> 审计对象：`/Applications/MyMedia/project/media-work/metadream-media`
> 审计时间：2026-12-15
> 判定口径：以 `apps/web/app/constants/catalog.ts` 与 `apps/api/src/common/catalog/catalog.ts` 两份目录为唯一契约；凡消费侧另写平台 key 列表、中文名/别名、平台文案者，一律记为「未收口」。

---

## 0. 结论摘要

| 维度 | 结论 | 完成度 |
|---|---|---|
| 统一目录本体 | 前后端 `catalog.ts` 完全镜像：12 个 key、`label/shortLabel/aliases/surfaces/kind/support*`、`PLATFORM_KEYS`、`COMPLIANCE_PLATFORM_KEYS`、`normalizePlatform/platformLabel/platformsFor` 逐字段一致 | ✅ 完成 |
| 用户列举 7 平台齐全性 | 抖音/小红书/视频号/B站/快手/微博/知乎 全部有稳定 key、中文名、别名、surfaces，且恰好等于 `COMPLIANCE_PLATFORM_KEYS` | ✅ 完成 |
| wechat 与 wechat_channels 分离 | 目录中彻底分开（key/label/aliases/surfaces/kind 均不同），但**后端 agentic 规则解析存在真实串台 bug**：说「微信视频号」会同时选中两个 key | ⚠️ 目录完成、消费侧有 P0 bug |
| 消费侧收口 | 合规页、选题筛选、规则面板、副驾触发词、封面比例已改从目录派生；但**素材库、发布页、一稿多吃页、后端默认文案、模板、agentic prompt、sources 服务仍大面积写死** | ❌ 大量遗漏 |
| 文案一致性 | 同一 `wechat` 在不同页面显示为「公众号」/「微信公众号」；`other` 显示「其他来源」/「其他」；一稿多吃页标题/按钮/预览仍写死平台中文名 | ❌ 不一致 |

**核心判断：目录建好了，但只接通了约一半消费点。需求3「文案统一 / 一稿多吃复用」在素材库、发布、一稿多吃页和后端默认文案上仍未兑现。**

---

## 1. 审计范围与方法

- 读统一目录：`apps/web/app/constants/catalog.ts`（424 行）、`apps/api/src/common/catalog/catalog.ts`（385 行）全文。
- 全仓 grep：中文平台名（抖音/小红书/视频号/公众号/B站/快手/微博/知乎/微信/YouTube/推特）+ key（`douyin/xiaohongshu/wechat_channels/wechat/bilibili/kuaishou/weibo/zhihu/xhs`），覆盖 `apps/web`（Vue/TS）、`apps/api`（TS）、`e2e`（JS）、SQL/JSON/seed 数据。
- 逐处读取命中文件的上下文，确认是「业务必需写死」（如适配器域名、CDN Referer）还是「应收口到目录」。本文表格只列后者；适配器域名、CDN Referer、种子 URL 等属于平台对接实现，不在需求3范围，已在 §3.3 说明。

---

## 2. 统一目录现状与契约

### 2.1 两端镜像一致性（✅ 逐字段一致）

| 契约项 | web `constants/catalog.ts` | api `common/catalog/catalog.ts` | 一致 |
|---|---|---|---|
| `PlatformKey` 联合 | L16–28，12 key | L10–22，12 key | ✅ |
| `PlatformDef` 字段 | L44–65 | L36–47 | ✅ |
| `PLATFORMS` 顺序/内容 | L71–209 | L50–188 | ✅ 逐字段相同 |
| `PLATFORM_KEYS` | L212–225 | L190–203 | ✅ |
| `COMPLIANCE_PLATFORM_KEYS`（7） | L231–239 | L209–217 | ✅ 同集合同顺序 |
| `PLATFORM_LABELS` | L245–247 | L222–224 | ✅ |
| `normalizePlatform` | L249–261（未知→`other`） | L226–238 | ✅ |
| `platformLabel` | L263–265 | L240–242 | ✅ |
| `platformsFor(surface)` | L268–270（排除 virtual） | L244–246 | ✅ |
| `RATIOS` / `normalizeRatio` / `ratiosFor` | L299–424 | L268–385 | ✅ |

契约要点（目录注释 L1–14 / L1–8）：`wechat`=公众号、`wechat_channels`=视频号彻底分开；`xhs` 等旧值只在 aliases 中保留并归一到 `xiaohongshu`；`saved` 为 `kind='virtual'` 不进主选择列表；未知平台→`other`；双端不互相 import、靠契约镜像保持同步。

### 2.2 用户列举 7 平台核对表（✅ 齐全且一致）

> 用户列举的 7 个平台恰好等于 `COMPLIANCE_PLATFORM_KEYS`（合规差异化 7 平台）。统一目录另有第 8 个业务平台 `wechat`（公众号）及 `x/youtube/other/saved`，属额外扩展，不影响本项核对。

| 平台 | key | label | shortLabel | aliases | 两端一致 | surfaces（两端相同） |
|---|---|---|---|---|---|---|
| 抖音 | `douyin` | 抖音 | 抖音 | 抖音/tiktok/dy/douyin | ✅ | sources,library,compliance,repurpose,review,agentic,rules,publish（全） |
| 小红书 | `xiaohongshu` | 小红书 | 小红书 | 小红书/redbook/xhs/红书/xiaohongshu | ✅ | sources,library,compliance,repurpose,review,agentic,rules,publish（全） |
| 视频号 | `wechat_channels` | 视频号 | 视频号 | 视频号/微信视频号/channels/wechat_channels | ✅ | compliance,repurpose,review,rules,publish（**无 sources/library/agentic**） |
| B站 | `bilibili` | B站 | B站 | B站/b站/哔哩哔哩/bilibili/b23 | ✅ | sources,library,compliance |
| 快手 | `kuaishou` | 快手 | 快手 | 快手/kuaishou/ks | ✅ | sources,library,compliance,publish |
| 微博 | `weibo` | 微博 | 微博 | 微博/weibo | ✅ | sources,library,compliance,publish |
| 知乎 | `zhihu` | 知乎 | 知乎 | 知乎/zhihu | ✅ | sources,library,compliance,publish |

补充：`wechat`（公众号）= label「公众号」、aliases 含「公众号/微信/微信公众号/weixin/mp.weixin/wechat」、`supportCompliance:false`、surfaces 为 sources,library,repurpose,agentic,rules,publish（**无 compliance**）。这一设计正确：公众号不参与违禁词平台差异化。

**需要注意的契约缺口（非缺失但会影响消费）：**
- `wechat_channels`（视频号）未列入 `sources`/`agentic` surface，但 `agentic.service.ts:586` 会把用户说的「视频号」解析成 `wechat_channels` 并下发给 `setFilter`；而选题抽屉选项 `SOURCE_PLATFORMS`（`useSourcesFilter.ts:31–33`）只取 surfaces 含 `sources` 的平台，不含视频号 → 解析出的 key 在前端回显时匹配不到对应 chip。属 surfaces 与消费逻辑不一致，见 §3.1 P0-3。
- alias 冲突风险：`wechat.aliases` 含「微信」，`wechat_channels.aliases` 含「微信视频号」。`normalizePlatform` 按 `PLATFORMS` 顺序（视频号 order3 先于公众号 order4）建索引，「微信视频号」先命中视频号，目录层正确；但 `agentic.service.ts` 的正则解析写反了优先级（见 P0-1）。

### 2.3 已正确从目录派生的消费点（正面清单，勿在修复中回退）

| 文件:行号 | 说明 |
|---|---|
| `apps/api/src/compliance/compliance.rules.ts:17–43` | `COMPLIANCE_PLATFORMS=COMPLIANCE_PLATFORM_KEYS`、`PLATFORM_LABEL` 从 `PLATFORMS` 派生 |
| `apps/api/src/compliance/compliance.controller.ts:11–17` | `/compliance/meta` 的 `platforms[{key,label}]` 从上述常量生成 |
| `apps/web/app/components/CompliancePanel.vue:33,169,234` | 平台选项取 `/compliance/meta`，label 来自后端目录派生 |
| `apps/web/app/composables/useSourcesFilter.ts:3,31–33,114–118,173–174` | 选题平台选项/别名归一/label 全部走 `PLATFORMS`+`normalizePlatform` |
| `apps/web/app/composables/copilotActions.ts:134–141` | `setFilter` 平台匹配 `SOURCE_PLATFORMS` |
| `apps/web/app/composables/useAgenticCopilot.ts:28,633–641` | 副驾平台触发词从 `PLATFORMS` 的 label/shortLabel/key/aliases 派生 |
| `apps/web/app/components/WorkspaceRulesPanel.vue:262,283,286` | 规则面板平台/比例选项从目录派生 |
| `apps/web/app/pages/cover.vue:128`、`production.vue:111` | 比例选项从 `RATIOS/normalizeRatio` 派生（需求5，非本文重点） |
| `apps/web/app/pages/repurpose.vue:108,117–118` | 一稿多吃格式 **label** 从 `PLATFORMS.find().label` 拼（但文案未收口，见 P1-1） |

---

## 3. 遗漏 / 不一致清单（文件:行号 | 现状 | 应改成）

### 3.1 P0 契约级：写死平台 key 列表 / 别名解析串台

| # | 文件:行号 | 现状 | 应改成 |
|---|---|---|---|
| P0-1 | `apps/api/src/agentic/agentic.service.ts:586–587` | 平台规则数组依次 `/微信视频号\|视频号\|wechat_channels/i→wechat_channels`、**紧接** `/微信\|公众号\|wechat/i→wechat`。`re.test(q)` 对「微信视频号」会同时命中两条 → 一次问答同时选中「视频号」和「公众号」两个 key，**两平台未彻底分开** | 视频号规则先命中后从 q 中剔除已匹配片段再跑公众号规则；或公众号正则改为负向前瞻 `(?!视频号)`：`/微信(?!视频号)\|公众号\|wechat/i`；最优解：别名→key 解析统一调用 `normalizePlatform()`，正则只做「命中哪个 alias」探测，不再自带 key 语义 |
| P0-2 | `apps/api/src/agentic/agentic.service.ts:64` | prompt 中文别名规则写死「抖音→douyin、小红书→xiaohongshu、微信→wechat、推特/X→x、YouTube→youtube」，**遗漏视频号/B站/快手/微博/知乎**，且「微信→wechat」与视频号混淆 | 模板串从 `PLATFORMS`（或 `platformsFor('agentic')`）生成 `${label}→${key}` 映射注入 prompt，声名 `wechat_channels=视频号`、`wechat=公众号` |
| P0-3 | `apps/api/src/agentic/agentic.service.ts:586` + `apps/web/app/composables/useSourcesFilter.ts:31–33` | 视频号可解析为 `wechat_channels`，但 `SOURCE_PLATFORMS` 不含该 key（surfaces 无 sources），前端回显丢失 | 二选一：①目录给 `wechat_channels` 增加 `sources` surface（若产品允许视频号选题）；②`setFilter` 下发前按 `platformsFor('agentic')` 或 `SOURCE_PLATFORMS` 做交集过滤，并在 prompt/提示里声明当前面支持的平台 |
| P0-4 | `apps/api/src/agentic/tools.registry.ts:93` | `setFilter` 的 description 写死旧 key 列表 `douyin/xiaohongshu/wechat/x/youtube/other/saved` 与中文别名，而 `parameters.platforms.enum` 用的是 `PLATFORM_KEYS`（12 个，含视频号/B站/快手/微博/知乎）→ **描述与 schema 不一致，模型被误导** | description 由 `PLATFORMS`/`platformsFor('sources')` 拼接生成：`平台 key：${keys.join('/')}；别名映射：${aliases.map(...)}` |
| P0-5 | `apps/api/src/sources/sources.service.ts:20` | 本地复刻 `const PLATFORMS = ['douyin','xiaohongshu','wechat','x','youtube','other','saved']`，缺 bilibili/kuaishou/weibo/zhihu/wechat_channels，与统一目录同名却不同集 | 删除本地常量，改 `import { PLATFORMS, platformsFor } from '../common/catalog/catalog'` 并用 `platformsFor('sources')`（或显式全平台常量）；若语义是「采集适配器支持集」则重命名 `COLLECT_ADAPTER_PLATFORMS` 并注明与目录关系 |
| P0-6 | `apps/api/src/sources/sources.service.ts:671` | `platformName = (p) => ({douyin:'抖音',xiaohongshu:'小红书',wechat:'公众号',x:'X',youtube:'YouTube'}[p] ?? p ?? '其他')` 写死中文名 + 缺 5 平台 | 改 `platformLabel(p)`（来自 catalog），未知值天然回退 key/`other` |
| P0-7 | `apps/api/src/sources/sources.service.ts:735` | 采集默认 `platforms: ['douyin','xiaohongshu','wechat']` 写死 | 从目录派生默认集（如 `platformsFor('sources').filter(...).map(p=>p.key)`），或提为具名常量随目录同步 |
| P0-8 | `apps/api/src/workspaces/templates.ts:84,102,113,131,142,160,171,189,200,218` | 5 套工作台模板的 `collect.platforms` / `repurpose.formats` 写死，且大量使用 legacy `xhs`（L102/L131/L189）、`wechat`（实为公众号）；**无视频号/快手/微博/知乎** | `collect.platforms` 全部改为 catalog key（`xhs`→`xiaohongshu`，视频号场景用 `wechat_channels`）；`repurpose.formats` 走统一 format key（`wechat`/`xiaohongshu`）；模板 label/summary 文案从目录 label 插值 |
| P0-9 | `apps/api/src/repurpose/repurpose.service.ts:14–16,37,90,99,111,132` + `apps/api/src/tasks/jobs.service.ts:16` | 一稿多吃用 `normalizeFormat` 私有函数维护 `xhs/xiaohongshu` 双 key，SQL `format IN (?, 'xhs')`，job type `xhs`，label 写死「小红书图文/公众号长文」 | 复用 catalog 的 `normalizePlatform` 做 format 归一（或把 `normalizeFormat` 提到公共模块并与 catalog 共用别名表）；DB 迁移把存量 `xhs` 统一为 `xiaohongshu` 后去掉 SQL 特例；label 改 `platformLabel(format)` + 业务后缀 |
| P0-10 | `apps/api/src/agentic/agentic.service.ts:614` | 关键词停用词正则写死 `抖音\|小红书\|微信\|公众号\|推特...`，缺视频号/B站/快手/微博/知乎别名 | 由 `PLATFORMS.flatMap(p=>[...p.aliases,p.label,p.key])` 生成停用词片段 |

### 3.2 P1 文案/选项级：同平台不同中文名、写死平台选项

| # | 文件:行号 | 现状 | 应改成 |
|---|---|---|---|
| P1-1 | `apps/web/app/pages/repurpose.vue:3,25,50,56,58,78,85,89,95,100` | 页面标题、卡片标题、按钮、预览标签、空态、任务面板标题、Badge、提示全部写死「公众号长文/小红书图文/微信公众号·图文预览/复制公众号富文本」；仅 `formats` label（L117–118）从 catalog 拼 | 模板中所有平台名改从 `formats` 的 `label`（已由 catalog 派生）插值：`{{ wechatLabel }}长文`、`{{ xhsLabel }}图文`；「复制公众号富文本」等提示改 `复制{{ wechatLabel }}富文本`。保留「长文/图文/富文本/编辑器」等业务后缀，只把平台名收口 |
| P1-2 | `apps/web/app/components/library/shared.ts:28–43` | `sourceOptions` 写死 7 项，`wechat` 显示 **「微信公众号」**（目录为「公众号」），缺 wechat_channels/kuaishou/weibo/zhihu；`sourceColor` 同为写死的 tailwind class | `sourceOptions` 改 `platformsFor('library').map(p=>({value:p.key,label:p.label}))`；`sourceLabel` 改 `platformLabel`；`sourceColor` 用目录的 `p.color`（hex）或保留设计 token 但从目录 key 索引 |
| P1-3 | `apps/web/app/components/library/LibraryFilterPanel.vue:137–146,166,188–191` | 与 shared.ts 同款写死副本，`wechat`=「微信公众号」，缺 4 平台，`sourceColor` 再写死一遍 | 直接复用 `library/shared.ts` 收口后的 `sourceOptions/sourceLabel/sourceColor`，删除本文件的重复定义（避免第三份真相） |
| P1-4 | `apps/web/app/components/VideoPreview.vue:179–180` | `SOURCE_LABELS` 写死，`wechat`=「公众号」，`other`=「其他」（目录为「其他来源」），缺 4 平台 | 改 `sourceLabelOf = (v) => platformLabel(normalizePlatform(v))`，删除本地 map |
| P1-5 | `apps/web/app/pages/publish.vue:29,152,154,312` | 空态「还没有添加抖音/小红书/视频号账号」、Dialog「支持抖音、小红书、视频号」、placeholder 抖音 URL 写死；而 `addAccount`（L312）实际只提交 `platform:'douyin'` → **文案承诺 3 平台、代码只支持 1 个** | 选项从 `platformsFor('publish').filter(p=>p.supportPublish)` 生成并渲染；若后端仅支持 douyin，要么补齐 upload/parse，要么文案据实收窄。二者的真相必须对齐 |
| P1-6 | `apps/api/src/settings/settings.controller.ts:85,153,169,190,195,197,198,209` | 默认 FAQ/文章文案写死平台名与画幅用途：「公众号长文与小红书图文」「选公众号或小红书」「3:4 竖版用于抖音、小红书；4:3 横版用于视频号封面和公众号头图」「未绑定抖音账号」等 | 平台名用 `platformLabel()` 模板插值；画幅用途从 `RATIOS[].platforms` 反查生成（如 `RATIOS.find(r=>r.key==='4:3').platforms.map(platformLabel)`）；集中到 `settings` 文案常量文件，禁止散落 |
| P1-7 | `apps/web/app/pages/settings.vue:139` | 「抖音 / 小红书 / 视频号榜单与作品采集」写死 | 从目录 `platformsFor('sources')` 拼接，或至少复用 P1-6 后端下发的文案 |
| P1-8 | `apps/web/app/pages/tasks.vue:115–117,137` | `RESULT_LINK` 与 `typeLabel` 写死 `xhs`/`deep_article` 及其中文「小红书图文/公众号长文」 | 保留 job type 常量，但 label 改 `platformLabel()` 派生（`xhs`→`xiaohongshu`）；与 P0-9 的 job type 归一同步 |
| P1-9 | `apps/web/app/pages/billing.vue:7,29,37,56,173,184,209,211,216,219–220,230,239` | 计费/权益文案大量写死「公众号长文/小红书/抖音 / 小红书 / 视频号提取转写」等 | 平台名统一走 `platformLabel()` 插值或复用后端 settings 文案（P1-6）；计费业务词（长文/图卡/转写）保留 |
| P1-10 | `apps/web/app/layouts/default.vue:111`、`apps/web/app/pages/today.vue:116`、`apps/web/app/composables/useCommands.ts:120`、`apps/web/app/components/AppTopbar.vue:266,276` | 导航/命令/建议文案写死「公众号长文或小红书图文」等 | 用目录 label 插值生成提示串；命令 id 用 key 保持稳定，显示名随目录 |
| P1-11 | `apps/web/app/components/sources/SourceBoardCard.vue:204–205`、`apps/web/app/lib/sourceInsights.ts:42–43` | 平台色值以 key→css 字符串写死（与目录 `color` 并存） | 若统一视觉，改从 `PLATFORMS.find(p=>p.key).color` 生成；若属品牌视觉定制，至少集中一处并注明 |
| P1-12 | `apps/web/app/components/AppTopbar.vue:266,276`、`components/copilot/CopilotComposer.vue:89`、`components/copilot/CopilotSurface.vue:159`、`composables/useAgenticCopilot.ts:641`、`pages/sources.vue:190,205` | 搜索建议/副驾示例/停用词/视频情报文案写死「抖音」「公众号排版」等 | 示例文案用 `platformsFor('agentic')` 的第一个平台 label 生成；停用词按 P0-10 收口；「视频情报」若业务固定抖音适配器可保留，但应注明属适配器而非平台选项 |
| P1-13 | `apps/web/app/components/ui/RisingTopicCard.vue:48,115,309–311` | 「以抖音主战场」「抖音原生热点」默认文案写死，且 `platformsLabel` 直接 join 原始值（可能是 key 或中文，格式不统一） | 默认主战场从目录 label 取；join 前统一 `platformLabel(normalizePlatform(p))` |
| P1-14 | `apps/api/src/storage/storage.service.ts:622–631` | seed 公告写死「小红书图文」「抖音 / 小红书后台一键同步」 | 若属一次性公告可保留历史文本；若为动态文案则走 P1-6 模板。标为 P2 也可，统一列入台账 |

### 3.3 明确不在需求3范围（无需改，避免误伤）

- 平台域名 / URL 模板：`sources.vue:205`、`publish.vue:154`、`LibraryImportDrawer.vue:21`、`video-intel/apify-douyin.adapter.ts:15–24,74` 等（适配器对接实现）。
- CDN Referer / 防盗链：`common/media-stream.ts:11`、`sources.service.ts:178–179,457–492`、`video-intel/*`（网络请求正确性）。
- AI 提示词里的业务描述用词（`ai.service.ts:333–334`「公众号主笔」、`video-intel.service.ts:380,390`「抖音视频摘要」）：属内容生成风格，非平台选项；如追求极致统一可用 `platformLabel` 插值，优先级最低。
- 目录自身 12 项、合规规则注释里的中文说明（`compliance.rules.ts:502–612`）：key 正确、文案为规则解释，保留。

---

## 4. 逐条修复方案（建议执行顺序）

**第一步 · 消除契约串台（P0）**
1. `agentic.service.ts`：抽出 `parsePlatformKeys(q)` 统一函数，内部遍历 `PLATFORMS` 的 aliases/label/key 构造正则，按 `order` 命中、命中后从剩余串中剔除，杜绝「微信视频号」双命中；prompt 别名映射由目录模板生成（P0-1/P0-2/P0-10）。
2. `tools.registry.ts:93`：`setFilter.description` 由 `PLATFORMS` 生成，与 `enum: PLATFORM_KEYS` 对齐（P0-4）。
3. 决策 `wechat_channels` 是否进 sources surface：进则改目录 `surfaces` 加 `sources`；不进则在副驾 `setFilter` 下发前按 `SOURCE_PLATFORMS` 交集过滤（P0-3）。

**第二步 · 收口写死的平台列表（P0）**
4. `sources.service.ts`：删本地 `PLATFORMS`，改 import 目录；`platformName` 改 `platformLabel`；默认 platforms 从目录派生（P0-5/6/7）。
5. `workspaces/templates.ts`：模板 `xhs`→`xiaohongshu`，补齐视频号/快手/微博/知乎场景，文案由 label 插值（P0-8）。
6. `repurpose.service.ts` + `jobs.service.ts`：统一 format 归一到 catalog；DB 迁移存量 `xhs`，去掉 SQL 特例与私有 map；label 走 `platformLabel`（P0-9）。

**第三步 · 统一中文名与选项（P1）**
7. 素材库：`shared.ts` 作为唯一来源，改从 `platformsFor('library')` 派生；`LibraryFilterPanel.vue`、`LibraryBrowser.vue`、`LibraryAssetCard.vue`、`LibraryListItem.vue`、`LibraryTimeline.vue`、`VideoPreview.vue` 全部复用，删除重复 map（P1-2/3/4）。
8. 一稿多吃页：`repurpose.vue` 模板平台名全部从已派生的 `formats.label` 插值（P1-1）。
9. 发布页：`publish.vue` 选项从 `platformsFor('publish').filter(p=>p.supportPublish)` 生成，并对齐后端实际支持范围（P1-5）。
10. 后端默认文案：`settings.controller.ts` 集中成文案常量模块，平台名 `platformLabel()`、画幅用途从 `RATIOS[].platforms` 反查（P1-6）；前端 settings/billing/today/layout/commands/topbar 复用或同法插值（P1-7/9/10）。

**第四步 · 防止回归**
11. 加目录一致性单测（见 §5），把「消费侧不得出现平台中文名/旧 key 字面量」纳入 lint 规则（白名单排除适配器/公告）。

---

## 5. 完成后应如何写 e2e 断言（锁契约，不锁文案外观）

原则：**断言平台集合、key、别名映射、映射唯一性这类稳定契约；不断言 `innerText === '抖音'` 这类外观文案。** 现有 `e2e/ego-all.js:68,79,85,89` 以 `[data-testid="platform-douyin"]` + 「抖音未回显」文案断言，testid 用 key 形式本身 OK，但失败信息/断言语义应改为锁 key 与 `aria-pressed`，不依赖中文标签。

建议断言集：

1. **目录镜像断言（单测/接口）**：加载两端 catalog，断言 `web.PLATFORM_KEYS` 深等于 `api.PLATFORM_KEYS`；`web.COMPLIANCE_PLATFORM_KEYS === api.COMPLIANCE_PLATFORM_KEYS` 且恰为 7 项 `['douyin','xiaohongshu','wechat_channels','bilibili','kuaishou','weibo','zhihu']`；逐 key 断言 `label/shortLabel/aliases/surfaces/kind/support*` 深度相等。
2. **别名归一断言**：`normalizePlatform` 对 `['xhs','红书','xiaohongshu','小红书']` 全部返回 `xiaohongshu`；`['视频号','微信视频号','wechat_channels']` 全部返回 `wechat_channels`；`['公众号','微信公众号','wechat']` 全部返回 `wechat`；未知串返回 `other`。**关键互斥断言：`normalizePlatform('微信视频号') !== normalizePlatform('微信')`。**
3. **副驾解析断言（P0-1 回归）**：post 一条 message「帮我找微信视频号最近 7 天低粉爆款」，断言下发的 `setFilter.platforms` **恰为** `['wechat_channels']`，不含 `wechat`；再发「找微信公众号」，断言恰为 `['wechat']`。
4. **compliance meta 契约**：`GET /compliance/meta` 返回 `platforms.map(p=>p.key)` 深等于 `COMPLIANCE_PLATFORM_KEYS`，且每个 `label` 等于目录 `PLATFORM_LABELS[key]`；断言不含 `wechat`（公众号不参与合规）。
5. **各业务面选项等于目录过滤结果**：选题抽屉 `[data-testid^="platform-"]` 的 testid 后段集合 === `platformsFor('sources').map(key)` + `saved`；素材库筛选项 === `platformsFor('library').map(key)`；规则面板 === `platformsFor('rules').map(key)`。**断言 key 集合，不断言显示文字。**
6. **一稿多吃复用断言**：创建一份母稿，分别以 `format='wechat'`/`format='xiaohongshu'` 调 generate，断言两条 `repurpose_outputs` 的 `format` 字段为稳定 key；断言按 `xhs` 查询能命中 `xiaohongshu` 产物（兼容未迁移完的存量）。不断言产物标题含「小红书」。
7. **文案唯一性断言（轻量）**：遍历所有渲染平台 chip 的 DOM，收集同一 key 的 `textContent`，断言跨页面完全一致（比较是否相等，**不比较等于某个固定字符串**）——这样目录改 label 时断言不碎，但能抓住「同平台不同名」回归。

---

## 6. 修复优先级与验收清单

| 优先级 | 事项 | 涉及文件 | 验收标准 |
|---|---|---|---|
| P0 | 微信视频号/公众号解析串台 | `agentic.service.ts:586–587,64,614` | e2e §5.3 通过，`微信视频号`只产出 `wechat_channels` |
| P0 | tool description 与 schema 不一致 | `tools.registry.ts:93` | description 含 12 key，与 enum 相等 |
| P0 | 后端 sources 本地平台副本 | `sources.service.ts:20,671,735` | 无本地 `PLATFORMS` 字面量，`platformName` 不再自定义 |
| P0 | 模板 legacy `xhs` + 缺平台 | `workspaces/templates.ts` 10 处 | 无 `xhs` 字面量，7 平台按场景覆盖 |
| P0 | 一稿多吃双 key | `repurpose.service.ts`, `jobs.service.ts:16` | format 归一走目录，存量兼容测试通过 |
| P1 | wechat 显示名不一致 | `library/shared.ts:31`, `LibraryFilterPanel.vue:141`, `VideoPreview.vue:179`, `sources.service.ts:671` | 跨平台同 key label 相等（§5.7） |
| P1 | 素材库/发布/一稿多吃/设置/计费写死文案 | §3.2 各文件 | 平台名全部目录派生，选项集合等于 surfaces 过滤结果 |
| P2 | 品牌色/公告/适配器文案 | §3.3 | 标注豁免，不纳入「写死平台名」lint |

**总评**：统一目录本体（契约层）已完成且质量高；需求3 的剩余工作集中在**消费侧收口**，其中后端 agentic 的两平台串台是唯一会造成功能错误的 P0，其余为文案与选项一致性问题。按 §4 四步执行并补 §5 契约型断言后，可判定需求3 闭环。
