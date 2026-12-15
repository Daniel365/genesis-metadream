# 模型管理方案调研（内置 + 用户自定义，三模块可选）

> 需求来源：m02590 —— 模型这块需要专门做个管理，有内置的也有用户自己加的，用户自行给对应模块配置（成片 production / 封面 cover / 一稿多吃 image 三模块都要能选）。
> 状态：调研稿，仅文档，不改代码。两端目录当前为逐字节镜像，本方案以"不破坏镜像、不混用现有 `model_config` 语义"为首要约束。

## 0. 结论先行

| 决策点 | 推荐结论 | 一句话理由 |
|---|---|---|
| 自定义模型数据模型 | `CustomModelDef`，`key` 用 `custom:<slug>` 前缀，`usage: 'video'\|'image'`，自带 `capabilities.ratios/resolutions`，`builtin:false`，`created_at` | 前缀隔离天然不和 10 个内置 key 冲突，能力自带避免继续按 key 硬编码 |
| 存储位置 | **新增独立列 / settings 字段 `generation_models`（JSON）**，只存 `custom_models` 数组；**不复用 `model_config`** | `model_config` 已被 AI 文本模型 `/model` 整体覆盖（base_url/api_key/model/local_agent），塞进去会被冲掉且语义混乱 |
| 模块选择 | 继续走现有 `platform_config.scene.{video,cover,image}.models` + `cover.model` / `repurpose.model`，**不新增 selections** | 现有规则面板与校验消费点已完整覆盖三模块，新增 selections 会造成双写源 |
| 校验放宽 | `model ∈ (SCENE_CONFIG[scene].models ∪ workspace 自定义 models(usage 匹配))`；自定义走自带 capabilities，内置继续 `modelAllows*` | 保留内置既有 e2e 契约，同时放行自定义 |
| CRUD API | 独立 `GET/POST/PUT/DELETE /workspaces/:id/models`，复用 `settings/saveSettings` 的透传链路写 `generation_models` | 语义清晰、可单独鉴权/审计，PATCH settings 对数组增删改语义差（整体覆盖、并发丢失） |
| 前端入口 | 规则面板 `WorkspaceRulesPanel.vue` 三处 Select 合并分组；独立入口放 `settings.vue` 的 `services` tab（紧邻"文本模型"） | 保留既有设计语言，不加嵌套卡/kicker/数字编号/模态 |
| 类型 | `ModelKey` 改为 `BuiltinModelKey \| (string & {})`，`ModelDef.key: string` | 保留内置字面量补全，同时允许自定义 key |

---

## 1. 现状速查（改哪里、为什么）

| 位置 | 现状 | 对方案的影响 |
|---|---|---|
| `apps/web/app/constants/catalog.ts` 715–936 / `apps/api/src/common/catalog/catalog.ts` 691–912 | `ModelUsage`、`ModelTier`、`VideoModelKey`/`ImageModelKey`/`ModelKey`（字面量联合）、`ModelDef`、`MODELS`（10 内置）、`MODELS_BY_USAGE`、`DEFAULT_MODEL`、`modelLabel`、`modelAllowsRatio`、`modelAllowsResolution`、`SCENE_CONFIG`、`configForScene`、`WorkspacePlatformConfig`、`normalizePlatformConfig` | 两端逐字节镜像，任何类型/函数改动必须同步；模型 key 现在是字面量联合，自定义 key 需要先放宽类型 |
| `SCENE_CONFIG` | video.models=5 视频；cover.models=10（图+视频）；image.models=5 图片；defaults 分别 seedance-2-5 / seedream-5-5 / seedream-5-5 | 自定义模型要进入某模块的候选集，靠"配置里显式选了它"而不是自动并入 scene.models（见 §3） |
| `apps/api/src/storage/storage.service.ts` | `workspace_settings` 表已有 `model_config TEXT DEFAULT '{}'` 与 `platform_config TEXT`；`migrate()` 有 ALTER 补列 | `model_config` 被 AI 文本模型占用；新增列 `generation_models` 走同样的 ALTER 迁移模式 |
| `apps/api/src/workspaces/workspaces.service.ts` | `settings()` 不读 `model_config`；`saveSettings()` 的 INSERT/ON CONFLICT 列清单不含 `model_config`；`model()`/`saveModel()` 整体覆盖 `model_config` | `saveSettings` 当前天然不碰 `model_config`；新增字段必须显式加进 `settings()` 返回与 `saveSettings()` 写列（或走独立 CRUD 方法，见 §4） |
| `apps/api/src/workspaces/workspaces.controller.ts` | `GET/PUT :id/settings`、`GET/PUT :id/model` | 新增 `:id/models` 路由挂这里 |
| `WorkspaceRulesPanel.vue` | 03/04/05 三个 Select 从 `SCENE_CONFIG.*.models` 取内置；`save()` PUT body 含 platform_config/cover/repurpose 等，无 model_config | Select 数据源改为 `SCENE_CONFIG ∪ custom`；`save()` 不需要改（选择仍写原字段） |
| 三个 service 校验点 | `production.service.ts:135`、`cover.service.ts:86`、`repurpose.service.ts:123` 均 `scene.models.includes(modelKey)`；随后 `MODELS.find(m=>m.key===modelKey)!` 再 `modelAllows*` | 三处统一改：集合放宽 + def 查找放宽（自定义 def 来自 workspace 配置），内置分支继续 `modelAllows*` |
| `e2e/jimeng-config-matrix-spec.mjs` | AC-4 校验内置数量/默认；AC-7a 校验非法 model 400 文案含 `model`；AC-8a/8b/8c 校验页面 select 数量 = 内置集合 | 用无自定义模型的 workspace 跑矩阵即可保持绿；断言文案字段名的约定要保留（见 §6） |

---

## 2. 数据模型

### 2.1 自定义模型记录 `CustomModelDef`（TS 契约草案）

```ts
// apps/web/app/constants/catalog.ts（api 端镜像同一份）
export type CustomModelUsage = ModelUsage; // 'video' | 'image'

export interface CustomModelCapabilities {
  /** 该模型支持的画幅；空数组表示继承 usage 的全集（同内置 modelAllowsRatio 行为） */
  ratios: RatioKey[];
  /** 该模型支持的清晰度；空数组表示继承 usage 的全集（同内置 modelAllowsResolution 行为） */
  resolutions: ResolutionKey[];
}

export interface CustomModelDef {
  /** 唯一 key，必须用前缀隔离：custom:<slug>（推荐的 slug 由 label + 短随机后缀生成） */
  key: string;
  /** 展示名，用户填写，1–60 字符，同 workspace 内唯一 */
  label: string;
  /** 用途，决定它能进哪个模块的选择列表；video→production，image→cover/image */
  usage: CustomModelUsage;
  /** 供应商/接入方，自由文本（jimeng / openai / 自填），仅展示与检索 */
  provider: string;
  /** 该模型支持的画幅/清晰度能力，用于放宽后的 ratio/resolution 校验 */
  capabilities: CustomModelCapabilities;
  /** 恒为 false，前端据此渲染只读徽标与删除入口 */
  builtin: false;
  /** ISO 8601 创建时间 */
  created_at: string;
}
```

**key 前缀策略**：推荐 `custom:<slug>`（例 `custom:my-video-v3`）。理由：

- 内置 key 全是 `seedance-*`/`seedream-*`，`custom:` 前缀保证零碰撞；
- 显式命名空间便于后端区分校验分支（无需查表即可判断"这是自定义的"）；
- 备选 `u_<id>` 可行，但可读性差且和内置 `seedance-2-0-*` 的命名风格不一致。

> 注：当前内置 `ModelDef.provider` 类型是字面量 `'jimeng'`，自定义模型的 provider 是自由文本，因此**不要**把 `CustomModelDef` 直接塞进 `ModelDef[]` 复用同一类型；推荐定义联合视图类型 `AnyModelDef = ModelDef | CustomModelDef`（下节），各字段独立。

### 2.2 合并展示策略

| 行为 | 内置模型 | 自定义模型 |
|---|---|---|
| 展示 | 始终展示，分组「内置」，按 sortOrder | 按 usage 展示，分组「自定义」，按 created_at 倒序 |
| 编辑/删除 | 只读（不渲染编辑/删除入口） | 可编辑 label/provider/capabilities，可删除 |
| 选择 | 现有三模块 Select 选项 | 同样出现在三模块 Select（按 usage 过滤：video 仅 production，image 仅 cover/image） |
| 冲突处理 | key 前缀隔离，无冲突 | 创建时校验 key 在 `MODELS` 与现有 custom 中均不存在 |

```ts
/** 合并后的视图类型：UI 与校验共用 */
export type AnyModelDef = ModelDef | CustomModelDef;

/** 内置 + 自定义，按 usage 过滤并排序；内置在前 */
export function allModelsForUsage(
  usage: ModelUsage,
  customModels: readonly CustomModelDef[],
): AnyModelDef[] {
  const builtins = MODELS_BY_USAGE(usage);
  const customs = customModels
    .filter((m) => m.usage === usage)
    .slice()
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  return [...builtins, ...customs];
}
```

---

## 3. 存储位置与透传改动点

### 3.1 推荐：新增 `generation_models`，只存自定义模型列表

**结论**：`workspace_settings` 增加新列 `generation_models TEXT DEFAULT '{}'`（JSON：`{ custom_models: CustomModelDef[] }`）；**只存自定义模型**，模块选择继续走现有字段，不存 selections。

**为什么不复用 `model_config`**：`model_config` 已经是 AI 文本模型配置（`{base_url, api_key, model, local_agent}`），由 `/workspaces/:id/model` 的 `saveModel()` **整体覆盖**。把生图模型塞进去，用户改一次文本模型就会清空自定义生图模型；语义也完全不搭。

**为什么不存 selections（每模块选择）**：三个模块的选择已有权威字段——

- 成片：`platform_config.scene.video.models[0]`（规则面板"开放全部 / 指定模型"）；
- 封面：`cover_rules.model`；
- 图卡：`repurpose_rules.model`。

再存一份 `selections` 会形成双写源，规则面板和校验点都得改两遍，且要处理"自定义模型被删后 selection 指向失效 key"的额外一致性逻辑。这个失效问题靠 §3.3 的删除保护即可。

### 3.2 JSON 结构草案

```jsonc
// workspace_settings.generation_models
{
  "custom_models": [
    {
      "key": "custom:my-video-v3",
      "label": "我的视频模型 v3",
      "usage": "video",
      "provider": "jimeng",
      "capabilities": {
        "ratios": ["9:16", "16:9", "1:1"],
        "resolutions": ["auto", "720p"]
      },
      "builtin": false,
      "created_at": "2026-12-15T10:00:00.000Z"
    }
  ]
}
```

### 3.3 `saveSettings` 透传改动点（若采用独立 CRUD，见 §4 可只做 ①②）

| # | 文件 | 改动 |
|---|---|---|
| ① | `apps/api/src/storage/storage.service.ts` SCHEMA | `workspace_settings` 表加列 `generation_models TEXT DEFAULT '{}'`；`migrate()` 加 `ALTER TABLE workspace_settings ADD COLUMN generation_models TEXT DEFAULT '{}'`（跟随现有 `model_config` 补列写法） |
| ② | `apps/api/src/workspaces/workspaces.service.ts` `settings(id)` | 读 `generation_models` 并解析返回（格式损坏时回落 `{custom_models:[]}`，不抛错） |
| ③ | `apps/api/src/workspaces/workspaces.service.ts` `saveSettings(id, body)` | 若决定 PATCH 也能整体写，则在 INSERT 列清单与 ON CONFLICT DO UPDATE SET 都加 `generation_models`；推荐**不走这条**，由独立 CRUD 方法写（见 §4） |
| ④ | `apps/web/app/components/WorkspaceRulesPanel.vue` `save()` | 不需要改（选择仍写原字段）；但模型管理入口的新增/编辑/删除走 §4 的独立 API |
| ⑤ | 删除保护 | 删除自定义模型前扫描 `platform_config.scene.*.models` / `cover_rules.model` / `repurpose_rules.model`：若被引用则返回 409 并提示"该模型正在被 XX 模块使用，请先改选"；或在删除时自动把引用回落为对应模块的 `DEFAULT_MODEL`（推荐前者，显式可控） |

> 选择字段示例（确认"只存自定义、不存 selections"）：自定义模型的 key 直接写进 `platform_config.scene.video.models[0]` / `cover_rules.model` / `repurpose_rules.model`。这些字段原类型是 `ModelKey` 字面量联合，需按 §6 放宽为 `string`。

---

## 4. 校验放宽策略

### 4.1 思路

三处消费点的共同模式：

```ts
// 现状（三处一致）
if (!scene.models.includes(modelKey)) throw new BadRequestException(`model 不支持：...`);
const modelDef = MODELS.find((m) => m.key === modelKey)!;
if (!modelAllowsRatio(modelDef, ratio)) throw ...;
if (!modelAllowsResolution(modelDef, resolution)) throw ...;
```

改为"集合放宽 + def 来源分支"：

```ts
// 推荐公共 helper（放 catalog.ts 或新 common/models 模块，两端镜像）
export interface ModelResolutionContext {
  scene: SceneKey;                 // 'video' | 'cover' | 'image'
  workspaceCustomModels: readonly CustomModelDef[];
}

/** 返回该 scene 允许的模型 key 全集：内置 scene 集合 ∪ 匹配 usage 的自定义模型 */
export function allowedModelsForScene(
  scene: SceneKey,
  customModels: readonly CustomModelDef[],
): string[] {
  const sceneUsage: ModelUsage = scene === 'video' ? 'video' : 'image';
  const customs = customModels
    .filter((m) => m.usage === sceneUsage)
    .map((m) => m.key);
  // cover 场景内置同时含 image+video（SCENE_CONFIG.cover.models 已是并集），原样保留
  return [...new Set([...SCENE_CONFIG[scene].models, ...customs])];
}

/** 取模型定义：内置查 MODELS，自定义查 workspace 配置 */
export function resolveModelDef(
  key: string,
  customModels: readonly CustomModelDef[],
): AnyModelDef | undefined {
  return MODELS.find((m) => m.key === key) ?? customModels.find((m) => m.key === key);
}

/** ratio/resolution 校验：内置沿用 modelAllows*；自定义用自身 capabilities */
export function modelAllowsRatioFor(def: AnyModelDef, ratio: RatioKey): boolean {
  if ('builtin' in def && def.builtin === false) {
    const caps = (def as CustomModelDef).capabilities.ratios;
    return caps.length === 0
      ? ratiosForGenerator(def.usage === 'video' ? 'jimeng-video' : 'jimeng-image').some((r) => r.key === ratio)
      : caps.includes(ratio);
  }
  return modelAllowsRatio(def as ModelDef, ratio);
}

export function modelAllowsResolutionFor(def: AnyModelDef, res: ResolutionKey): boolean {
  if ('builtin' in def && def.builtin === false) {
    const caps = (def as CustomModelDef).capabilities.resolutions;
    return caps.length === 0
      ? (def.usage === 'video'
          ? resolutionsFor('video', 'video')
          : resolutionsFor('image', 'image')).some((r) => r.key === res)
      : caps.includes(res);
  }
  return modelAllowsResolution(def as ModelDef, res);
}
```

> `modelAllowsRatioFor` / `modelAllowsResolutionFor` 的"空 capabilities 继承全集"分支与内置 `modelAllows*` 的 `??` 逻辑对齐，避免自定义模型不填能力时全部被拒。

### 4.2 三个 service 的改造点（保持 400 文案字段名）

```ts
// production.service.ts（cover/repurpose 同理，分别换 scene='cover'/'image'）
const customModels = await this.workspaces.getCustomModels(workspaceId); // 见 §4.3
const allowed = allowedModelsForScene('video', customModels);
if (!allowed.includes(modelKey)) {
  throw new BadRequestException(`model 不支持：${rawModel}。可选：${allowed.join(' / ')}`);
}
const modelDef = resolveModelDef(modelKey, customModels);
if (!modelDef) { /* 理论上不可达，保险分支，文案同样含 model */ }
if (!modelAllowsRatioFor(modelDef, ratio)) {
  throw new BadRequestException(`ratio 不支持：模型 ${modelDef.label} 不支持比例 ${ratio}`);
}
if (!modelAllowsResolutionFor(modelDef, resolution)) {
  throw new BadRequestException(`resolution 不支持：模型 ${modelDef.label} 不支持清晰度 ${resolution}`);
}
```

**非法 model 的 400 文案约定**：必须保留 `model` 字段名（e2e AC-7a 用 `/model/` 匹配 `message`）。推荐沿用现格式 `model 不支持：{原值}。可选：{允许集合}`，把自定义 key 也拼进"可选"列表，既不破坏断言，也给用户正确引导。ratio/resolution 文案同理保留字段名。

### 4.3 workspace 自定义模型的读取来源

三个 service 需要拿到当前 workspace 的 `custom_models`。推荐在 `WorkspacesService` 暴露一个轻量方法：

```ts
async getCustomModels(workspaceId: string): Promise<CustomModelDef[]> {
  const row = await this.db.prepare(
    'SELECT generation_models FROM workspace_settings WHERE workspace_id = ?'
  ).get(workspaceId) as { generation_models?: string } | undefined;
  if (!row?.generation_models) return [];
  try {
    const parsed = JSON.parse(row.generation_models) as { custom_models?: CustomModelDef[] };
    return Array.isArray(parsed.custom_models) ? parsed.custom_models : [];
  } catch {
    return []; // 损坏 JSON 视为无自定义模型，不阻塞主流程
  }
}
```

- 三个 service 已具备 workspace 上下文（production/cover/repurpose 都按 workspaceId 建任务），注入 `WorkspacesService`（或复用现有 storage 注入）即可；
- 为避免每次任务都读库，可在请求级缓存一次（同一 create/start 调用内复用 `customModels` 局部变量），不做跨请求缓存（配置可能随时变更）。

---

## 5. API 设计

### 5.1 推荐：独立 CRUD，挂载在 workspaces controller

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/workspaces/:id/models` | 返回 `{ builtin: ModelDef[], custom: CustomModelDef[] }`（内置只读视图 + 自定义列表），前端一次拿全 |
| POST | `/api/workspaces/:id/models` | 新增自定义模型，body = `CustomModelDef`（key 服务端校验/生成） |
| PUT | `/api/workspaces/:id/models/:modelKey` | 编辑自定义模型（`:modelKey` URL 编码，`custom%3Axxx`）；内置 key 返回 403 |
| DELETE | `/api/workspaces/:id/models/:modelKey` | 删除；被模块引用时返回 409（见 §3.3 删除保护）；内置 key 返回 403 |

**为什么不用 PATCH settings**：`saveSettings` 是"局部字段整体覆盖"语义，对数组增删改易并发丢失，且 `settings()` 返回体庞大，前端为改一个模型要回传整个 settings。独立 CRUD 语义清晰、可单独鉴权与审计，且写 `generation_models` 一列即可。

### 5.2 请求/响应 JSON 示例

**GET `/api/workspaces/ws_123/models` → 200**

```json
{
  "builtin": [
    { "key": "seedance-2-5", "label": "Seedance 2.5", "usage": "video", "tier": "standard", "provider": "jimeng", "builtin": true }
  ],
  "custom": [
    {
      "key": "custom:my-video-v3",
      "label": "我的视频模型 v3",
      "usage": "video",
      "provider": "jimeng",
      "capabilities": { "ratios": ["9:16", "16:9"], "resolutions": ["auto", "720p"] },
      "builtin": false,
      "created_at": "2026-12-15T10:00:00.000Z"
    }
  ]
}
```

**POST `/api/workspaces/ws_123/models` ← 请求**

```json
{
  "label": "我的视频模型 v3",
  "usage": "video",
  "provider": "jimeng",
  "capabilities": { "ratios": ["9:16", "16:9"], "resolutions": ["auto", "720p"] }
}
```

**→ 201**：返回完整 `CustomModelDef`（服务端补 `key`、`builtin:false`、`created_at`）。
**→ 400**：`{ "message": "label 不能为空" }` / `usage 必须是 video 或 image` / `ratios 含非法值: xxx`。
**→ 409**：label 或生成的 key 与现有模型重复。

**PUT `/api/workspaces/ws_123/models/custom%3Amy-video-v3` ← 请求**：可带 `label`/`provider`/`capabilities` 的部分或全部；`key`/`usage`/`builtin` 不可改（改 usage 等价于删+建）。**→ 200** 返回更新后的 `CustomModelDef`。

**DELETE `/api/workspaces/ws_123/models/custom%3Amy-video-v3` → 204**；被引用时 **409**：`{ "message": "该模型正在被成片默认模型使用，请先改选" }`。

### 5.3 服务端校验清单

- `label`：trim 后 1–60 字符；同 workspace 内自定义模型唯一。
- `usage`：严格 `video | image`。
- `capabilities.ratios/resolutions`：元素必须是 catalog 中合法 key；空数组表示继承全集（见 §2.1）。
- `provider`：自由文本，1–40 字符，仅展示。
- `key`：服务端生成 `custom:<slugified-label>-<6位随机>`，拒绝以 `seedance-`/`seedream-` 开头或命中内置集合；同时拒绝 path 参数中非 `custom:` 前缀的编辑/删除请求（防误改内置）。

---

## 6. 前端 UI 设计

> 遵循 impeccable refinement 原则：**保留既有设计语言**——沿用 Panel / Label / Select / Badge / `cn()` 类名与现有表单区块节奏；不引入嵌套卡片、kicker 小标题、数字编号（01–06 是既有的，不新增）、模态框。

### 6.1 三模块 Select 合并内置 + 自定义

`WorkspaceRulesPanel.vue` 三处选项构造统一改为（以 03 成片为例）：

```ts
// 现状：videoModelOptions = SCENE_CONFIG.video.models.map(...)
const videoModelOptions = computed(() =>
  allModelsForUsage('video', customModels.value).map((m) => ({
    key: m.key,
    label: m.label,
    group: m.builtin === false ? '自定义' : '内置',
  })),
);
```

模板用原生 `<optgroup>` 分组（保留现有 `<Select>` 组件与 `:model-value`/`@update:model-value` 绑定方式）：

```vue
<Select
  :model-value="platformConfig.scene.video?.models?.[0] ?? ''"
  placeholder="开放全部"
  @update:model-value="setSceneModel('video', $event)"
>
  <option value="">开放全部</option>
  <optgroup label="内置">
    <option v-for="m in videoModelOptions.filter(x => x.group === '内置')" :key="m.key" :value="m.key">{{ m.label }}</option>
  </optgroup>
  <optgroup label="自定义">
    <option v-for="m in videoModelOptions.filter(x => x.group === '自定义')" :key="m.key" :value="m.key">{{ m.label }}</option>
  </optgroup>
</Select>
```

- 04 封面：`coverModelOptions` 用 `allModelsForUsage('image', customModels)`（若产品要求封面也能选视频模型，则追加 `video` 部分——与 `SCENE_CONFIG.cover.models` 的并集语义保持一致）；
- 05 图卡：`imageModelOptions` 用 `allModelsForUsage('image', customModels)`；
- `customModels` 来自 `GET /workspaces/:id/models` 的 `custom` 字段，在面板加载时取一次；
- 选中自定义模型后展示一枚轻量 `Badge`（"自定义"），复用现有 Badge 样式，不加新视觉组件；
- 空自定义时不渲染空的"自定义"分组（避免空白 optgroup）。

### 6.2 独立"模型管理"入口

**位置**：`apps/web/app/pages/settings.vue` 的 `services` tab，紧邻现有"文本模型"区块下方，新增一个 Panel「生图与视频模型」。

```vue
<!-- settings.vue · services tab，文本模型 Panel 之后 -->
<Panel title="生图与视频模型" description="管理内置模型之外的自定义模型，并在工作台规则中为成片、封面、图卡分别选用。">
  <div class="flex items-center justify-between">
    <div class="text-sm text-muted">共 {{ customModels.length }} 个自定义模型</div>
    <Button size="sm" variant="outline" @click="openCreateForm">新增模型</Button>
  </div>

  <ul class="divide-y divide-border">
    <li v-for="m in customModels" :key="m.key" class="flex items-center gap-3 py-3">
      <div class="min-w-0 flex-1">
        <div class="truncate text-sm font-medium">{{ m.label }}</div>
        <div class="text-xs text-muted">{{ m.provider }} · {{ m.usage === 'video' ? '视频' : '图片' }} · {{ m.key }}</div>
      </div>
      <Button size="sm" variant="ghost" @click="openEditForm(m)">编辑</Button>
      <Button size="sm" variant="ghost" @click="removeModel(m)">删除</Button>
    </li>
  </ul>
  <p v-if="!customModels.length" class="text-sm text-muted">还没有自定义模型。新增后可在工作台规则里为各模块选用。</p>
</Panel>
```

**表单呈现方式**：沿用页面内联展开（点击"新增模型/编辑"在 Panel 内就地展开字段行），**不用 modal**。字段：

| 字段 | 控件 | 说明 |
|---|---|---|
| 展示名 label | Input | 必填，1–60 字符 |
| 用途 usage | Select（视频 / 图片） | 决定能进哪个模块；编辑时只读 |
| 供应商 provider | Input | 自由文本，示例占位 `jimeng` |
| 支持画幅 capabilities.ratios | 多选（复用现有比例多选控件或 Checkbox 组） | 不选 = 继承全集 |
| 支持清晰度 resolutions | 多选（现有清晰度控件） | 不选 = 继承全集 |

**交互细节**：新增/编辑/删除直接调 §5 API，成功后本地 `customModels` 刷新；删除被引用时把 409 的 `message` 用现有 toast 呈现；内置模型不出现在此列表（只读，由 catalog 提供）。

---

## 7. 两端同步清单（实施时逐项打勾）

| # | 事项 | 文件 |
|---|---|---|
| 1 | `ModelKey` 从字面量联合放宽为 `BuiltinModelKey \| (string & {})`；`ModelDef.key: string`（保留 `VideoModelKey`/`ImageModelKey` 供内置引用） | `apps/web/app/constants/catalog.ts` + `apps/api/src/common/catalog/catalog.ts` **逐字节镜像** |
| 2 | 新增 `CustomModelDef` / `AnyModelDef` / `allModelsForUsage` / `allowedModelsForScene` / `resolveModelDef` / `modelAllows*For`，两端镜像 | 同上 |
| 3 | `WorkspacePlatformConfig.scene.*.models` 类型从 `ModelKey[]` 放宽为 `string[]`；`cover_rules.model` / `repurpose_rules.model` 同步放宽 | 同上 + 对应 rules 类型定义 |
| 4 | `generation_models` 列 + migrate ALTER | `apps/api/src/storage/storage.service.ts` |
| 5 | `settings()` 返回 + 独立 CRUD 方法（或 `saveSettings` 透传列清单） | `apps/api/src/workspaces/workspaces.service.ts` |
| 6 | `:id/models` 路由 | `apps/api/src/workspaces/workspaces.controller.ts` |
| 7 | 三处校验改为放宽后的集合与 def 来源，保留 400 字段名 | `production.service.ts:135` / `cover.service.ts:86` / `repurpose.service.ts:123` |
| 8 | 三处 Select 合并分组 optgroup；`settings.vue` services tab 新增模型管理 Panel | `WorkspaceRulesPanel.vue` / `apps/web/app/pages/settings.vue` |
| 9 | e2e 影响：`e2e/jimeng-config-matrix-spec.mjs` 的 AC-4（内置数量与默认不变）、AC-7a（非法 model 400 含 `model`）、AC-8a/8b/8c（页面 select 数量 = 内置数量）——**用没有自定义模型的干净 workspace 跑矩阵即可保持精确数量断言**；若要测自定义，新增独立 spec 断言"分组存在 + 自定义可选 + 非法自定义 ratio 被 400"。另：AC-7a 的非法 model 用例不要用 `custom:` 前缀的合法自定义 key，否则会被放宽后的集合放行导致假红。 | `e2e/jimeng-config-matrix-spec.mjs` |

### 风险与规避

- **类型放宽导致内置补全丢失**：用 `BuiltinModelKey | (string & {})` 而非裸 `string`，IDE 仍提示内置字面量。
- **cover 场景并集语义**：`SCENE_CONFIG.cover.models` 是 image+video 并集；`allowedModelsForScene('cover', ...)` 直接在此基础上并自定义，不要按单一 usage 过滤覆盖掉视频模型。
- **capabilities 空数组歧义**：文档约定空 = 继承全集；服务端校验时空数组合法，UI 提示"不选则开放全部"。
- **删除后引用悬空**：靠删除前引用扫描 409 阻断，不静默清空用户配置。

---

## 8. 后续落地顺序建议（供实现方参考）

1. 先动 catalog 两端镜像（类型 + helper），跑 `e2e/jimeng-config-matrix-spec.mjs` 确认内置契约零回归；
2. storage 加列 + workspaces CRUD + controller 路由，Postman/curl 验证 JSON 形状；
3. 三个 service 改校验，补一条自定义模型合法/非法的集成用例；
4. 前端设置页模型管理 Panel + 规则面板三处 optgroup；
5. 用干净 workspace 跑原矩阵，另起一条 e2e 覆盖自定义模型全流程。
