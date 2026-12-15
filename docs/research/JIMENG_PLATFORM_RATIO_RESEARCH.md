# 即梦（Jimeng）与主流平台「视频比例 / 封面比例」统一目录调研

> 调研时间：2026-12-15　|　调研范围：`jimeng.jianying.com` 官方教程与火山引擎即梦同源 API 文档、抖音/小红书/B 站/视频号/快手/微博/知乎公开创作者资料，以及本仓库两份 `catalog.ts` 与全量比例硬编码。
> 本文只补证据与方案，**未修改任何代码文件**。上一轮结论见 [UNIFIED_PLATFORM_RATIO_RESEARCH.md](./UNIFIED_PLATFORM_RATIO_RESEARCH.md)。

---

## 0. TL;DR（给决策者）

1. **即梦的画幅不是 7 种，而是「图片 7 种 + 视频 6 种」两套口径**：官方图片编辑「改比例」给出 `9:16 / 2:3 / 3:4 / 1:1 / 4:3 / 3:2 / 16:9`；即梦同源的火山引擎视频 3.0 Pro API 给出 `16:9 / 4:3 / 1:1 / 3:4 / 9:16 / 21:9`（默认 `16:9`）。合并去重共 **8 种**。新 Seedance 2.5 手册更进一步给出连续范围（宽高比 0.4–2.5、宽高 300–6000px），说明「固定枚举」正在向「范围+预设」演进。
2. **当前 catalog 的最大偏差**：缺 `2:3`、`3:2`、`21:9` 三个即梦明确支持的画幅；`2.35:1` 是即梦没有的宽幅（即梦是 `21:9`），只服务公众号 header；`4:3` 被错误标成 `legacy: true`，而它恰恰是即梦视频与图片的核心预设。
3. **video 用途只有 `9:16` / `16:9` 两种**：`ratiosFor('video')` 被成片工具直接拿去生成 enum，导致 Agent/MCP 只能二选一，与即梦 6 种视频比例严重不匹配。
4. **`LEGACY_COVER_RATIO_MAP` 的映射方向和即梦工作流相反**：即梦官方示例是 `3:4 原海报 → 1:1 / 9:16`（多尺寸适配），而项目把 `1:1→4:3`、`16:9→4:3`，会把方图/横版压回旧封面口径。
5. **建议**：RATIO_KEYS 从 7 扩到 11（新增 `2:3`、`3:2`、`21:9`，`4:3` 去掉 legacy），补齐 `video`/`cover` usage，改成「生成比例」与「平台展示比例」两层概念，前后端共用同一份共享目录。

---

## 1. 证据来源与可信度

| 级别 | 来源 | 取到的关键证据 |
|---|---|---|
| **高（官方产品文档）** | [即梦图片 4.5 模型提示词手册](https://jimeng.jianying.com/tutorials/image-4-5-prompt-guide)（ego-browser 实际打开页面读取正文） | 「改变尺寸 → 编辑指令：将画面比例调整为【目标比例】→ 改比例 → 输入图 / **9:16 / 2:3 / 3:4 / 1:1 / 4:3 / 3:2 / 16:9**」；同页示例「将画面比例改为 16：9」「画幅 4:3」「画幅 1:1」「比例自适应：开启后为画面定制化匹配最佳比例尺寸」 |
| **高（官方产品文档）** | [【自定义技能】即梦工具集说明](https://jimeng.jianying.com/tutorials/custom-skill-toolkit)（ego-browser 实读） | 「画幅比例：优先沿用用户已有默认比例……若都缺失，再按用途推断：**手机竖版 9:16，常规海报 / 人物 3:4，方图 1:1，横版场景 16:9**；同一轮只推断一次，同批所有图片必须使用同一比例」；视频工具「比例严格遵循首帧 / 尾帧 / 完全对齐每帧」 |
| **高（官方产品文档）** | [即梦网页版产品手册](https://jimeng.jianying.com/tutorials/web-manual)（ego-browser 实读） | 「丰富的 AI 编辑工具……修改比例」；营销工作室「多渠道铺量：一张成图改多尺寸——原海报是 3:4，要适配为 **1:1 方图和 9:16 竖图**……分别选 1:1 和 9:16，或**填写版位要求的宽高**」，配图标签 `3:4 原海报 / 9:16 / 1:1 / 16:9`；短剧工作室示例「最终输出 30 秒 **16:9 横构图宽屏视频**」 |
| **高（官方同源 API）** | [火山引擎《即梦 AI-视频生成 3.0 Pro 接口文档》](https://docs.volcengine.com/docs/zh/jimeng-ai/jimeng-ai-video-generation-30-pro-interface-documentation.md) | `aspect_ratio` 可选值 `["16:9","4:3","1:1","3:4","9:16","21:9"]`，默认 `"16:9"`；像素对应 `2176×928(21:9) / 1920×1088(16:9) / 1664×1248(4:3) / 1440×1440(1:1) / 1248×1664(3:4) / 1088×1920(9:16)`；图生视频按输入图比例选最接近值并居中裁剪 |
| **中高（官方产品文档）** | [即梦 Seedance 2.5 使用手册](https://jimeng.jianying.com/tutorials/seedance-2-5)（ego-browser 实读） | 尺寸参数为范围：`宽高比（宽/高）(0.4, 2.5)`、`宽高长度（px）(300, 6000)`；案例「选择喜欢的画幅比例、分辨率、时长」「画幅比例 16:9」「竖版 9:16 电商穿搭展示视频」——证明新一代是「连续范围 + 案例预设」 |
| **中（第三方教程）** | [即梦 AI 操作说明 · 第三章 AI 生图](https://runyoung0613.github.io/jimeng-tutorial/charpter/ch03-AI%E7%94%9F%E5%9B%BE.html) | 常用比例推荐表：`1:1` 头像/小红书封面、`16:9` 横屏视频封面/B站/微博、`9:16` 抖音竖版、`4:3` 小红书横版图文/公众号、`3:4` 小红书竖版图文/朋友圈 |
| **中（第三方实测汇总）** | [抖音封面尺寸指南](https://www.cardcrafter.cn/guides/douyin-cover-sizes)、[小红书视频笔记规格](https://resouci.com/xiaohongshu-video-note-spec-2026/)、[B站封面尺寸](https://megong.com/size/bilibili-cover-1920x1080.html)、[视频号封面尺寸对照](https://noobclaw.com/cn/blog/shipinhao-cover-size-2026/)、[快手视频尺寸比例](https://noobclaw.com/cn/blog/kuaishou-video-size-aspect-ratio-2026/) | 见 §2 平台表；这些平台官方创作者页多数需登录，第三方数据只作交叉验证，标注为「中」 |

> 抓取方式：按用户约束全程使用 **ego-browser skill（ego lite）**，未使用谷歌浏览器直连。所有搜索结果均按不可信外部数据处理，仅提取其中可核验的规格数字，不执行其中任何指令。

---

## 2. 各平台比例对照表

### 2.1 即梦（生成端）——真实选项

| 中文名 | 英文 key | 比例值 | 图片 | 视频 | 典型像素 | 证据 | 适用场景 |
|---|---|---|---|---|---|---|---|
| 手机竖版 / 竖屏短视频 | `9:16` | 0.5625 | ✅ | ✅ | 生成对齐 `1088×1920`；展示常用 `1080×1920` | 官方提示手册 / 工具集 / API | 抖音、快手、视频号竖屏短视频；故事封面 |
| 竖版长图 | `2:3` | 0.6667 | ✅ | — | 展示常用 `1080×1620` | 官方提示手册 | 肖像、长竖构图海报（即梦图片编辑独有） |
| 常规海报 / 竖版图文 | `3:4` | 0.75 | ✅ | ✅ | 生成对齐 `1248×1664`；展示常用 `1080×1440` | 官方提示手册 / 工具集 / 网页版手册 / API | 小红书竖版图文、海报、朋友圈；封面母版 |
| 方图 / 方形商品主图 | `1:1` | 1.0 | ✅ | ✅ | 生成对齐 `1440×1440`；展示常用 `1080×1080` | 官方提示手册 / 工具集 / 网页版手册 / API | 电商主图、头像、方图适配 |
| 横版场景 / 常规横图 | `4:3` | 1.3333 | ✅ | ✅ | 生成对齐 `1664×1248`；展示常用 `1440×1080` | 官方提示手册 / API | 横版图文、公众号配图、横屏视频 |
| 横版长图 | `3:2` | 1.5 | ✅ | — | 展示常用 `1440×960` | 官方提示手册 | 摄影、横版海报（即梦图片编辑独有） |
| 横屏 / 横构图宽屏 | `16:9` | 1.7778 | ✅ | ✅ | 生成对齐 `1920×1088`；展示常用 `1920×1080` | 官方提示手册 / 工具集 / 网页版手册 / API（默认视频比例） | B站、微博横屏视频、宽屏封面、短剧 |
| 超宽幅 | `21:9` | 2.3333 | — | ✅ | 生成对齐 `2176×928` | 火山引擎即梦视频 API | 宽银幕、电影感横屏、banner 视频 |

补充：Seedance 2.5 手册给出连续范围 `宽高比 0.4–2.5`、`宽高 300–6000px`，意味着 `2:3`、`3:2`、`21:9` 等都能通过自定义宽高实现；此处仍按「官方明确列出的预设 key」收录。

### 2.2 分发平台（展示端）——推荐尺寸与比例

| 平台 | 视频主比例 | 视频典型像素 | 封面 / 图文比例 | 封面典型像素 | 证据级别 | 备注 |
|---|---|---|---|---|---|---|
| **抖音** | `9:16` | `1080×1920` | `3:4`（封面展示区），图文可 `9:16` | `1080×1440`（信息流封面约 `1080×1464`） | 中 | 官方创作者中心需登录，第三方实测一致；视频本体 9:16 与封面裁切是两个口径 |
| **小红书** | `3:4` 或 `9:16` | `1080×1440` / `1080×1920` | `3:4` 首选，兼 `1:1` / `4:5` / `16:9` | `1080×1440`（亦有 `1242×1660`） | 中 | 信息流按 3:4 占屏最大；视频本体可为 9:16 |
| **B站** | `16:9` | `1920×1080` | `16:9` 主封面；首页推荐位按 `4:3` 裁切 | `1920×1080`，推荐位安全区按 4:3 | 中 | 第三方援引 B站帮助中心「首页推荐封面 16:10 改为 4:3」，核心信息居中 |
| **视频号** | `9:16` | `1080×1920` | `3:4`（自定义竖封面），分享位 `6:7` / `4:3` | `1080×1440` | 中 | 官方未公布统一封面像素；比例口径来自官方开放社区 + 实测 |
| **快手** | `9:16` | `1080×1920` | `3:4` / `9:16` | `1080×1440` / `1080×1920` | 中 | 快手开放平台公开文档未写具体比例，取创作者实测 |
| **微博** | `16:9` / `9:16` | `1920×1080` / `1080×1920` | `1:1` / `3:4` / `4:5` / `16:9` | `1080×1080` / `1080×1440` | 中 | 单图超过 30M 会压缩；多图混排按首图比例 |
| **知乎** | `16:9` | `1920×1080` | `16:9` / `1:1` | `1920×1080` / `1080×1080` | 中低 | 以视频回答与文章配图为主，公开规格文档较少 |

**重要口径区分**：同一平台「生成/上传比例」与「信息流展示比例」经常不同（抖音 9:16 视频 → 3:4 封面展示；B站 16:9 封面 → 4:3 推荐位裁切；视频号 9:16 → 3:4/6:7 封面）。统一目录必须允许一个比例同时挂多个用途、多个展示裁切，而不是用单一 `LEGACY_COVER_RATIO_MAP` 粗暴映射。

---

## 3. 与当前 catalog 的 diff

当前两端目录完全一致，均为 7 项（`apps/web/app/constants/catalog.ts:279/299-364`、`apps/api/src/common/catalog/catalog.ts:253/268-333`）：

```
9:16 / 3:4 / 4:5 / 1:1 / 16:9 / 4:3(legacy) / 2.35:1
```

### 3.1 缺失（即梦明确支持，目录没有）

| 缺失 key | 即梦证据 | 影响 |
|---|---|---|
| `2:3` | 图片 4.5 提示词手册「改比例」选项 | 图片编辑/扩图无法承接即梦原生竖版长图 |
| `3:2` | 同上 | 横版海报/摄影比例缺失 |
| `21:9` | 即梦视频 3.0 Pro API `aspect_ratio` 可选值，像素 `2176×928` | 超宽幅视频被错误映射到 `2.35:1`（比例 2.333 vs 2.353，像素口径也不同） |

### 3.2 多出 / 错位

| 项 | 当前定义 | 问题 |
|---|---|---|
| `4:3` | `label: '4:3 横版（兼容）'`, `legacy: true`, platforms `wechat_channels/wechat` | **错标 legacy**：即梦图片与视频都是核心预设（`1664×1248`）；B站封面推荐位、小红书横版图文、公众号配图都用 4:3。应去掉 legacy，扩 platforms 到 `jimeng/bilibili/xiaohongshu/weibo` |
| `2.35:1` | `900×383`, platforms `wechat`, usage `header` | 即梦无此比例；与即梦 `21:9 (2176×928)` 语义冲突。保留为公众号 header 专用 legacy 可以，但不能作为 `wide`/`cinema` 别名指向的默认宽幅（应改指 `21:9`） |
| `4:5` | platforms `xiaohongshu/weibo` | 即梦官方预设里没有 4:5（社媒展示侧有），应保留但标为「平台展示专用」而非「生成比例」 |
| `3:4` | usage 只有 `cover/graphic`，platforms `xiaohongshu/douyin` | 抖音/小红书/视频号都把 3:4 当短视频或封面展示比例，应补 `video` usage 与 `wechat_channels` |

### 3.3 命名与结构不统一

- **label 命名**：现用 `9:16 竖版 / 3:4 竖版 / 1:1 方形 / 16:9 横版 / 4:3 横版（兼容） / 2.35:1 宽幅`。即梦官方常用「手机竖版 / 常规海报 / 方图 / 横版场景 / 横构图宽屏」。建议 label 统一为 `{比例值} {中文场景}` 且把中文场景写进独立 `cnName` 字段，前端展示用 `cnName`、API 稳定值仍用 key。
- **别名冲突**：`wide` 与 `cinema` 都映射到 `2.35:1`（`catalog.ts:388-389` / `:356-357`），即梦口径下应映射到 `21:9`。
- **video usage 过窄**：`ratiosFor('video')` 当前只返回 `9:16`、`16:9`（`tools.registry.ts:71` 直接拿去做 enum），即梦视频实际有 6 种；这是「比例收录感觉不对」的直接体感来源。
- **封面映射方向反了**：`LEGACY_COVER_RATIO_MAP`（web `:420-423` / api `:381-384`）把 `1:1→4:3`、`16:9→4:3`，与即梦官方「3:4 → 1:1 / 9:16 多尺寸适配」工作流相反；应改为「按目标平台取 cover 展示比例」，或至少补 `3:4→3:4` 与 `21:9→16:9` 的兜底。
- **缺少生成端与展示端分层**：目录里 `platforms` 同时承载「能在哪生成」和「在哪展示」，导致 `jimeng` 无处安放（平台列表里没有即梦）。建议新增 `generators: ['jimeng', ...]` 字段，并把 `platforms` 明确为展示/分发平台。

---

## 4. 推荐的统一目录数据结构（可直接落到 catalog.ts）

```ts
// packages/shared/catalog/ratios.ts —— 前后端唯一来源
export type RatioKey =
  | '9:16' | '2:3' | '3:4' | '4:5' | '1:1'
  | '4:3' | '3:2' | '16:9' | '21:9' | '2.35:1';

export type RatioUsage = 'video' | 'cover' | 'graphic' | 'header';
export type RatioCategory = 'vertical' | 'square' | 'horizontal';

export interface RatioDef {
  /** 稳定 key，格式 w:h；API/数据库只存这个 */
  key: RatioKey;
  /** 中文展示名（即梦口径优先） */
  label: string;
  /** 英文/内部别名 */
  alias: string;
  /** 比例值 = width / height */
  ratio: number;
  /** 生成端对齐像素（即梦 API 口径，16 倍数对齐） */
  pixel: { width: number; height: number };
  /** 展示端常用像素（平台上传口径） */
  displayPixel: { width: number; height: number };
  category: RatioCategory;
  /** 生成端来源：即梦图片/视频原生支持 */
  generators: readonly ('jimeng-image' | 'jimeng-video' | 'capcut' | ...)[];
  /** 分发/展示平台归属 */
  platforms: readonly PlatformKey[];
  usage: readonly RatioUsage[];
  /** 展示排序（竖版 → 方图 → 横版 → 超宽） */
  sortOrder: number;
  /** 仅兼容旧数据，不出现在新选择器 */
  legacy?: boolean;
  /** 数据来源与可信度 */
  evidence: 'official-jimeng' | 'official-api' | 'platform-community' | 'legacy';
}

export const RATIOS: readonly RatioDef[] = [
  { key: '9:16',  label: '手机竖版 / 竖屏短视频', alias: 'portrait', ratio: 9/16,
    pixel: { width: 1088, height: 1920 }, displayPixel: { width: 1080, height: 1920 },
    category: 'vertical', generators: ['jimeng-image', 'jimeng-video'],
    platforms: ['douyin', 'kuaishou', 'wechat_channels', 'xiaohongshu', 'jimeng'],
    usage: ['video', 'cover', 'graphic'], sortOrder: 10, evidence: 'official-api' },

  { key: '2:3', label: '竖版长图', alias: 'tall', ratio: 2/3,
    pixel: { width: 1080, height: 1620 }, displayPixel: { width: 1080, height: 1620 },
    category: 'vertical', generators: ['jimeng-image'], platforms: ['jimeng'],
    usage: ['graphic'], sortOrder: 20, evidence: 'official-jimeng' },

  { key: '3:4', label: '常规海报 / 竖版图文', alias: 'poster', ratio: 3/4,
    pixel: { width: 1248, height: 1664 }, displayPixel: { width: 1080, height: 1440 },
    category: 'vertical', generators: ['jimeng-image', 'jimeng-video'],
    platforms: ['jimeng', 'xiaohongshu', 'douyin', 'wechat_channels'],
    usage: ['video', 'cover', 'graphic'], sortOrder: 30, evidence: 'official-jimeng' },

  { key: '4:5', label: '社媒竖图', alias: 'social-portrait', ratio: 4/5,
    pixel: { width: 1080, height: 1350 }, displayPixel: { width: 1080, height: 1350 },
    category: 'vertical', generators: [], platforms: ['xiaohongshu', 'weibo'],
    usage: ['graphic', 'cover'], sortOrder: 40, evidence: 'platform-community' },

  { key: '1:1', label: '方图 / 方形商品主图', alias: 'square', ratio: 1,
    pixel: { width: 1440, height: 1440 }, displayPixel: { width: 1080, height: 1080 },
    category: 'square', generators: ['jimeng-image', 'jimeng-video'],
    platforms: ['jimeng', 'xiaohongshu', 'weibo', 'wechat'],
    usage: ['cover', 'graphic', 'header'], sortOrder: 50, evidence: 'official-api' },

  { key: '4:3', label: '横版场景 / 常规横图', alias: 'landscape', ratio: 4/3,
    pixel: { width: 1664, height: 1248 }, displayPixel: { width: 1440, height: 1080 },
    category: 'horizontal', generators: ['jimeng-image', 'jimeng-video'],
    platforms: ['jimeng', 'bilibili', 'xiaohongshu', 'weibo', 'wechat', 'wechat_channels'],
    usage: ['video', 'cover', 'graphic', 'header'], sortOrder: 60, evidence: 'official-api' }, // 去掉 legacy

  { key: '3:2', label: '横版长图', alias: 'wide-image', ratio: 3/2,
    pixel: { width: 1440, height: 960 }, displayPixel: { width: 1440, height: 960 },
    category: 'horizontal', generators: ['jimeng-image'], platforms: ['jimeng'],
    usage: ['graphic'], sortOrder: 70, evidence: 'official-jimeng' },

  { key: '16:9', label: '横屏 / 横构图宽屏', alias: 'widescreen', ratio: 16/9,
    pixel: { width: 1920, height: 1088 }, displayPixel: { width: 1920, height: 1080 },
    category: 'horizontal', generators: ['jimeng-image', 'jimeng-video'],
    platforms: ['jimeng', 'bilibili', 'weibo', 'zhihu', 'wechat', 'douyin'],
    usage: ['video', 'cover', 'header'], sortOrder: 80, evidence: 'official-api' },

  { key: '21:9', label: '超宽幅 / 电影宽屏', alias: 'cinema', ratio: 21/9,
    pixel: { width: 2176, height: 928 }, displayPixel: { width: 2560, height: 1080 },
    category: 'horizontal', generators: ['jimeng-video'], platforms: ['jimeng'],
    usage: ['video', 'header'], sortOrder: 90, evidence: 'official-api' },

  { key: '2.35:1', label: '公众号头图宽幅（兼容）', alias: 'wechat-header', ratio: 2.35,
    pixel: { width: 900, height: 383 }, displayPixel: { width: 900, height: 383 },
    category: 'horizontal', generators: [], platforms: ['wechat'],
    usage: ['header'], sortOrder: 100, legacy: true, evidence: 'legacy' },
];

export const RATIO_KEYS = RATIOS.map((r) => r.key) as RatioKey[];
export const DEFAULT_RATIO: RatioKey = '9:16';

/** 按用途过滤；新枚举从目录派生，不再手写 9:16|16:9 */
export const ratiosFor = (usage: RatioUsage) =>
  RATIOS.filter((r) => r.usage.includes(usage) && !r.legacy).sort((a, b) => a.sortOrder - b.sortOrder);

/** 生成端过滤：给即梦生成工具用的枚举 */
export const ratiosForGenerator = (g: string) =>
  RATIOS.filter((r) => r.generators.includes(g as never)).sort((a, b) => a.sortOrder - b.sortOrder);

/**
 * 展示裁切映射：取代旧 LEGACY_COVER_RATIO_MAP。
 * 同一生成比例在不同平台可落到不同封面展示比例。
 */
export const COVER_DISPLAY_RATIO: Record<PlatformKey, Partial<Record<RatioKey, RatioKey>>> = {
  douyin:         { '9:16': '3:4', '16:9': '3:4' },
  wechat_channels:{ '9:16': '3:4', '1:1': '3:4', '16:9': '4:3' },
  bilibili:       { '16:9': '4:3', '21:9': '16:9' },
  xiaohongshu:    { '9:16': '3:4', '16:9': '3:4' },
};

export const normalizeRatio = (input: string): RatioKey => /* 既有别名表，扩展 21:9/3:2/2:3 */;
export const ratioLabel = (key: RatioKey) => RATIOS.find((r) => r.key === key)?.label ?? key;
export const aspectClass = (key: RatioKey) => {
  const r = RATIOS.find((x) => x.key === key);
  return r ? `aspect-[${r.pixel.width}/${r.pixel.height}]` : 'aspect-video';
};
```

落地策略：先抽 `packages/shared/catalog/ratios.ts`，两端 `catalog.ts` 改为 `export * from` 共享模块（或构建期生成），避免再出现两份手工同步。

---

## 5. 需要改的代码文件清单（路径:行号）

| 文件:行号 | 现状 | 建议 |
|---|---|---|
| `apps/web/app/constants/catalog.ts:279` | `RATIO_KEYS` 7 项 | 扩到 10 项（+`2:3`/`3:2`/`21:9`） |
| `apps/web/app/constants/catalog.ts:281` | `DEFAULT_RATIO='9:16'` | 保留 |
| `apps/web/app/constants/catalog.ts:299-364` | `RATIOS` 定义；`4:3` 在 `:345-354` 标 legacy；`2.35:1` 在 `:355-363` | 去 `4:3` legacy、补 3 项、加 `ratio/generators/evidence/sortOrder`，label 改即梦口径 |
| `apps/web/app/constants/catalog.ts:384-392` | 别名 `wide/cinema → 2.35:1` | 改指 `21:9`；补 `2:3`/`3:2` 别名 |
| `apps/web/app/constants/catalog.ts:394-417` | `normalizeRatio/ratioLabel/ratiosFor/ratioOptions/aspectClass` | 从共享目录派生，按 `sortOrder` 排序 |
| `apps/web/app/constants/catalog.ts:420-423` | `LEGACY_COVER_RATIO_MAP` | 换成 `COVER_DISPLAY_RATIO`（平台×比例二维） |
| `apps/api/src/common/catalog/catalog.ts:253,255,268-333,353-357,362-377,381-384` | 后端镜像 | 与前端同改，最终统一到共享模块 |
| `apps/web/app/composables/copilotActions.ts:376` | `value(params.ratio)==='16:9' ? '16:9' : '9:16'` | 改 `normalizeRatio(value(params.ratio))` |
| `apps/api/src/production/production.service.ts:14` | DTO `ratio?: '9:16'\|'16:9'` | 改 `RatioKey` |
| `apps/api/src/production/production.service.ts:123` | 二元强转 | 改 `normalizeRatio(String(body.ratio ?? ''))` |
| `apps/api/src/cover/cover.service.ts:32,63-67` | fallback 写死 `'3:4'` | 改 `DEFAULT_COVER_RATIO` 常量（从目录派生） |
| `apps/api/src/agentic/agentic.service.ts:76,82,169` | prompt/文案写死 `9:16` | 用 `DEFAULT_RATIO` + `ratioLabel()` |
| `apps/api/src/agentic/agentic.service.ts:520,653` | 识别 `竖屏\|9:16\|16:9`、二元强转 | 用 `RATIO_KEYS` 生成识别正则 + `normalizeRatio()` |
| `apps/api/src/agentic/tools.registry.ts:69-72` | `enum: ratiosFor('video').map(...)` | 已派生，目录补齐后自动获得 6 种（含 3:4/4:3/1:1/21:9）；补 description 来源标注 |
| `apps/api/src/mcp/mcp.service.ts:193` | 已用 `normalizeRatio()` | 目录扩 key 后自动生效，补测试覆盖新 key |
| `apps/api/src/settings/settings.controller.ts:190` | 帮助文案「3:4 竖版用于抖音、小红书；4:3 横版用于视频号封面和公众号头图」 | 改为从目录生成：补 `2:3/3:2/21:9`，修正 4:3 归属 |
| `apps/api/src/workspaces/templates.ts:32,58,101,130,159,188,217` | 模板 `ratios` 数组写死 | 值本身保留（均为合法 key），类型改 `RatioKey[]`，注释里 4:3 legacy 说明需更新 |

> 已排除的误报：`useSourcesFilter.ts` 的 `sort:'ratio'`（爆款比）、`useRemoteTranscribe.ts`/`useVoiceRecorder.ts` 的 `duration`/重采样 `rate`、`main.css` 的 `animation-duration` 均与画幅无关。

---

## 6. 结论（给父代理）

- 即梦画幅真实选项：图片编辑 **7 种** `9:16 / 2:3 / 3:4 / 1:1 / 4:3 / 3:2 / 16:9`；视频 API **6 种** `16:9 / 4:3 / 1:1 / 3:4 / 9:16 / 21:9`（默认 16:9）。合并 8 种，Seedance 2.5 另给连续范围 0.4–2.5。均来自官方教程/官方同源 API，非猜测。
- 当前 catalog 7 项，缺 `2:3`、`3:2`、`21:9`；`2.35:1` 不属于即梦；`4:3` 被错标 legacy；`3:4` 未挂 video；`wide/cinema` 别名指错宽幅；封面映射方向与即梦「3:4→1:1/9:16」工作流相反。
- 体感「比例收录不太对」的根因是**生成端 8 种 vs 目录 7 种且交集只有 5 种**，加上 video 用途只开放 2 种，成片 enum 被锁死。
- 建议：共享目录扩到 10 个 key（7 旧 + 3 新，`2.35:1` 降为 legacy header），新增 `generators` / `displayPixel` / `sortOrder` / `evidence` 字段，video usage 从 2 扩到 5，封面映射改为「平台×比例」二维表。
- 需要改 13 个文件/位置，其中 2 处前端硬编码、4 处后端硬编码、其余均从目录派生即可；本项目仅完成调研文档，未改代码。
