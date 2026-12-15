# 比例选项横竖图标标识 —— 调研与接入方案

> 需求来源：用户 m02590 第 4 项「比例配置对了，但是没有横竖的图标标识你看下怎么处理」。
> 本文只做调研与方案文档，**未改动任何代码**。
> 调研人：ratio-icon-researcher ｜ 日期：2026-12-15

## 0. 结论先行

- **推荐方案 (c)**：新增一个 `RatioGlyph.vue`，用原生 `<svg :viewBox>` 按 `RATIOS` 里每条的真实 `ratio = width/height` 画居中描边矩形，`stroke="currentColor"`、`aria-hidden="true"`、约 12×12px。零新包、跟比例值走、一个组件覆盖全部 11 档（含 9:21 超长竖、2.35:1 超宽 legacy），impeccable 契合度最高。
- **备选方案 (b)**：三档固定方向小矩形（竖/方/横），最省事但 3:4 与 9:16、21:9 与 16:9 在图标上无区分度。
- **接入面 4 个文件**：`production.vue`、`cover.vue`、`repurpose.vue`、`WorkspaceRulesPanel.vue`。
- **e2e 结论**：只要 glyph 是 SVG + `aria-hidden` 且**保留原有文本 label**，现有 AC-6/AC-8/R2-U1 断言全部安全。唯一风险点是原生 `<option>` 的 unicode 前缀降级与未来 `getByRole(name:'9:16')` 精确名断言，文中给出稳健写法。

## 1. 现况取证（读代码得到的事实）

### 1.1 语义来源已存在，无需新造分类

`apps/web/app/constants/catalog.ts:275` 定义 `RatioCategory = 'vertical' | 'square' | 'horizontal'`；每条 `RatioDef` 在 `catalog.ts:318` 已有 `category: RatioCategory` 字段，并在 `catalog.ts:308-309` 有数值 `ratio: number`（= width/height）、`catalog.ts:311-317` 有 `pixel/width/height`。

`RATIOS` 共 11 项（`catalog.ts:333-512`），直接用现成字段即可：

| key | category | ratio 值 | 备注 |
|---|---|---|---|
| 9:16 | vertical | 0.5625 | 全场景 |
| 2:3 | vertical | 0.667 | graphic |
| 3:4 | vertical | 0.75 | video/cover/graphic |
| 4:5 | vertical | 0.8 | cover/graphic |
| 1:1 | square | 1 | 全场景 |
| 4:3 | horizontal | 1.333 | 全场景 |
| 3:2 | horizontal | 1.5 | graphic |
| 16:9 | horizontal | 1.778 | 全场景 |
| 21:9 | horizontal | 2.333 | video/cover/graphic/header |
| 9:21 | vertical | 0.429 | graphic，超长竖 |
| 2.35:1 | horizontal | 2.35 | legacy header |

现成 helper：`ratiosFor(usage)`（`catalog.ts:521`）、`ratioOptions(usage)`（ `:533`，返回中文全称 label）、`ratioLabel(key)`（`:537`）、`aspectClass(key)`（`:542`）。**四个页面的 options 并不走 `ratioOptions(usage)`**，而是从 `SCENE_CONFIG` 直接 `map` 出纯 key 字符串（见 1.3），所以 glyph 文本与现有 label 保持一致即可。

### 1.2 Segmented 现状：不支持 slot / 组件渲染

`apps/web/app/components/ui/Segmented.vue` 全文 26 行：

- props：`{ modelValue: string; options: { key: string; label: string }[] }`（`:24`）
- 按钮内硬编码 `{{ o.label }}`（`:16`），**无具名 slot，无 component 渲染**。

因此要加图标必须改造 Segmented 本体（最小侵入方案见 §3.2），或让每个调用点传带 glyph 的 label（会把 e2e 文本锚点搞坏，不推荐）。

设计语言现状（`Segmented.vue:2-12`）：`inline-flex flex-wrap rounded-lg bg-secondary p-0.5`、`rounded-[7px] px-2.5 py-1 text-[12.5px]`、选中态 `bg-card font-semibold text-foreground shadow-sm`。任选方案都要保留这套语言，不新增 nested card / kicker / 数字编号 / modal。

### 1.3 四处接入点（用户描述与代码的一处偏差需纠正）

| # | 文件与行 | 控件形态 | options 生成 | 说明 |
|---|---|---|---|---|
| 1 | `apps/web/app/pages/production.vue:34-36` | `<Segmented v-model="form.ratio" :options="ratioOptions" />` | `:135` = `videoScene.ratios.map(r => ({key:r,label:r}))` | 成片默认画幅 |
| 2 | `apps/web/app/pages/cover.vue:86-90` | `<Segmented :model-value="ratio" :options="ratioOptions" aria-labelledby="cover-ratio-label" @update:model-value="pickRatio" />` | `:186` = `coverScene.ratios.map(r => ({key:r,label:r}))` | 封面画幅 |
| 3 | `apps/web/app/pages/repurpose.vue:46-48` | **`<Segmented v-model="imageRatio" :options="imageRatioOptions" />`** | `:171` = `imageScene.ratios.map(r => ({key:r,label:r}))` | **不是 Select**：任务描述里说「repurpose 的比例 Select」，代码实测是 Segmented；真正的原生 Select 在第 4 项 |
| 4 | `apps/web/app/components/WorkspaceRulesPanel.vue:153-163` / `:185-203` / `:253-257` | 两组 chip `<button>{{ r }}</button>` + 一组原生 `<Select><option>{{ r }}</option></Select>` | `:353` cover / `:359` video / `:365` image，均为 `SCENE_CONFIG.*.ratios` 的纯 `string[]` | 成片画幅 chip、封面画幅 chip、图卡画幅 Select |

- 图标依赖现状：`apps/web/package.json:13` 已有 `"lucide-vue-next": "^1.0.0"`，所以方案 (a) 也不算「新包」，但存在语义错配（见 §2）。
- `apps/web/app/components/ui/` 下无 `.icon` 组件、无统一图标封装；各页面也没有 lucide 图标使用痕迹，图标语言目前是「克制、几乎无图标」。加 glyph 要更轻，不要引入成套 icon 系统。
- 项目无 `PRODUCT.md` / `DESIGN.md`（impeccable context 探测结果），属「既有实现上的窄幅 refinement」，按 impeccable 规范保留既有设计语言即可。

### 1.4 方法说明（impeccable shape）

impeccable `shape` 要求先做 discovery interview；本次 lead 需求已给出精确目标、范围与交付物（"precise prompt may need only a compact confirmation"），且子代理不向用户提问，故直接产出方案并把关键假设显式写在这里：

- **假设 A**：图标是**补充标识**，比例文本 label 必须保留（既是可用性，也是 e2e 文本锚点）。
- **假设 B**：不改动 `catalog.ts` 的数据契约和 `SCENE_CONFIG` 的场景开放逻辑，只在渲染层加 glyph。
- **假设 C**：不新增依赖、不引入 modal/kicker/嵌套卡片。

## 2. 图标方案对比

评价维度：11.5px chip 下的可读性、实现成本、是否依赖新包、impeccable 契合度（保留既有语言 / 视觉轻 / 不破坏 e2e 文本）。

| 方案 | 可读性（11.5px） | 实现成本 | 新包 | impeccable 契合度 | 判定 |
|---|---|---|---|---|---|
| **(a) lucide-vue-next `Smartphone`/`Monitor`/`Square`** | 中偏低：语义是「设备」不是「比例」。Smartphone 暗示手机而非 9:16；9:21 超长竖、21:9/2.35:1 超宽无法表达；图标笔画偏具象偏粗，在 12.5px 按钮里抢文字 | 低（import 即用），但要做 key→图标的手工映射，且同类比例全塌缩成同一图标 | 否（依赖已在 `package.json:13`） | 中偏低：引入一套现成设备图标语言，跟当前「几乎无图标、克制」的界面语言不一致 | 不推荐 |
| **(b) 纯 CSS 画三档小矩形**（竖/方/横 outline） | 高：1px outline 微型矩形，横竖一眼可见；3:4 与 9:16 差异不可见但与 16:9 区分明确 | 低：3 套 class + `aspect-ratio`，但要为 chip / Segmented / option 三处各写一遍 | 否 | 高：视觉轻、`currentColor` 继承、无新语言 | 备选 |
| **(c) 按真实比例画缩略矩形（SVG viewBox 随 ratio）** | 最高：9:16 是瘦长条、21:9 是宽扁条、9:21 更瘦长、2.35:1 更扁，比例本身就是图标；`stroke-width=1 + non-scaling-stroke` 在 11.5px 下清楚 | 中：一个 `RatioGlyph.vue` 从 `RATIOS` 查 `ratio` 算 rect，覆盖全部 11 档；一次写完全局复用 | 否 | 最高：跟比例值走、零依赖、一个组件、无新语言、选中态继承 `text-primary` | **推荐** |

**推荐 (c) 的理由**：语义来自已有的 `RATIOS[].ratio`，不新造分类；一个组件同时服务 Segmented / chip / （降级文本）；SVG 是装饰性节点，`aria-hidden` 后不会污染按钮 innerText 与 accessible name，天然保住 e2e。若后续要进一步压缩实现，可退到 (b)，但 (b) 无法表达 9:21 与 2.35:1 这两个新增档位。

## 3. 可复用组件设计

### 3.1 `RatioGlyph.vue`（新建，建议放 `apps/web/app/components/ui/RatioGlyph.vue`）

Props：`ratio: string`（key，如 `"9:16"`）、`size?: number`（默认 12）、`showLabel?: boolean`（默认 false）。内部从 `RATIOS` 按 key 查 `ratio` 数值；用固定 `viewBox="0 0 12 12"` 画居中描边矩形，长边贴合、短边按比例缩放。选中态由父级文字色控制（Segmented/chip 选中是 `text-primary`），SVG 用 `currentColor` 自动继承。

```vue
<!-- apps/web/app/components/ui/RatioGlyph.vue -->
<template>
  <span class="inline-flex shrink-0 items-center" :class="showLabel ? 'gap-1.5' : ''">
    <svg
      :width="size"
      :height="size"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      stroke-width="1"
      aria-hidden="true"
      focusable="false"
      class="shrink-0"
    >
      <rect
        :x="rect.x" :y="rect.y" :width="rect.w" :height="rect.h" rx="0.75"
        vector-effect="non-scaling-stroke"
      />
    </svg>
    <span v-if="showLabel">{{ ratio }}</span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { RATIOS } from '~/constants/catalog';

const props = withDefaults(
  defineProps<{
    ratio: string;       // RatioKey，如 "9:16"
    size?: number;       // 默认 12
    showLabel?: boolean; // 默认 false； Segmented 内建议 true 以保留文本锚点
  }>(),
  { size: 12, showLabel: false },
);

/** 在 12×12 viewBox 里按 w/h 画居中矩形；pad 给描边留 1 单位 */
const rect = computed(() => {
  const r = RATIOS.find((x) => x.key === props.ratio)?.ratio ?? 16 / 9;
  const box = 12;
  const inner = box - 2; // pad = 1
  let w = inner;
  let h = inner;
  if (r < 1) w = inner * r;       // 竖
  else if (r > 1) h = inner / r;  // 横（含 2.35:1）
  return { x: (box - w) / 2, y: (box - h) / 2, w, h };
});
</script>
```

要点：

- `aria-hidden="true"` 且**不加 `<title>`**：SVG 不进 innerText、不贡献 accessible name。`showLabel=true` 时文本仍是纯 `"9:16"`，与原 `{{ o.label }}` 完全一致 → e2e 零失配。
- 不写死颜色：未选中父级是 `text-muted-foreground`，选中父级 `text-primary`，`currentColor` 自动跟随。
- `vector-effect="non-scaling-stroke"` 保证 `size` 放大时描边仍是 1px，不糊。

### 3.2 Segmented 改造（最小侵入、向后兼容）

当前无 slot，建议给 options 项增加**可选** `ratio` 字段，组件内检测存在时渲染 glyph；已有 resolution/model options 无此字段，行为完全不变。

```vue
<!-- Segmented.vue 模板按钮内部（:16 附近） -->
<RatioGlyph v-if="o.ratio" :ratio="o.ratio" :size="12" show-label />
<template v-else>{{ o.label }}</template>
```

```ts
// Segmented.vue props（:24）
defineProps<{
  modelValue: string;
  options: Array<{ key: string; label: string; ratio?: string }>;
}>();
```

为什么不选具名 slot `#option="{ option }"`：更灵活但每个调用点都要写一遍 slot 模板，且会把「保留文本 label」的约束散落到四处；可选字段方案只改 Segmented 一处，四处调用点只给 options 加一个字段。

## 4. 逐文件接入清单（具体行号 → 改成什么）

> 前提：先新建 `RatioGlyph.vue`，并完成 `Segmented.vue` 的 options 可选 `ratio` 字段改造（§3）。所有改动只加渲染标识，`v-model`、`:value`、提交 payload 的比例 key 一律不变。

### 4.1 `apps/web/app/pages/production.vue`

- `:135` `const ratioOptions = videoScene.ratios.map((r) => ({ key: r, label: r }));`
  → `const ratioOptions = videoScene.ratios.map((r) => ({ key: r, label: r, ratio: r }));`
- `:35` 模板 `<Segmented v-model="form.ratio" :options="ratioOptions" />` **保持不变**，由 Segmented 内部自动出 glyph。

### 4.2 `apps/web/app/pages/cover.vue`

- `:186` `const ratioOptions = coverScene.ratios.map((r) => ({ key: r, label: r }));`
  → `const ratioOptions = coverScene.ratios.map((r) => ({ key: r, label: r, ratio: r }));`
- `:88` 模板 `<Segmented :model-value="ratio" ... />` **保持不变**。`cover-ratio-label` 与 `wrap.querySelectorAll('[role="group"] button')` 结构不变。

### 4.3 `apps/web/app/pages/repurpose.vue`（注意：是 Segmented，不是 Select）

- `:171` `const imageRatioOptions = imageScene.ratios.map((r) => ({ key: r, label: r }));`
  → `const imageRatioOptions = imageScene.ratios.map((r) => ({ key: r, label: r, ratio: r }));`
- `:47` 模板 `<Segmented v-model="imageRatio" :options="imageRatioOptions" />` **保持不变**。

### 4.4 `apps/web/app/components/WorkspaceRulesPanel.vue`

 script 增加 `import RATIOS from '~/constants/catalog'` 的具名导入：`import { RATIOS } from '~/constants/catalog';`（Nuxt 自动导入组件，但显式 import `RatioGlyph` 更稳）。

- **成片画幅 chip `:156-162`**：`{{ r }}` 前插入 glyph，文本保留：
  ```vue
  >{{ '' }}<RatioGlyph :ratio="r" :size="12" class="mr-1.5" />{{ r }}</button>
  ```
  实际写法（保持单行 button 内容）：
  ```vue
  <button ... @click="toggleSceneValue('video', 'ratios', r)">
    <RatioGlyph :ratio="r" :size="12" class="mr-1.5" />{{ r }}
  </button>
  ```
  `class="mr-1.5"` 只加间距；`aria-hidden` 保证 chip 文本仍是 `"9:16"`。
- **封面画幅 chip `:188-201`**：同上，在 `>{{ r }}</button>` 前插入 `<RatioGlyph :ratio="r" :size="12" class="mr-1.5" />`。
- **图卡画幅 Select `:253-257`**：原生 `<option>` 无法渲染组件/图标，**降级为文字前缀**（按 `category` 取方向符），`:value` 保持纯 key：
  ```vue
  <Select v-model="repurpose.ratios[0]">
    <option v-for="r in imageRatioOptions" :key="r" :value="r">{{ ratioPrefix(r) }} {{ r }}</option>
  </Select>
  ```
  ```ts
  // WorkspaceRulesPanel.vue script 内
  function ratioPrefix(key: string): string {
    const c = RATIOS.find((x) => x.key === key)?.category;
    return c === 'vertical' ? '▯' : c === 'horizontal' ? '▭' : '□';
  }
  ```
  前缀语义：`▯` 竖 / `▭` 横 / `□` 方。也可用 `↕ / ↔` 方向符替代。**不要**把前缀拼进 `:value`，否则 AC-6 的 settings 回填与后端 ratio 校验会收到带符号的脏值。

### 4.5 明确不碰的东西

`catalog.ts` 数据契约、`SCENE_CONFIG` 场景开放矩阵、`Segmented.vue` 的 `role="group"` / class、`cover-ratio-label` 等测试锚点、所有提交 payload —— 全部保持原样。impeccable 纪律：不加 nested card、不加 kicker、不加数字编号装饰、不加 modal；图标只是既有按钮内的一个 12px 描边矩形。

## 5. e2e 影响评估与稳健断言

### 5.1 现有断言逐条判定

| 用例 | 位置 | 断言机制 | 加 glyph 后 |
|---|---|---|---|
| AC-6 | `e2e/jimeng-config-matrix-spec.mjs:124` | GET/PUT settings 的 API 断言，无 UI | **安全**，前提是 Select 的 `:value` 未被前缀污染 |
| AC-8a | `jimeng-config-matrix-spec.mjs:176-198` | `[role=group] button` 的 `innerText.trim()` 计数=6、section 定位 | **安全**：SVG `aria-hidden` 不进 innerText，按钮文本仍是纯 key，数量不变 |
| AC-8b | `jimeng-config-matrix-spec.mjs:200-222` | `ratios.includes('4:5')` / `!includes('9:21')` | **安全**：同上 |
| AC-8c | `jimeng-config-matrix-spec.mjs:224-261` | repurpose 页图卡 Segmented 的 innerText `includes('9:21')` / `!includes('4:5')` | **安全**（该处是 Segmented 不是 Select） |
| R2-U1 | `e2e/round2-verify-spec.mjs:125-150` | `form button` 的 innerText 用 `/^(\d{1,2}:\d{1,2})\b/` 提 key | **安全**：glyph 不进 innerText，`"9:16"` 仍以数字开头 |

**取证纠正**：这两个 spec 里**没有** `getByRole('button',{name:'9:16'})` 形式（已 grep 全文），实际都是 `page.evaluate` + `innerText` 提取。任务里举的 `getByRole` 属于「未来若引入」的情形，下面一并覆盖。

### 5.2 风险点与稳健写法

1. **SVG 污染文本**（最高优先级）：若 glyph 用 `<title>` 或文本节点，innerText / accessible name 会多出内容，`/^(\d...)/` 与 `includes('4:5')` 会失配。→ 强制 `aria-hidden="true"` + 无 `<title>`，并保留 `showLabel=true` 的纯文本。
2. **Select 前缀**（`:253-257`）：`<option>` 文本变 `"▯ 9:16"`，任何按 option 文本精确匹配的断言会失配。当前 AC-6 走 API、未对 ratio option 做文本断言，故现状安全；稳健写法：
   ```js
   // 从任意前缀里提取 key，而不是 ^ 锚定
   const m = text.match(/(\d{1,2}(?:\.\d+)?:\d{1,2})\b/);
   // includes 判断改为 some
   if (!probe.ratios.some((s) => s.includes('4:5'))) throw new Error(...);
   ```
3. **R2-U1 去锚点**（推荐顺手加固，即便 glyph 不影响）：`round2-verify-spec.mjs:141` 的 `/^(\d{1,2}:\d{1,2})\b/` → `/(\d{1,2}:\d{1,2})\b/`，容忍任何装饰前缀。
4. **首选：用 data 属性把断言与视觉解耦**。Segmented 按钮加 `:data-ratio="o.key"`（`WorkspaceRulesPanel` chip 同理），断言改为：
   ```js
   const ratios = [...wrap.querySelectorAll('[role="group"] button')]
     .map((b) => b.dataset.ratio || (b.innerText || '').trim());
   ```
   这样以后图标/前缀怎么变都不影响契约断言。
5. **未来若用 `getByRole`**：因为 SVG `aria-hidden`，`getByRole('button', { name: '9:16' })` 仍能精确命中；抗变化的写法是 name 正则：`getByRole('button', { name: /9:16/ })`，或配合 `data-ratio` 用 locator 过滤。

### 5.3 e2e 验收建议（供实现方执行）

- 实现完成后重跑 `jimeng-config-matrix-spec.mjs`（AC-6/AC-8a~8d）与 `round2-verify-spec.mjs`（R2-U1），预期全绿。
- 新增一条轻量回归：打开 `/production`，断言第一个画幅按钮内存在 `svg rect` 且 `aria-hidden="true"`，并断言 `button.innerText.trim() === '9:16'` —— 一次性锁住「图标出现但文本不丢」这两个契约。

## 6. 交付边界

本文只产出调研与方案，不含代码改动。实现方按 §4 接入清单执行即可；若选择方案 (b) 替代 (c)，§3 组件骨架改为三档 CSS 矩形，其余接入点与 e2e 结论不变（但仍需 `aria-hidden` 与保留文本 label）。
