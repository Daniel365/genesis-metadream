# 数字人 + 音色克隆：竞品格局调研（2026-12-14）

> 调研范围：海外 HeyGen、Synthesia、D-ID、Captions (Mirage)、Tavus、ElevenLabs、PlayHT、Resemble AI、Argil、Creatify、Higgsfield；国内闪剪、硅基智能（Duix）、腾讯智影、火山引擎/豆包语音/即梦、剪映、万兴播爆、蝉镜、百度智能云数字员工、魔珐有言、小冰、商汤如影、讯飞智作，另补 MiniMax 语音。
> 抓取时间：**2026-12-14（Asia/Shanghai）**。价格均为当日官网/文档页面文本，促销与地区价会变；部分站点为 SPA / TLS 连接失败，凡未取到官方页面的都明确标注「未公开 / 未核实」，**未做推测填充**。
> 方法：`curl` 抓 HTML 后剥标签 + 官方 docs 的 `.md` / `llms.txt` 索引 + 搜索找入口。

---

## 0 结论摘要（可直接进产品决策）

1. **形象克隆的行业事实标准是「一段 15–60 秒的口播视频」，且必须配一次「本人口述授权」**：HeyGen 数字孪生 15–600s（推荐 ~2 分钟）+ 三级 consent；闪剪专业版 30–120s + 独立授权视频（同一人、口述授权词、<2 分钟）；剪映 2.5–3.5 分钟、720p–4K、<1GB + 授权视频；Synthesia 传统视频克隆 1–5 分钟 + **只能现场录像**的 consent；Tavus 宣称「1 分钟视频即可」训练 Replica（含声音模型）。**少于 30 秒的「极速克隆」是差异化卖点但通常更贵/更受限**（闪剪极速 5–60s 且 0 算力，剪映 15 天可重做 1 次）。
2. **照片数字人已成一等公民，且与视频克隆走不同合规路径**：Synthesia「Avatar from Photo」（单张 jpg/png ≤250MB，分钟级出结果，表情/肢体由语音驱动、非复刻真人动作）；HeyGen photo avatar（单图，**不走 consent 验证**，责任归用户）；闪剪图生数字人（300–2000px 图片，仍需授权视频）；剪映支持照片生成卡通/虚拟数字人。
3. **音色克隆分两档是绝对主流**：ElevenLabs IVC（1–2 分钟、秒级、>3 分钟反而有害） vs PVC（最低 30 分钟、建议 2–3 小时、微调 3–6 小时、需 Creator 档以上 + 逐人验证）；HeyGen instant clone（秒级，Free 每天 20 次） vs Professional（1–10 文件、同一人、≥20 分钟，Pro 档含 1 个 slot，值 $29/mo）；MiniMax 快速复刻 **10 秒–5 分钟、≤20MB**、上传后 7 天内未正式调用会被删除、需实名。**产品上应做「快速音色（试玩/原型）+ 专业音色（商用/高保真）」双轨，并各自标注样本门槛与训练时长。**
4. **情感表达三条路线都已跑通**：①指令/文本标签驱动 — HeyGen TTS audio tags（`[excited] [sad] [whispers] [laughs]`，仅 public/instant voice 支持，Professional voice 不支持）+ `expressiveness_boost` 0–1；ElevenLabs v3 audio tags；②情绪枚举 + 预设音色配置 — D-ID V4 Expressive（POST /expressives，`sentiment_id` 如 Professional / Empathetic / Excited / Friendly / Frustrated，每个 sentiment 自带语音配置）；③自动情绪 — Tavus Phoenix-4/4.5 表情默认开启、无参数。**对 MetaDream：情绪应做成「音色×情绪预设」的可选参数 + 文本标签，并在 UI 上给强度滑杆（0–1），而不是让用户写提示词。**
5. **API 定价以「每秒算力」和「每分钟」为主，且音色/形象克隆与合成分开计费**：闪剪开放平台 ¥698/月初级资源包（1 万算力、并发 3），口播无包装 0.75 算力/秒（4K 2.25/秒），极速形象克隆与 V1–V3 声音克隆 0 算力、专业形象 500、S1/S3 声音 500；HeyGen 订阅制 credits（Creator $29/月=600 credits，Pro $49=1000）；Synthesia API 按分钟（Interactive Avatar $0.10–0.20/分钟、Dubbing $0.40/0.80/分钟、TTS $0.02/分钟「coming soon」）；Tavus 订阅+超量（CVI $0.32–0.37/分钟、AI Video $0.90–1.00/分钟、额外 Replica $40–65/个）。
6. **国内更像「会员 + 算力/积分」双轨**：剪映 SVIP 送 1 次定制、合成按积分按时长；闪剪 VIP 会员（博客口径月度 ¥119/¥479）与算力分离；蝉镜会员 + 蝉豆（基础折算 78 元/月 2000 蝉豆、专业 666 元/月 20000 蝉豆，企业 10 万蝉豆/月）；百度智能云直接标价（视频月度 ¥699/120 分钟、2D 精品克隆 ¥3,000/个、音色克隆 ¥1,000/个、时长拓展 ¥6/分钟）。**MetaDream 用「订阅含额度 + 充值包 + 克隆按件」最贴近用户心智。**
7. **consent 是护城河也是转化漏斗**：最严的是 Synthesia（consent 必须**现场录像**、不可上传预录、必须与素材同一人）与 ElevenLabs PVC（**只能克隆自己的声音**，需 captcha 验证，失败 24 小时重试）；HeyGen 做了三级（Webcam 实时授权链接 24h 有效 / 企业预录 ≤35s / 企业签 indemnity 免 consent），并对 **Photo Avatar 与任意图动画豁免 consent（责任转移用户）**；D-ID 在 API 层把 `consent_id` 作为 Express Avatar 必填、Clone Voice 必须读多语言「我声明该声音属于我」声明句；闪剪/剪映/剪映类国内平台是「授权视频读指定文案」的单一方案。**MetaDream 首发就应上「授权视频 + 文字声明 + 实名」三件套，并保留「照片/图生」路径但显式勾选权利声明。**
8. **音色资产管理的标配是「音色列表 + 标签/语言筛选 + 试听 + 分享/集合 + 删除」**：ElevenLabs 有 Voice Library（公开共享音色，Add shared voice）、Voice Collections（把音色分组）、voice settings 每音色独立；HeyGen 是 avatar group → looks 两层 + `tags` 字段 + `default_voice_id` + 文件夹 API；Synthesia 有 Avatars 页（stock / shared / personal 三分）与 Brand Kits 绑定音色；MiniMax 提供音色列表查询/删除 API，甚至官方做了「音色复刻抽卡」工具（一批生成 6 个候选试听再选）——**这个交互值得直接抄。**
9. **国内平台的「AI 标识」已是硬合规**：闪剪开放平台文档明确按国标 **GB 45438-2025** 写入隐式元数据（Label 1/2/3、ContentProducer、ProduceID、ContentPropagator 等）；Synthesia 官网页脚明示按 **EU AI Act 第 50 条**做 AI 生成标识；剪映/闪剪均有训练素材授权说明。**MetaDream 出海需 EU AI Act Art.50 + 国内需 GB 45438-2025，两套元数据都要落库。**
10. **不要把合规审核当成黑盒**：HeyGen 训练失败会回 `training_failed` / `moderation_failed`（例："Please make sure your consent video is under 35s."），且 consent 被拒后 group 状态变 `failed` 可重提；闪剪明确「内容风控导致的失败也返还算力」。**MetaDream 的克隆任务状态机应包含 `pending_consent / in_review / rejected / failed(safety)` 且失败自动退额度。**

---

## 1 平台对比总表

| 产品 | 归属 | 形象克隆 | 音色克隆 | 情感表达 | API | 定价（抓取 2026-12-14） | 合规机制 | 来源 |
|---|---|---|---|---|---|---|---|---|
| **HeyGen** | HeyGen（洛杉矶） | 数字孪生视频 15–600s；photo avatar 单图；Avatar IV/V 任意图动画；Avatar 6 直图/视频+音频 | Instant（秒级、Free 20 次/24h）；Professional（≥20 分钟、1–10 文件、Pro 含 1 slot） | TTS audio tags（public/instant 音色）+ expressiveness_boost 0–1；motion_prompt 控手势;Avatar IV expressiveness high/med/low | ✅ developers.heygen.com，REST v3 | Free $0 / Creator $29 / Pro $49 / Business $149+$20/seat；企业定制。Creator 600 credits，单条 30 分钟 | 三级 consent（Webcam 24h 链接 / 预录 ≤35s / indemnity）；photo avatar 免；moderation_failed | [docs](https://developers.heygen.com/docs/avatar-consent) · [pricing](https://www.heygen.com/pricing) |
| **Synthesia** | Synthesia（伦敦） | 个人形象：照片（Express-2，分钟级）或视频（1–5 分钟单镜连续素材，24h，多机位仅限官方库存）；Studio 形象（绿幕，加价 $1,000/年，至多 10 天） | 个人形象流程内可选克隆；独立音色克隆 | 形象按脚本生成表情/口型；肢体中性；B-roll 动作每素材 230 credits；无公开情绪参数数字 | ✅ AI Video Assistant API、Interactive Avatars API（$0.10/0.20 min）、Dubbing API（$0.40/0.80 min） | Basic $0（10 分钟/月，3 分钟 Syren 上限，9 形象，3 个人形象）；Starter $19（$14 年，1250 credits）；Pro $89（年 $59，6000 credits）；Team $99（年 $79）；Enterprise | consent **现场录像**、不可上传预录；与素材同一人；个人照片形象仅付费档 | [personal avatar](https://docs.synthesia.io/docs/personal-avatars) · [API pricing](https://www.synthesia.io/api-pricing) |
| **D-ID** | D-ID（特拉维夫/特拉华） | Express Avatar（上传视频）、Premium+、Studio Avatar；V2 photo avatar；V3 Pro / V3 Instant / V4 Expressive | Clone Voice API（需朗读所有权声明句，多语言文本内置） | V4 Expressive：`sentiment_id` 情绪枚举，每个情绪自带语音配置 | ✅ docs.d-id.com，`POST /expressives`、`/videos`、`/voices`、consent 系列 | 官方价格页 JS 渲染未取到；第三方（talking-avatar.dev，2026-10-30 核价）称 $18–297、$0.35–0.56/min，待核实 | Express Avatar API 需 `consent_id`（有效的 consent 视频）；Clone Voice 需同意条款声明；Trust Center | [V4 文档](https://docs.d-id.com/docs/v4-expressive-avatar-quickstart) · [Clone Voice](https://docs.d-id.com/reference/clonevoice) |
| **Captions (Mirage)** | Captions AI | 未核实（mirage.captions.ai TLS 握手失败） | 未核实 | 未核实 | 未核实 | 未核实 | 未核实 | 抓取失败，**未公开（本次未获取）** |
| **Tavus** | Tavus（旧金山） | Replica：1 分钟视频训练（含定制声音模型）；Phoenix-4 要求 30s 说话 + 30s 静镜一条连续镜头；Phoenix-3 仅视频、4/4.5 可用图 | Replica 含声音模型；另有 image-based faces 的 voices 文档 | Phoenix-4/4.5 表情（喜、怒、哀等）默认开启、**无参数**；配合 Raven-1 感知 + Sparrow-2 对话 | ✅ docs.tavus.io（Create Face / PAL / CVI） | Free $0（25 分钟 CVI、5 分钟视频、25 库存 replica）；Starter $59（3 次 replica/月、100 分钟 CVI、10 分钟视频、超量 $0.37/min、$1/min、额外 $65/个）；Growth $397（1250 分钟、100 分钟视频、$0.32/$0.90、额外 $40）；Enterprise | 「White-labeled Replica consent」：可换品牌名替换 consent 脚本中的 Tavus 品牌；Create Face API | [pricing](https://www.tavus.io/pricing) · [Phoenix-4 要求](https://docs.tavus.io/sections/faces/phoenix-4-video-requirements) · [情绪](https://docs.tavus.io/sections/conversational-video-interface/quickstart/emotional-expression) |
| **ElevenLabs** | ElevenLabs | —（不做数字人） | IVC：推荐 1–2 分钟、少于 2 分钟可用；PVC：≥30 分钟、建议 2–3 小时、微调 3–6 小时、Creator 档起、slots 1/3/10 | v3 audio tags（`[excited]` 等）；稳定度/相似度/风格系数；Voice Design 文本造音色 | ✅ 最完整 voices API：list/get/edit/delete、IVC、PVC create/train/samples、verification captcha/request、voices collections、shared voices | Free 10k credits；Starter $6（$5 年）；Creator $22（$18.33）；Pro $99（$82.5）；Scale $299；Business $990。模型：v4 1000 credits/min、v3 5000 credits/≈5 分钟、Flash v2.5 40k/≈40 分钟、Multilingual v2 10k/≈10 分钟 | PVC **只能克隆自己**、逐人验证、失败 24h 后可重试；voice captcha；Terms 与 AI Safety 责任在用户 | [pricing](https://elevenlabs.io/pricing) · [voice cloning](https://elevenlabs.io/docs/product-guides/voices/voice-cloning) · [models](https://elevenlabs.io/docs/models) |
| **PlayHT** | PlayAI（业界报道已被 Meta 收购，未从官网核实） | 未核实 | 未核实 | 未核实 | docs.play.ht 返回 "Not Yet Active" | 未核实（play.ht TLS 失败） | 未核实 | **本次未获取** |
| **Resemble AI** | Resemble AI | 未在首页突出；已转「检测/水印/身份」 | 页面主推 deepfake detection、C2PA 水印、Identity registration、Agent detection | 未核实 | 有 detection/watermark API | Flex $0 按量；Team $350/月（年 $280，5 seats）；Business $1,000/月（年 $800，20 seats，SSO）；克隆单价格未在定价页出现 | **水印与来源（C2PA）声明、声音身份注册**是国内产品值得借鉴的「音色溯源」路线 | [pricing](https://www.resemble.ai/pricing/) |
| **Argil** | Argil | 支持克隆自己（首页「Filming you in the corner」）；更多未核实 | 成员声音（Brivael Voice / Pro）；克隆样本量未公开 | 未核实 | 未核实（首页无 API 字样） | 定价页 SPA；FAQ：credits 按月刷新不滚存、可买永不过期的 pay-as-you-go、年付一次付按月刷新 | 未核实 | [argil.ai](https://www.argil.ai/) |
| **Creatify** | Creatify | 1,500+ 演员 / 自定义 avatar；Ad Clone（URL 复刻） | 未核实，声音库随演员 | 未核实 | ✅ API、MCP | Standard $15→$10/月（55 credits、视频 ≤2 分钟、同时 1 个生成任务）；Pro $55→$27/月（280 credits、视频 ≤10 分钟）；年付至多 -50% | 未核实 | [定价](https://creatify.ai/pricing) |
| **Higgsfield** | Higgsfield AI | 定位 AI 创意套件（Image / Video / Audio / MCP / Agentic Studios），**未见专用数字人克隆产品** | 未核实 | 未核实 | 有 MCP | 促销页「Up to 70% OFF」；具体档位未核实 | 未核实 | [higgsfield.ai](https://higgsfield.ai/) |
| **闪剪 shanjian** | 深圳市趣推科技 | 上传 30s 视频 1:1 复刻形象+声音、无限定制；极速克隆 5–60s（0 算力）；专业 30–120s（1–6h，500 算力）；图生数字人（200 算力）；专业 4K 800 算力 | V1/V2/V3 5–120s（0 算力）；S1/S3 10–120s（500 算力）；≤10MB | 未见情绪参数；TTS 按语种；多语种 1000+ 公共数字人、500+ 公共配音 | ✅ openapi-doc.shanjian.tv，Bearer appKey，任务回调 | 试用资源包 ¥698/1 月/并发 3/10,000 算力；口播 0.75 算力/秒起；企业版商务；会员（博客口径）基础 ¥119/月 年 ¥988、标准 ¥479/月 年 ¥3,988 | **授权视频读指定词、同一人、<2 分钟、<500MB**；图生也需授权；GB 45438-2025 元数据 | [API 定价](https://openapi-doc.shanjian.tv/7324436m0) · [博客定价](https://www.shanjian.tv/ziyuan/blog/news-80/) |
| **硅基智能 Duix** | 硅基智能 | 数字人训练 API（提交视频+回调）；直播实时有直播 API/SDK | 未核实（文档索引有训练、AIGC 合成、虚拟直播、对话交互） | 未核实 | ✅ duix.guiji.cn（appId/appSecret → JWT HMAC256；训练提交/回调；实时并发与会话管理） | 未公开（需商务开户）；华为云商店有「硅基数字人」商品页 | 开户与商务合作前置；未核实 consent 细则 | [API](https://duix.guiji.cn/document/server-api/duix-open-api.html) · [训练 API](https://duix.guiji.cn/document/training/) |
| **腾讯智影** | 腾讯 | 未核实（zhiying.qq.com TLS 失败） | 未核实 | 未核实 | 未核实 | 未核实 | 未核实 | **本次未获取** |
| **火山引擎 / 豆包语音 / 即梦** | 字节跳动 | 即梦数字人**未核实**；火山引擎文档为 SPA，只取到目录 | 豆包语音有「声音复刻」：V3 接口/SDK、音色注册、查询、升级；耗材「音色下单/续费」；seed-tts 支持模型 seed-tts-1.1 | TTS 支持 SSML（text_type=ssml）；silence_duration 等参数；跨语种前端 zh/en/ja/es-mx/id/pt-br | ✅ openspeech.bytedance.com（appid+access_token），V1 HTTP/WS、V3 流式 | 价格页 SPA 未取到官方数字（**未核实**） | 未核实 | [豆包语音文档](https://www.volcengine.com/docs/6561/1257584) |
| **剪映数字人** | 字节跳动 | 真人克隆：口播视频 **2.5–3.5 分钟**、MP4/MOV、720p–4K、<1GB；照片可生成虚拟/卡通形象；背景会一起被克隆 | 与形象一起克隆（克隆即含声音）；「可商用」音色筛选 | 未见情绪参数 | 未公开 | SVIP（国内）含 1 次免费定制；合成按积分时长；定制生效永久，15 天内 1 次免费重做 | **授权视频须严格按指定文本由同一人朗读**；商用需自判；可商用音色筛选 | [官方介绍](https://lf26-cdn-tos.draftstatic.com/obj/ies-hotsoon-draft/_capcut/df8db014-09f7-4055-96eb-3704c6de9c18.html) |
| **万兴播爆 Virbo** | 万兴科技 | 未核实细节 | 未核实 | — | 未核实 | 未核实 | 未核实 | [virbo.wondershare.cn](https://virbo.wondershare.cn/)（只取到首页能力描述） |
| **蝉镜 Chanjing** | 蝉镜（蝉妈妈系） | 2D 定制、4K 定制；开放 API 视频合成 | 声音克隆/合成 | 未核实 | ✅ mcp.chanjing.cc（API、MCP、批量、团队） | 基础版折算 **¥78/月**（2000 蝉豆、批量 5、1080p、保留 180 天、2D 定制无限次、4K 定制 1 次、声音克隆/合成 10 次/月）；专业版 **¥666/月**（20,000 蝉豆、批量 10、4K、保留 3 年、API 处理数提升）；企业版 10 子账号、10 万蝉豆/月 | 未核实（官方未取到） | [会员权益](https://mcp.chanjing.cc/help-center/billing/membership-plans-and-benefits) · [智库对比](https://www.chanjing.cc/docs/ai-digital-human-guide/1464.html) |
| **百度智能云数字员工** | 百度 | 2D 精品克隆、2D 极速克隆、3D 文生形象、AI 主播 | 音色克隆（单独售卖） | 未核实 | 有（文档含「极速克隆拍摄须知」「克隆协议」） | 视频月度 ¥699/120 分钟；视频年度 ¥7,999/1500 分钟；直播月度 ¥4,999；直播年度 ¥58,999；超级尊享月 ¥7,999/年 ¥75,999；2D 精品克隆包 ¥3,000/个；**音色克隆 ¥1,000/个**；3D 人像 ¥4,999/个；时长拓展 ¥6/分钟 | 有独立的《克隆协议》《平台协议》《隐私协议》（内容未细读） | [产品定价](https://cloud.baidu.com/doc/AI_DH_CLOUD/s/5lx39eeh9) |
| **魔珐 / 有言** | 魔珐科技 | 3D 数字人：3,000+ 好莱坞级 3D 形象，可改五官/发型/妆容/服饰 | 未核实 | 未核实 | 未核实 | 订阅制 + 资源广场；数字未取到 | 未核实 | [youyan3d.com](https://youyan3d.com/) |
| **小冰** | 小冰公司 | 未核实（xiaoice.com 抓取为空） | 未核实 | 未核实 | 未核实 | 未核实 | 未核实 | **本次未获取** |
| **商汤如影** | 商汤科技 | 未核实（sensetime.com 产品页 500） | 未核实 | 未核实 | 未核实 | 未核实 | 未核实 | **本次未获取** |
| **讯飞智作** | 科大讯飞 | 支持上传照片/视频创建专属数字人；「上传音频/图/视频快速定制 AI 资产」 | 有「声音定制」入口；样本要求未公开 | 未核实 | 企业级方案含 API 集成 | 未在页面取到数字 | 未核实 | [peiyin.xunfei.cn](https://peiyin.xunfei.cn/) |
| **MiniMax（补充）** | MiniMax | —（语音为主） | **快速复刻**：mp3/m4a/wav，**10 秒–5 分钟**，≤20MB；需个人/企业认证；7 天未调用自动删除；另有「音色设计」（文本造音色） | 未在本次页面核实 | ✅ platform.minimaxi.com；上传复刻音频、上传示例音频、clone、音色管理（查询/删除） | 未取到单价（价格页未抓）；官方有「音色复刻抽卡」工具 | 需实名/企业认证 | [快速复刻](https://platform.minimaxi.com/docs/guides/speech-voice-clone) |

---

## 2 逐平台要点

### 2.1 HeyGen（海外标杆）
- **形象对象模型**：`avatar group`（角色/人）+ `looks`（服装/姿态/风格）；视频里传 `look_id` 作 `avatar_id`。group 上有 `default_voice_id`、`consent_status`（pending/accepted/rejected/null）、`status`（private: pending_consent/completed/failed）。
- **创建**：`POST /v3/avatars {"type":"digital_twin","name","file":{url|asset_id|base64}}`；可带 `avatar_group_id` 把新 look 并入已有角色（必须同一人，consent 跟 group 走）。素材 15–600 秒（推荐 ~2 分钟）、长边 ≥640px 且 ≤4096px（推荐 1080p）、mp4/webm、单人正对镜头、音频清晰；URL 输入 ≤32MB、base64 ≤16MB，推荐直传 `POST /v3/assets`（视频 ≤200MB）；训练几分钟；webhook `instant_avatar.success/fail`；错误码 `training_failed` / `moderation_failed`。**建数字孪生会自动从训练素材克隆一个声音**（`default_voice_id`），删除形象不会自动删声音。
- **Photo Avatar**：`POST /v3/avatars {"type":"photo"}`，单张正面照；不走 consent（`consent_status` 为 null，责任在用户）；Free 3 张、付费无限。任意图动画（`type: image`）走 Avatar IV，同样免注册。
- **引擎**：Avatar IV（`avatar_iv`，支持 digital_twin / studio / photo / image / prompt，独占 `motion_prompt` 自然语言控肢体手势，`expressiveness` high/medium/low）；Avatar V（`avatar_v`，最高保真、按 look opt-in，可传 `reference_look_id`、`more_blinking`）；Avatar 6 / 6 Turbo（`heygen-avatar-6`，图/视频+音频直出，1080p/2K，`motion_prompt`、`motion_expressiveness`，turbo 2.5× 快、2× 费率）；Avatar Lipsync。
- **声音**：instant voice clone（一段录音、秒级 ready、无 slot、预览期免费；Free 20 次/滚动 24h）；professional voice clone（1–10 个文件、同一说话人、总时长 ≥20 分钟、需 slot；Pro 档每月含 1 个，价值 $29/mo）；`GET /v3/models/audio/voices?type=public|private`；`DELETE /v3/models/audio/voices/{voice_id}`；`similarity` medium/high/extra_high/max；发音字典（IPA）、品牌词表。
- **表现力**：TTS 文本内嵌方括号英文 audio tags（`[excited] [sad] [whispers] [laughs]`，四类：情绪/表达/声学事件/场景），仅 public & instant 音色（heygen-voice-1 / turbo）支持，**Professional 音色不支持**；`expressiveness_boost` 0–1 默认 1.0；`<break>` 在 instant 文档会报 invalid_parameter。
- **时长/并发**：Free 单条 1 分钟；Creator/Pro 30 分钟；Business 60 分钟；Enterprise 不限。视频并发：PAYG 10、Enterprise 20（可 opt-in burst +50/工作流，1.5× 计费）；TTS 30 次/分；超限 429 + `Retry-After`。175+ 语言；filler-word-removal $0.01/秒（1 分钟起）；video-translate 批量一次 100 条；视频翻译 175+ 语言。
- **定价**（2026-12-14 官方页）：Free $0（3 条/月、水印）；Creator $29（年 $24，600 credits，1080p 去品牌，175 语言，30 分钟，HeyGen Voice 10 小时）；Pro $49（1,000 credits，Avatar 6 Pro、PVC 1 个、4K、16+ 小时）；Business $149（1,500 credits，60 分钟、2× Pro 并发、5 个定制形象、SAML/SSO、$20/seat/月）；Enterprise 定制。Free 表里 Voice Cloning 写「1 voice clone」，比较表里 Creator「Expanded usage」、Pro「Maximum usage」（两处口径不一致，以页面为准）。
- **consent 三级**：L1 Webcam，`POST /v3/avatars/{group_id}/consent`（可带 `reroute_url`），返回 consent 页链接，**24 小时有效**，过期重调；`pending → accepted / rejected`。L2 企业预录 consent 视频（`{"type":"url"}` 或 `asset_id`），**<35 秒**、单人脸、音频清晰、任意语言、需读推荐声明、与训练素材同一人。L3 企业签 indemnity 免 consent。被拒 → group `failed`（`moderation_failed`，示例：「Please make sure your consent video is under 35s.」）可重提；审核中或已通过再调返回 400；建议带 `Idempotency-Key`。
- **管理台**：Avatar 页按 `ownership=public|private`、`avatar_type`、`tags`（business/casual/female…）、`supported_api_engines` 过滤，look 有 `preview_image_url`、`preview_video_url`；Voices 列表 `type=public|private`；Folders API 组织视频；PATCH 改 `default_voice_id`；DELETE 删 group 及 looks（保留源素材与声音）。定价页功能表：Motion/Gesture Control Free 3 次/月、Creator 20 次/月；Tag and assign tasks、Role controls、Content access controls、Granular content access controls 在付费/Enterprise。

### 2.2 Synthesia
- **形象**：`+ Create avatar` 三种入口——Personal Avatar（真人）、Upload Studio Avatar（付费加购）、Avatar Builder（即将推出）。Personal 内又分：**Avatar from Photo（推荐，Express-2，单图，分钟级，可换装/背景/姿态/生成 B-roll，仅付费档）** 与 **Avatar from Video（Legacy，24 小时出，单机位，复用原始动作）**；支持「Request from colleague」让没有账号的同事授权创建。
- **视频素材要求**：1–5 分钟、**单条连续镜头**（不可多段拼接/剪辑）、webm/mp4/mov、≤2GB、前景只一人；录音时 2–3 句一个小停顿、换话题停 3–5 秒。照片要求：jpg/png ≤250MB、横构图、微笑、半身、露齿更利于口型、单人、光线均匀、背景整洁。
- **consent**：必须**现场录像**（不能用上传的预录 consent），且与素材中同一人；视频流程为 Overview → Create Avatar → Consent → Language 四步；可给 colleague 发请求。
- **音色**：照片形象创建时可选录音/上传样本克隆（可跳过改用库存声音）；视频形象内置克隆；克隆语言约 80+（列表含中文简繁、英语、日、韩、西、葡等）；另有独立 Voice Cloning 入口。
- **Studio 形象**：Express-1 模型、绿幕专业拍摄，**$1,000/年加购**（仅年付），制作至多 10 天；Enterprise 才有全套形象库。
- **定价**：Basic $0（500 credits/月，10 分钟 Studio 视频，9 形象，3 个人形象，3 分钟 Syren 上限，Synthesia 水印）；Starter $19（首月 $9，年 $14，1250 credits，125+ 形象，3 个人形象，去水印，Syren 可 >3 分钟，60 分钟视频上限）；Pro $89（首月 $49，年 $59，6000 credits，180+ 形象，5 个人形象，可加 volume 到 48,000 credits）；Team $99（年 $79，1 付费+2 免费 seats）；Enterprise 定制。Credits 口径：视频 100 credits/分钟、Dubbing 76/分钟、Surveys 350/份；Syren 1 分钟约 1,000–2,000 credits。
- **API 定价**（官方 API pricing 页）：Interactive Avatars **仅头像层 $0.10/分钟**、**全栈（头像+语音+LLM+LiveKit）$0.20/分钟**；Dubbing **$0.40/分钟（仅语音）/ $0.80/分钟（含口型）**；TTS「Synthesia-Live-Voice」$0.02/分钟（coming soon）；API 用量与订阅共用 credit；Enterprise 有 SLA、自定义并发、SSO/SCIM。API 文档 `api.synthesia.io`（无 token 返回 `{"message":"Missing Authentication Token"}`，AWS 网关）。
- **合规**：官网声明「This content was generated using artificial intelligence and is labeled in accordance with EU AI Act Article 50 requirements.」；有 Responsible AI / AI Governance 栏目。

### 2.3 D-ID
- **产品线**：AI Video Generator、AI Avatar Agent、Agentic Videos、V4 Expressive Avatars、V3 Pro（Full-HD）、V3 Instant（自拍视频建 avatar）、V2 Photo Avatar（说话头像）、Studio Avatar、Speaking Portrait、Self-Hosting。
- **V4 Expressive**：`POST https://api.d-id.com/expressives`，body：`avatar_id`、`sentiment_id`、`script:{type:"text",input}`；`GET /expressives/avatars` 列可用头像及其 sentiments；每个 sentiment 自带语音配置（「The video uses the sentiment's configured voice」）；生成 1–5 分钟；轮询 `GET /expressives/{id}` 至 `done` 拿 `result_url`。情绪枚举示例：Professional、Empathetic、Excited、Friendly、Frustrated。
- **Clone Voice**：`POST /voices/clone`（文档含多语言同意声明文本：English "I hereby confirm that the voice recorded is mine, or that I have all the necessary rights…"、Spanish、Portuguese、French、Indonesian 等），即**录音时需朗读所有权声明**；另有 Get Voices / Delete Voice / Clone dictionary（发音词典克隆）。
- **Express Avatar**：`consent_id` 字段为「Unique identifier of a valid consent video」；错误枚举含 `InvalidFileSizeError`、`InvalidFaceError`、`InsufficientCreditsError`；相关 consent 端点：创建 consent、列出用户 consent、查询 consent。
- **定价**：官方 `/pricing/api/` 与 `/pricing/credits/` 为前端渲染/404，未取到数字；第三方价目（talking-avatar.dev，2026-10-30 核价）$18–297 档、$0.35–0.56/min，**未官方核实**。

### 2.4 Tavus
- **形象（Face/Replica）**：`POST /api-reference/faces/create-face`：`model_name` + `train_video_url` **或** `train_image_url`（二者不可同时）；Face Studio 可从照片训练、或用文本 prompt 生成 Phoenix-4.5 face；**"Generate hyperrealistic AI replicas of real-life humans from just a one minute video (includes custom voice model)"**；Phoenix-4 素材：**一条连续镜头，30 秒说话 + 30 秒静止**；Phoenix-3 仅视频；Phoenix-4 拒眼镜/首饰/耳机/长发过肩/重胡须，4.5 不拒。
- **价格**：Free $0（25 分钟 CVI、5 分钟 AI 视频、25 个库存 replica、有 watermark）；Starter $59/月（3 次/月定制训练、100 分钟会话、10 分钟视频、3 并发、超量 CVI $0.37/min（按 6 秒取整）、视频 $1/min、额外 Replica $65/个）；Growth $397/月（7 次、1250 分钟、100 分钟、10 并发、$0.32/min、$0.90/min、$40/个、100+ 库存）；Enterprise 定制。每次会话最低按 30 秒计费。
- **情感**：Phoenix-4/4.5「happiness, sadness, anger」等表情和微表情默认开启，**没有参数可设**（强调把情绪教给 LLM 提示词，如 `tavus-gemma-4`），配 Raven-1 感知与 Sparrow-2 对话流。
- **consent**：定价页写明「White-labeled Replica consent — 可在 replica consent 脚本流程中把 Tavus 品牌替换成你的公司名」，说明存在**可自定义的 consent 脚本流程**；文档内部细节未取到。

### 2.5 ElevenLabs（音色管理的事实标准）
- **两档克隆**：IVC（Instant Voice Cloning）「少于 2 分钟可用」、推荐 1–2 分钟、**超过 3 分钟收益极小甚至有害**；应用内上传每文件 ≥5 秒、合计 ≥10 秒；示例要求无混响无底噪、语气多样。PVC：最低 30 分钟、建议 2–3 小时（指南处写 30–180 分钟）、样本数量无关紧要、微调 3–6 小时、可更久；slots：Creator/Pro 各 1、Scale 3、Business 10、Enterprise 自定义；降级到 Creator 以下 PVC 保留但不可用。
- **验证**：PVC 创建后需 voice verification（captcha 图像 + 朗读校验）；「For now, we only allow you to clone your own voice」「甚至经对方同意也不能克隆别人声音」；失败后等 24 小时重试；验证也承认无法 100% 证明录音归属，责任在用户条款。API：`GET /v1/voices/pvc/{voice_id}/captcha` 取图、`POST /v1/voices/pvc/{voice_id}/verification`（multipart：files + extra_text）提交、以及 Request/Verify PVC verification captcha 端点。
- **voices API 全览**：List/Get/Edit/Delete voices、Edit/Get default voice settings、Create IVC、Get/Delete voice sample、Create/Update/Train PVC、PVC sample audio/waveform、speaker separation、List shared voices、Add shared voice、List similar voices、**Voice Collections（List/Create/Get/Delete/Update/Add Voice/Remove Voice）**、Get Voice Accents；开放 OpenAPI JSON/YAML；多区域：api / api.us / api.eu.residency / api.in.residency / api.sg.residency。
- **模型/价格**：Free 10k credits（含 TTS/STT/SFX/Voice Design/Music）；Starter $6（年 $5）30k credits + **Instant Voice Cloning + 商用许可**；Creator $22（年 $18.33）121k credits + **Professional Voice Cloning**；Pro $99（年 $82.5）600k credits + 44.1kHz PCM API；Scale $299（年 $249.17）1.8M credits + 3 workspace seats + 3 PVC；Business $990（年 $825）6M credits + 10 PVC + 10 seats + 低至 5¢/分钟 TTS；Enterprise 定制。模型 credit：eleven_v4 100,000 ≈ 100 分钟；eleven_v3 5,000 ≈ 5 分钟；flash_v2_5 40,000 ≈ 40 分钟；multilingual_v2 10,000 ≈ 10 分钟。v3 有 audio tags 精细控制。

### 2.6 Resemble AI
- 官网已明显转向**语音安全/取证**：Real-time deepfake detection、Intelligence、**Watermarking & Provenance / C2PA**、**Identity registration（Enroll and authenticate a voice）**、Meetings protection、Agent detection、Chrome 扩展、RAD-S1、DETECT-World、PerTh 多模态水印。
- 定价：Flex $0 按量 credits；Team $350/月（年 $280，省 $840/年，5 seats）；Business $1,000/月（年 $800，20 seats，SSO）。克隆单价的公开信息未在定价页体现（**未公开**）。
- **产品启示**：它把「声音身份注册 + 生成溯源水印」做成了独立产品线，适合 MetaDream 做「我的音色所有权证书 + 导出文件 C2PA/水印」。

### 2.7 其他海外
- **Creatify**：1,500+ 演员与自定义 avatar；Ad Clone（贴 URL 复刻广告）、Playable ads、Model Playground 120+ 模型、Ad Launcher（Meta/Google/TikTok 等）、Trending Ads Library 10M+、API & MCP。Standard 促销 $10/月（55 credits，单条 ≤2 分钟，同时只能 1 个生成任务，水印可去，credits 滚存 1 个月）；Pro 促销 $27/月（280 credits，单条 ≤10 分钟，100+ premium models）；Ultra 更高；年付至多 -50%。
- **Argil**：定位「Article to video / You are the media now」，AI 自动把文章切片成镜头 + 配音 + 字幕（演示：121 词→38.2 秒，12 个镜头，用时 1 分 04 秒出片）；首页演示有本人出镜（克隆自己）；「Character / Voice（Brivael Pro）/ Format 9:16 / Resolution 1080p」。定价页 SPA 未取到档位；FAQ 明示：计划内 credits 每月刷新不滚存、可买永不过期的按量包、年付一次付但按月刷新。
- **Higgsfield**：定位 AI 创意套件（Image、Video、Audio、MCP、Agentic Studios、Arena、Community Contests），面向营销内容，**未见数字人克隆/音色克隆专线**（未核实）。
- **Captions (Mirage)**：多次抓取 TLS 握手失败，**未核实**。
- **PlayHT**：play.ht TLS 失败、docs.play.ht 显示 "Not Yet Active"（项目未激活），**未核实**（业界报道已被 Meta 收购）。

### 2.8 国内平台
- **闪剪**：官方口径「上传 30 秒视频，1:1 复刻形象与声音，无限定制」、图生数字人（一张图片）、1000+ 公共数字人、500+ 公共配音；有 App、PC、小程序 OEM、开放平台 API、Agent、B 端「闪剪智播」。会员（blog，2026-08-18）：基础月 ¥119、基础年 ¥988（14,400 算力）；标准月 ¥479、标准年 ¥3,988（57,600 算力）；算力按会员周期一次性发放、周期内不清零，会员过期算力清零；会员到期数字人停用、续费恢复。开放平台定价与算力扣费见 §1；**克隆要求**见 §3。任务失败（含内容风控）自动返还算力；素材与 API 按 GB 45438-2025 打 AI 标识元数据。
- **硅基智能 Duix**：文档分 AIGC 视频合成、数字人训练、虚拟直播（中/英直播 API）、直播 SDK（iOS/Android）、对话交互（H5/Android/iOS SDK）、开放 API（含本地版 SDK）。接入需商务开户拿 appId/appSecret；开放 API 用 JWT（HMAC256）自签 token，请求头带 `token`；提供实时并发数查询、实时会话查询、关闭会话、第三方话术对接；训练 API 为「提交训练视频 → 回调」。价格与 consent 细则未公开（**未公开**）。
- **火山引擎 / 豆包语音 / 即梦**：豆包语音文档目录含语音合成大模型 3.0、**声音复刻（音色注册/查询/升级/下单/续费）**、音色设计、单/双向流式合成、异步长文本、SSML 支持；TTS 接口 `seed-tts-1.1` 在复刻场景会放大 prompt 特征；开源 `openspeech.bytedance.com`（appid+access_token）。**即梦数字人、价格页均未取到官方数据（未核实）**。
- **剪映**：见 §1 表；要点：克隆 = 形象+声音一体，授权视频须严格按指定文本同一人朗读；克隆会保留背景（要无背景需纯色背景拍摄后用抠像）；SVIP 含 1 次定制，定制永久有效、15 天内 1 次重做；商用需自判、改音色需选「可商用」音色。
- **腾讯智影**：抓取 TLS 阻断，**未获取**。
- **百度智能云数字员工**：定价见 §1；文档含「形象克隆」「人像拍摄指导」「极速克隆拍摄须知」「克隆协议」「平台协议」「隐私协议」「大陆/海外用户协议」；有 2D 精品/极速、3D、AI 主播、AI 卡片、裂变视频/精编视频/分身视频。**音色克隆 ¥1,000/个**是国内少见的明码标价。
- **蝉镜**：见 §1；开放平台覆盖 API / MCP / 批量 / 团队管理；会员四档（免费/基础/专业/企业），文档明确「视频时长只是估算，按模型/清晰度/数字人类型/AI 功能计耗，提交前看预计消耗」；加豆包只加蝉豆不提权益；专业版才有 4K 与 API 并发提升；企业版 10 子账号、10 万蝉豆/月。
- **魔珐有言**：3D 数字人视频平台、3,000+ 3D 人物（可编辑五官/发型/妆容/服饰）、4 种创作入口（从零/模板/AI 脚本/PPT）、自动生成场景/灯光/人物/运镜、资源广场、付费订阅（价格未取到）。**它是「3D 超写实 + 编排」路线，与 2D 克隆不冲突，适合做差异化对比。**
- **讯飞智作**：讯飞配音（TTS）、数字人视频、AI 视频创作、AIGC 工具箱、资产中心、会员中心；支持上传照片/视频创建专属数字人；企业方案含「更多时长/企业账户/专属数字人定制/API 集成」。样本要求与价格未公开。
- **万兴播爆 Virbo**：定位一站式 AI 视频营销（Agent 对话创作、爆款复刻、模板、AI 带货红人、商品图→真人带货视频、批量多语言）；样本与价格未核实。
- **小冰、商汤如影**：站点抓取为空/500，**未获取**（不做推测）。
- **MiniMax（补充）**：快速复刻 10 秒–5 分钟、≤20MB、mp3/m4a/wav；需个人或企业认证；复刻音色 **7 天内未正式调用会被删除**；有「音色设计」与官方案例「音色复刻抽卡」（一次生成 6 个候选试听再选）；API 有音色列表查询、删除音色。

---

## 3 授权与同意（consent）流程横向对比

| 平台 | 触发条件 | 形式 | 素材要求 | 审核/时效 | 失败处理 | 豁免/特例 |
|---|---|---|---|---|---|---|
| **HeyGen** | 数字孪生（视频/多 look）必做 | L1 Webcam：`POST /v3/avatars/{group_id}/consent` 返回链接；L2 企业预录 consent 视频（url/asset_id）；L3 企业签 indemnity | L2：<35 秒、单人脸、音频清晰、任意语言、读推荐声明、与训练素材同一人 | 链接 **24 小时**有效，过期重取；状态 pending/accepted/rejected；审核中再调 400 | group → `failed`，error `moderation_failed`，可重提；幂等键 | **photo avatar 与任意图动画免 consent**（平台不记录，责任在用户）；L3 合同豁免 |
| **ElevenLabs** | PVC + 验证 | 账户内验证（captcha 图像 + 朗读/录音校验），API：`GET /voices/pvc/{id}/captcha` + `POST /voices/pvc/{id}/verification` | 用与录制样本相同或相近的设备与语气 | 只能克隆**自己**；失败 24 小时后可重试 | 多次失败 → 等 24h 重试或支持工单 | 代克隆不可用；他人可自建已验证 PVC 后用**私有分享链接**共享给你 |
| **Synthesia** | 个人形象（照片或视频） | 页面内**现场录像** consent（不能上传预录） | 与素材同一人；照片形象也要 consent | 审核通过后照片分钟级 / 视频 24h | 未公开 | colleague 请求：他人本人操作 |
| **D-ID** | Express Avatar、Clone Voice | consent 视频 → 得 `consent_id` 绑定到 avatar 创建；Clone Voice 需朗读**声音所有权声明句**（英/西/葡/法/印尼语等内置文本） | 有效 consent 视频；声音声明录音 | 未公开 | 错误枚举 | 照片说话头像路径 |
| **Tavus** | 定制 Replica 训练 | 可白标定制 consent 脚本流程（把 Tavus 品牌换为你的） | 未取到细则 | 未取到 | 未取到 | 库存 Replica 免训练 |
| **闪剪** | 专业/极速形象克隆、图生、S 级声音 | **独立授权视频**：朗读指定授权词（示例「我是xxx(真实姓名),我授权【品牌词】使用视频中的肖像、声音…」） | 授权视频与训练视频同一人、<2 分钟、<500MB；训练视频首秒闭嘴、不遮嘴、侧脸 ≤45°、单人脸、h264/HEVC、10–60fps、1080p ≤1GB 或 2160p ≤2GB | 训练 1–6 小时（专业）/ 首次多 3–5 分钟（极速） | 失败返还算力 | 极速形象/图生仍需授权视频 |
| **剪映** | 真人克隆 | 真人授权视频：**严格按页面指定文本**朗读、与口播视频同一人 | 口播视频 2.5–3.5 分钟、720p–4K、<1GB、MP4/MOV | 未公开 | 15 天内 1 次免费重做 | 照片 → 虚拟/卡通形象 |
| **百度智能云** | 极速克隆/精品克隆 | 有独立《克隆协议》与「极速克隆拍摄须知」 | 未细读 | 未公开 | 未公开 | — |
| **MiniMax** | 快速复刻 | 个人或企业实名认证前置 | 10 秒–5 分钟音频、≤20MB | 7 天未调用自动删除 | 未核实 | — |
| **硅基智能** | 商务开户 | 未公开 | 未公开 | 未公开 | 未公开 | — |

---

## 4 「数字人管理 / 音色管理」的信息架构与交互套路

从四家产品文档能拼出一套高度一致的管理台 IA：

**对象模型（都应是两层，别做一层）**
- **数字人 = 角色（Group/Avatar）→ 外观（Look：服装/姿态/背景/引擎版本）**，HeyGen 是 `avatar group → looks`，Synthesia 是 `Avatar → outfit / space / pose`，剪映是「公共形象 / 定制形象」。视频生成引用的是 Look，而不是角色——这一点决定了「同一张脸换 10 套衣服」的批量能力。
- **音色 = Voice（独立资产）+ 与角色的默认绑定（`default_voice_id`）+ 音色设置（稳定性/相似度/风格/语速）**。ElevenLabs 把 voice settings 做成每音色独立可编辑（`GET/PATCH /v1/voices/{id}/settings`），HeyGen 用 `PATCH /v3/avatars/{group_id}` 改 `default_voice_id`。

**列表页（管理台主线）**
- 顶部 Tab 固定三分：**我的 / 团队共享 / 官方库存**（Synthesia 的 custom / shared / stock；HeyGen 的 `ownership=public|private`）。
- 卡片：缩略图或 `preview_image` + 悬浮播放 `preview_video`/试听音；角标显示类型（照片/视频/3D/直播）、语言、引擎版本、**合规状态**（consent pending/accepted/rejected、训练中、失败原因）。
- 筛选：标签（HeyGen `tags: business/casual/female`）、性别、语言/口音（ElevenLabs accents）、模型能力（`supported_api_engines`：哪些引擎能用）、状态、来源（公共/自建/共享）。
- 批量操作：选择多个 → 批量生成、批量改默认音色、批量导出、批量删除（删除时明确「删除形象不影响已克隆的声音」这类关系提示——HeyGen 的 DELETE 行为）。

**试听 / 预览**
- 音色卡片必有「试听」（HeyGen 参数里有 `demoText`，闪剪 `/v1/voice/train` 用 `demoText` 试听文案；D-ID 用 sentiment 配对试听）；文字改动即时重合成。**MiniMax 抽卡式试听**（一批 6 个候选并列试听 → 选一个保留）是训练期的最佳交互，建议抄。

**音色分组与分享**
- ElevenLabs：**Voice Collections**（多音色分组、增删成员）+ **Shared Voice / Voice Library**（公开分享并获报酬、`Add shared voice` 加到我的音色）+ 私有分享链接（已验证 PVC 分享给协作者）。HeyGen：Folders 管视频、Voice ownership 管可见范围。**共享权限要做三级：私有 / 团队 / 公开市场。**

**权限与协作**
- 企业档共性：工作区、角色控制（admin/editor/viewer）、内容访问控制（HeyGen Enterprise 的 Role controls / Content access controls / SCIM）、成员席位（HeyGen Business $20/seat、Synthesia Team 含 guests、蝉镜企业版 10 子账号、ElevenLabs Scale 3 seats / Business 10 seats）。**席位与并发数是国内「专业版/企业版」两档的主要分水岭（蝉镜 API 并发、HeyGen 2× 并发）。**

**版本 / 重做 / 删除**
- 剪映：定制生效永久 + 15 天内 1 次免费重做（长按形象 → 重新定制）；Synthesia：可重命名、多 look 并到一个 group（同人校验）；HeyGen：同 `avatar_group_id` 加 look（必须同人）、consent 跟 group 走。**版本语义建议：Look 可加（不破坏已有视频引用），角色删除是级联的（先提示影响）。**
- 删除策略提示：ElevenLabs 降级后 PVC 保留但不可用（Creator 以下）；MiniMax 7 天未调用删除（要提示用户「试听后尽快启用」）；闪剪会员到期数字人停用（续费恢复）。**这类「冻结 vs 物理删除」规则要在 UI 上明写。**

**公开市场 / 公共库存**
- 闪剪：1000+ 公共数字人、500+ 公共配音，站内公共人物与声音可商用（基础版起）。
- ElevenLabs：Voice Library（社区共享音色，可筛选 accent、可 add to my voices）。
- Synthesia：stock avatars 按档位数量放（9 / 125+ / 180+）、Enterprise 才全量。
- HeyGen：500–700+ 库存，Photo Avatar 免费 3 张、付费无限。
- 建议 MetaDream：**默认给「公共库（免费/商用授权已清）」+ 自己克隆的库 + 团队库，三者用同一个卡片组件与同一个 Voice ID 引用。**

---

## 5 对 MetaDream Media 的启示

**要抄的（按优先级）**
1. **双层形象模型 + 默认音色绑定**：`avatar_group(id, name, consent_status, default_voice_id, tags)` → `avatar_look(id, type[photo|video|image|3d], preview_url, engine, status)`。生成接口只收 look_id，避免以后「换装/换背景/升引擎」要重录。
2. **克隆任务状态机显式化**：`uploading → sample_check → pending_consent → pending_review → training → ready / rejected(reason) / failed(moderation)`，每个状态对应一个可重试动作与自动退额度规则；失败原因要可读（学 HeyGen 的 `moderation_failed`：「consent 视频超过 35 秒」这类具体句子）。
3. **音色抽卡试听**：克隆时生成 2–6 个候选，并列试听（示例文案用户可改）、选中才保留；未选中的 7 天清掉（借 MiniMax 7 天规则，但要在界面明写倒计时）。
4. **情感 =「情绪预设 + 文本标签 + 强度」三件套**：给每个音色配置一组情绪（默认/开心/兴奋/温柔/严肃/共情/愤怒/低语，借 D-ID sentiment 思路），生成时可选强度 0–1（HeyGen `expressiveness_boost`）并在文案里插 `[excited]` 这类标签（HeyGen/ElevenLabs 已验证）。**Professional 高保真音色要提前告知是否支持标签**（HeyGen 明确 PVC 不支持 tags），避免用户选了贵音色反而不能控情绪。
5. **授权流程三件套**：① 授权视频（读指定词、同一人、≤2 分钟、≤500MB，借闪剪/剪映）；② 文字声明勾选 + 所有权声明句（D-ID 多语言声明）；③ 实名认证（MiniMax）。照片/图生形象可以**免 consent 但必须勾选「我拥有该肖像权」并留记录**（学 HeyGen photo avatar 的取舍）。
6. **音色集合 / 分享 / 权限**：Voice Collections（分组）+ 私有链接 / 团队 / 公开市场三级可见 + 每音色独立的默认参数（语速/稳定性/相似度/情绪）。
7. **AI 标识与溯源**：导出视频写入 GB 45438-2025 隐式元数据（Label、ContentProducer、ProduceID 等），海外路径按 EU AI Act Art.50 声明；后续可加 C2PA/水印（Resemble 路线）。
8. **定价结构**：订阅含额度 + 充值包 + 按件克隆费（百度 2D 精品克隆 ¥3,000、音色 ¥1,000；闪剪专业形象 500 算力、S1/S3 声音 500 算力）；**给「快速克隆」免费/低价引流**（闪剪极速 0 算力、HeyGen instant 免费预览），把专业克隆做成付费门槛。

**要避的坑**
- 别只做一层 avatar：后期多套造型/引擎升级会被迫重构。
- 别把 consent 做成事后补：HeyGen 若 consent 被拒，整个 group 不可用；应先 consent 再开始训练（省成本）。
- 别对「高保真音色」承诺 audio tags 情绪——HeyGen 明确 PVC 不支持。情绪支持矩阵要按音色在 UI 上标出来。
- 别让克隆时长口径含糊：ElevenLabs 的 IVC「>3 分钟反而有害」、闪剪 S1/S3 与 V1–V3 时长门槛不同（5–120s vs 10–120s），要在上传页写「最短–最长–推荐」三段。
- 别忽略「有效期/冻结」规则：会员到期后形象停用（闪剪）、降级后 PVC 不可用（ElevenLabs）、7 天未用删除（MiniMax）。用户最恨的是「花钱买的资产消失了」，需要到期前提醒与续费恢复通道。
- 价格页不要只放一个「起」价：闪剪博客与开放平台两套口径（会员算力 vs API 算力）容易让用户算不清，MetaDream 应给「每分钟估算器」（HeyGen 已在做 `POST /v3/pricing/estimate`，返回 estimated_cost 与 cost_unit）。

**定价参考（换算到「元/条口播」粗略感）**
- 国内 API 最便宜的是闪剪：0.75 算力/秒 无包装口播，算力包价格未公开；以 ¥698/10,000 算力粗算约 ¥0.000052/算力 → 1 分钟口播 ≈ 45 算力 ≈ ¥0.042（这是资源包面值换算，实际加购算力单价需向商务确认，**仅作量级参考**）。
- 百度：视频会员 ¥699/120 分钟 ≈ ¥5.8/分钟（含平台）；时长拓展 ¥6/分钟；音色克隆一次 ¥1,000。
- Synthesia API：$0.10–0.20/分钟（数字人）；$0.40/0.80/分钟（翻译配音）；$0.02/分钟 TTS（coming soon）。
- Tavus：CVI $0.32–0.37/分钟、AI 视频 $0.90–1.00/分钟；ElevenLabs 模型按 credits 换算 ≈ $0.007–0.01/分钟（1000 credits/分钟，$22/121k credits 的 Creator 档）。
- HeyGen：Creator $29/600 credits ≈ $0.048/credit；Pro $49/1000 credits ≈ $0.049/credit；PVC 名义 $29/月。
- 结论：**MetaDream 定价建议「免费试用 30 秒极速形象 + 1 个快速音色」，「Pro ¥99–199/月含 N 分钟合成 + 1 次专业音色克隆」，「企业版按席位 + 并发」；克隆按件标价（专业形象 ¥399–999、专业音色 ¥199–499 的区间，对齐国内 ¥1,000 上限但更亲民）。**

---

## 6 参考链接汇总

**官方文档 / 定价**
- HeyGen 文档索引：https://developers.heygen.com/docs/llms.txt ；consent：https://developers.heygen.com/docs/avatar-consent ；avatars：https://developers.heygen.com/docs/avatars ；avatar looks：https://developers.heygen.com/docs/avatar-looks ；create avatar：https://developers.heygen.com/docs/create-avatar ；models avatar IV：https://developers.heygen.com/docs/models-avatar-iv ；Avatar 6：https://developers.heygen.com/docs/models_avatar-6 ；voices overview：https://developers.heygen.com/docs/voices_overview ；instant clone：https://developers.heygen.com/docs/voices_heygen-voice-instant-clone ；professional clone：https://developers.heygen.com/docs/voices_professional-voice-clone ；usage limits：https://developers.heygen.com/docs/usage-limits ；pricing：https://www.heygen.com/pricing
- Synthesia 个人形象：https://docs.synthesia.io/docs/personal-avatars ；Studio 形象：https://docs.synthesia.io/docs/studio-avatars ；音色：https://docs.synthesia.io/docs/custom-voices ；形象管理：https://docs.synthesia.io/docs/synthesia-avatars ；定价：https://www.synthesia.io/pricing ；API 定价：https://www.synthesia.io/api-pricing
- D-ID 文档索引：https://docs.d-id.com/llms.txt ；V4 Expressive：https://docs.d-id.com/docs/v4-expressive-avatar-quickstart ；Clone Voice：https://docs.d-id.com/reference/clonevoice ；Express Avatar：https://docs.d-id.com/reference/create-express-avatar ；定价：https://www.d-id.com/pricing/api/
- Tavus 定价：https://www.tavus.io/pricing ；Phoenix-4 要求：https://docs.tavus.io/sections/faces/phoenix-4-video-requirements ；训练路径：https://docs.tavus.io/sections/faces/which-training-path ；情绪控制：https://docs.tavus.io/sections/conversational-video-interface/quickstart/emotional-expression ；Create Face：https://docs.tavus.io/api-reference/faces/create-face
- ElevenLabs 定价：https://elevenlabs.io/pricing ；模型：https://elevenlabs.io/docs/models ；音色克隆总览：https://elevenlabs.io/docs/product-guides/voices/voice-cloning ；IVC：https://elevenlabs.io/docs/product-guides/voices/voice-cloning/instant-voice-cloning ；PVC：https://elevenlabs.io/docs/product-guides/voices/voice-cloning/professional-voice-cloning ；voices API 索引：https://elevenlabs.io/docs/api-reference/voices/llms.txt ；OpenAPI：https://elevenlabs.io/docs/openapi.json
- Resemble 定价：https://www.resemble.ai/pricing/ ；Creatify 定价：https://creatify.ai/pricing ；Argil：https://www.argil.ai/ ；Higgsfield：https://higgsfield.ai/

**国内**
- 闪剪开放平台定价：https://openapi-doc.shanjian.tv/7324436m0 ；闪剪开放平台文档：https://openapi-doc.shanjian.tv/ ；闪剪 API 文档 v2：https://openapi-doc.shanjian.tv/9748531m0 ；会员套餐博客（2026-08-18）：https://www.shanjian.tv/ziyuan/blog/news-80/ ；闪剪官网：https://www.shanjian.tv/
- 硅基智能 Duix 开放 API：https://duix.guiji.cn/document/server-api/duix-open-api.html ；数字人训练 API：https://duix.guiji.cn/document/training/
- 剪映数字人官方说明：https://lf26-cdn-tos.draftstatic.com/obj/ies-hotsoon-draft/_capcut/df8db014-09f7-4055-96eb-3704c6de9c18.html
- 火山引擎豆包语音（声音复刻/TTS）：https://www.volcengine.com/docs/6561/1257584 ；声音复刻 V3：https://www.volcengine.com/docs/6561/1354868
- 百度智能云数字员工定价：https://cloud.baidu.com/doc/AI_DH_CLOUD/s/5lx39eeh9
- 蝉镜会员权益：https://mcp.chanjing.cc/help-center/billing/membership-plans-and-benefits ；蝉镜智库对比：https://www.chanjing.cc/docs/ai-digital-human-guide/1464.html
- 魔珐有言：https://youyan3d.com/ ；讯飞智作：https://peiyin.xunfei.cn/ ；万兴播爆：https://virbo.wondershare.cn/
- MiniMax 快速复刻：https://platform.minimaxi.com/docs/guides/speech-voice-clone ；音色 API：https://platform.minimaxi.com/docs/api-reference/voice-cloning-clone ；抽卡工具：https://platform.minimaxi.com/docs/solutions/voice-id-lucky-draw

**未获取 / 待补（TLS 失败或 SPA / CSV 空）**
- Captions (Mirage)、PlayHT、腾讯智影、商汤如影、小冰、即梦数字人、火山引擎价格页、D-ID 官方价格数字。
