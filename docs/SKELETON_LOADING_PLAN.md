# 列表加载骨架屏（Skeleton）落地规划

> 目标：把「数据还没回来时显示空状态 / 白屏 / 一团文字」统一换成骨架屏，加载中 → 骨架、真没数据 → 空状态，两者彻底分开。
> 范围：`apps/web/app/pages/**` + `apps/web/app/components/**`。技术栈：Nuxt 4 + Vue 3 + Tailwind v4（`@utility`）。

---

## 一、现状诊断（基于当前代码扫描）

**核心问题：全项目没有统一的骨架屏组件。** `components/ui/` 下 17 个组件里没有 `Skeleton`。

1. **加载态几乎不存在**：绝大多数列表页首屏 `load()` 不设 loading 标志，数据回来之前直接渲染空数组 → 显示「暂无……」，把「加载中」误报成「没数据」。
   - 例：`pages/tasks.vue:129-135`、`pages/billing.vue:243-250`、`pages/sources.vue:391-403` 的 `load()` 全程没有 loading 开关。
2. **已有的 loading 只服务刷新按钮**：`busy` / `viBusy` / `topicBusy` 大多是 `:disabled="busy"` 用，列表区域不读它。
   - 例：`pages/referral.vue:147-149`、`pages/billing.vue:12`。
3. **只有两处零散占位，且样式不统一**：
   - `components/VideoPreview.vue:48`：`animate-pulse` 内联方块（唯一像骨架屏的）。
   - `components/ui/MediaCard.vue:44`：`loading` prop 显示「加载中…」半透明遮罩文字。
4. **错误态被吞掉**：`catch { items.value = [] }` 到处都是（sources/tasks/cover/writing/…），加载失败也显示「暂无」，用户分不清是慢、是空、还是挂了。
5. **没有防闪屏**：即使加了 loading，快速请求（<200ms）也会「骨架一闪而过」，比不加更晃眼。

---

## 二、设计原则（4 条，先定死再动手）

| 原则 | 做法 |
|---|---|
| **状态机归一** | 每个数据源用 `loading / empty / error` 三态显式判断：`loading` → 骨架；`!loading && data.length === 0` → 空状态；`error` → 错误提示；其余 → 真内容。**禁止再靠 `!data.length` 直接判空**。 |
| **同构不跳动** | 骨架的网格列数、卡片高度、表格行数必须与真实内容一致（`grid-cols-2 md:grid-cols-3 xl:grid-cols-4` 照抄），消除布局位移（CLS）。 |
| **延迟显示（防闪屏）** | 统一 composable `useDeferredLoading(ref, 180)`：加载超过 180ms 才亮骨架，快速返回直接出内容。 |
| **复用现有设计语言** | 只用现有 Tailwind token：`bg-selected` / `bg-secondary` / `border-border` / `text-muted` / `animate-pulse`；不引入新依赖、不硬编码颜色。已有 `prefers-reduced-motion` 降级（`main.css:211-217`），骨架动画自动跟着降级。 |

---

## 三、组件设计

### 3.1 新增 `components/ui/Skeleton.vue`（基础块，单组件多形态）

```vue
<script setup lang="ts">
withDefaults(defineProps<{
  variant?: 'block' | 'text' | 'circle' | 'line'   // line=一整行表格占位
  class?: string                                   // 外部直接给 h-4 w-1/2 等尺寸
}>(), { variant: 'block' })
</script>

<template>
  <div
    aria-hidden="true"
    :class="cn(
      'animate-pulse rounded-md bg-selected',
      variant === 'circle' && 'rounded-full',
      variant === 'text' && 'h-3.5',
      variant === 'line' && 'h-8 rounded-lg',
      $attrs.class,
    )"
  />
</template>
```

> 关键：尺寸交给调用方用 Tailwind class 控制（`class="h-4 w-2/3"`），组件本身只管「脉冲 + 底色」，这样天然适配任何布局。

### 3.2 新增 3 个复合骨架（按项目里真实列表形状设计）

| 组件 | 对应真实结构 | 用途 |
|---|---|---|
| `SkeletonCards.vue` | `MediaCard` 网格（`sources.vue:50`、`publish.vue` 视频区） | props: `count=8`、`ratio='9:16' \| '16:9'`；封面块 + 标题两行 + meta 一行 |
| `SkeletonRows.vue` | 普通列表行（`sources.vue:99`、`tasks.vue:19`、`settings.vue:148`） | props: `count=5`；左标题右按钮的 flex 行 |
| `SkeletonTable.vue` | 表格（`tasks.vue:43`、`billing.vue:114`、`referral.vue:89`、`publish.vue:77`） | props: `rows=5`、`cols=5`；逐行 `h-8` 占位 |

（不做 `SkeletonStat`——统计卡只有 3 个，直接内联两个 `Skeleton` 块即可，避免组件膨胀。）

### 3.3 新增 `composables/useDeferredLoading.ts`

```ts
export function useDeferredLoading(source: Ref<boolean>, delay = 180) {
  const shown = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  watch(source, (v) => {
    clearTimeout(timer)
    if (v) timer = setTimeout(() => (shown.value = true), delay)
    else shown.value = false
  }, { immediate: true })
  onScopeDispose(() => clearTimeout(timer))
  return shown
}
```

### 3.4 升级既有占位（不重复造轮子）

- `MediaCard.vue:44`：`loading` 时的文字遮罩 → 改为封面/标题处的骨架块（或直接复用 `SkeletonCards` 由父级渲染，二选一，避免双层骨架）。
- `VideoPreview.vue:48`：内联 `animate-pulse` → 换成 `<Skeleton>`，逻辑不动。

---

## 四、逐页接入清单（按真实代码，共 11 页 / 约 24 个列表）

**P0 — 数据密集、最影响观感（选题 / 任务 / 积分 / 返佣）**

| 页面 | 列表位置 | 当前 | 接入 |
|---|---|---|---|
| `pages/sources.vue` | 选题雷达网格 `filtered`（:50-68） | 无 loading，空态误报 | `SkeletonCards`（count=8, 9:16）+ 首屏 `load` 加 loading |
| `pages/sources.vue` | 今日选题 `topics`（:79-91） | `topicBusy` 只管按钮 | `SkeletonRows`（count=4）读 `topicBusy` |
| `pages/sources.vue` | 视频情报网格 `viList`（:149-） | `viBusy` 只管按钮 | `SkeletonCards`（count=8）读 `viBusy` |
| `pages/sources.vue` | 素材库 `items`（:99-110） | 无 loading | `SkeletonRows`（count=5）+ 新 loading |
| `pages/tasks.vue` | 任务卡片 `jobs`（:18-32） | 无 loading | `SkeletonRows`（count=4） |
| `pages/tasks.vue` | 流水表格 `ledger`（:43-50） | 无 loading | `SkeletonTable`（rows=5, cols=5） |
| `pages/billing.vue` | 积分明细表格 `ledger`（:114-121） | `busy` 只管刷新按钮 | `SkeletonTable`（rows=5, cols=5） |
| `pages/referral.vue` | 返佣明细表格 `commissions`（:89-96） | `busy` 只管刷新按钮 | `SkeletonTable`（rows=5, cols=5） |

**P1 — 次级列表（发布 / 帮助 / 设置）**

| 页面 | 列表位置 | 接入 |
|---|---|---|
| `pages/publish.vue` | 账号列表（:21）、KPI/指标（:37-50）、作品表格（:77）、Top 作品（:97）、发布日历（:62） | 账号→`SkeletonRows`；表格→`SkeletonTable`；KPI→内联 `Skeleton`；日历→7×5 方块网格 |
| `pages/help.vue` | TOC / 文章 / FAQ（:19-38） | 把「加载中…」文字换成 `SkeletonRows`（count=6） |
| `pages/settings.vue` | 成员列表 `members`（:148） | `SkeletonRows`（count=3） |

**P2 — 表单关联列表（什么时候顺手做）**

| 页面 | 列表位置 | 接入 |
|---|---|---|
| `pages/writing.vue` | 文稿下拉 `contents`（:28）、最近文稿（:135） | 下拉禁用+内联 `Skeleton`；列表 `SkeletonRows` |
| `pages/cover.vue` | 文稿下拉（:23）、封面卡片 `covers`（:73） | `SkeletonCards`（count=4, 16:9） |
| `pages/repurpose.vue` | 文稿下拉（:31）、任务记录 `records`（:91） | `SkeletonRows`（count=4） |
| `pages/today.vue` | 今日文稿 `contents`（:64） | `SkeletonRows`（count=5） |
| `pages/styles.vue` | 风格详情键值列表（:22） | 内联 `Skeleton` 行 |

**不接骨架（静态数据，加载即渲染）**：`billing.vue` 的套餐/价目、`settings.vue` 的模式与主题选项、`repurpose.vue` 的 formats/themes、`help.vue` 的 chips、`sources.vue` 的筛选组。

---

## 五、实施批次（建议 4 个 PR）

1. **基建**：`Skeleton.vue` + `SkeletonCards/Rows/Table.vue` + `useDeferredLoading.ts`；在 `pages/help.vue` 或 `tasks.vue` 单点试点，跑通「加载→骨架→内容」。
2. **P0 接入**：sources / tasks / billing / referral（8 处），一并修 `catch` 吞错误的问题（加 `error` ref，展示错误态而非空态）。
3. **P1 接入**：publish / help / settings。
4. **收尾**：P2 顺手做；`MediaCard.vue` + `VideoPreview.vue` 占位统一；跑 typecheck + 逐页手动过一遍。

---

## 六、验收标准

- [ ] 断网 / 慢网（DevTools 6× slowdown）刷新各页：先出骨架（>180ms），再出内容或空态，**不出现「加载中就把暂无闪出来」**。
- [ ] 骨架与真实内容切换时，页面元素**不跳动**（网格列数/高度一致）。
- [ ] 快速刷新（<180ms）**不闪骨架**。
- [ ] 接口报错时显示错误提示 + 重试入口，不再伪装成「暂无数据」。
- [ ] `prefers-reduced-motion: reduce` 下骨架静止不闪。
- [ ] `pnpm -F web typecheck`（或项目等价命令）通过，无新增 any。
- [ ] 全项目搜索 `加载中…` 仅剩业务语义文案，无列表占位残留。

---

## 七、风险与取舍

- **别把骨架做成另一个设计系统**：一律复用现有 Tailwind token，禁止新 palette / 新依赖；骨架只是「内容形状的低对比预览」，不是装饰。
- **`error` 态是这次顺带必须修的**：否则骨架消失后还是落到「暂无」，等于白做。每个数据源加一个 `error` ref（或统一 `useAsyncList` composable），成本很低、收益很大。
- **能抽 composable 就抽**：如果 P0 接入时发现 8 处 `loading/error/empty` 判断高度重复，建议顺势抽 `useAsyncList(fetcher)` 统一返回 `{ data, loading, error, empty }`，后续 P1/P2 直接套。
