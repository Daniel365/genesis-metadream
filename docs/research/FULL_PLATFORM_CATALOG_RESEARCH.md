# 全量平台清单调研 · 采集平台 / 默认产出共用一份目录

> 调研范围：`apps/web/app/constants/catalog.ts`、`apps/api/src/common/catalog/catalog.ts`、`apps/web/app/components/WorkspaceRulesPanel.vue`、`apps/api/src/{sources,repurpose,compliance,workspaces}/*`、`e2e/jimeng-config-matrix-spec.mjs`、`e2e/round2-verify-spec.mjs`。
> 关联需求（m02590）：「01 选题采集规则」采集平台太少、「05 一稿多吃·产出规则」默认产出太少；**不固化原有逻辑，全量开放多种平台，两处共用一份清单**。
> 本文只做调研与方案，未改任何产品代码。所有"现状"均来自实际代码行号，未做推测。

---

## 一、结论先行（TL;DR）

1. **根因确认**：`WorkspaceRulesPanel.vue:350` 的 `platformOptions = PLATFORMS.filter(p => p.surfaces?.includes('rules'))` 只筛出 **5 个**平台（douyin / xiaohongshu / wechat_channels / wechat / other）；`:355-357` 的 `formatOptions` 再叠一层 `['wechat','xiaohongshu'].includes(p.key)` 只剩 **2 个**。用户说的"太少"就是这两处 filter，不是目录本身缺平台。
2. **方案定调**：**扩大目录而不是保留小子集**。把 41 个真实平台的 `surfaces` 同时加上 `rules` + `repurpose`，`platformOptions` 与 `formatOptions` 都改为从同一份 `PLATFORMS` 按 `key` 派生（只排除 `kind==='virtual'` 的 `saved` 与兜底 `other`）；`togglePlatform` / `toggleFormat` / hydrate 里 `repurpose.formats = next.filter(k => ['wechat','xiaohongshu'].includes(k))` 的硬编码同步去掉，改为 `next` 全量。
3. **清单规模**：建议 **43 个 key**（41 个真实可选主列表平台 + 2 个非选择项 `other`/`saved`），覆盖用户点名的全部平台并扩展至今日头条、西瓜视频、B站系自媒体号、掘金/CSDN/简书、小宇宙、朋友圈/QQ空间、TikTok/Instagram/Facebook/LinkedIn/Threads/Pinterest/Telegram/Medium/Substack/Reddit 等，目标 ≥25 已大幅超出。
4. **边界必须说清**：**配置层全量开放 ≠ 执行层已具备能力**。采集执行（`sources.service.ts` 的 `platformsFor('sources')` + 上游适配器）与产出执行（`repurpose.service.ts:start()` 只有 `xiaohongshu` 图卡、`wechat` 长文两个 renderer）维持现状；配置放行后短期走兜底 renderer，后续用 registry 扩展。合规 7 平台 `COMPLIANCE_PLATFORM_KEYS` **保持独立、一个都不动**。
5. **双端镜像硬约束**：`PlatformKey` / `PLATFORMS` / `PLATFORM_KEYS` / `COVER_DISPLAY_RATIO` 必须在两个 `catalog.ts` 逐字节同步；尤其 `COVER_DISPLAY_RATIO: Record<PlatformKey, …>` 漏补新 key 会直接编译失败。

---

## 二、现状根因取证（改哪里、为什么）

| 位置 | 现状 | 后果 |
|---|---|---|
| `WorkspaceRulesPanel.vue:350` | `platformOptions` 只取 `surfaces` 含 `rules` 的 5 个 | 01 采集平台选项少 |
| `WorkspaceRulesPanel.vue:355-357` | `formatOptions` 在 `repurpose` 面上再 `filter(['wechat','xiaohongshu'])` | 05 默认产出只有 2 个 |
| `WorkspaceRulesPanel.vue:397,438,456` | hydrate 与两个 toggle 里 `repurpose.formats = enabledPlatforms.filter(k => ['wechat','xiaohongshu'].includes(k))` | 即便 01 勾选更多平台，05 也只回填 2 个，无法"共用一份" |
| `catalog.ts` 两端 `PLATFORMS` | 12 个 key，其中 7 个平台 `surfaces` 不含 `rules`、8 个不含 `repurpose` | 目录层就没给全量面，filter 自然筛不出来 |
| `repurpose.service.ts:87,156` | `assertFormatAllowed` 校验 `format ∈ enabledPlatforms ∩ platformsFor('repurpose')` | 全量开放 `repurpose` surface 后所有平台放行；执行层需 renderer（见 §四） |
| `sources.service.ts:736-746` | `enabledPlatforms ∩ platformsFor('sources')` 才进采集执行 | 采集执行仍受 surfaces('sources') 与实际适配器约束，配置开放不自动扩容 |

> 关键：**目录已经建成且双端镜像正确**（审计见 `docs/research/PLATFORM_CATALOG_AUDIT.md` §2.1），本轮是**扩容 + 解除消费侧 filter**，不是重建。

---

## 三、全量平台清单（建议数据）

### 3.1 约定

- `key`：稳定小写英文，存量 key 保持不变；新平台的 key 一经落库不再改。
- `kind`：`feed`（图文/社交动态）、`video`（视频/音视频）、`article`（长文/文章）、`virtual`（虚拟筛选项）。播客按 `video`（音视频内容）归类，不新增 kind。
- `surfaces` 缩写（表内）：`R`=rules、`P`=repurpose、`S`=sources、`L`=library、`C`=compliance、`A`=agentic、`V`=review、`B`=publish。
  **本轮所有真实平台统一含 `R`+`P`**（这是"两处共用一份清单"的落点）；`C` 严格只给合规 7 平台；`S/L/A/V/B` 按能力给，表示"可进入该业务面配置"，不代表适配器已实现。
- `other` / `saved` 虽在目录里，但**不进主选择列表**（`other` 是兜底、`saved` 是虚拟项）；选择列表过滤条件统一为 `kind !== 'virtual' && key !== 'other'`。
- 挑战性自检：新增平台里 `wechat_search`（微信搜一搜）、`moments`（朋友圈）仍属微信生态，与 `wechat`/`wechat_channels` 是不同内容形态与数据面，按独立 key 处理；别名严格整串匹配，需在 agentic 解析层保持长别名优先。

### 3.2 国内平台（27 个可选）

| key | label | aliases（NL 归一） | kind | color | 采集源适配 | 产出目标适配 | surfaces |
|---|---|---|---|---|---|---|---|
| `douyin` | 抖音 | 抖音, dy, douyin, 抖个小音 | video | `#111827` | ✅ 强热点雷达，榜单/低粉爆款成熟 | ✅ 短视频脚本/口播 | R,P,S,L,C,A,V,B |
| `xiaohongshu` | 小红书 | 小红书, redbook, xhs, 红书, xiaohongshu | feed | `#be123c` | ✅ 种草笔记热点密集 | ✅ 图卡图文（唯一 renderer） | R,P,S,L,C,A,V,B |
| `wechat_channels` | 视频号 | 视频号, 微信视频号, channels, wechat_channels | video | `#07c160` | ⭕ 内容生态较封闭，需专用适配器 | ✅ 短视频二次分发 | R,P,L,C,V,B |
| `wechat` | 公众号 | 公众号, 微信, 微信公众号, weixin, mp.weixin, wechat | article | `#065f46` | ✅ 文章热文可抓 | ✅ 长文（唯一 renderer） | R,P,S,L,A,V,B |
| `bilibili` | B站 | B站, b站, 哔哩哔哩, bilibili, b23 | video | `#00a1d6` | ✅ 热门榜单/三连数据公开 | ✅ 中长视频脚本 | R,P,S,L,C,A |
| `kuaishou` | 快手 | 快手, kuaishou, ks | video | `#ff4906` | ✅ 下沉热点明显 | ✅ 短视频脚本 | R,P,S,L,C,B |
| `weibo` | 微博 | 微博, weibo, sina, 新浪微博 | feed | `#e6162d` | ✅ 热搜榜是天然选题雷达 | ✅ 短图文/话题文案 | R,P,S,L,C,B |
| `zhihu` | 知乎 | 知乎, zhihu | article | `#0066ff` | ✅ 热榜/高赞回答选题价值高 | ✅ 长文/回答体 | R,P,S,L,C,B |
| `toutiao` | 今日头条 | 今日头条, 头条, toutiao | article | `#f04142` | ✅ 泛资讯热点全覆盖 | ✅ 图文/微头条 | R,P,S,A |
| `xigua` | 西瓜视频 | 西瓜视频, 西瓜, xigua | video | `#ff5e00` | ✅ 中视频榜单可抓 | ✅ 中长视频脚本 | R,P,S |
| `tencent_video` | 腾讯视频 | 腾讯视频, 腾讯视频号, tencent video, qq视频 | video | `#00a0e9` | ⭕ 长视频以版权内容为主，选题价值一般 | ✅ 长视频脚本/解说 | R,P |
| `baijiahao` | 百家号 | 百家号, 百度百家号, baijiahao | article | `#4e6ef2` | ✅ 搜索系资讯热点 | ✅ 百度SEO图文 | R,P |
| `qiehao` | 企鹅号 | 企鹅号, 腾讯企鹅号, qiehao | article | `#12b7f5` | ✅ 腾讯系资讯分发 | ✅ 图文通稿 | R,P |
| `sohu` | 搜狐号 | 搜狐号, 搜狐, sohu | article | `#ff6600` | ✅ 资讯转载热点 | ✅ 图文通稿 | R,P |
| `wangyi` | 网易号 | 网易号, 网易, wangyi, 163 | article | `#e60012` | ✅ 资讯热点 | ✅ 图文通稿 | R,P |
| `douban` | 豆瓣 | 豆瓣, douban | feed | `#42bd56` | ✅ 小组/话题长尾选题 | ✅ 短评/长评/清单体 | R,P,S |
| `tieba` | 百度贴吧 | 百度贴吧, 贴吧, tieba | feed | `#4e6ef2` | ✅ 垂直吧热度可挖需求 | ✅ 图文/问答体 | R,P,S |
| `juejin` | 掘金 | 掘金, juejin | article | `#1e80ff` | ✅ 技术热榜选题精准 | ✅ 技术长文 | R,P,S |
| `csdn` | CSDN | CSDN, csdn | article | `#fc5531` | ✅ 技术文章/博客热榜 | ✅ 技术长文/教程 | R,P,S |
| `jianshu` | 简书 | 简书, jianshu | article | `#ea6f5a` | ✅ 文艺/职场长文选题 | ✅ 长文/专栏 | R,P |
| `xiaoyuzhou` | 小宇宙 | 小宇宙, 小宇宙播客, xiaoyuzhou, podcast, 播客 | video | `#f7ba2a` | ✅ 播客话题可做选题源 | ✅ 音频脚本转长文/视频 | R,P |
| `moments` | 微信朋友圈 | 朋友圈, 微信朋友圈, moments | feed | `#07c160` | ⭕ 私密内容不可公开抓取 | ✅ 短图文/九宫格文案 | R,P |
| `qqzone` | QQ空间 | QQ空间, qq空间, qqzone, qzone | feed | `#12b7f5` | ⭕ 私密/半公开，抓取受限 | ✅ 短图文/说说文案 | R,P |
| `weishi` | 微视 | 微视, weishi | video | `#ff6600` | ⭕ 生态萎缩，采集价值低 | ✅ 短视频脚本（兜底） | R,P |
| `meipai` | 美拍 | 美拍, meipai | video | `#ff4b8b` | ⭕ 生态萎缩，采集价值低 | ✅ 短视频脚本（兜底） | R,P |
| `baidu` | 百度知道 | 百度知道, 知道, baidu zhidao | feed | `#4e6ef2` | ✅ 搜索问答挖长尾需求 | ✅ 问答体图文 | R,P,S |
| `wechat_search` | 微信搜一搜 | 微信搜一搜, 搜一搜, wechat search | feed | `#07c160` | ✅ 微信生态内选题发现 | ✅ 图文选题分发 | R,P |

### 3.3 海外平台（10 个可选）

| key | label | aliases（NL 归一） | kind | color | 采集源适配 | 产出目标适配 | surfaces |
|---|---|---|---|---|---|---|---|
| `x` | X | X, 推特, twitter, x.com | feed | `#0f172a` | ✅ 海外热点/线程可抓 | ✅ 短图文/长帖（线程） | R,P,S,L,A |
| `youtube` | YouTube | YouTube, youtube, yt, 油管 | video | `#ff0000` | ✅ 海外视频热榜成熟 | ✅ 长视频脚本/解说 | R,P,S,L,A |
| `tiktok` | TikTok | TikTok, tiktok, 海外抖音, 国际抖音 | video | `#fe2c55` | ✅ 海外短视频热点强 | ✅ 短视频脚本 | R,P,S |
| `instagram` | Instagram | Instagram, instagram, ig, ins | feed | `#e1306c` | ✅ Reels/标签热点 | ✅ 图文九宫格/Reels 脚本 | R,P,S |
| `facebook` | Facebook | Facebook, facebook, fb, 脸书 | feed | `#1877f2` | ✅ 公共主页/话题热榜 | ✅ 图文/长帖 | R,P,S |
| `linkedin` | LinkedIn | LinkedIn, linkedin, 领英 | article | `#0a66c2` | ✅ 职场/B端选题价值高 | ✅ 职场长文/图文 | R,P,S |
| `threads` | Threads | Threads, threads | feed | `#000000` | ✅ 海外社交热帖 | ✅ 短图文 | R,P |
| `pinterest` | Pinterest | Pinterest, pinterest, pin | feed | `#e60023` | ✅ 灵感/图卡热点 | ✅ 图卡/选题灵感板 | R,P |
| `telegram` | Telegram | Telegram, telegram, 电报 | feed | `#229ed9` | ✅ 频道/群组热点 | ✅ 图文分发稿 | R,P |
| `medium` | Medium | Medium, medium | article | `#000000` | ✅ 英文长文选题 | ✅ 英文长文 | R,P |

### 3.4 补充海外（4 个可选，凑足延展面）

| key | label | aliases（NL 归一） | kind | color | 采集源适配 | 产出目标适配 | surfaces |
|---|---|---|---|---|---|---|---|
| `substack` | Substack | Substack, substack, newsletter | article | `#ff6719` | ✅ Newsletter 选题参考 | ✅ 英文长文/订阅刊 | R,P |
| `reddit` | Reddit | Reddit, reddit | feed | `#ff4500` | ✅ 子版块热点极强 | ✅ 图文/讨论体 | R,P,S |
| `quora` | Quora | Quora, quora | article | `#b92b27` | ✅ 问答长尾选题 | ✅ 问答体长文 | R,P,S |
| `tumblr` | Tumblr | Tumblr, tumblr | feed | `#35465c` | ⭕ 生态偏小众 | ✅ 图文/短帖 | R,P |

### 3.5 非主选择项（2 个）

| key | label | aliases | kind | 处理 |
|---|---|---|---|---|
| `other` | 其他来源 | 其他, 其他来源, unknown, other | feed | 兜底归一目标；**不进 01/05 主选择列表**，保留在 `sources/library` 显示 |
| `saved` | 我的收藏 | 收藏, saved, 稍后看 | virtual | `VIRTUAL_FILTERS` 成员；`platformsFor()` 已自动排除，**不进主列表** |

**合计：41 个真实可选平台 + 2 个非选择项 = 43 个 key。**（国内 27 + 海外 10 + 补充海外 4 = 41 个可选；加 `other`/`saved` 共 43）

---

## 四、关键设计结论

### 4.1 两处共用同一份清单（按 key）

- `platformOptions` 与 `formatOptions` **都从 `PLATFORMS` 派生**，唯一过滤是 `kind !== 'virtual' && key !== 'other'`；不再按 `rules` surface 二选一，也不再写死 `['wechat','xiaohongshu']`。
- 数据落点仍是单一 `platform_config.enabledPlatforms: PlatformKey[]`（`catalog.ts:882-912` 已有），`collect.platforms` 与 `repurpose.formats` 都从它回填。`WorkspaceRulesPanel.vue:397,438,456` 三处 `.filter(k => ['wechat','xiaohongshu'].includes(k))` 全部改为 `next` 全量。
- 选择项 label：01 用 `p.label`；05 用 `${p.label}${产出后缀}`（公众号=`长文`、图文类=`图文`、视频类=`视频`…），但**判定"同一平台"始终按 key**，不按中文文案。

### 4.2 virtual / 兜底项不进主列表

- `saved`（`kind:'virtual'`）由 `platformsFor()` 自动排除；`platformOptions`/`formatOptions` 显式再排一次，双保险。
- `other` 是归一兜底，不是可选平台，显式排除；否则用户勾选"其他来源"没有对应执行器。

### 4.3 违禁词差异化平台保持独立

- `COMPLIANCE_PLATFORM_KEYS`（两端 `catalog.ts:231-239` / `209-217`）**固定 7 个**：`douyin,xiaohongshu,wechat_channels,bilibili,kuaishou,weibo,zhihu`。
- 新增平台一律 `supportCompliance` 不设（或 `false`）、`surfaces` 不含 `C`；`compliance.rules.ts` 的 `COMPLIANCE_PLATFORMS` / `PLATFORM_OVERRIDES` / `/compliance/meta` 全部不动，`e2e` R2-P1 断言继续通过。

### 4.4 配置开放 vs 执行能力的边界（用户原话："用户自行给对应模块配置"）

| 层 | 本轮改动 | 现状能力 | 后续扩展点 |
|---|---|---|---|
| 配置层（01/05 选择器 + `platform_config`） | **全量开放** 41 个真实平台按 key 勾选 | 已可存任意 `PlatformKey[]` | — |
| 采集执行（`sources.service.ts`） | 不变（仍 `enabledPlatforms ∩ platformsFor('sources')`） | 适配器主要覆盖抖音等少数；目录 `S` surface 表示"可配置"非"已实现" | 新增采集 adapter 注册表，按 key 挂载；未挂载平台给出"暂未接入采集"提示 |
| 产出执行（`repurpose.service.ts:start()`） | 配置放行所有 `P` 面平台 | 仅 `xiaohongshu`（图卡）与 `wechat`（长文）两个真实 renderer；其余 format 当前走 `else` 长文兜底 | 抽 `format → renderer` map，`xiaohongshu` 图卡 / `wechat` 长文 / 视频类脚本文案 / 其余长文兜底；`resolveImageOptions` 目前只对 xhs 校验三件套，视频类需各自参数契约 |
| 合规层 | 不变（7 平台） | 独立差异化规则 | 新平台若需差异化，显式加入 `COMPLIANCE_PLATFORM_KEYS` 并补 `PLATFORM_OVERRIDES` |

> 结论：**配置层全量开放可以先上线**（用户按 key 选、存库），执行层按模块成熟度逐步补齐；UI 需对"已配置但暂无 renderer/adapter"的平台给出明确提示，避免用户误以为已产出。

### 4.5 别名冲突治理（新增平台的隐藏 P0）

- `normalizePlatform()` 用 `Map` 先到先得（`catalog.ts:249-261`），**同一别名字符串只能属于一个 key**。
- **必须移除 `douyin.aliases` 里的 `'tiktok'`**，否则新增 `tiktok` 平台后 `tiktok` 仍归一到抖音（与历史"微信视频号双命中"同类问题）。
- `wechat`（`微信`）、`wechat_channels`（`微信视频号`）、`moments`（`微信朋友圈`）三者是**整串精确匹配**，Map 层不冲突；但 `agentic.service.ts` 的自然语言解析必须保持"长别名优先、命中后从剩余串剔除"，新增别名后要回归 R2-P2。
- 建议加别名唯一性单测：`flatMap(p => [p.key,p.label,p.shortLabel,...p.aliases])` 归一化后不得出现重复归属。

---

## 五、PLATFORMS 数组扩展片段（TS 示意）

> 两端 `catalog.ts` 必须**逐字段镜像**；下面只列新增条目写法与派生常量同步点，存量 12 条保持不动（仅 `douyin.aliases` 去掉 `tiktok`，并给存量条目补 `rules`/`repurpose` surface）。

```ts
// apps/web/app/constants/catalog.ts 与 apps/api/src/common/catalog/catalog.ts 同时改
export type PlatformKey =
  | 'douyin' | 'xiaohongshu' | 'wechat_channels' | 'wechat' | 'bilibili'
  | 'kuaishou' | 'weibo' | 'zhihu' | 'x' | 'youtube' | 'other' | 'saved'
  // ↓ 新增真实平台（节选，完整清单见 §3）
  | 'toutiao' | 'xigua' | 'tencent_video' | 'baijiahao' | 'qiehao'
  | 'sohu' | 'wangyi' | 'douban' | 'tieba' | 'juejin' | 'csdn'
  | 'jianshu' | 'xiaoyuzhou' | 'moments' | 'qqzone' | 'weishi'
  | 'meipai' | 'baidu' | 'wechat_search'
  | 'tiktok' | 'instagram' | 'facebook' | 'linkedin' | 'threads'
  | 'pinterest' | 'telegram' | 'medium' | 'substack' | 'reddit'
  | 'quora' | 'tumblr';

export const PLATFORMS: readonly PlatformDef[] = [
  // —— 存量 12 条：douyin.aliases 去掉 'tiktok'；真实平台补 'rules','repurpose' ——
  {
    key: 'toutiao',
    label: '今日头条',
    shortLabel: '头条',
    aliases: ['今日头条', '头条', 'toutiao'],
    kind: 'article',
    order: 13,
    color: '#f04142',
    surfaces: ['rules', 'repurpose', 'sources', 'agentic'],
    supportPublish: false,
    // supportCompliance 不设 → 不进 7 平台合规差异化
  },
  {
    key: 'tiktok',
    label: 'TikTok',
    shortLabel: 'TT',
    aliases: ['TikTok', 'tiktok', '海外抖音', '国际抖音'],
    kind: 'video',
    order: 40,
    color: '#fe2c55',
    surfaces: ['rules', 'repurpose', 'sources'],
    supportPublish: false,
  },
  // ……其余平台按 §3 表格逐条补齐……
];

// 派生常量同步（两端都要改）
export const PLATFORM_KEYS = [/* 与 PLATFORMS 顺序一致，补齐全部 41+2 个 key */] as const
  satisfies readonly PlatformKey[];

// COMPLIANCE_PLATFORM_KEYS：保持 7 个，不改（见 §4.3）
export const COMPLIANCE_PLATFORM_KEYS = [
  'douyin', 'xiaohongshu', 'wechat_channels', 'bilibili', 'kuaishou', 'weibo', 'zhihu',
] as const satisfies readonly PlatformKey[];

// ⚠️ Record<PlatformKey, …> 必须给每个新 key 补条目，否则 TS 编译失败
export const COVER_DISPLAY_RATIO: Record<PlatformKey, Partial<Record<RatioKey, RatioKey>>> = {
  // ……存量 12 条……
  toutiao: {}, xigua: {}, tencent_video: {}, baijiahao: {}, qiehao: {},
  sohu: {}, wangyi: {}, douban: {}, tieba: {}, juejin: {}, csdn: {},
  jianshu: {}, xiaoyuzhou: {}, moments: {}, qqzone: {}, weishi: {},
  meipai: {}, baidu: {}, wechat_search: {}, tiktok: {}, instagram: {},
  facebook: {}, linkedin: {}, threads: {}, pinterest: {}, telegram: {},
  medium: {}, substack: {}, reddit: {}, quora: {}, tumblr: {},
};
// LEGACY_COVER_RATIO_MAP = COVER_DISPLAY_RATIO 自动跟随，无需手改
```

### 5.1 派生常量 / 消费点同步清单

| 项 | 位置（两端） | 是否手改 | 说明 |
|---|---|---|---|
| `PlatformKey` 联合 | `catalog.ts` web L16-28 / api L10-22 | ✅ 手改 | 不加新 key，PLATFORMS 里写新 key 直接 TS 报错 |
| `PLATFORMS` | web L71-209 / api L50-188 | ✅ 手改 | 逐字段镜像；新条目按 §3；存量条目补 `rules`/`repurpose` |
| `PLATFORM_KEYS` | web L212-225 / api L190-203 | ✅ 手改 | `satisfies` 只校验元素合法、不校验完整性，漏写不报错但集合不全 |
| `COVER_DISPLAY_RATIO` | web L628-641 / api L604-617 | ✅ 手改 | `Record<PlatformKey,…>` 漏 key 直接编译失败 |
| `COMPLIANCE_PLATFORM_KEYS` | web L231-239 / api L209-217 | ❌ 不改 | 固定 7 个，保持独立 |
| `PLATFORM_LABELS` | web L245-247 / api L222-224 | ❌ 不改 | `Object.fromEntries` 自动派生 |
| `VIRTUAL_FILTERS` | web L243 / api L220 | ❌ 不改 | `filter(kind==='virtual')` 自动 |
| `normalizePlatform` 别名索引 | web L249-261 / api L226-238 | ⚠️ 间接 | 自动派生，但需保证别名唯一（§4.5 去掉 douyin 的 `tiktok`） |
| `normalizePlatformConfig` | web L919-936 / api L895-912 | ❌ 不改 | 按 `PlatformKey` 归一，自动接纳新 key |
| `agentic/tools.registry.ts` `setFilter.enum = PLATFORM_KEYS` | api | ⚠️ 检查 | 枚举自动变大；description 须从目录生成，避免与 enum 不一致（审计 P0-4） |
| `WorkspaceRulesPanel.vue` `platformOptions`/`formatOptions`/三处 filter | web L350,355-357,397,438,456 | ✅ 手改 | 改为全量按 key 派生（§4.1） |

> 建议加一条 CI 一致性校验：加载两端 `catalog.ts`，深比较 `PLATFORM_KEYS`、`COMPLIANCE_PLATFORM_KEYS`、逐 key 的 `PlatformDef` 字段，防止镜像漂移（沿用 `PLATFORM_CATALOG_AUDIT.md` §5.1 思路）。

---

## 六、e2e 影响面（逐条，先纠正断言真实语义）

> 用户提示里把 R2-C1 标成"集合=11"、R2-U1 与平台数挂钩；**实际代码里这两条测的是比例而非平台**，平台扩容不会动它们。逐条如实记录如下。

| 断言 | 实际测什么（代码位置） | 平台全量开放的影响 | 需要改什么 |
|---|---|---|---|
| **AC-6**（`jimeng-config-matrix-spec.mjs:124-144`） | settings PUT/GET，`chosen=['douyin','xiaohongshu']` 写入 `platform_config`/`collect`/`repurpose` 后三处回填 | **低**。若 05 回填改为全量 `enabledPlatforms`，`repurpose` 仍包含 chosen；`enabled===chosen` 与 `every(includes)` 断言不变。后端 `assertFormatAllowed` 对这两个 key 仍放行 | 可选：把 `chosen` 改为从目录取前两个真实 key，避免硬编码；否则不用改 |
| **AC-8c**（`:224-261`） | repurpose 页点"小红书图文"按钮，图卡比例 9 项 | **中**。依赖 `formatOptions` 仍生成"小红书图文"这一 label | 保留 `xiaohongshu` 产出后缀"图文"（`${label}图文`），或同步改按钮文案断言 |
| **AC-8d**（`:263-298`） | settings 页 01"小红书" ↔ 05"小红书图文" 同时高亮、点选联动、保存 | **中高**。两句 `selected()` 用 `innerText === t` 精确匹配，新增平台不得产生同名 label；`togglePlatform/toggleFormat` 里 `repurpose.formats` 由 filter 改全量后，单项联动仍成立 | ①保证平台 label 唯一（"小红书"只出现一次）；②改完全量回填逻辑后回归联动断言；③若默认 `enabledPlatforms` 变成全量，`after` 仍只校验 xiaohongshu 被移除，断言仍绿 |
| **AC-8a/8b**（`:176-222`） | production/cover 页比例、清晰度、模型 | **无** | 不改 |
| **AC-1~AC-5、AC-7a/7b** | 目录比例/清晰度/模型/场景/后端 400 校验 | **无**（不涉及平台集合） | 不改 |
| **R2-C1**（`round2-verify-spec.mjs:35-51`） | 抓 `RATIOS` 块 key，断言 **11 个比例**（含 9:21）——用户所说"集合=11"实为比例数 | **无**，与平台数无关 | 不改 |
| **R2-C2**（`:53-66`） | video 用途比例严格 6 项 | **无** | 不改 |
| **R2-P1**（`:69-79`） | `/compliance/meta` 平台 key = 7 大平台 | **无**，前提是 `COMPLIANCE_PLATFORM_KEYS` 保持 7（§4.3） | 必须守住：不得把新平台加进合规 7 key |
| **R2-P2**（`:81-101`） | 副驾"微信视频号"只产出 `wechat_channels`，不串台 | **低-中**。新增别名（朋友圈/海外抖音等）不得引入新的双命中 | 回归 `normalizePlatform('微信视频号')` 唯一命中；agentic 长别名优先逻辑保持 |
| **R2-P3**（`:103-122`） | xiaohongshu 归一 + quote 配图 ×0 + job_id | **无**（执行层 renderer 不变） | 不改；若后续改 renderer 需回归 |
| **R2-U1**（`:125-150`） | 封面页 cover 用途比例 7 项 —— 用户把它与平台扩展关联，实为比例断言 | **无**，与平台数无关 | 不改；但 `COVER_DISPLAY_RATIO` 补 key 是编译前提（§5.1） |
| **R2-D1/D2** | 技能抽屉 polish | **无** | 不改 |

**建议新增的契约型断言（防假绿）**：
1. 两端 `PLATFORM_KEYS` 深相等，且真实可选平台数 === 目录里 `kind!=='virtual' && key!=='other'` 的数量（改清单时显式更新期望值，避免"少配了也不知道"）。
2. `platformOptions`/`formatOptions` 渲染出的 key 集合 === 上述真实可选平台集合（按 key，不按中文）。
3. `normalizePlatform` 别名唯一性：不存在两个 key 归一同一别名；`tiktok → 'tiktok'`、`微信视频号 → 'wechat_channels'`、`朋友圈 → 'moments'`。
4. `COMPLIANCE_PLATFORM_KEYS` 恒为 7 且不含新增平台。

---

## 七、落地检查清单（给实现子代理）

- [ ] 两端 `catalog.ts`：`PlatformKey` / `PLATFORMS` / `PLATFORM_KEYS` / `COVER_DISPLAY_RATIO` 同步镜像；`douyin.aliases` 去 `tiktok`。
- [ ] 存量真实平台 `surfaces` 补 `rules` + `repurpose`；新平台按 §3 表逐条落。
- [ ] `WorkspaceRulesPanel.vue`：`platformOptions`/`formatOptions` 改为全量按 key 派生（排除 virtual/other）；三处 `repurpose.formats` filter 去硬编码。
- [ ] `agentic/tools.registry.ts` description 从目录生成，与 `setFilter.enum` 一致。
- [ ] UI 对"已配置但无 renderer/adapter"的平台给出提示；`repurpose.service.ts` 兜底 renderer 语义明确。
- [ ] e2e：AC-8c/8d 文案或联动回归；新增 §六 契约型断言；R2-P1 保持 7 平台。
- [ ] 跑 `e2e/jimeng-config-matrix-spec.mjs` + `e2e/round2-verify-spec.mjs` 全绿后再交付。
