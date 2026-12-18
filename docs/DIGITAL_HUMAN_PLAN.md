# 数字人链路打通方案（DIGITAL_HUMAN_PLAN）

> 上游依据：`docs/DIGITAL_HUMAN_RESEARCH.md`（调研 2026-12-12，推荐 C 档混合 / A 档 MVP）。
> 本文只解决一件事：**把「资源模块的数字人档案」和「创作流程的成片任务」用一条数据链缝上**。
> 决策已定：数字人档案 + 生成视频；驱动层先留可插拔接口，先落本地降级驱动。

---

## 1. 现在缺的是哪一段

现状（已核对代码，不是推测）：

| 已有 | 位置 | 能干什么 | 缺什么 |
|---|---|---|---|
| 音色中心 | `apps/api/src/tts` | 全局/工作台私有音色，默认音色解析链，`assertEnabled` 校验 | 已经是「资源」里的一员，可直接被数字人引用 |
| 模型中心 | `apps/api/src/models` + `common/catalog/catalog.ts` | `SceneKey = 'video'｜'cover'｜'image'`，比例/清晰度/模型三元校验 | **没有 `avatar` 场景**，所以没有「数字人可用的模型」这一维 |
| 成片 | `apps/api/src/production` + `scripts/production_render.py` | 文稿→say TTS→Pillow 渐变画面→zoompan→拼接 | 画面是渐变+文字，**没有形象**；音轨由脚本内部再跑一次 `say`，拿不到外部 wav |
| 资源 | `apps/api/src/resources` + `pages/resources.vue` | 链接解析 / 去水印 / 主页采集 / 已下载原片 | **没有数字人实体**，页面上也没有位置 |

所以链路的断点只有三处，其余全是复用：

```
              ┌─ 断点 1：没有数字人实体（形象图、绑定音色、授权记录）
文稿 ─┐        │
      ├→ 成片 ─┼─ 断点 2：渲染脚本不认形象，画面里没有人
音色 ─┘        │
              └─ 断点 3：TTS 音轨是脚本内部产物，驱动层拿不到
```

## 2. 链路设计（一张图）

```
资源 › 数字人（新增）
  ├ 形象图 avatar image（上传，落盘 data/digital-human/<ws>/）
  ├ 绑定音色 voice_key  ──────────────┐
  ├ 驱动 driver（local 降级 / 即梦云 / MuseTalk）
  ├ 授权确认 consent（勾选 + 记录时间 + 来源说明）
  └ 默认形象 is_default（工作台级，跟音色默认链同构）
                                     │
创作流程 › 成片                        │ 复用音色中心
  ├ 选「画面来源」= 数字人 ────────────┤
  ├ 选数字人（列表来自资源模块）       │
  ├ 画幅/清晰度/模型（走 avatar 场景） │
  └ POST /production/jobs { avatar_id }│
                                     ▼
  ProductionService
   ├ 校验 avatar 存在 + 启用 + 已授权 + 驱动可用
   ├ 解析音色：数字人绑定 → 请求参数 → 工作台默认（同 tts 解析链）
   └ spawn production_render.py（job.json 增加 avatar 字段）
                                     │
  production_render.py
   ├ ① TTS 出 audio_i.wav（不变）
   ├ ② 画面来源分支：
   │    script  → 现在的渐变+字幕（默认，零风险）
   │    avatar  → DigitalHumanDriver.render() 逐段驱动形象图 → segment_i.mp4
   └ ③ 拼接/字幕/总装（不变）
```

**关键取舍**：驱动层做成「每段一张图 + 一段音频 → 一段 mp4」的窄接口，
正好卡在现有脚本第 ② 步的位置。这样：
- 脚本里 TTS、字幕、拼接、总装、进度、result.json 全部不动；
- 换驱动（本地 → 即梦云 → MuseTalk）只换驱动实现，脚本和 API 不返工；
- 云端 API 本来就只接受 <15 秒短音频，逐段驱动天然对齐这个限制。

## 3. 数据层

新增一张表（`storage.service.ts` 建表区，和 `tts_voices` 平级）：

```sql
CREATE TABLE IF NOT EXISTS digital_humans (
  id              TEXT PRIMARY KEY,
  workspace_id    TEXT NOT NULL DEFAULT '',   -- '' = 全局形象库；非空 = 工作台私有
  name            TEXT NOT NULL,
  gender          TEXT NOT NULL DEFAULT '',
  description     TEXT NOT NULL DEFAULT '',
  image_name      TEXT NOT NULL DEFAULT '',   -- 落盘文件名，图片在 data/digital-human/<ws>/<name>
  image_w         INTEGER NOT NULL DEFAULT 0,
  image_h         INTEGER NOT NULL DEFAULT 0,
  voice_key       TEXT NOT NULL DEFAULT '',   -- 绑定音色；空 = 跟随成片页/工作台默认
  driver          TEXT NOT NULL DEFAULT 'local',
  consent         INTEGER NOT NULL DEFAULT 0, -- 授权确认：1 才允许出片
  consent_note    TEXT NOT NULL DEFAULT '',
  consent_at      TEXT NOT NULL DEFAULT '',
  enabled         INTEGER NOT NULL DEFAULT 1,
  is_default      INTEGER NOT NULL DEFAULT 0,
  sort_order      INTEGER NOT NULL DEFAULT 0,
  source          TEXT NOT NULL DEFAULT 'manual',
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  UNIQUE(workspace_id, name)
);
```

`production_jobs` 补三列（沿用现有 ALTER 迁移块的做法）：

```sql
ALTER TABLE production_jobs ADD COLUMN avatar_id TEXT DEFAULT '';
ALTER TABLE production_jobs ADD COLUMN avatar_name TEXT DEFAULT '';
ALTER TABLE production_jobs ADD COLUMN driver TEXT DEFAULT '';
```

> `avatar_name` 冗余存一份：数字人被删/改名后，历史任务卡上仍要显示当时用的是谁，
> 和 `voice` 存 key 不存外键是同一个理由。

## 4. 驱动层接口（可插拔的落点）

```ts
/** 一次驱动请求：一张形象图 + 一段音频 → 一段带口型的 mp4 */
export interface DriverRenderInput {
  /** 形象图绝对路径 */
  image: string;
  /** 该段音轨绝对路径（wav） */
  audio: string;
  /** 输出 mp4 绝对路径 */
  output: string;
  /** 目标尺寸（由画幅决定：9:16 → 1080×1920） */
  width: number;
  height: number;
  /** 该段字幕文本，部分驱动（如字幕对齐型）会用 */
  text: string;
  /** 工作目录，驱动可以往里写临时文件 */
  workdir: string;
}

export interface DriverResult {
  ok: boolean;
  /** 驱动实际用了什么，写进 result.json 便于排查 */
  detail?: string;
  error?: string;
}

export interface DigitalHumanDriver {
  readonly key: string;
  readonly label: string;
  /** 该驱动当前是否可用（缺 GPU / 缺密钥时返回 false，前端置灰） */
  available(): { ok: boolean; reason?: string };
  render(input: DriverRenderInput): Promise<DriverResult>;
}
```

**本阶段实现 `local` 驱动**（本机零依赖可跑，就是「降级驱动」）：
- 形象图按 cover 裁切铺满画幅 → 叠加缓慢推近（复用现成 zoompan 思路）→
  嘴部区域按音轨振幅做轻微开合变形 → 烧录字幕 → 与音轨合成该段 mp4。
- 不是真口型模型，但**链路完整、产物是「有人的视频」**，
  且 `result.json` 里明确写 `driver: 'local'` + `warnings: ['本段为本地降级驱动，口型为振幅近似']`，
  用户不会被误导成 HeyGen 级效果。

`jimeng` / `musetalk` 驱动留同一个接口的类骨架 + `available()` 返回不可用原因（缺密钥 / 缺 GPU），
等真密钥或 GPU 到位只需填 `render()`。

## 5. 接口设计

数字人档案挂在 `resources` 模块下（用户明确要「资源模块里做」），路由不挂 `/workspaces/:id`
——和现有 `resources` 一致，记录里存 `workspace_id`、列表按当前工作台过滤：

| 方法 | 路径 | Body | 说明 |
|---|---|---|---|
| GET | `/digital-humans?workspace_id=` | — | 列表（全局 + 该工作台私有） |
| GET | `/digital-humans/default?workspace_id=` | — | 默认形象解析结果（workspace｜global｜none） |
| PUT | `/digital-humans/default` | `{workspace_id, id}` | 设工作台默认形象 |
| POST | `/digital-humans` | `{workspace_id, name, gender, description, voice_key, driver, consent, consent_note, image_base64}` | 新增（带图） |
| PUT | `/digital-humans/:id` | 同上（`image_base64` 可选） | 改 |
| DELETE | `/digital-humans/:id` | — | 删（被任务引用则拒绝，同音色） |
| GET | `/digital-humans/:id/image` | — | 流式返回形象图 |
| GET | `/digital-humans/drivers` | — | 驱动清单 + 各自 `available()` 原因，给前端置灰 |

成片接口扩展（`CreateProductionDto`）：

```ts
avatar_id?: string;   // 有值 = 走数字人画面；空 = 走原渐变画面
```

校验顺序（对齐现有 `voice` 的写法，全部在落库前拦）：
1. `avatar_id` 非空 → 存在、`enabled=1`、`consent=1`、`driver.available().ok`；
2. 音色解析：`数字人.voice_key` → `body.voice` → `tts.resolveDefault(ws)`，然后 `assertEnabled`；
3. 场景校验：有 `avatar_id` 时场景走 `avatar`（比例/清晰度/模型），否则走 `video`。

## 6. 目录（沿用现有 data 约定）

```
apps/api/data/
  production/<ws>/<job>.mp4          # 已有
  digital-human/<ws>/<id>.png        # 新增：形象图
```

`data/` 已在 .gitignore 语义内，形象图不进仓库。

## 7. 前端改动

| 位置 | 改什么 |
|---|---|
| `lib/nav-config.ts` | 「资源」分组加 `数字人`（`/digital-humans`，icon `user-round`），排在 `音色管理` 前 |
| `pages/digital-humans.vue` | 新增页：默认形象面板 + 列表 + 右侧抽屉（上传图、绑音色、选驱动、授权勾选） |
| `pages/production.vue` | 「新建成片」加「画面来源」Segmented（文稿画面 / 数字人）+ 数字人下拉 + 授权未勾时的内联提示 |
| `pages/production.vue` 任务卡 | 显示 `avatar_name` + 驱动名，降级驱动给出 warnings 块（复用现有 warnings 渲染） |
| `composables/useDigitalHumans.ts` | 新增，与 `useTtsVoices` 同构 |
| `constants/catalog.ts` | 同步 `SceneKey` 增加 `'avatar'`（前端常量是后端 catalog 的镜像） |

## 8. 计费

`common/pricing.ts` 加：

```ts
digital_human: 20,   // 一条数字人口播成片（占位价，云端驱动上线后按秒重算）
```

`quote('digital_human')` 返回一条明细。本阶段先只记账不硬拦（和成片当前一致），
云端驱动上线后再把「按秒预估 → 预扣 → 失败退还」补齐（research 文档 §7「成本失控」那条）。

## 9. 分步落地顺序

| 步 | 内容 | 验收 |
|---|---|---|
| P1 | 建表 + 迁移 + `DigitalHumanService`（CRUD / 默认链 / 引用计数） | `pnpm --filter @metadream/api exec tsc -p tsconfig.json` 通过；curl 能建一条带图记录 |
| P2 | 驱动层：接口 + `local` 驱动 + `jimeng`/`musetalk` 骨架 | `GET /digital-humans/drivers` 返回三档及可用原因 |
| P3 | `production` 接 `avatar_id`：校验、落库、job.json 传 `avatar` | 建任务返回体里有 `avatar_id`；非法 id 返回 400 且带可选列表 |
| P4 | `production_render.py` 画面分支 + `local` 驱动调用 | 跑一条任务，产物能播、画面是形象图、`result.json` 有 `driver` |
| P5 | 前端：数字人页 + 成片页「画面来源」 | 浏览器里从建形象到出片全流程点得通 |

## 11. 落地后与初稿的差异（以代码为准）

初稿设计有三处被实现细节推翻，记在这里免得后来的人按初稿改回去：

1. **驱动输出改为「无音轨」**。初稿写的是驱动自己 mux 音轨。实际不行：
   `production_render.py` 总装是「视频列表 concat + 音频列表 concat → 最后 mux」，
   驱动段自带音轨会让 `concat -c copy` 出来的 video_only 混进音轨，
   最终双音轨/时长错位。现在驱动只出画面，音轨由上层既有逻辑统一处理。
   （实测确认：最终产物恰好 1 条 video + 1 条 audio。）

2. **嘴部区域改为肤色检测**，不是写死比例。初稿假设「脸中心 = 0.42H」，
   在测试图上把嘴部变形贴到了下巴下方。现在用肤色掩码取外接框，
   嘴落在脸框 62% 高度；检测不到才退回按比例估计。

3. **驱动失败逐段降级，不整条失败**。形象图坏了不该让用户的稿子白等一轮：
   某段驱动失败就把该段落回文稿画面并追加 warning，任务整体仍 success。

另外补了一条初稿没写但必须有的：`avatarSpec()` 会抛（形象在入队后被删/撤销授权/图丢失），
而 `runJob` 是 `setImmediate` 调起来的——未捕获的 throw 会带走整个 API 进程。
现在就地兜住，把该任务标 failed，其他任务不受影响。

## 10. 边界（写进产品，不是免责声明）

- **授权是硬门槛**：`consent=0` 的形象不允许出片，接口 400、前端置灰。
  留存 `consent_at` 与 `consent_note`，research 文档 §7「真人形象授权」那条落在这里。
- **降级必须可见**：任何非云驱动的产物都要在 `result.warnings` 里写明驱动与近似方式。
- **不做换脸**：形象只接受用户自有素材，不支持指向他人视频/公众人物的驱动源。
