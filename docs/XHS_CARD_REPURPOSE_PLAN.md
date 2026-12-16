# 一稿多吃 · 小红书图卡优化方案

> 参考站：`https://gxai.sscps.cn/workbench#repurpose`（稿序 · 内容工作室）
> 取证方式：**ego-browser 真实登录态访问**（2026-12-16），DOM 全量抓取 + `index-*.js` 源码级核对，非截图推测。
> 性质：设计 spec + 实施计划。
> 状态：待评审。

---

## 0. 结论先行

1. **我们现在的小红书图卡是假的。** `apps/api/src/common/ai.service.ts:365` 的 `xhsCards()` 是个**纯函数**：不调模型、不调生图，`heading` 从 10 个写死的中文常量里轮换，`text` 取正文段落前 90 字。全仓 `apps/api/src` grep 不到任何生图调用（无 `images/generations`、无 satori / canvas / sharp / puppeteer）。`ratio` / `resolution` / `model` 三个字段只用于**计费校验和倍率**，不进任何渲染路径。

2. **参考站真正值得抄的不是风格数量，是那条两段式付费闸门**（已实测）：先生成便宜的**图卡文案初稿**（只调文字模型）→ 用户逐张核对改写 → 显式点「确认图卡文案并生成插画」才调生图并扣分。确认条把价格算给你看：`共 12 张图卡 · MiniMax image-01 · 4 积分/张（预计 48 积分）`。我们现在是「点一下生成，扣钱，给一堆写死的标题」。

3. **因此本次改造的重心不是加风格选择器，是补两样东西**：① 图卡文案变成**可逐张编辑的真数据**；② 出图变成**独立、二次确认、可失败可退分**的一步。风格/版式/配色是这两个之上的第三层，没有前两层，第三层是装饰品。

4. **有一个硬前置**：仓库里没有生图能力。要么接一个生图服务（§3.2），要么先用**本地排版渲染**（satori / HTML→PNG，无外部依赖、零成本）把图卡做成真图片。本方案默认走**本地渲染优先**，因为它当天能落地、不产生外部调用成本，且能把「两段式闸门」的交互骨架先立起来；接入真模型是同一接口下的替换（§3.3）。

5. **参考站也没有的东西，别顺手对齐**：画幅比例（内联表单无，仅人物封面工作流有）、清晰度（全站无）、拖拽排序（全站无）、话题标签独立字段、手机壳预览。这些是超出参考站的，要做就明确记为「我们的产品选择」，别伪装成「补齐」。

6. **布局对齐**：本页改为**左 60% / 右 40%**（`xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]`），表单**一排一个字段**，不再两个一排。参考站左栏是固定 380px（≈24%），我们放宽是因为右栏要放图卡网格，40% 才够。

---

## 1. 现状取证

### 1.1 图卡生成链路（实测代码）

| 步骤 | 位置 | 实际行为 |
|---|---|---|
| 前端提交 | `apps/web/app/pages/repurpose.vue:337` | `images: format==='xiaohongshu' ? 0 : imageCount`，`cards: imageCount`，带 `ratio/resolution/model` |
| 张数来源 | `repurpose.vue:237-243` | 只吃工作台规则 `repurpose.image_count`，clamp 1–12，缺省 3。**没有用户可改的 UI** |
| 校验 | `repurpose.service.ts:176` → `resolveImageOptions()` L103-143 | 只对 xiaohongshu 生效，校验 ratio/resolution/model 是否在场景允许集内 |
| **生成** | `ai.service.ts:365-377` | **纯函数**。见下方原文 |
| 落库 | `repurpose.service.ts:199-218` | `cards` 加 `ratio/resolution/model` 后序列化进 `repurpose_outputs.images`（JSON 串）；`body` 拼成 `heading\ntext` 段落 |
| 读取 | `repurpose.service.ts:60-77` `detail()` | `images: JSON.parse(r.images ?? '[]')` |
| 预览 | `repurpose.controller.ts:23-25` → `renderHtml()` L264-299 | 返回 **`text/html`**，按 `\n{2,}` 切段渲染 `<h1>/<h2>/<blockquote>/<p>`，套 5 套主题调色板。**完全不认 `cards` 字段** |

`ai.service.ts:365` 原文：

```ts
async xhsCards(title: string, body: string, count: number) {
  const n = Math.max(1, Math.min(12, count));
  return Array.from({ length: n }, (_, i) => ({
    index: i + 1,
    heading: i === 0 ? title.slice(0, 14)
      : ['为什么是现在','我的三步法','具体怎么做','常见误区','今天就能开始',
         '工具清单','案例拆解','数据怎么看','下周计划','写在最后'][(i-1) % 10],
    text: (body.split(/\n{2,}/)[i] ?? body).slice(0, 90),
  }));
}
```

### 1.2 三个已确认的缺陷

1. **`images` 数组前端从未渲染**。`repurpose.vue` 全文没有对 `result.images` 的遍历，只把 `resultHtml`（长文 HTML）塞进 `iframe :srcdoc`。图卡数据在 DB 里躺着，UI 上不可见、不可编辑。
2. **主题不落库**。`pickTheme()`（`repurpose.vue:323-326`）只改本地 ref 再重拉预览；`POST :rid/theme`（controller L20）虽然存在，**前端从不调用**。刷新即丢。
3. **「小红书」标签页复用了长文的预览器**。切到小红书后右栏还是那个 `h-[560px]` 手机壳 iframe，里面是长文排版 —— 图文场景下这个预览是错的。

### 1.3 参考站布局实测

```
.cl-writer-xhs .cl-writer-grid { grid-template-columns: minmax(280px,380px) minmax(0,1fr) }
实际 380px : 1181px（视口 1920）
├─ 页头 + 「去复盘 →」「刷新」（跨两栏）
├─ 平台 tab 通栏：[公众号长文] [小红书图文]
├─ 左栏 section.repurpose-compose（生成设置）
│   ├─ h3「生成小红书文案与图卡初稿」
│   ├─ 母稿 select / 定稿版本 select
│   ├─ 改写要求 textarea rows=2
│   ├─ section.xhs-picture-settings   ← 小红书专属块
│   │   ├─ 视觉风格 tab（role=tablist）：插画风格(12套) / 社交卡片(6套) / 爆款干货卡(6套)
│   │   ├─ details[open]「选择视觉风格 极简手绘」
│   │   │   └─ 24 套风格，grid 2 列，每套 = 缩略图按钮(lightbox) + 名称按钮(aria-pressed)
│   │   └─ 版式 / 配色 / 内容策略 三个 select（竖排）
│   ├─ p.help「第一步：…自动规划 1~12 张图卡…核对无误后，再在右侧确认生成图卡插画（4 积分/张）」
│   └─ button.primary「生成文案与图卡初稿」 width:100%
└─ 右栏 section.cl-repurpose-editor
    ├─ details[open]「核对图卡文案 · 12 张」
    │   └─ grid repeat(auto-fill, minmax(220px,1fr)) gap 8
    │       每张 = 序号标签(封面/图卡 1…) + 标题 input(maxLength 40) + 文案 textarea(rows 2, maxLength 200)
    ├─ section「小红书图卡插画」
    │   ├─ 未生成：span「共 12 张图卡 · MiniMax image-01 · 4 积分/张（预计 48 积分）」
    │   │           button.primary「确认图卡文案并生成插画」   ← 二次确认闸门
    │   ├─ 部分失败：绿横幅「✓ 已自动退回 +32 积分」+「继续生成剩余 8 张」+「查看积分明细 →」
    │   └─ 已出图：div.cl-xhs-cards grid minmax(160px,1fr) gap 12
    │              figure > img + figcaption「1 · 封面标题」+ a[download]「下载此图」
    ├─ 「改写标题」input maxLength=200
    ├─ 「发布文案」textarea rows=10（有 cards 时序列化为「正文 + ## 封面：标题 …」）
    └─ [保存改写稿][复制发布文案][下载文稿][制作小红书图卡]
```

二级抽屉「图片生成工作室」里才有单张控制：`本页标题 / 图片文字 / 完整画面提示词` + 「生成这一张」「重新生成这一张」。

---

## 2. 目标形态（我们的布局）

### 2.1 分栏与表单

```
page-stack
├─ PageHeader「一稿多吃」（eyebrow 可选「STAGE 05 · 一稿多吃」）
├─ 平台 tab 通栏（保留现有胶囊，可换 ChipGroup）
└─ grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]   ← 60 / 40
   ├─ 左栏（60%）grid content-start gap-4
   │   ├─ Panel「生成小红书图文」
   │   │   母稿              → 一排一个
   │   │   定稿版本          → 一排一个
   │   │   图卡数量          → 一排一个（新增，1–12，见 §2.2）
   │   │   图卡画幅          → 一排一个
   │   │   清晰度            → 一排一个
   │   │   出图模型          → 一排一个
   │   │   视觉风格          → 一排一个（新增，风格网格）
   │   │   版式 / 配色 / 内容策略 → 一排一个（新增）
   │   │   改写要求          → 一排一个
   │   │   计费提示 + 生成按钮（全宽）
   │   └─ Panel「产出说明」
   └─ 右栏（40%）grid content-start gap-4
       ├─ Panel「图卡文案」（逐张可编辑网格）   ← 核心新增
       ├─ Panel「生成图卡插画」（闸门 + 结果网格）← 核心新增
       └─ Panel「发布文案」（标题 + 文案 + 导出）
```

**表单纪律**：左栏所有字段 `grid gap-3` 竖排，**不用 `sm:grid-cols-2`**。字段一多，两列会把 label 挤到换行。

### 2.2 新增字段定义

| 字段 | 类型 | 选项 / 默认 | 落到哪 |
|---|---|---|---|
| 图卡数量 | Segmented 或 Select | 1–12，默认取工作台 `repurpose.image_count`（现为 3） | 请求体 `cards`（已有字段，只是现在没 UI） |
| 视觉风格 | 分组网格（tab + 卡片） | 见 §2.3，默认 `minimal_hand` | `POST :rid/plan` body `style` → 落 `images[].style` |
| 版式 | Select | `auto` 按内容自动编排 / `balanced` 均衡 / `sparse` 精简 / `dense` 知识密集 / `list` 清单 / `comparison` 对比 / `flow` 流程 / `mindmap` 思维导图 / `quadrant` 四象限 | `images[].layout` |
| 配色 | Select | `default` 跟随风格 / `macaron` / `warm` / `neon` | `images[].palette` |
| 内容策略 | Select | `B` 干货信息（默认）/ `A` 故事驱动 / `C` 视觉优先 | 请求体 `content_strategy`，喂给文案规划 |

### 2.3 视觉风格集（24 套，分三组）

分组与命名直接抄参考站实测值：

- **插画风格（12）**：极简手绘（默认）、清新自然、温暖叙事、醒目大字、极简留白、可爱插画、复古纸感、波普撞色、黑板课堂、学习笔记、丝网海报、认知手绘
- **社交卡片（6）**：编辑部杂志卡、毛玻璃弥散卡、瑞士网格卡、备忘录便签卡、深色极客终端、大字报金句卡
- **爆款干货卡（6）**：火箭爆款卡、干货清单打卡、红黑榜对比卡、保姆级步骤卡、大字报封面卡、手帐荧光笔记

每套需要的最小元数据（决定渲染与 UI）：

```ts
type XhsStyle = {
  key: string;            // 'minimal_hand'
  group: 'illustration' | 'social' | 'punchy';
  label: string;          // '极简手绘'
  blurb: string;          // 一句卖点，显示在风格卡下方
  badge: string;          // 短标：'线稿' / '清新' / '醒目' / '🚀'
  tokens: { bg: string; surface: string; ink: string; accent: string };
};
```

放在 `apps/web/app/constants/xhsStyles.ts`，与 `catalog.ts` 同级。**后端渲染也要这份表**，放 `apps/api/src/common/xhs/styles.ts`，两边同源或由 API 下发（推荐后者，避免双份漂移 —— 参考站踩过这个坑）。

---

## 3. 数据模型与接口

### 3.1 表结构

`repurpose_outputs.images` 已是 JSON 串，**不需要改表**。扩展每张卡的字段：

```ts
type XhsCard = {
  index: number;          // 1..N，1 = 封面
  role: 'cover' | 'card';
  heading: string;        // ≤40，可编辑
  text: string;           // ≤200，可编辑
  style?: string;         // 风格 key
  layout?: string;
  palette?: string;
  prompt?: string;        // 完整画面提示词（可编辑）
  image_url?: string;     // 出图后写入；本地渲染则指向 /api/... 产物
  status?: 'planned' | 'generating' | 'ready' | 'failed';
  error?: string;
};
```

`role` 是关键：参考站 UI 上第 1 张显示「封面」，其余「图卡 N」。我们目前 `index` 从 1 起、无封面概念。

### 3.2 三段式接口（对齐参考站的两段闸门，多拆一段留出「只规划不出图」）

现有 `POST /workspaces/:id/repurpose` 一次性做「文案 + 占位图卡」。拆成：

| 接口 | 作用 | 计费 |
|---|---|---|
| `POST /repurpose` （保留） | **仅生成图卡文案初稿**（不产生图片）。返回 `output_id` + `images[]`（`status='planned'`） | 文字模型计费（现状 `deep_article`，images=0） |
| `PATCH /repurpose/:rid/cards` | **逐张编辑**：`{ cards: [{index, heading, text, prompt}] }`，整包覆盖 | 免费 |
| `POST /repurpose/:rid/illustrate` | **出图**：`{ indexes?: number[] }` 省略则全部未出图的。逐张写 `status/image_url` | 按张计费 `4 积分/张`，**失败自动退该张** |
| `POST /repurpose/:rid/quote` | 出图前报价：`{ count, model, unit, total }` | 免费 |

`illustrate` 必须支持**部分成功**：参考站的做法是逐张独立结算，失败的张退款，前端显示 `✓ 已自动退回 +N 积分` 和「继续生成剩余 M 张」。我们复用现有 `billing` 的退分能力（`repurpose.vue:354` 已有 `onFailure → '生成失败，积分已退回'` 的先例）。

### 3.3 渲染实现（关键决策）

**方案 A · 本地排版渲染（默认，推荐先做）**
用 `satori` + `resvg-js`（或 `@napi-rs/canvas`）把 `XhsCard + XhsStyle` 渲成 PNG。零外部调用、零成本、可无限重排（对应参考站「本地重排本文图卡（无需付费）」）。中文字体需内嵌一份（Noto Sans SC 子集），注意体积。
- 优点：当天可落地；风格 24 套就是 24 组 token + 少量布局分支；「重新生成这一张」= 重渲。
- 缺点：画面是排版图，不是 AI 插画，风格表现力受限。

**方案 B · 接生图模型**
`POST /illustrate` 走真实生图 API（用 `catalog.ts` 里已有的 `ImageModelKey` 和 `resolveModelDef`）。文案 → `prompt` → 生图 → 存 `image_url`。
- 优点：真插画，风格自由。
- 缺点：要模型凭证、有成本、有失败率、要退分逻辑。

**建议：先做 A，把 B 作为同一接口的实现切换。** `illustrate` 的实现里按 `model` 字段分派：`local` → satori 渲染；其它 → 生图 API。这样 UI 与接口一次做对，后端实现可后补。

---

## 4. 前端实施步骤

| # | 文件 | 改动 | 依赖 |
|---|---|---|---|
| 1 | `pages/repurpose.vue` | 分栏改 `3fr/2fr`；左栏字段全部竖排（已完成）；加「图卡数量」控件 | 无 |
| 2 | `constants/xhsStyles.ts` | 新建，24 套风格元数据 | 无 |
| 3 | `components/xhs/XhsStylePicker.vue` | 新建：分组 tab + 风格卡网格 + lightbox | 2 |
| 4 | `pages/repurpose.vue` | 左栏接风格/版式/配色/策略四个字段 | 3 |
| 5 | `components/xhs/XhsCardEditor.vue` | 新建：`grid auto-fill minmax(220px,1fr)`，每张 heading input + text textarea，双向绑定回 `result.images` | 无 |
| 6 | `pages/repurpose.vue` | 右栏拆三 Panel：图卡文案 / 出图闸门+结果 / 发布文案 | 5 |
| 7 | `pages/repurpose.vue` | `pickTheme` 改为调用 `POST :rid/theme` 落库 | 无 |
| 8 | `pages/repurpose.vue` | 移除小红书模式下错误的 `iframe` 长文预览 | 6 |
| 9 | `composables` / api | 新增 `PATCH cards` / `POST illustrate` / `POST quote` | §3.2 |

**已完成的**：步骤 1 的分栏与竖排（`repurpose.vue:23`、`:45`）。

### 4.1 右栏三个 Panel 的取舍

参考站右栏是**一整条纵向表单流**，不是三个卡片。我们拆 Panel 的理由：右栏只有 40%（比参考站窄 36%），一整条会过长；Panel 边界帮助用户定位「文案阶段 / 出图阶段 / 发布阶段」。**闸门按钮必须留在右栏顶部且视觉最重**，否则用户会以为点了「生成」就出图了。

---

## 5. 计费与失败处理（必须一次做对）

1. **两段计费**：文案段与出图段分开扣。UI 在闸门前显示 `共 N 张 · 模型 · 4 积分/张（预计 N×4 积分）`。
2. **逐张结算**：`illustrate` 内部逐张 charge/refund，不要整批一扣。
3. **失败横幅**：绿色（不是红色）—— 因为钱退回来了，是正向信息。文案照参考站：`✓ 已自动退回 +N 积分` + `本次成功出图 X/Y 张，未生成的 Y-X 张对应积分已自动退回账户余额；继续生成仅按剩余张数重新计费。`
4. **续跑**：`继续生成剩余 M 张` / `放弃剩余并核对退分` / `查看积分明细 →`（跳 `/billing`）。
5. **零成本出口**：`本地重排图卡（无需付费）` —— 换版式/配色重渲，不动内容。

---

## 6. 不做 / 存疑

| 项 | 结论 |
|---|---|
| 手机壳预览 | 参考站没有。右栏窄，网格更省高度。若要做，做成网格里的「预览模式」开关 |
| 拖拽排序 | 参考站全站无。先用「上移/下移」按钮，成本低 |
| 单张重绘 | 参考站放在二级抽屉。我们右栏够宽，可直接放网格内每张卡下方 |
| 话题标签 | 参考站无独立字段。可在「发布文案」里人工加，不单独建模 |
| 清晰度 | 参考站全站无。我们已有字段，保留但默认 `auto` 且不强调 |

---

## 7. 验收标准

1. 切到「小红书图文」，右栏**不出现**长文 iframe。
2. 生成文案初稿后，右栏显示 N 张图卡网格，每张可改标题（≤40）和文案（≤200）。
3. 改完文案点保存，刷新页面内容仍在（落库）。
4. 未点「确认生成插画」前，**不扣任何出图积分**。
5. 闸门按钮旁显示 `共 N 张 · 模型 · 单价（预计总价）`，且与实际扣分一致。
6. 模拟第 5 张失败：该张显示失败态，账户收到 4 积分退款，横幅显示 `+4`，点「继续生成剩余 1 张」只对该张计费。
7. 换风格后重渲，设置回显行变为新风格（`本次图卡设置 · 新风格 · 版式 · 配色 · 策略`）。
8. 左栏任意断点下，字段均为一排一个。
