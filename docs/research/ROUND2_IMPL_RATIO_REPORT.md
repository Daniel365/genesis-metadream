# 第二轮返工：比例目录与硬编码修复（代理 A）交付报告

## 交付状态

已完成，未 commit。所有改动严格限于本代理独占的 6 个文件。

## 改动文件与要点

### 1. apps/web/app/constants/catalog.ts
### 2. apps/api/src/common/catalog/catalog.ts

两端比例段逐字节镜像一致（自 `/* ---------------------------------- 比例 ---------------------------------- */` 起的 9688 字节 / 350 行，sha256 前 16 位均为 `43c638b5648164c4`）。要点：

- 按调研 §4 RatioDef 逐字段扩到 10 key：`9:16 / 2:3 / 3:4 / 4:5 / 1:1 / 4:3 / 3:2 / 16:9 / 21:9 / 2.35:1`（`key/label/alias/ratio/pixel/displayPixel/category/generators/platforms/usage/sortOrder/legacy?/evidence`）。`RATIOS` 按 `sortOrder` 升序书写（10,20,…,100）。额外保留 `width/height` 兼容字段（与 `pixel` 同值）——`apps/web/app/pages/cover.vue:167-170` 的 `ratioPixels()` 仍读这两个字段，该文件归代理 B 所有，保留兼容字段避免打断并行消费。
- `2.35:1` 保留 `legacy:true`，仅 `usage:['header']`、`platforms:['wechat']`；`4:3` 去掉 legacy 标记；`3:4` 的 usage 含 `video`。
- `RATIO_KEYS`、`DEFAULT_RATIO('9:16')`、`ratiosFor(usage)`、新增 `ratiosForGenerator(g)` 全部从目录派生并按 sortOrder 排序。`ratiosFor('video')` 现在含 `9:16 / 3:4 / 4:3 / 16:9 / 21:9` 共 5 项。
- `ratioLabel/aspectClass` 从 `RATIOS` 派生（aspect 取生成端 `pixel`）。
- `normalizeRatio` 别名索引从目录自动派生 + 语义别名覆盖：`wide/cinema` 按即梦口径 → `21:9`；旧别名 `square→1:1`、`portrait→9:16`、`landscape→16:9`、`9:16 竖版`、`16:9 横版` 等全部保留不失效；`2:3`（tall/竖版长图）、`3:2`（wide-image/横版长图）的中英文别名已补齐；数字写法（`2-3/2_3/2x3/2×3`）也支持。未知输入回退 `DEFAULT_RATIO(9:16)`。
- `LEGACY_COVER_RATIO_MAP` 旧导出名保留为 `COVER_DISPLAY_RATIO` 的兼容别名（语义指向新表），新表为 `Record<PlatformKey, Partial<Record<RatioKey, RatioKey>>>` 平台×比例二维裁切映射，样例覆盖 douyin / xiaohongshu / wechat_channels / bilibili，其余平台空对象。
- 调研 §4 样例中的 `platforms:['jimeng']` 未照搬：本项目 `PLATFORM_KEYS` 仅有 12 个分发平台（无 `jimeng`），即梦生成端用 `generators:['jimeng-image','jimeng-video']` 表达，避免破坏平台契约。
- `DEFAULT_COVER_RATIO` 从 `ratiosFor('cover')[0].key` 派生（当前为 `9:16`）。

### 3. apps/web/app/composables/copilotActions.ts

新增 `import { normalizeRatio } from '~/constants/catalog';`；:376 二元强转 `value(params.ratio) === '16:9' ? '16:9' : '9:16'` 改为 `normalizeRatio(value(params.ratio))`。

### 4. apps/api/src/production/production.service.ts

新增 `import { normalizeRatio, type RatioKey } from '../common/catalog/catalog';`；`ratio` DTO 类型由 `'9:16' | '16:9'` 改为 `RatioKey`；create 中二元强转改为 `normalizeRatio(String(body.ratio ?? ''))`。

### 5. apps/api/src/cover/cover.service.ts

新增 `import { DEFAULT_COVER_RATIO } from '../common/catalog/catalog';`；:32 与 :67 写死的 `'3:4'` fallback 改为 `DEFAULT_COVER_RATIO`。

### 6. apps/api/src/mcp/mcp.service.ts

import 补 `DEFAULT_RATIO`；:193 在既有 `normalizeRatio` 基础上把空串回退改为 `DEFAULT_RATIO`，新 key 由扩展后的别名索引自动兼容。

## Typecheck 结果

- **API**：`cd apps/api && npx tsc -p tsconfig.json --noEmit` → **exit 0**（无输出），通过。
- **Web**：`apps/web` 无根 `tsconfig.json`；`npx tsc --noEmit -p tsconfig.json` 报 "This is not the tsc command you are looking for"（npx 拉到错误包），改用工作区真实 TS 二进制 `../../node_modules/.pnpm/node_modules/.bin/tsc --noEmit -p .nuxt/tsconfig.json`（Nuxt 生成配置）。结果 **exit 2**，共 12 条错误，**均非本代理引入**：
  - `app/composables/copilotActions.ts:395` `deepLink` 在声明前使用（TS2448/TS2454）、`:492` `notify` 不在 `{}` 上（TS2339）——把本代理对 copilotActions.ts 的改动临时恢复为 HEAD 再跑同样命令，这两条仍然存在，属既有错误。
  - `app/composables/useAgenticCopilot.ts:239/505/506/525`、`app/composables/useCommands.ts:239`、`app/composables/useCopilot.ts:58`、`app/composables/useVoiceRecorder.ts:189/286`、`app/lib/sourceInsights.ts:52`、`app/plugins/hash-compat.client.ts:5` 均为其它文件既有类型错误，不在本代理独占范围。
  - 本代理独占的 4 个 web 相关文件中，由本次改动引入的新错误：**0**。

## 发现但未改的越界项（交 lead 集成）

本代理只查了独占文件及其直接依赖。以下为本代理范围内通过只读 grep 观察到、但属于其它代理独占的区域；请 lead 转交对应代理核对（行号基于当前工作树，注意其他代理并行改动可能已使其失效）：

1. `apps/api/src/agentic/agentic.service.ts`：含比例白名单/二进制三元强转的硬编码（调研 §5 列为待修），本代理未打开/修改。
2. `apps/api/src/agentic/tools.registry.ts`：enum 与描述已使用 `ratiosFor('video')` / `RATIOS` 派生；**注意** 其中把 `normalizeRatio` 具名导出再转手导出，若该文件也自行实现了别名表，需确认与本次扩展一致。本次目录中 `ratiosFor('video')` 扩到 5 项后，其 enum 会自动更新，无需本代理改动。
3. `apps/api/src/writing/writing.controller.ts:64`（`coverImageRatio` 选项）、`apps/api/src/writing/writing.service.ts:416-417`（二元 fallback）：调研 §5 列为待修，不在本代理独占清单。
4. `apps/web/app/pages/cover.vue:167-170` `ratioPixels()`：读取 `RATIOS` 的 `width/height`；本次目录保留了这两个兼容字段，页面无需改动即可工作。
5. `apps/web/app/pages/skills/[id].vue` 硬编码 `['16:9','9:16','1:1']`、`apps/web/app/pages/skills/index.vue` 二元强转、repurpose.vue 的 `RATIOS.find` 与二元强转：均归其它代理。
6. `apps/web/app/composables/useAgenticCopilot.ts` 的 `generateCover` 仍二元强转；该文件里的 Cover/Skill/Video 工具描述文本含硬编码比例分词（调研 §5 列出），不在本代理范围。
7. `apps/web/app/pages/writing.vue` 的文本写死 `'9:16'`，不在本代理范围。

## 不确定处

1. **2:3 / 3:2 的 platform 归属**：调研未给出这两项明确平台清单，本次按 §4 样例填 `platforms: []`、`generators` 仅 `jimeng-image`。若后续产品确认要挂到具体分发平台，改 `RATIOS` 对应项即可（两端同步）。
2. **1:1 是否进 video**：即梦视频原生支持 1:1，但调研 §2「视频仅余 9:16、3:4 等少数比例」口径含糊；本次按 §4 `RATIOS` 样例保守处理为 `generators` 含 `jimeng-video` 但 `usage` 不含 `video`。若要求视频目录含 1:1，加 `usage` 即可。
3. **`aspectClass` 取生成端 pixel**：新加的 21:9 生成端像素 2176×928 与展示端 2560×1080 略有差异；按调研 §4「pixel 用于生成，displayPixel 用于展示」的分工，aspectClass 取生成端。若 UI 期望按展示端，可改一行。
4. **web typecheck 方式**：用户指定的 `npx tsc --noEmit -p tsconfig.json` 在 `apps/web` 不可行（无根 tsconfig + npx 拉错包）；本报告用 Nuxt 生成的 `.nuxt/tsconfig.json` 替代，并做了 HEAD 基线对比确认本次改动未引入新错误。
