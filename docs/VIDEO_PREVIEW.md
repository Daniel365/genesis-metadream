# 视频情报 / 选题雷达：竖屏视频预览与可复用卡片

## 1. 可复用卡片 `ui/MediaCard.vue`

路径：`apps/web/app/components/ui/MediaCard.vue`（Nuxt 自动导入）。

### Props

| Prop | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `cover` | `string` | — | 封面 URL；加载失败自动显示渐变占位 + Play 图标 |
| `title` | `string` | — | 标题；无 `#default` 插槽时显示在卡片正文 |
| `ratio` | `'9:16' \| '4:5' \| '16:9'` | `'9:16'` | 封面比例，**默认竖屏 9:16** |
| `badge` | `string` | — | 左上角角标文本；`#badge` 插槽优先 |
| `meta` | `string` | — | 元信息一行；`#meta` 插槽优先 |
| `loading` | `boolean` | `false` | 显示「加载中…」遮罩 |
| `className` | `string` | — | 追加到根节点的 class，用 `cn()` 合并 |

### 事件

- `open`：点击封面按钮触发，父组件据此打开预览。

### 具名插槽

- `#badge`：封面左上角角标（如「热点」「新」）。
- `#overlay`：封面底部渐变层，放来源、时长、播放量等。
- `#meta`：标题下方元信息。
- `#actions`：卡片底部操作区（按钮、外链）。
- `#default`：正文兜底，默认渲染 `<h3>{{ title }}</h3>`。

### 用法示例

```vue
<div class="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-4">
  <MediaCard
    v-for="(v, i) in viList"
    :key="v.aweme_id ?? v.id"
    :cover="v.cover_url"
    :title="v.title"
    @open="openPreview('videoIntel', i)"
  >
    <template #badge><Badge v-if="v.status === 'new'">新</Badge></template>
    <template #overlay><span>{{ viSourceLabel(v.source) }}</span></template>
    <template #actions><Button @click="viOpenDetail(v)">摘要/拆解</Button></template>
  </MediaCard>
</div>
```

### 为什么不用 masonry / CSS `columns`

CSS `columns` 会把列表按**列优先**填充：第 1 列放前 1/3，第 2 列放中间 1/3，视觉阅读顺序变成「1、4、7……」，筛选后的排序、热度排名会被打乱。这里用固定 grid：

```
grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4
```

grid 是**行优先**排列，DOM 顺序 = 视觉顺序，卡片按数组下标从左到右、从上到下排列，筛选/排序结果不会被重排。封面比例固定（默认 9:16），图片用 `absolute inset-0 h-full w-full object-cover` 填充，不足部分由底色 + 渐变托底，不裁切排序、不产生高度塌陷。

## 2. 抖音式预览 `VideoPreview.vue`

路径：`apps/web/app/components/VideoPreview.vue`。

- `Teleport to="body"`，`z-[100]`，暗色遮罩，桌面端左侧 9:16 视频区 + 右侧信息栏，窄屏自动上下堆叠。
- `<video controls autoplay playsinline loop>`；直链是带 `dy_q` 签名的临时 mp4，**过期时**显示封面 + 「原视频链接可能已过期」+ 「打开原视频」外链。
- 信息栏：作者头像/昵称/粉丝、标题、播放/点赞/评论/分享/收藏/时长、话题标签、摘要/拆解按钮、热评列表与来源标记。
- 键盘：`↑` / `↓` 在**当前可见列表**内切换，`Esc` 关闭；顶部有上/下/关按钮和 `3 / 47` 计数器。
- 打开时锁 `body` 滚动，关闭恢复原值；切换条目前 `pause()` 视频并递增 key 重建 `<video>`。
- 详情请求带序号守卫，切条后丢弃旧响应，避免「计数器已是第 2 条但信息仍是第 1 条」的竞态。

### Props / v-model

| 名称 | 类型 | 说明 |
| --- | --- | --- |
| `open` | `boolean` | `v-model:open` 控制显隐 |
| `items` | `any[]` | 当前可见列表（选题雷达传 `filtered`，视频情报传 `viList`），顺序与卡片一致 |
| `index` | `number` | `v-model:index` 当前下标 |
| `workspaceId` | `string` | 详情接口的工作台 id |

接入位置：`apps/web/app/pages/sources.vue` 的两个 tab 卡片 `@open="openPreview(...)"`，预览组件挂在页面根节点末尾。关闭后不切换 tab、不改变筛选条件、保留滚动位置。

## 3. 后端接口

全部带 `workspace_id` 路径过滤，跨工作台访问返回 404。

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `GET` | `/api/workspaces/:id/video-intel/videos/:vid/preview` | 按 video_intel 行 id 获取完整预览数据 |
| `POST` | `/api/workspaces/:id/video-intel/videos/:vid/preview` | body `{ source }`，选题雷达卡片用来源记录的 `cover_url`/`aweme_id` 反查同工作台的原视频情报行 |

返回字段：feed 全部字段 + `video_url`（上游直链）、`duration`、`author`（头像/粉丝）、`stats`（plays/likes/comments/shares/collects）、`hashtags`、`summary`/`breakdown`、`comments`、`comments_source`、`comments_note`、`preview_url`。

### 老数据补齐

- `saveUpstreamItems()` 与 `toSourceItems()` 已补齐 `video_url`、`duration`、`plays`、`shares`、`collects`、`author_avatar_url`、`hashtags`，不再写空直链。
- 历史库里 video_url 为空的行：预览接口从上游 `GET /video-intel/videos/:id` 实时补齐直链/时长/作者头像/四项互动后返回，**不落库**，避免污染原始数据。
- 选题雷达里由「转选题」生成的 source 行没有 video_intel id：后端用封面 URL 里的 `/video-intel/cover/<数字id>` 反查同 `workspace_id` 的情报行（兼容 `aweme_id` / `url`），查不到则 404，前端提示可打开原视频。

### 评论降级策略

上游 `ai.shunchi.vip` 没有公开评论端点（探测 `/video-intel/comments`、`/video-intel/videos/:id/comments` 等均 404），视频详情里的 `comments` 通常为空。策略：

1. 上游详情返回评论 → `comments_source: 'upstream'`，最多 30 条。
2. 上游详情无评论且配置了 Apify（`APIFY_COMMENTS_ACTOR_ID`）→ 尝试 `fetchComments([video_url])`，拿到则 `comments_source: 'apify'`；失败只记 warn，**不阻塞预览**。
3. 其余情况 → `comments: []`，`comments_source: 'upstream_empty'` 或 `'unavailable'`，前端显示明确提示「上游视频接口未返回评论，已展示空列表」。

前端 `commentSourceLabel` / `commentNote` 根据来源展示「来自上游 / 来自热评抓取 / 上游暂无评论 / 评论暂不可用」。

## 4. 验证记录（2026-12-12）

**后端类型检查**：`apps/api` 下 `npx tsc -p tsconfig.json --noEmit` 退出码 0（仅 npm 的 `Unknown user config "home"` warn）。
**前端类型检查**：`npx nuxi typecheck` 因项目未安装 `vue-tsc` 无法执行（非本次改动引入，未改依赖）。

**接口实测**（curl）：
- `POST .../video-intel/videos/placeholder/preview`，body 带 radar source（cover `/cover/62`）：返回 id `985c…6119`，`duration=232`，`stats={plays:0,likes:790917,comments:10788,shares:152180,collects:718709}`，`author.avatar_url` 与 `video_url` 已补齐，`hashtags=['#codex','#AI工具','#AI教学','#智能体']`，`comments_source='upstream_empty'`。

**浏览器实测**（ego-browser，http://localhost:3100/sources）：
- 选题雷达：47 张卡片，封面按钮尺寸 `448 × 796`，比例 `0.563 ≈ 9/16`，DOM 顺序与筛选后列表一致。
- 点击第一张封面 → 预览打开，计数器 `1 / 47`，body `overflow:hidden`；信息栏完整显示作者、四项互动、时长、话题、评论降级提示。
- `↓` → `2 / 47` 且信息切换为第 2 条并带完整详情；`↑` → 回到 `1 / 47`；`Esc` → 弹层关闭、body 滚动恢复、`scrollY=0`。
- 视频直链实测返回 `error code 4`（签名过期），正确显示封面降级 + 「打开原视频」。
- 视频情报 tab：42 张卡片，预览计数器 `1 / 42`，`↓` → `2 / 42`，`Esc` 关闭正常；评论区同样显示降级提示。
- 截图：`/tmp/video-preview.png`。

## 5. 视频签名过期问题（已根治）

原实现把采集时固化的 CDN 直链（带 `dy_q`/`x-expires` 签名）直接交给浏览器，签名过期就显示「原视频链接可能已过期」+ 外链降级。排查发现其实是**两个叠加问题**：

1. **签名固化**：上游 `/video-intel/videos/:id` 返回的 `video_url` 是采集时快照（两次调用完全相同），不会刷新；上游 `/video-intel/stream/:id` 才会每次按 aweme 实时重签。
2. **Referer 校验**（真正的 403 元凶）：抖音 CDN 校验 Referer——实测同一 URL 带 `localhost` Referer → 403，带 `douyin.com` Referer 或**无 Referer** → 206。浏览器的 `<video>` 从 localhost 播放必然带 localhost Referer，所以即使签名没过期也 403。curl 不带 Referer 能播、浏览器不能播，差异就在这里。

### 解法：服务端流式透传（不用 302）

新增 `GET /api/workspaces/:id/video-intel/stream/:vid`，服务端 fetch 目标地址后**流式回传**给浏览器：

- 浏览器只跟同源本地地址交互，**不带 localhost Referer 去 CDN**（服务端 fetch 不带 Referer → 206）。
- 目标地址优先上游 `stream/:id`（实时重签），无上游 id 的 Apify 行用采集直链。
- Range / Content-Range / Content-Length / Accept-Ranges 双向透传，可拖动进度条。
- 上游首次遇到过期会回 502「后台刷新中，请数秒后重试」，服务端等 1.5s 自动重试一次；前端 `<video>` 失败也自动延迟重试一次，再失败才显示降级 UI。
- `preview()` 返回 `stream_url`（指向本地代理）+ `upstream_id`；前端 `videoSrc` 优先级：`stream_url` > `video_url`。

改动文件：`upstream-proxy.service.ts`（`streamUrl()`）、`video-intel.service.ts`（`streamTargetUrl()`、`preview()` 加 `stream_url`）、`video-intel.controller.ts`（`stream` 路由流式透传）、`VideoPreview.vue`（播放源优先级、自动重试、降级文案）。

验证（ego-browser，http://localhost:3100/sources）：
- 之前 403 的那条视频（Apify 行 `9c385af6…`）：浏览器 `<video>` `readyState=4`、`duration=300.58s`、降级层消失，静音 `play()` 返回 `paused:false`。
- 视频情报 tab 第一条：curl Range → `206 video/mp4`, `content-range: bytes 0-1023/…`，mp4 文件头 `ftypisom`；浏览器 `readyState=4`、`duration=177s`。
- ↑/↓ 切换后新视频同样正常加载播放。
- 服务端重试逻辑：上游 502 后等待重试拿到 206（实测 `stream/13` 首请求 502「后台刷新中」，8s 后 206）。

## 6. 遗留问题

1. 上游无评论接口，绝大多数视频评论为空；配置了 Apify actor 时会尝试热评抓取，免费额度限制下会降级为空列表。
2. `apps/web` 缺 `vue-tsc`，`nuxi typecheck` 未跑通；本次改动未引入新的类型依赖。
3. Apify 行的直链仍是采集快照，靠本地代理每次请求透传；若抖音进一步收紧（如加 Cookie/UA 指纹），需升级代理请求头。
