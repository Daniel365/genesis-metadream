# 即梦（Jimeng）媒体配置统一目录调研：比例 × 清晰度 × 模型 × 场景 × 工作台

> 调研时间：2026-12-15　|　范围：`jimeng.jianying.com` 官方教程、火山引擎即梦/Seedream 同源 API 文档、第三方文档交叉验证，以及本仓库 `catalog.ts` × 2、工作台规则面板、成片/封面/一稿多吃、workspaces/settings/storage/sources/production/cover/repurpose/agentic 全链路。
> 本文只补证据与设计，**未修改任何业务代码**。前序比例调研见 [JIMENG_PLATFORM_RATIO_RESEARCH.md](./JIMENG_PLATFORM_RATIO_RESEARCH.md)、[UNIFIED_PLATFORM_RATIO_RESEARCH.md](./UNIFIED_PLATFORM_RATIO_RESEARCH.md)。

---

## 0. TL;DR（给决策者）

1. **截图是当前产品事实基准**：即梦视频 6 个具体比例（21:9/16:9/4:3/1:1/3:4/9:16）+ 480P/720P/1080P；图片 9 个具体比例（1:1/3:4/16:9/4:3/9:16/2:3/3:2/21:9/9:21）+ 1.5K/2K/3K；模型视频 5 档、图片 5 档。官方公开文档只覆盖其中一部分，**其余模型/清晰度支持差异以截图为准，差异未查到**（详见 §2）。
2. **比例目录要改两处而不是一处**：新增 `9:21`（图片端超长竖版，`generators:['jimeng-image']`、`usage:['graphic']`，标 `platform-community` 社区用法，`evidence:'official-jimeng'` 以截图为准）；同时按截图补齐 usage——`1:1` 要进 `video`，`16:9` 与 `21:9` 要进 `graphic`（`21:9` 还要 `generators` 加 `'jimeng-image'`）。现状 video 只有 5 个、graphic 只有 7 个，和截图不一致。
3. **4:5 保留，2.35:1 保留**：`4:5` 不在截图图片比例里（小红书社区画幅），`platforms:['xiaohongshu','weibo']`、`evidence:'platform-community'`、`usage:['graphic','cover']`，不进图片生成器枚举；`2.35:1` 保持 `legacy:true` + `header`，仅公众号头图。
4. **清晰度与模型目前在代码里是空白**：全仓 grep `清晰度/分辨率/resolution/1080/720/quality` 只命中比例像素和无关样式，**没有任何 Resolution/Quality/Model 目录、字段、表列或 e2e**。三件套（比例/清晰度/模型）应做一份共享 `MediaGenCatalog`，两端 `catalog.ts` 用同一文件复制镜像（同上一轮比例做法）。
5. **统一目录建模结论**：
   - **比例**：保留 `RatioDef`，扩到 11 项（10 + 9:21），仍然按 `usage` 表达用途。
   - **清晰度**：新增 `ResolutionDef`，统一目录 `RESOLUTIONS`，用 `usage: ('video'|'image'|'cover')[]` 表达适用面；`"智能"` 是每类一个哨兵 key（`auto` 的语义），不是具体像素。
   - **模型**：**需要建模**为 `ModelDef`（`MODELS`），因为模型决定「支持哪些比例/清晰度」，是能力约束的载体；但 `ModelDef` 只做**目录元数据**，不存 API key/endpoint，运行时解析另放 `services` 层。
   - **场景**：新增 `SceneKey = 'video'|'cover'|'image'` 与派生函数 `configForScene(scene, platform?)`，输出该场景可用的 `ratios/resolutions/models`；`video` 对应成片，`cover` 对应视频封面，`image` 对应图文/一稿多吃图卡。
6. **工作台配置「没统一」的根因**：`collect.platforms`（01 选题）、`repurpose.formats`（05 一稿多吃）、`cover.ratios`（04 封面）是三份互相独立的字段，各自硬编码/派生；`repurpose.formats` 用的还是 `wechat/xiaohongshu/wechat_channels/kuaishou/weibo/zhihu` 与 `collect.platforms` 平台 key 混用（`WorkspaceRulesPanel.vue:288-291` 只放 wechat/xhs 两个，模板 `templates.ts` 却给 4 个），而且 `collect.platforms` 在后端只用于报价不真正限制采集（`sources.service.ts:727-782`）。
   - **推荐方案 A（新增 `gen_rules` 列 + 目录派生，不新建平台表）**：`workspace_settings` 加一列 `platform_config`（JSON），结构 `{ enabledPlatforms: PlatformKey[], surfaceOverrides?: ... }`，统一表达"这个工作台开放哪些平台"，采集/一稿多吃/封面/成片全部从它 + catalog 派生。利：一处开关、向后兼容旧三字段；弊：需要一次迁移 + 后端 `sources` 真按它过滤。
   - **备选方案 B（复用 `PLATFORMS[].surfaces` 作能力位，工作台不存平台清单）**：不新增列，前端只按 `surfaces` 过滤。利：零 schema；弊：`surfaces` 是全局产品定义，不能表达"某工作台只开 2 个平台"，且现在 `collect.platforms` 已经是每工作台数据。**结论：推荐 A，B 作为 surfaces 的默认值来源**。

---

## 1. 截图对照

### 1.1 截图 1 — 即梦视频生成

| 维度 | 截图可见（权威事实） | 当前目录/代码 | 差异 |
|---|---|---|---|
| Tab | 视频 / 图片 / 3D 模型（视频选中） | 无 Tab 模型；单页成片/封面/图卡 | 不引入 3D 模型（目录不建模），只映射 video/image |
| 模型 | Seedance 2.5 Flash、Seedance 2.5（样片模式）、Seedance 2.5、Seedance 2.0 mini、Seedance 2.0 Fast VIP | 无 ModelDef | **全缺** |
| 比例 | 智能、21:9、16:9、4:3、1:1、3:4、9:16 | video usage：9:16、3:4、4:3、16:9、21:9（`catalog.ts:346,378,426,458,474`），**1:1 缺 video**（`catalog.ts:410`） | 补 `1:1` 进 video usage；`"智能"` 由默认值/auto 哨兵表达，不占比例项 |
| 清晰度 | 智能、480P、720P、1080P | 无 | **全缺** |

### 1.2 截图 2 — 即梦图片生成

| 维度 | 截图可见（权威事实） | 当前目录/代码 | 差异 |
|---|---|---|---|
| 模型 | Seedream 5.5、Seedream 5.0 Pro、Seedream 5.0 Flash、Seedream 5.0 Lite、Seedream 4.7 | 无 | **全缺** |
| 比例 | 智能、1:1、3:4、16:9、4:3、9:16、2:3、3:2、21:9、9:21 | graphic usage：9:16、2:3、3:4、4:5、1:1、4:3、3:2（`catalog.ts:346,362,378,394,410,426,442`）；**16:9、21:9 缺 graphic，9:21 不存在** | 补 `16:9`/`21:9` 进 graphic，`21:9` 的 generators 加 `'jimeng-image'`（`catalog.ts:472`）；新增 `9:21` |
| 清晰度 | 智能、1.5K、2K、3K | 无 | **全缺** |
| 4:5 | 不在截图 | 目录有 `4:5`（`catalog.ts:383-396`，platform-community） | 保留，**不加**图片生成器枚举，不进截图口径 |

### 1.3 三件套当前状态核对（grep 结论）

- `apps/web/app/constants/catalog.ts`：比例 10 项（L333-495 一带）；**无** `Resolution*`、`Model*`、`清晰度`、`分辨率`、`quality`。
- `apps/api/src/common/catalog/catalog.ts`：比例 10 项镜像；**无**同类字段。
- `apps/api/src/storage/storage.service.ts:245-254` `workspace_settings` 只有 `collect_rules/writing_rules/cover_rules/repurpose_rules/review_rules/display_rules/model_config`，无生成配置列。
- `production.service.ts:15,31,58,124,170` 只有 `ratio`；`cover.service.ts:64-71` 只有 `ratios/ratio`；`repurpose.service.ts` 无 ratio/清晰度/模型。
- `WorkspaceRulesPanel.vue` 的 03 成片只有一句说明（`:150-155`），04 封面只有画幅（`:157-191`），05 一稿多吃只有平台（`:193-228`）。

---

## 2. 即梦官方调研与来源

### 2.1 官方页面实抓结论

| 来源 | 级别 | 查到的官方口径 |
|---|---|---|
| [即梦 Seedance 2.5 使用手册](https://jimeng.jianying.com/tutorials/seedance-2-5)（`mcp__scrapling__browser_fetch_once` 实抓正文） | 高（官方产品文档） | 「输出分辨率：resolution 支持 **480p、720p**」；duration 2.5 为 `-1 & [4,30]`（2.0 为 `[4,15]`）；2.5 参考图最多 30 张、参考视频 10 段总 30s、音频 10 段；输入素材视频要求宽高比 `[0.4,2.5]`、尺寸 `300–6000px`；基础设置「选择即梦 Seedance 2.5 → 选择喜欢的**画幅比例、分辨率、时长**」；示例「确认画幅比例（如 16:9）、分辨率（如 720P+）」 |
| 即梦教程中心目录 | 高 | 图片模型手册有 Seedream 5.5（`/tutorials/seedream-5-5`）、5.0 Pro（`/tutorials/seedream-5-0-pro`）、5.0 Lite（`/tutorials/seedream-5-0-lite`）；视频模型手册有 Seedance 2.5、Seedance 2.0、3.5 Pro 等。**未见** 5.0 Flash、4.7、2.0 mini、2.0 Fast VIP 的专项手册 |
| [即梦 Seedream 5.5 使用手册](https://jimeng.jianying.com/tutorials/seedream-5-5)（curl 实抓） | 高 | 正文为提示词案例（含 3:4 竖版封面、9:16 校招长图、1:1 电商图等），**未列出比例/清晰度的枚举**，不作为清晰度依据 |
| [即梦 Seedream 5.0 Lite 手册](https://jimeng.jianying.com/tutorials/seedream-5-0-lite) / Pro | 高 | 当前已抓取页面正文以模型能力/提示词为主；清晰度以 API 文档为准 |
| [火山 LAS：图片生成（Seedream 系列模型）](https://docs.volcengine.com/docs/lake-ai-service/image-generation-seed-ream-series-models?lang=zh)（scrapling 实抓） | 高（官方同源 API） | 「doubao-seedream-5.0-lite 模型支持 **2k、3k** 分辨率输出」；`size` 说明：**5.0-lite 支持 2K、3K 或指定宽高像素值，默认 2048x2048，总像素范围 `[2560x1440, 3072x3072×1.1025]`，宽高比范围 `[1/16,16]`**；4.5 支持 2K、4K；4.0 支持 1K、2K、4K；3.0-t2i 仅指定像素。此表**没有 5.0 Pro / Flash / 5.5 / 4.7** 行的清晰度 |
| [火山方舟 Seedream 5.0 Pro / Flash](https://docs.volcengine.com/docs/zh/ark/seedream-5-0-pro.md)（搜索摘要） | 高（官方同源） | 5.0-pro / flash 支持文生图、单图/多参考图生图、交互编辑、图层拆分（最多 16 层）；**未见表内清晰度枚举** |

### 2.2 第三方交叉验证（非官方，只做佐证）

| 来源 | 说法 | 采信度 |
|---|---|---|
| EvoLink / ToAPIs Seedream 5.5 文档（搜索摘要） | Seedream 5.5（`doubao-seedream-5.5`）支持 **1K、1.5K、2K、3K**；`quality=3K` + `size=auto` 时固定 2880×2880；支持 `16:9` 等预设或指定宽高 | 中（与截图「智能/1.5K/2K/3K」一致，佐证 1.5K/3K 存在） |
| API易 / 极客智坊文档（搜索摘要） | 5.0-lite 上限 3K；4.0/4.5 原生 4K；5.0-lite 不支持单独宽高比/分辨率字段，通过 `size` 传 `2K/3K/4K` 或 `2048x2048` 或提示词描述比例 | 中（与官方 LAS 基本一致） |
| KovAPI Seedream 5.5（搜索摘要） | 称仅 1K/2K 两档 9 比例 | 低（与 EvoLink 及截图冲突，不采信） |
| fal.ai / LumiYing / sedance.tv（搜索摘要） | Seedance 2.0：480p/720p/1080p/4K，4-15s；Seedance 2.0 Mini：仅 480p 与 720p、成本更低（4 折）；Seedance 2 Fast：720p | 中（三方；官方手册只写了 2.5 的 480p/720p） |
| picsart 摘要 | Seedance 2.5 480p 起草 / 1080p 交付 | 低（与官方手册「2.5 输出 480p、720p」冲突，**采信官方手册**） |
| qipou.com 第三方博客（搜索摘要） | 即梦视频参数面板只有 模型/比例/清晰度 三项；模型有 智能、Seedance 2.5、2.0 mini、2.0 Fast VIP、2.0 VIP、1.0、1.0 Fast；免费账号视频仅 720P，1080P 需 Seedance 2.0 VIP | 中（佐证面板结构：三个维度；与截图一致） |

### 2.3 各模型对比例/清晰度的支持差异 — 查到的与未查到的

- **查到的明确口径**：
  - Seedance 2.5 输出分辨率官方手册只写 **480p / 720p**（截图面板却列了 1080P——面板是全局选项，不代表每个模型都可用；**具体模型×清晰度支持矩阵官方未给出，截图为准，差异未查到**）。
  - Seedream 5.0 Lite 官方 LAS 只写 **2K、3K**（没有 1.5K）；说明「支持 3K」对 5.0 Lite 是**成立**的（应写在支持列表里），但 1.5K 对 5.0 Lite 是否可用官方未写。
  - Seedream 4.0/4.5 官方为 1K/2K/4K 或 2K/4K（截图 4.7 不在其中）。
- **未查到（如实写「截图为准，差异未查到」）**：
  - Seedance 2.5 Flash / Seedance 2.5（样片模式）/ Seedance 2.0 mini / Seedance 2.0 Fast VIP 各自支持的比例子集与清晰度子集：官方没有任何页面列出。截图中 5 个模型共享同一套比例/清晰度面板，**无法从公开资料证明 mini 只支持部分比例/清晰度**。
  - Seedream 5.5 / 5.0 Pro / 5.0 Flash / 4.7 各自的清晰度子集（是否都支持 3K、1.5K）：官方无表；第三方说法互相冲突。
  - `"智能"` 档的实际像素策略、`"样片模式"` 的产出规格：官方未定义。
- **设计建议（应对未知）**：`ModelDef` 上放可选 `ratios?: RatioKey[]` / `resolutions?: ResolutionKey[]`；**缺省 = 继承所属媒体的全集**（截图口径）；已知差异用显式数组覆盖。这样"截图为准"落成数据缺口而非硬猜，后续拿到官方矩阵只改常量。

---

## 3. 统一目录数据结构建议（可直接照抄的 TypeScript 草案）

> `apps/web/app/constants/catalog.ts` 与 `apps/api/src/common/catalog/catalog.ts` 镜像同一份代码（api 去掉 `~/` 相对 import）。下文所有段落两处同改。

### 3.1 比例：扩 `RatioDef` 到 11 项

```ts
export type RatioUsage = 'video' | 'cover' | 'graphic' | 'header';
export type RatioGenerator = 'jimeng-image' | 'jimeng-video' | 'capcut';
export type RatioEvidence =
  | 'official-jimeng' | 'official-api' | 'platform-community' | 'legacy' | 'jimeng-ui-screenshot';

export type RatioKey =
  | '9:16' | '2:3' | '3:4' | '4:5' | '1:1' | '4:3' | '3:2'
  | '16:9' | '21:9' | '9:21' | '2.35:1';
```

新增一项（放在 `21:9` 之后、`2.35:1` 之前，`sortOrder: 95`）：

```ts
{
  key: '9:21',
  label: '9:21 超长竖版',
  alias: ['9：21', '9/21', '超长竖版', '长竖图', '9x21'],
  ratio: 9 / 21,
  pixel: { width: 864, height: 2016 },        // 长边对齐 2016 的等比例推算，仅作展示占位
  displayPixel: { width: 1080, height: 2520 }, // 抖音/小红书社区长竖图参考
  width: 864, height: 2016,
  category: 'vertical',
  generators: ['jimeng-image'],
  platforms: [],
  usage: ['graphic'],
  sortOrder: 95,
  evidence: 'jimeng-ui-screenshot', // 截图 2 出现；官方文档未查到
}
```

既有项修改（只改字段，不新增行）：

| key | 行（web catalog.ts） | 现状 → 目标 |
|---|---|---|
| `1:1` | L410 | `usage:['cover','graphic','header']` → `['video','cover','graphic','header']`（截图 1 有 1:1） |
| `16:9` | L458 | `usage:['video','cover','header']` → `['video','cover','graphic','header']`（截图 2 有 16:9） |
| `21:9` | L472-474 | `generators:['jimeng-video']` → `['jimeng-image','jimeng-video']`；`usage:['video','header']` → `['video','graphic','cover','header']`（截图 2 有 21:9；可同时作封面） |
| `4:5` | L383-396 | 保持不动；`platforms:['xiaohongshu','weibo']`、`evidence:'platform-community'`、`usage:['graphic','cover']`；新增注释「小红书社区画幅；非截图图片生成比例，不进 jimeng-image 枚举」 |
| `2.35:1` | L479-493 | 保持不动；`legacy:true`、`usage:['header']`、`evidence:'legacy'` |
| `2:3`、`3:2` | L351-365 / L431-445 | 保持 `generators:['jimeng-image']`、`usage:['graphic']` |

对齐截图后应满足：`ratiosFor('video')` 6 项 = `9:16,3:4,1:1,4:3,16:9,21:9`；图片生成器口径（`ratiosForGenerator('jimeng-image')` 且非 cover-only）9 项 = `1:1,3:4,16:9,4:3,9:16,2:3,3:2,21:9,9:21`。

派生函数（已有，需确认）：`RATIO_KEYS`（web L498，api L480）、`ratiosFor(usage)`、`ratiosForGenerator(gen)`、`ratioOptions(usage)` 保持不变；`DEFAULT_RATIO` / `DEFAULT_COVER_RATIO` 保持不变。

### 3.2 清晰度（ResolutionDef / QualityDef）

```ts
/** 清晰度适用的使用面（与 RatioUsage 对齐，但只保留生成侧三面） */
export type ResolutionUsage = 'video' | 'image' | 'cover';

export type VideoResolutionKey = 'auto' | '480p' | '720p' | '1080p';
export type ImageResolutionKey = 'auto' | '1.5k' | '2k' | '3k';
export type ResolutionKey = VideoResolutionKey | ImageResolutionKey;

export type ResolutionEvidence =
  | 'jimeng-ui-screenshot'   // 截图面板
  | 'official-seedance-2-5'  // 即梦 Seedance 2.5 手册「输出分辨率 480p/720p」
  | 'official-las-seedream'  // 火山 LAS Seedream 5.0-lite 2K/3K
  | 'third-party'            // 仅第三方佐证
  | 'derived';               // 等比例推算（auto 档无固定像素）

export interface ResolutionDef {
  key: ResolutionKey;
  /** 中文短标签，直接做 UI chip：智能 / 480P / 720P / 1080P / 1.5K / 2K / 3K */
  label: string;
  /** 适用维度；一个 key 只归属一类媒体，避免 480p 出现在图片端 */
  media: 'video' | 'image';
  /** 使用场景开放面：video 档进成片/封面，图片档进图卡/封面 */
  usage: readonly ResolutionUsage[];
  /** 长边像素下限（K 档/视频档的展示口径）；auto 为 null（由服务端按比例智能选） */
  pixelHint: number | null;
  /** 视频档：p 数字（480/720/1080）；图片档：K 数字（1.5/2/3）；auto 为 null */
  numeric: number | null;
  /** 宽高比/方向约束的说明（如有）：如 1.5K 在 9:21 下总像素如何对齐，未查到则留空 */
  note?: string;
  /** 默认档位（每 media 恰有一个 true） */
  default?: boolean;
  /** 排序；video 组 10-19，image 组 20-29 */
  sortOrder: number;
  evidence: ResolutionEvidence;
}
```

常量目录：

```ts
export const RESOLUTIONS = [
  // ── 视频清晰度（截图 1） ──
  { key: 'auto',  label: '智能',  media: 'video', usage: ['video', 'cover'],
    pixelHint: null, numeric: null, note: '由服务端按比例与平台选档；官方未定义具体策略',
    default: true, sortOrder: 10, evidence: 'jimeng-ui-screenshot' },
  { key: '480p',  label: '480P',  media: 'video', usage: ['video', 'cover'],
    pixelHint: 480, numeric: 480,  note: 'Seedance 2.5 官方手册输出分辨率 480p/720p',
    sortOrder: 11, evidence: 'official-seedance-2-5' },
  { key: '720p',  label: '720P',  media: 'video', usage: ['video', 'cover'],
    pixelHint: 720, numeric: 720,  note: 'Seedance 2.5 官方手册输出分辨率 480p/720p',
    sortOrder: 12, evidence: 'official-seedance-2-5' },
  { key: '1080p', label: '1080P', media: 'video', usage: ['video', 'cover'],
    pixelHint: 1080, numeric: 1080, note: '截图 1 面板有；公开文档未见输出口径，以截图为准',
    sortOrder: 13, evidence: 'jimeng-ui-screenshot' },

  // ── 图片清晰度（截图 2） ──
  { key: 'auto', label: '智能', media: 'image', usage: ['image', 'cover'],
    pixelHint: null, numeric: null, note: '由服务端按比例/平台选档',
    default: true, sortOrder: 20, evidence: 'jimeng-ui-screenshot' },
  { key: '1.5k', label: '1.5K', media: 'image', usage: ['image', 'cover'],
    pixelHint: 1536, numeric: 1.5, note: '截图 2 面板有；官方 LAS 5.0-lite 表仅列 2K/3K，1.5K 支持面以截图为准',
    sortOrder: 21, evidence: 'jimeng-ui-screenshot' },
  { key: '2k',   label: '2K',   media: 'image', usage: ['image', 'cover'],
    pixelHint: 2048, numeric: 2, note: '火山 LAS: Seedream 5.0-lite 支持 2K，默认 2048x2048，总像素 [2560x1440, 3072x3072×1.1025]',
    sortOrder: 22, evidence: 'official-las-seedream' },
  { key: '3k',   label: '3K',   media: 'image', usage: ['image', 'cover'],
    pixelHint: 3072, numeric: 3, note: '火山 LAS: Seedream 5.0-lite 支持 2K、3K；截图 2 有 3K',
    sortOrder: 23, evidence: 'official-las-seedream' },
] as const satisfies readonly ResolutionDef[];
```

> 说明：
> - **`auto` 是每类的 defaultValue**（`ResolutionKey` 里 `auto` 出现两次，做联合类型即可，用 `media` 区分；`resolutionFor(media)` 和 `DEFAULT_RESOLUTION = { video: 'auto', image: 'auto' }` 派生）。
> - `usage` 用 `'cover'` 表示封面页同时可开放该档；封面默认走视频档（封面图/封面帧）或图片档，由 Scene 矩阵决定。
> - 图片档 `pixelHint` 只是 K 档名义长边，**不是逐比例精确像素**；逐比例像素仍由 `RatioDef.pixel/displayPixel` 负责。不要在 UI 上把 `1.5K` 写成 `1536×1536`。
> - `numeric` 用于排序与对比；`label` 为 UI 文案。

### 3.3 模型（ModelDef）

**结论：需要建模到统一目录**，理由：
1. 截图里模型是用户可见的一级选择，且模型档位（Flash/Pro/Lite/mini/Fast VIP/样片模式）代表成本与质量差异，UI 与计费都要用同一套 label；
2. 模型是「比例/清晰度支持差异」的唯一挂载点（§2.3 的 `ratios?/resolutions?` 覆盖数组）；
3. Agent/MCP 的 `produce_video` / `image` 工具需要 enum，否则又会硬编码。
但 `ModelDef` **只做目录**，不放 base_url/密钥/鉴权——那是 `services` 层的事（现有 `services` 管理采集服务，生成模型服务可平行加 `model_services`）。

```ts
export type ModelUsage = 'video' | 'image';
export type ModelTier = 'flash' | 'standard' | 'pro' | 'lite' | 'mini' | 'fast-vip' | 'preview';

export type VideoModelKey =
  | 'seedance-2-5-flash' | 'seedance-2-5-sample'
  | 'seedance-2-5' | 'seedance-2-0-mini' | 'seedance-2-0-fast-vip';
export type ImageModelKey =
  | 'seedream-5-5' | 'seedream-5-0-pro' | 'seedream-5-0-flash'
  | 'seedream-5-0-lite' | 'seedream-4-7';
export type ModelKey = VideoModelKey | ImageModelKey;

export interface ModelDef {
  key: ModelKey;
  /** 截图原始展示名，一字不改：如「Seedance 2.5 Flash」「Seedance 2.5（样片模式）」 */
  label: string;
  /** 归一别名（供 NL 路由 / 导入历史数据） */
  alias: readonly string[];
  usage: ModelUsage;
  tier: ModelTier;
  /** 供应商/生成端；目前全部即梦 */
  provider: 'jimeng';
  /** 排序（截图顺序） */
  sortOrder: number;
  /** 默认模型（每个 usage 恰有一个 true）：视频 Seedance 2.5，图片 Seedream 5.0 Pro */
  default?: boolean;
  /** 能力覆盖：缺省 = 继承所属 media 的全集（截图口径）；已知差异才显式写 */
  ratios?: readonly RatioKey[];
  resolutions?: readonly ResolutionKey[];
  /** 一句话说明（UI tooltip / 工作台文案） */
  description: string;
  /** 备注：样片模式、VIP 档位等产品语义 */
  note?: string;
  evidence: 'jimeng-ui-screenshot' | 'official' | 'third-party';
}

export const MODELS = [
  // ── 视频（截图 1，顺序即 sortOrder） ──
  { key: 'seedance-2-5-flash', label: 'Seedance 2.5 Flash', alias: ['seedance flash', '2.5 flash'],
    usage: 'video', tier: 'flash', provider: 'jimeng', sortOrder: 10,
    description: 'Seedance 2.5 轻量档，出片更快',
    note: '比例/清晰度支持差异未查到，继承视频全集', evidence: 'jimeng-ui-screenshot' },
  { key: 'seedance-2-5-sample', label: 'Seedance 2.5（样片模式）', alias: ['样片模式', 'seedance 2.5 sample'],
    usage: 'video', tier: 'preview', provider: 'jimeng', sortOrder: 11,
    description: 'Seedance 2.5 样片试拍档',
    note: '样片产出规格官方未定义；继承视频全集，待验证', evidence: 'jimeng-ui-screenshot' },
  { key: 'seedance-2-5', label: 'Seedance 2.5', alias: ['seedance 2.5', 'seedance2.5'],
    usage: 'video', tier: 'standard', provider: 'jimeng', sortOrder: 12, default: true,
    description: 'Seedance 2.5 标准档，官方手册：输出 480p/720p，时长 -1 & [4,30]',
    resolutions: ['auto', '480p', '720p'], // 官方手册口径；1080p 是否可用待验证
    evidence: 'jimeng-ui-screenshot' },
  { key: 'seedance-2-0-mini', label: 'Seedance 2.0 mini', alias: ['2.0 mini', 'seedance mini'],
    usage: 'video', tier: 'mini', provider: 'jimeng', sortOrder: 13,
    description: 'Seedance 2.0 低成本档',
    note: '第三方称仅 480p/720p；官方未查到，以截图为准', evidence: 'jimeng-ui-screenshot' },
  { key: 'seedance-2-0-fast-vip', label: 'Seedance 2.0 Fast VIP', alias: ['2.0 fast', 'fast vip'],
    usage: 'video', tier: 'fast-vip', provider: 'jimeng', sortOrder: 14,
    description: 'Seedance 2.0 快速 VIP 档',
    note: 'VIP 权益与可用清晰度官方未查到，继承视频全集', evidence: 'jimeng-ui-screenshot' },

  // ── 图片（截图 2） ──
  { key: 'seedream-5-5', label: 'Seedream 5.5', alias: ['seedream 5.5', '5.5'],
    usage: 'image', tier: 'standard', provider: 'jimeng', sortOrder: 20, default: true,
    description: 'Seedream 5.5 标准档',
    note: '第三方称支持 1K/1.5K/2K/3K；官方页面未列枚举，继承图片全集', evidence: 'jimeng-ui-screenshot' },
  { key: 'seedream-5-0-pro', label: 'Seedream 5.0 Pro', alias: ['5.0 pro'],
    usage: 'image', tier: 'pro', provider: 'jimeng', sortOrder: 21,
    description: 'Seedream 5.0 专业档',
    evidence: 'jimeng-ui-screenshot' },
  { key: 'seedream-5-0-flash', label: 'Seedream 5.0 Flash', alias: ['5.0 flash'],
    usage: 'image', tier: 'flash', provider: 'jimeng', sortOrder: 22,
    description: 'Seedream 5.0 快速档',
    evidence: 'jimeng-ui-screenshot' },
  { key: 'seedream-5-0-lite', label: 'Seedream 5.0 Lite', alias: ['5.0 lite'],
    usage: 'image', tier: 'lite', provider: 'jimeng', sortOrder: 23,
    description: 'Seedream 5.0 轻量档',
    // 官方 LAS：支持 2K、3K（及指定像素）；1.5K 不在官方表
    resolutions: ['auto', '2k', '3k'],
    evidence: 'official' },
  { key: 'seedream-4-7', label: 'Seedream 4.7', alias: ['4.7', 'seedream 4.7'],
    usage: 'image', tier: 'legacy', provider: 'jimeng', sortOrder: 24,
    description: 'Seedream 4.7 存量档',
    note: '清晰度支持官方未查到，继承图片全集', evidence: 'jimeng-ui-screenshot' },
] as const satisfies readonly ModelDef[];
```

配套派生函数（两端目录同一份）：

```ts
export const MODELS_BY_USAGE = (u: ModelUsage) => MODELS.filter(m => m.usage === u).sort((a,b)=>a.sortOrder-b.sortOrder);
export const DEFAULT_MODEL: Record<ModelUsage, ModelKey> = { video: 'seedance-2-5', image: 'seedream-5-5' };
export const DEFAULT_RESOLUTION: Record<'video'|'image', ResolutionKey> = { video: 'auto', image: 'auto' };
export const resolutionsFor = (media: 'video'|'image', usage?: ResolutionUsage) =>
  RESOLUTIONS.filter(r => r.media === media && (!usage || r.usage.includes(usage)));
export function modelAllowsRatio(m: ModelDef, r: RatioKey) {
  return (m.ratios ?? ratiosForGenerator(m.usage === 'video' ? 'jimeng-video' : 'jimeng-image').map(x=>x.key)).includes(r);
}
export function modelAllowsResolution(m: ModelDef, k: ResolutionKey) {
  const base = (m.usage === 'video'
    ? resolutionsFor('video', 'video')
    : resolutionsFor('image', 'image')).map(r=>r.key);
  return (m.resolutions ?? base).includes(k as any);
}
```

> 默认值取「截图排序第一的正式档」：视频 `Seedance 2.5`（跳过 Flash/样片），图片 `Seedream 5.5`；清晰度两端默认 `auto`（智能）。若产品要默认 `Seedance 2.5 Flash`，只改 `DEFAULT_MODEL`，不动目录。

### 3.4 场景（Scene）→ 开放配置

现有 `RatioUsage = 'video' | 'cover' | 'graphic' | 'header'` 是**比例维度**的用途；场景是**产品页面维度**。两者不冲突，用一个映射把 `SceneKey` 连到三个目录：

```ts
export type SceneKey = 'video' | 'cover' | 'image';
// video   = 成片（production.vue）
// cover   = 视频封面（cover.vue）
// image   = 图文/图卡（一稿多吃 xiaohongshu 图文、图卡生成）
// 预留：'header' = 公众号头图（由 2.35:1/4:3/16:9/9:16 的 header usage 表达，不进当前三场景）

export interface SceneConfig {
  key: SceneKey;
  label: string;
  /** 该场景开放哪些比例（RatioKey 子集，派生自 RatioDef.usage） */
  ratios: readonly RatioKey[];
  /** 该场景开放哪些清晰度（按 media 分组） */
  resolutions: { video?: readonly ResolutionKey[]; image?: readonly ResolutionKey[] };
  /** 该场景开放哪些模型 */
  models: readonly ModelKey[];
  /** 默认比例/清晰度/模型 */
  defaults: { ratio: RatioKey; resolution: ResolutionKey; model: ModelKey };
}

/** 唯一事实源：从三个目录派生，禁止在页面手写 */
export const SCENE_CONFIG: Record<SceneKey, SceneConfig> = {
  video: {
    key: 'video', label: '成片',
    ratios: RATIOS.filter(r => r.usage.includes('video') && !r.legacy).map(r => r.key),
    // = 9:16, 3:4, 1:1, 4:3, 16:9, 21:9（6 个，对应截图 1）
    resolutions: { video: resolutionsFor('video', 'video').map(r => r.key) },
    // = auto, 480p, 720p, 1080p
    models: MODELS_BY_USAGE('video').map(m => m.key),
    defaults: { ratio: '9:16', resolution: 'auto', model: 'seedance-2-5' },
  },
  cover: {
    key: 'cover', label: '视频封面',
    ratios: RATIOS.filter(r => r.usage.includes('cover') && !r.legacy).map(r => r.key),
    // = 9:16, 3:4, 4:5, 1:1, 4:3, 16:9, 21:9
    resolutions: {
      video: resolutionsFor('video', 'cover').map(r => r.key),
      image: resolutionsFor('image', 'cover').map(r => r.key),
    },
    models: [...MODELS_BY_USAGE('image').map(m => m.key), ...MODELS_BY_USAGE('video').map(m => m.key)],
    defaults: { ratio: '3:4', resolution: 'auto', model: 'seedream-5-5' },
  },
  image: {
    key: 'image', label: '图文/图卡',
    ratios: RATIOS.filter(r => r.usage.includes('graphic') && !r.legacy && r.generators.includes('jimeng-image')).map(r => r.key),
    // = 1:1, 3:4, 16:9, 4:3, 9:16, 2:3, 3:2, 21:9, 9:21（9 个，对应截图 2；4:5 无 generators 不入）
    resolutions: { image: resolutionsFor('image', 'image').map(r => r.key) },
    // = auto, 1.5K, 2K, 3K
    models: MODELS_BY_USAGE('image').map(m => m.key),
    defaults: { ratio: '3:4', resolution: 'auto', model: 'seedream-5-5' },
  },
};

/** 进一步按模型过滤：给 UI 下拉与 Agent/MCP enum 用 */
export function configForScene(scene: SceneKey, model?: ModelKey) {
  const c = SCENE_CONFIG[scene];
  const m = model ? MODELS.find(x => x.key === model) : undefined;
  if (!m) return c;
  return {
    ratios: c.ratios.filter(r => modelAllowsRatio(m, r)),
    resolutions: {
      video: c.resolutions.video?.filter(r => modelAllowsResolution(m, r)),
      image: c.resolutions.image?.filter(r => modelAllowsResolution(m, r)),
    },
  };
}
```

**场景 × 配置开放矩阵（目标态）**

| 场景（SceneKey） | 页面 | 比例（数量） | 清晰度 | 模型 |
|---|---|---|---|---|
| `video` 成片 | production.vue | 9:16, 3:4, 1:1, 4:3, 16:9, 21:9（6） | 智能/480P/720P/1080P（视频） | Seedance 5 档 |
| `cover` 视频封面 | cover.vue | 9:16, 3:4, 4:5, 1:1, 4:3, 16:9, 21:9（7，沿用现有 cover usage，4:5 保留） | 智能/480P/720P/1080P 或 智能/1.5K/2K/3K | Seedream 5 档 + Seedance 5 档（默认 Seedream 5.5） |
| `image` 图文/图卡 | repurpose.vue（xhs）、图卡 | 1:1, 3:4, 16:9, 4:3, 9:16, 2:3, 3:2, 21:9, 9:21（9） | 智能/1.5K/2K/3K（图片） | Seedream 5 档 |
| `header` 公众号头图（预留） | 写作头图 | 2.35:1（legacy）、4:3、16:9、9:16、9:21、1:1、3:4、4:5、2:3、3:2、21:9 中 `usage` 含 header 的项 | 图片档 | Seedream |

> 说明：`cover` 的 7 个含 `4:5`（社区封面）与 `21:9`（补齐后）；`4:5` 不进 `image`（因为 `generators` 为空，`SCENE_CONFIG.image` 用 `generators.includes('jimeng-image')` 过滤掉）。`9:21` 只进 `image`。

### 3.5 工作台配置与「采集平台 / 一稿多吃产出平台」共用方案

**现状核对结论（已逐行读码）**：

| 位置 | 现状 | 问题 |
|---|---|---|
| `WorkspaceRulesPanel.vue:283` | `platformOptions = PLATFORMS.filter(p => p.surfaces?.includes('rules'))` | 01 选题与 05 一稿多吃都用这份，但 05 的 `formatOptions`（`:288-291`）只留 `wechat`/`xhs` 两个硬编码 key，且 `xhs` 是遗留 key（平台 key 是 `xiaohongshu`），靠 `PLATFORMS.find(p=>p.key==='xiaohongshu')` 取标签 |
| `WorkspaceRulesPanel.vue:293` | `collect.platforms = []` 默认空 | 空 = 未选；但 `templates.ts` 默认模板给了 `['douyin','xiaohongshu','wechat']`，自定义/中性模板给了 4 个平台（含 `wechat_channels`/`kuaishou`） |
| `WorkspaceRulesPanel.vue:354` / `:366` | `togglePlatform` 写 `collect.platforms`；`toggleFormat` 写 `repurpose.formats` | 两套互不相干；采集选了抖音/小红书，一稿多吃仍可产出没选的平台 |
| `templates.ts:103,132,161,190,219` | 5 个模板的 `collect.platforms` / `repurpose.formats` 各自独立 | 同义数据两处存 |
| `sources.service.ts:727-782` | `rules()` 读 `collect_rules` 取 `platforms`，但 `collect()` 调 `upstream.collect('hot-board')` 全量抓、`upsertRealSources` 只写 `douyin`，`platforms` 只进报价（`:753-782`） | 「采集平台」目前不是真正的采集过滤，只是规则与报价 |
| `repurpose.service.ts:78-140` | 按 `formats` 分 `xiaohongshu` 卡片 / `wechat` 长文 | `formats` 未与 `collect.platforms` 对齐；`normalizePlatform` 可归一 `xhs→xiaohongshu`（`:16-18`） |
| `storage.service.ts:245-254` | 列：`collect_rules/writing_rules/cover_rules/repurpose_rules/review_rules/display_rules` | 无统一平台清单列，无清晰度/模型列 |
| `WorkspaceRulesPanel.vue:157-191` | 04 封面只画幅（`ratioOptions` 来自 `RATIOS` cover usage），无模型/清晰度 | 封面画幅与成片/图卡画幅不共用 |
| `production.vue:181` | `RATIOS.filter(usage video)`，只有 5 个现在 | 与截图 6 个差 1:1 |
| `cover.vue:143` | `RATIOS.filter(usage cover)`（依赖目录） | 已有统一目录，但无清晰度/模型 |
| `repurpose.vue:118-121` | `formats = [{key:'wechat'},{key:'xiaohongshu'}]` 硬编码 | 不是从目录/工作台配置派生 |

**两种方案对比**：

| 维度 | 方案 A：新增 `workspace_settings.platform_config`（推荐） | 方案 B：复用 `PLATFORMS[].surfaces`，不新增列 |
|---|---|---|
| 数据结构 | `platform_config = { enabledPlatforms: PlatformKey[], scene: { video:{ratio…}, cover:{…}, image:{…} } }` 可选；或最小 `{ enabledPlatforms }` | 不改表；前端用 `PLATFORMS.filter(p => p.surfaces.includes(surface))` |
| 一处改全处生效 | 是：`enabledPlatforms` 是唯一清单；`collect.platforms` 保留读兼容，写入时回填 | 否：每个工作台的平台清单无法表达（`surfaces` 是全局产品面） |
| 采集/一稿多吃联动 | 是：采集 = `enabledPlatforms ∩ surfaces('sources')`，一稿多吃 = `enabledPlatforms ∩ surfaces('repurpose')`（平台自身能力位仍在 `surfaces` 里兜底） | 否：只能两处各选各的 |
| 迁移成本 | 一次 `ALTER TABLE` + 旧 `collect.platforms`/`repurpose.formats` 回填进 `enabledPlatforms`；读接口双写一段时间 | 零 |
| 后端语义 | `sources.service` 真按 `enabledPlatforms` 过滤（需上游按平台抓取或抓后过滤）；`repurpose.service` 校验产出平台 ∈ `enabledPlatforms` | `surfaces` 不变，`sources` 仍全量抓 |
| 风险 | 迁移时旧数据 `xhs`/`wechat_channels` 需 `normalizePlatform` 归一；`enabledPlatforms` 为空时的默认口径要定（= 全部可用） | 「没统一」问题原样保留 |
| 结论 | **推荐**。统一清单 + `surfaces` 继续作能力位，两者正交 | 仅作无预算时的降级 |

**推荐落地的最小 schema（方案 A）**：

```ts
/** workspace_settings.platform_config 列（TEXT JSON） */
export interface WorkspacePlatformConfig {
  /** 唯一平台清单（catalog PlatformKey 子集）；采集可用 = ∩ sources，一稿多吃可用 = ∩ repurpose */
  enabledPlatforms: PlatformKey[];
  /** 各场景开放配置（空 = 按 SCENE_CONFIG 全集；填了 = 在全集内收窄） */
  scene?: Partial<Record<SceneKey, {
    ratios?: RatioKey[];
    resolutions?: Partial<Record<'video'|'image', ResolutionKey[]>>;
    models?: ModelKey[];
  }>>;
}

/** 兼容旧数据：读时把 collect.platforms ∪ normalize(repurpose.formats) 合并为 enabledPlatforms */
export function normalizePlatformConfig(input: {
  platform_config?: Partial<WorkspacePlatformConfig>;
  collect?: { platforms?: string[] };
  repurpose?: { formats?: string[] };
}): WorkspacePlatformConfig {
  const legacy = [
    ...(input.collect?.platforms ?? []),
    ...(input.repurpose?.formats ?? []).map(normalizePlatform),
  ].filter(Boolean) as PlatformKey[];
  const enabled = Array.from(new Set(input.platform_config?.enabledPlatforms?.length
    ? input.platform_config.enabledPlatforms
    : legacy));
  return {
    enabledPlatforms: enabled,
    scene: input.platform_config?.scene,
  };
}
```

- `collect.platforms` 与 `repurpose.formats` 保留字段（不破坏 `sources.vue`、`repurpose.vue`、templates），读路径优先 `platform_config.enabledPlatforms`，写路径同步三处（或后端 `saveSettings` 里由 `enabledPlatforms` 派生回填），迁移完成后可把旧列标 `@deprecated`。
- `WorkspaceRulesPanel.vue` 的 UI 收敛：01 选题与 05 一稿多吃共用一个「开放平台」多选（`enabledPlatforms`），05 的 `formatOptions` 从 `PLATFORMS.filter(p => p.surfaces?.includes('repurpose') && enabledPlatforms.includes(p.key))` 派生（保留 `wechat`→`wechat`、`xiaohongshu` 归一）；04 封面 / 03 成片 / 05 图卡从 `configForScene(scene)` 取比例/清晰度/模型，不再手写。

---

## 4. 逐文件待改清单（文件:行号）

> 行号基于 2026-12-15 `git 13b7977`（web catalog.ts 621 行、api catalog.ts 597 行）。「只读调研」阶段未做任何修改。

### 4.1 目录（两端镜像，必须逐字节一致）

| 文件:行号 | 现状 | 要改 |
|---|---|---|
| `apps/web/app/constants/catalog.ts:274-294` | `RatioUsage`/`RatioGenerator`/`RatioEvidence`/`RatioKey`（10 key） | `RatioKey` 加 `'9:21'`；`RatioEvidence` 加 `'jimeng-ui-screenshot'`；新增 `ResolutionUsage`/`ResolutionKey`/`ResolutionDef`/`RESOLUTIONS`、`ModelUsage`/`ModelDef`/`MODELS`、`SceneKey`/`SceneConfig`/`SCENE_CONFIG`（可另起 `media-catalog.ts` 再 re-export，但两端必须同名同内容） |
| `apps/web/app/constants/catalog.ts:333-495` | `RATIOS` 10 项 | `1:1`（L410）加 `video`；`16:9`（L458）加 `graphic`；`21:9`（L472/474）`generators` 加 `'jimeng-image'`、`usage` 加 `'graphic','cover'`；新增 `9:21`（L478 前，`sortOrder:95`）；`4:5`（L383-396）加注释；`2.35:1`（L479-493）不动 |
| `apps/web/app/constants/catalog.ts:497-530` | `RATIO_KEYS`/`DEFAULT_RATIO`/`ratiosFor`/`ratiosForGenerator`/`DEFAULT_COVER_RATIO`/`ratioOptions` | 新增 `resolutionsFor`/`resolutionOptions`/`MODELS_BY_USAGE`/`DEFAULT_MODEL`/`DEFAULT_RESOLUTION`/`modelAllowsRatio`/`modelAllowsResolution`/`configForScene` |
| `apps/web/app/constants/catalog.ts:535-621` | `RATIO_ALIASES`/`normalizeRatio`/`COVER_DISPLAY_RATIO`/`LEGACY_COVER_RATIO_MAP` | `RATIO_ALIASES` 加 `9:21` 别名（`9：21`,`9/21`,`超长竖版`,`9x21`）；`normalizeRatio` 支持 11 key；`COVER_DISPLAY_RATIO` 视封面矩阵补 `21:9`（可选） |
| `apps/api/src/common/catalog/catalog.ts:251-270` | 同 web `274-294` | 同 web |
| `apps/api/src/common/catalog/catalog.ts:309-471` | `RATIOS` 10 项 | 同 web（行号少 24：`1:1` L386、`16:9` L434、`21:9` L448-450、`4:5` L359-372、`2.35:1` L455-469） |
| `apps/api/src/common/catalog/catalog.ts:480-599` | 派生函数 | 同 web |

### 4.2 前端页面与组件

| 文件:行号 | 现状 | 要改 |
|---|---|---|
| `apps/web/app/pages/production.vue:3` | 文案硬编码「输出 9:16 竖版或 16:9 横版成片」 | 改为从 `SCENE_CONFIG.video.ratios` 动态拼接，或改为「按场景开放的画幅」 |
| `apps/web/app/pages/production.vue:35` | 画幅 `Segmented` 只绑定 ratio | 加「清晰度」`Segmented`（`SCENE_CONFIG.video.resolutions.video`）与「模型」`Select`（`MODELS_BY_USAGE('video')`），用 `configForScene('video', model)` 联动过滤 |
| `apps/web/app/pages/production.vue:111` / `:181` / `:182` | `RATIOS.filter(usage video)`、`form.ratio` 默认 9:16 | `ratioOptions` 改用 `SCENE_CONFIG.video.ratios`；`form` 加 `resolution:'auto'`、`model:'seedance-2-5'` |
| `apps/web/app/pages/production.vue:220` | submit 只发 `script,title,ratio,voice,source_id` | 加 `resolution`、`model`（后端 DTO 同步） |
| `apps/web/app/pages/cover.vue:88` | 画幅 `Segmented` | 加清晰度/模型选择（`SCENE_CONFIG.cover`） |
| `apps/web/app/pages/cover.vue:104` | `SkeletonCards ratio="16:9"` 硬编码 | 改为 `:ratio="ratio"` 或保持展示占位但注释说明 |
| `apps/web/app/pages/cover.vue:143` | `RATIOS.filter(usage cover)` | 改用 `SCENE_CONFIG.cover.ratios`；`:144` 默认 `DEFAULT_COVER_RATIO` 保持；`:148-160` `ratioTouched` 逻辑保持 |
| `apps/web/app/pages/cover.vue:251-257` | POST `/video-covers {title,focus,ratio,script,portrait}` | 加 `resolution`、`model` |
| `apps/web/app/pages/repurpose.vue:14-20` / `:118-121` | `formats` 硬编码 2 项（wechat/xiaohongshu） | 从 `PLATFORMS.filter(surfaces includes repurpose)` ∩ 工作台 `enabledPlatforms` 派生；`formatLabel` 用 `platformLabel` |
| `apps/web/app/pages/repurpose.vue:219` | POST `/repurpose {format,content_id,article_type,requirements,images}` | 加 `ratio`、`resolution`、`model`（图卡场景 `SCENE_CONFIG.image`）；`:130` 默认 format 保持 wechat |
| `apps/web/app/pages/writing.vue`（517 行，grep 无 ratio/platform/清晰度/模型） | 无生成配置 | 如需「一稿多吃」图卡从写作页发起，在该页「转图卡」入口读 `SCENE_CONFIG.image`；否则不改，只在文档标注「不涉及」 |
| `apps/web/app/components/WorkspaceRulesPanel.vue:262` | `import { PLATFORMS, RATIOS }` | 加 `SCENE_CONFIG`/`MODELS_BY_USAGE`/`resolutionsFor`/`MODEL`/`RESOLUTION` |
| `WorkspaceRulesPanel.vue:283-291` | `platformOptions`/`ratioOptions`/`formatOptions` | `formatOptions` 改为平台 ∩ repurpose 派生（去掉硬编码 `xhs` 遗留 key，或 normalize 显示）；新增 `enabledPlatforms` 单选/多选状态；`ratioOptions` 改为 `SCENE_CONFIG` |
| `WorkspaceRulesPanel.vue:293-298` | 各 ref 默认值（collect/cover/repurpose） | 加 `platformConfig = ref<WorkspacePlatformConfig>({ enabledPlatforms: [] })`；`cover` 加 `resolution:'auto', model:'seedream-5-5'`；`repurpose` 加 `ratios:['3:4'], resolution:'auto', model:'seedream-5-5'` |
| `WorkspaceRulesPanel.vue:309-326` | `hydrate` 只合 6 段 | 合 `platform_config`，用 `normalizePlatformConfig` 回填 `collect.platforms`/`repurpose.formats` |
| `WorkspaceRulesPanel.vue:351-369` | `togglePlatform` 写 collect、`toggleFormat` 写 repurpose | 统一写 `platformConfig.enabledPlatforms`，再派生回两份旧字段（或提交时后端派生） |
| `WorkspaceRulesPanel.vue:373-397` | `save()` 提交 `{stages,collect,writing,cover,repurpose,review,display}` | 加 `platform_config` |
| `WorkspaceRulesPanel.vue:79-116` | 01 选题采集平台 UI | 改为绑定 `enabledPlatforms`（与 05 共用），或保留 UI 但数据同源 |
| `WorkspaceRulesPanel.vue:150-155` | 03 成片只有说明 | 加成片比例/清晰度/模型（`SCENE_CONFIG.video`）或至少加清晰度+模型 |
| `WorkspaceRulesPanel.vue:157-191` | 04 封面只有画幅 | 加清晰度（`resolutionsFor('image'|'video','cover')`）与模型选择 |
| `WorkspaceRulesPanel.vue:193-228` | 05 一稿多吃只有平台 | 加图卡比例/清晰度/模型（`SCENE_CONFIG.image`） |
| `apps/web/app/pages/settings.vue:9,127-140,215-223` | 挂 `WorkspaceRulesPanel`；采集服务管理卡片（`platformLabel`） | 采集服务卡片与「开放平台」联动展示：已开平台 ∩ 已配服务；`:9` 不动 |
| `apps/web/app/pages/sources.vue:469-475,514-515` | `applyRules(patch.platforms)` 切 radar/board | 读 `platform_config.enabledPlatforms` 优先，回落 `collect.platforms` |
| `apps/web/app/composables/copilotActions.ts:20,377` | `normalizeRatio(params.ratio)` | 加 `params.resolution`/`params.model` 透传与 `configForScene('video', model)` 校验 |

### 4.3 后端

| 文件:行号 | 现状 | 要改 |
|---|---|---|
| `apps/api/src/workspaces/templates.ts:11-17` | `CollectRules.platforms: string[]` | 类型保留；新增 `PlatformConfig` 模板默认（`enabledPlatforms`）或由 5 个模板的 collect ∪ repurpose 派生（`:102-103,131-132,160-161,189-190,218-219`）；`:240-247 rulesFromTemplate` 同步返回 `platform_config` |
| `apps/api/src/workspaces/workspaces.service.ts:135-156` | `settings()` 读 6 段 JSON | 增读 `platform_config`；`normalizePlatformConfig` 回填；返回 `cover`/`repurpose` 时带默认 `resolution/model` |
| `apps/api/src/workspaces/workspaces.service.ts:158-204` | `saveSettings` 部分合并 6 段 | 合并 `platform_config`；写时把 `enabledPlatforms` 派生回填 `collect_rules.platforms` / `repurpose_rules.formats`（兼容旧读端） |
| `apps/api/src/workspaces/workspaces.service.ts:207-227` | `applyTemplate` 写 6 列 | 写 `platform_config`（从模板派生） |
| `apps/api/src/workspaces/workspaces.service.ts:234-286` | `copy()` 复制 6 列 | 复制 `platform_config`（`:117-127,186-201` 的 INSERT/UPSERT 列清单同步加列） |
| `apps/api/src/workspaces/workspaces.service.ts:461-497` | `model_config` 只存 AI 文本模型 | 不改；生成模型目录不进 `model_config`；如需服务凭据另起 `gen_model_services` 或并列 `model_config.generation`（可选） |
| `apps/api/src/storage/storage.service.ts:245-254` | `workspace_settings` 建表列（6 个规则 JSON + `model_config`） | 加 `platform_config TEXT DEFAULT '{}'`（以及可选 `gen_rules TEXT DEFAULT '{}'` 存场景收窄配置，若并入 `platform_config.scene` 则不加） |
| `apps/api/src/storage/storage.service.ts:427-437` | 迁移块（`model_config`/`display_rules` ALTER） | 加 `ALTER TABLE workspace_settings ADD COLUMN platform_config TEXT DEFAULT '{}'`；可选 `gen_rules` |
| `apps/api/src/settings/settings.controller.ts:132-147` | `ratioUsageLine` + `RATIO_HELP` 列 9 个 key（不含 2.35:1） | 补 `ratioUsageLine('9:21')`；`RATIO_HELP` 自动用 `RATIOS.filter(!legacy)` 派生更稳 |
| `apps/api/src/agentic/tools.registry.ts:2,8,78-79` | `PRODUCTION_RATIO` enum = `ratiosFor('video')` | 继续用 `ratiosFor('video')`（补 1:1 后自动 6 项）；新增 `PRODUCTION_RESOLUTION`/`PRODUCTION_MODEL`/`IMAGE_RATIO`/`IMAGE_RESOLUTION`/`IMAGE_MODEL` enum（从 `SCENE_CONFIG` 派生），description 说明 |
| `apps/api/src/agentic/agentic.service.ts:8,111,123,129,204,216,567,690` | `produceVideo` ratio 默认硬编码 `'9:16'`；正则识别 9:16/16:9 | 默认改用 `SCENE_CONFIG.video.defaults.ratio`；`produceVideo` 加 `resolution?`/`model?`；`:216` 文案动态；`:567` 正则补 `4:3/1:1/3:4/21:9` 与 `480p/720p/1080p`、模型名；`:690` 的 `/16[:：]9/` 改成 `normalizeRatio` 全枚举 |
| `apps/api/src/sources/sources.service.ts:8,104-105,727-782` | `platformsFor('sources')`；`rules()` 读 `collect_rules`；`collect()` 全量抓只写 douyin | `rules()` 优先 `platform_config.enabledPlatforms ∩ platformsFor('sources')`；`collect()` 真按平台过滤（上游支持则传平台，否则抓后过滤并说明）；`quote` 按过滤后数量计价 |
| `apps/api/src/production/production.service.ts:3,15,31,58,124,133-135,170` | DTO `ratio?: RatioKey`；表 `ratio TEXT` | DTO 加 `resolution?: ResolutionKey`、`model?: ModelKey`；表加 `resolution TEXT`、`model TEXT`（迁移）；create 校验 ∈ `SCENE_CONFIG.video` 且 `modelAllows*`；serialize（`:170`）返回三字段 |
| `apps/api/src/cover/cover.service.ts:7,33,64-71` | 只有 `ratios/ratio`，无校验 | 加 `resolution?`/`model?`；校验 ratio ∈ `SCENE_CONFIG.cover.ratios`；`images` 落 DB（可选 `resolution/model` 列）；`:33` 默认比例保持 `DEFAULT_COVER_RATIO` |
| `apps/api/src/repurpose/repurpose.service.ts:7,16-18,34-37,71-76,78-140` | `canonicalFormat`；`format` 分 xiaohongshu/wechat；无 ratio/清晰度/模型 | 读 `platform_config.enabledPlatforms` 校验 `format ∈ enabled ∩ repurpose`；DTO 加 `ratios?/resolution?/model?`（仅 xiaohongshu 图卡用 `SCENE_CONFIG.image`）；`quoteFor` 按图卡尺寸/清晰度报价（如计费联动）；`:71-76 images:0` 保持不变 |
| `apps/api/src/mcp/mcp.service.ts:8,163,193` | `produce_video`/`sources.collect` 走 ratio | 加 `resolution/model` 参数透传；按 `SCENE_CONFIG` 校验 |
| `apps/api/src/settings/settings.controller.ts` 其它（A 区帮助文案） | 无成片/封面清晰度说明 | 可加「生成配置」帮助条目（可选） |

### 4.4 测试

| 文件:行号 | 现状 | 要改 |
|---|---|---|
| `e2e/round2-verify-spec.mjs:35-50` | R2-C1 锁两端 RATIOS key 集合一致（正则抓 `key`/`usage`） | 集合从 10 → 11（含 `9:21`）；断言 `9:21` generators=`['jimeng-image']`、usage=`['graphic']`；断言 `ratiosFor('video')` 长度 6 且含 `1:1`；断言 `jimeng-image` 枚举 9 项 |
| `e2e/round2-verify-spec.mjs:52-61` | R2-C2 `video usage >= 5` | 改为 `=== 6` 且逐项比对 `9:16,3:4,1:1,4:3,16:9,21:9` |
| `e2e/round2-verify-spec.mjs:119-143` | R2-U1 封面页选项 = 目录 cover usage 集合 | 集合更新（`21:9` 是否进封面由 `SCENE_CONFIG.cover.ratios` 决定，断言与之一致） |
| `e2e/one-shot-seven-spec.mjs:57,72-84` | 断言封面页含 3:4/4:5/1:1 | 保持通过；补 `9:21` 不在封面、`9:21` 在 repurpose 图卡的比例列表（如该 spec 覆盖 repurpose） |
| 新增 `e2e/jimeng-config-matrix-spec.mjs`（建议命名） | — | 见 §5.2 |

---

## 5. 验收契约与 e2e 断言建议

### 5.1 验收契约（AC）

- **AC-1 目录契约（两端镜像）**：`apps/web/app/constants/catalog.ts` 与 `apps/api/src/common/catalog/catalog.ts` 中 `RATIOS`/`RESOLUTIONS`/`MODELS`/`SCENE_CONFIG` 的 key 集合、顺序、字段完全一致（sha256 一致或以脚本比对 AST/JSON 导出）。
- **AC-2 比例口径**：`RATIOS.length === 11`；`RATIO_KEYS` 含 `9:21`；`ratiosFor('video').map(k)` 严格等于 `['9:16','3:4','1:1','4:3','16:9','21:9']`（按 sortOrder）；`RATIOS.filter(r => r.generators.includes('jimeng-image') && r.usage.includes('graphic') && !r.legacy)` 为 9 项 `1:1,3:4,16:9,4:3,9:16,2:3,3:2,21:9,9:21`；`4:5` 仍有 `evidence:'platform-community'` 且 `generators.length===0`；`2.35:1` 仍 `legacy:true` 且 `usage:['header']`。
- **AC-3 清晰度目录**：`RESOLUTIONS` 视频 4 项（`auto,480p,720p,1080p`）、图片 4 项（`auto,1.5k,2k,3k`）；每 media 恰有一个 `default:true`（`auto`）；每项有 `key/label/media/usage/pixelHint/numeric/sortOrder/evidence`；`resolutionsFor('video','video').map(label)` = `['智能','480P','720P','1080P']`；`resolutionsFor('image','image').map(label)` = `['智能','1.5K','2K','3K']`。
- **AC-4 模型目录**：`MODELS` 视频 5 项、图片 5 项，`label` 与截图一字不差（含「Seedance 2.5（样片模式）」「Seedance 2.0 Fast VIP」全角括号）；每项 `usage/sortOrder/description/evidence`；`DEFAULT_MODEL = {video:'seedance-2-5', image:'seedream-5-5'}`；`seedream-5-0-lite.resolutions` 含 `2k,3k` 且不含 `1.5k`；`seedance-2-5.resolutions` 含 `480p,720p`（官方手册口径；若产品决定按截图放开 1080P，则改常量并同步本 AC）。
- **AC-5 场景矩阵**：`SCENE_CONFIG.video.ratios.length === 6`、`SCENE_CONFIG.image.ratios.length === 9`（含 `9:21`，不含 `4:5`）、`SCENE_CONFIG.cover.ratios` = 目录 cover usage 非 legacy 集合；`configForScene('image','seedream-5-0-lite')` 的 resolutions 不含 `'1.5k'`；`configForScene('video','seedance-2-5')` 的 resolutions 为 `auto/480p/720p`。
- **AC-6 工作台统一**：`GET /workspaces/settings` 返回 `platform_config.enabledPlatforms`；`PUT` 带 `platform_config` 后，`collect.platforms` 与 `repurpose.formats`（归一后）与之相等（或为子集且语义明确）；`WorkspaceRulesPanel` 01 与 05 改任一平台，两者同时变化；`templates` 5 个模板的 `collect.platforms` ∪ `repurpose.formats` 归一后成为同一 `enabledPlatforms`。
- **AC-7 后端校验**：`POST /production` 传 `{ratio:'9:21'}` 必须 400（`9:21` 不在 `SCENE_CONFIG.video`）；`POST /production` 传 `{model:'seedream-5-5'}` 必须 400（图片模型不进成片）；`POST /repurpose` 传 `format` 不在 `enabledPlatforms` 必须拒绝或回落并提示；`POST /video-covers` 传 `{ratio:'9:21'}` 必须 400（`9:21` 不在 cover）；`POST /repurpose` 图卡传 `{ratio:'9:21', resolution:'3k', model:'seedream-5-0-lite'}` 合法（`9:21` + `3k` 都是图片端）。
- **AC-8 不回归**：`templates.ts` 5 模板默认仍可加载；旧 `collect.platforms`/`repurpose.formats`/`cover.ratios` 数据迁移后页面渲染不报错；`e2e/round2-verify-spec.mjs` 的 R2-C1/R2-C2/R2-U1 与 `one-shot-seven-spec.mjs` 全绿（按新集合更新后）。

### 5.2 e2e 断言建议

1. **目录导出断言**（node 脚本 / vitest，不经 UI）：动态 import 两端 catalog，`JSON.stringify` 后对 `RATIOS/RESOLUTIONS/MODELS/SCENE_CONFIG` 做集合断言，外加 sha256 镜像比对。理由：目录是纯常量，最快锁定契约，不依赖浏览器。
2. **场景页断言（页面真实渲染）**：
   - `production.vue`：打开页面，画幅 Segmented 文本 = 6 项（含 `1:1`、`21:9`、不含 `2:3`/`9:21`）；清晰度 Segmented = `智能/480P/720P/1080P`；模型下拉 = 5 个 Seedance 标签且含「（样片模式）」；切换模型到 `Seedance 2.5` 后清晰度仍含 1080P？——按 `seedance-2-5.resolutions` 若不含 1080P，则断言 1080P 置灰或不在列表（与 AC-5 一致）。
   - `cover.vue`：画幅含 `3:4,4:5,1:1,16:9,9:16,4:3,21:9`、不含 `9:21`；默认 `3:4`；清晰度/模型控件存在。
   - `repurpose.vue`：`format` 选项 = 工作台 `enabledPlatforms ∩ repurpose`；切换到 `xiaohongshu` 后出现比例选择（9 项，含 `9:21`、不含 `4:5`）与图片清晰度（`智能/1.5K/2K/3K`）；切 `wechat` 不出现图卡比例。
   - `settings.vue`：`WorkspaceRulesPanel` 01 与 05 平台多选联动：点 01 的「小红书」后切到 05，「小红书」同步选中；点 05 的「公众号」后切回 01 同步。保存后刷新页面仍保持（走真实 `PUT/GET`）。
3. **断言顺序原则（吸取 e2e 假绿教训）**：先 `expect(count).toBeGreaterThan(0)` 再逐项比对文本；选项集合用 `Set` 精确比对而不是 `toContain` 单点；断言前等待选项稳定（无 loading）；不锁模型输出文案（只锁 UI 选项与 API 字段）。
4. **API 契约断言**：`POST /production` 合法组合返回 200 且任务记录带 `ratio/resolution/model`；非法组合 400 且错误信息含字段名；`GET /workspaces/settings` 的 `platform_config.enabledPlatforms` 与 `collect.platforms` 一致；`PUT` 幂等（重复提交不丢字段）。
5. **迁移断言**：旧 DB（只有 `collect_rules/repurpose_rules`）启动后 `platform_config` 自动派生 = `collect.platforms ∪ normalize(repurpose.formats)`，不丢平台、不丢 `xhs` 归一。

---

## 6. 未决问题 / 后续核实

1. `Seedance 2.5` 是否真不支持 1080P（官方手册只写 480p/720p，截图面板有 1080P）：需在即梦页面逐个模型切换观察面板实测，或等官方更新手册。当前目录按官方口径给 `['auto','480p','720p']`，若产品坚持「截图为准」，改成继承全集并在文档注明「差异未查到」。
2. `Seedream 5.0 Pro/Flash/5.5/4.7` 的清晰度子集（1.5K/3K 是否支持）：官方无表，第三方冲突；当前全部继承图片全集。
3. `"智能"` 档的像素策略、`"样片模式"` 的产出规格：官方未定义，目录以 `note` 标注。
4. 3D 模型 Tab：截图 1 有但不在本次需求范围，目录不建模。
5. 封面到底用图片模型还是视频模型（封面图由 Seedream 生成 vs 封面帧由 Seedance 生成）：`SCENE_CONFIG.cover.models` 暂列两类，产品可收窄。
6. `repurpose.formats` 里的 `weibo/zhihu/kuaishou/wechat_channels` 是否都需进 `xiaohongshu` 图卡以外的生成能力：当前 `repurpose.service` 只区分 `xiaohongshu`/`wechat`，其余走默认分支，统一方案落地时需明确每个平台的产出物形态。
