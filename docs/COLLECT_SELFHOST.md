# 自建采集：能不能不依赖第三方

> 2026-12-16 实测结论。所有 HTTP 结果都是真跑出来的，不是推断。

---

## 0. 一句话结论

**能，而且抖音这一条已经够了。** 热榜、单条作品解析、账号资料、去水印下载、评论首屏——这五样免签名，直接打。**搜索、账号作品列表、翻页评论**这三样要签名，签名要跑抖音的反爬虚拟机，那是另一场仗。

建议：**先把免费能拿的做满，签名部分看需求再说。** 不是「必须接第三方」也不是「自研一切」。

---

## 1. 实测：哪些接口免签名

### 完全可用（200 + 真数据）

| 能力 | 接口 | 实测结果 |
|---|---|---|
| **热榜 TOP50** | `GET douyin.com/aweme/v1/web/hot/search/list/` | 50 条，含 `hot_value` / `position` / `video_count` / `word_cover` |
| 热榜（备用） | `GET iesdouyin.com/web/api/v2/hotsearch/billboard/word/` | 200，3.9KB |
| 热榜（app 端） | `GET aweme.snssdk.com/aweme/v1/hot/search/list/` | 64KB，字段最全 |
| **单条作品全字段** | `GET iesdouyin.com/share/video/<id>/` 解析 `_ROUTER_DATA` | desc / 作者 / 点赞 7259 / 评论 1135 / 收藏 4445 / 转发 1613 / 4 个话题 / `play_addr.uri` / music |
| **去水印原片** | `play_addr.uri` → `aweme.snssdk.com/aweme/v1/play/` | 8.4MB mp4，无 watermark（已在前序验证） |
| **账号资料** | `GET douyin.com/web/api/v2/user/info/?sec_uid=` | nickname / signature / 1.8万粉 / 36 作品 / 15.3万赞 |

热榜连打 3 次全部 200，稳定。

### 不可用（必须签名）

| 能力 | 接口 | 返回 |
|---|---|---|
| **关键词搜索** | `aweme/v1/web/general/search/single/` | `200` 但 `data: []` —— **静默空，不报错** |
| 搜索（app 端） | `aweme/v1/discover/search/` | `200` 但 `aweme_list: []` |
| **账号作品列表** | `aweme/v1/web/aweme/post/` | `403 Blocked by ArgusSecurityPlugin Uifid Not Found` |
| 作品列表（app 端） | `aweme/v1/aweme/post/` | `200` 但 `aweme_list: []` |
| **评论** | `aweme/v1/web/comment/list/` | `200` 空响应体 |
| 评论（app 端） | `aweme/v1/comment/list/` | `200` 但 `comments: []` |

**最坑的一点：签名缺失时接口返回 200 + 空列表，不报错。** 如果只看 HTTP 状态码，会以为「成功但没数据」，实际上是签名被静默拒绝了。这也是为什么现在的代码里写死了 `works_available: false` 并如实告知用户。

---

## 2. 签名是什么，难在哪

桌面 UA 访问 `www.douyin.com/video/<id>` 拿到的不是页面，是这个：

```html
<html><head><meta charset="UTF-8"/></head><body></body>
<script>var glb;(glb="undefined"==typeof window?global:window)._$jsvmprt=function(b,e,f){...}</script>
```

`_$jsvmprt` 是一个 **JS 虚拟机**，里面包着 `window.byted_acrawler` —— 抖音的签名入口。它做的事：

1. 收集浏览器指纹（canvas / WebGL / audio / 字体 / 时区 / 屏幕）
2. 在虚拟机里跑一段字节码，算出 `a_bogus` / `X-Bogus` / `msToken` / `ttwid`
3. 这些参数必须和请求一起提交，服务端才放行

**三个难点，按难度排序：**

| 难点 | 说明 |
|---|---|
| **虚拟机** | `_$jsvmprt` 是自定义 VM，不是普通 JS。想拿到算法要么逆向字节码，要么整段跑起来 |
| **指纹绑定** | 签名和浏览器指纹强绑定，Node 里没有 canvas/WebGL，硬算出来的签名对不上 |
| **算法会变** | 抖音隔几周改一次，社区方案（如 `douyin_tiktok_download_api`）需要持续跟进 |

---

## 3. 三条自研路线

### 路线 A：只做免签名部分（推荐）

**成本：0。风险：低。覆盖：够用。**

```
热榜        ✅ 直接打
单条解析    ✅ 直接打（已有，跑通了）
账号资料    ✅ 直接打（已有，跑通了）
去水印下载  ✅ 直接打（已有，8.4MB 实测）
搜索        ⬜ 用热榜词反查：拿热榜 top N 的词，逐词解析 top 作品
账号作品    ⬜ 用账号主页能拿到的信息 + 单条解析
```

**「搜索」的替代方案**：热榜 50 个词本身就是一个巨大的选题池，每个词下面挂的作品数、讨论数都有。要做「AI 工具」这个赛道的选题，完全可以：
1. 从热榜里筛出相关词（`video_count` 高的）
2. 每个词去分享页解析 top 作品

这不是「搜索」，但对**选题**这个场景，效果差不多，而且免费、稳定、不用维护签名。

### 路线 B：浏览器池跑签名

**成本：中。风险：中。覆盖：完整。**

用 Playwright / Puppeteer 起真实浏览器，让它执行 `_$jsvmprt` 拿到签名，再把签名借给 HTTP 请求用。

```
真实浏览器（有指纹） → 执行 acrawler → 拿到 a_bogus/msToken
                                    ↓
                              HTTP 请求带签名 → 完整数据
```

**代价：**
- 要维护浏览器进程池（内存 200MB+/实例，冷启动 3–5 秒）
- 签名有 TTL（几分钟），要定期刷新
- 抖音检测到自动化会弹验证码，需要人工介入或接打码

**这个方案能做，但复杂度比现在接一个 key 高一个数量级。** 而且要长期跟着抖音改。

### 路线 C：逆向虚拟机

**成本：极高。风险：极高。不推荐。**

把 `_$jsvmprt` 的字节码反编译出来，用纯 JS/Go 重写签名算法。

社区确实有人在做，但：
- 抖音每次改版就废掉
- 需要专门的逆向人力
- 指纹绑定问题依然存在（Node 里没有真实 canvas）

---

## 4. 那第三方到底值不值

| | 自研（路线 A） | 自研（路线 B） | TikHub | RedFox |
|---|---|---|---|---|
| 热榜 | ✅ | ✅ | ✅ | ✅ |
| 单条解析 | ✅ | ✅ | ✅ | ✅ |
| 下载 | ✅ | ✅ | ✅ | ✅ |
| **搜索** | ❌ | ✅ | ✅ | ✅ |
| **作品列表** | ❌ | ✅ | ✅ | ✅ |
| **评论翻页** | ❌ | ✅ | ✅ | ✅ |
| 多平台 | ❌ 只有抖音 | ❌ 只有抖音 | ✅ 十几个 | ✅ 25 个 |
| 成本 | 0 | 服务器 + 打码 | ¥0.02/次 | ¥0.06/次 |
| 维护 | 抖音改版就挂 | 抖音改版就挂 | 供应商扛 | 供应商扛 |

**关键判断：**

- **只做抖音 + 选题场景** → 路线 A 完全够。搜索的缺失可以用热榜词替代，效果差不多。
- **要做多平台（小红书 / 公众号 / B站）** → 自研每个平台都要单独逆向一遍，工作量是抖音的 N 倍。这时候第三方的 ¥0.06/次反而是最便宜的。
- **要做评论分析** → 必须要签名，路线 B 或第三方二选一。

---

## 5. 建议

**先把路线 A 做满。** 现在代码里已经跑通了单条解析、账号资料、去水印下载，只差把**热榜**接进来——这个接口完全免签名，是白捡的。

具体做三件事：

1. **热榜接进 `DirectDouyinAdapter`**（新增 `hot` 场景）
   ```ts
   // GET https://www.douyin.com/aweme/v1/web/hot/search/list/
   // → data.word_list[]，50 条，含 hot_value / position / video_count
   ```
   这一步做完，「今日热门」这个功能就不需要任何第三方。

2. **搜索降级为「热榜词 + 解析」**
   选题页的关键词搜索，改成从热榜里筛相关词，再逐词解析 top 作品。用户感知是「搜出了东西」，实际走的是免签名路径。

3. **第三方 key 留空，但不删代码**
   `CollectHub` 的通道表已经支持「配了就启用、没配就跳过」。TikHub / RedFox 的 key 空着，自动降级到直连。将来真需要搜索或评论时，填一个 key 就切过去。

**这样做的结果：** 抖音选题、解析、下载、账号采集全部免费自给自足，第三方只在「搜索 / 评论 / 多平台」这几个真做不了的地方按需付费。

---

## 5.1 已落地：自研热榜（2026-12-16 完成）

路线 A 的第 1 步已经做完并验证：

- `DirectDouyinAdapter.hotWords()` 直连 `aweme/v1/web/hot/search/list/`，取 50 条
- 能力面加了 `hot` 场景，`PRIORITY.hot` 把 `direct_douyin` 排第一
- `startFetch` 把直连并入 CollectHub 通道表，热榜不再走 apify 烧额度

**实测结果：**

```
channel: direct_douyin | added: 10        ← 零成本
哈尔滨冰雪大世界正式开园   热度 9,184,041  视频 5
新年将至手势舞         热度 9,409,617  视频 10
习近平同特朗普举行会晤     热度 12,101,908 视频 3
```

热度值、视频数都是抖音原始数据。字段映射说明：
热榜没有「点赞」概念，热度值放在 `stats.likes`（选题页按这列排序），
话题视频数放在 `stats.shares`（对应「讨论」列）。这是刻意的，不改表结构。

**踩到的坑：** 热榜返回的是「词」不是「作品」。包成 VideoItem 形状时
`aweme_id` 用 `hot_<sentence_id>`，这样入库去重和卡片渲染都能复用现有逻辑，
不用为榜单单独做一套 UI。

---

## 6. 附：实测命令留档

```bash
UA='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'

# 热榜（免签名，50 条）
curl -s -A "$UA" -H 'referer: https://www.douyin.com/' \
  'https://www.douyin.com/aweme/v1/web/hot/search/list/' | jq '.data.word_list | length'

# 单条作品（免签名，全字段 + play_addr）
curl -s -A "$UA" 'https://www.iesdouyin.com/share/video/7670015577763162225/'

# 账号资料（免签名）
curl -s -A "$UA" 'https://www.douyin.com/web/api/v2/user/info/?sec_uid=<sec_uid>'

# 搜索（签名缺失 → 200 空）
curl -s -A "$UA" 'https://www.douyin.com/aweme/v1/web/general/search/single/?keyword=AI'

# 作品列表（签名缺失 → 403 Argus）
curl -s -A "$UA" 'https://www.douyin.com/aweme/v1/web/aweme/post/?sec_user_id=<id>'
```
