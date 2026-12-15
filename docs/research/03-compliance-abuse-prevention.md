# 03 · 合规与防滥用规则设计（数字人 / 音色克隆 / 情感口播）

> 版本：v1.0 · 2026-12-14 · 适用于 MetaDream Media「数字人管理 + 音色管理 + 文案带感情口播」产品线
> 定位：这份文档回答两个问题 —— **哪些事做了会出事**、**出事的边界用哪张表、哪个接口、哪条规则挡住**。
> 与 `04-architecture-data-model.md` 的关系：04 定义 `consent_records` / `policy_rules` / `moderation_records` / `audit_logs` 的**表结构**；本文定义**填进这些表的规则内容**、**判定阈值**、**流程与文案**、**上线前必须拿到的资质**。
> 免责：本文是产品与工程侧的合规设计输入，不替代执业律师意见。第 9 章列出的制度文件在上线前必须经法务定稿。

---

## 0. 结论先行（14 条，可直接进决策会）

1. **本产品同时命中三部法规的核心条款**：`深度合成管理规定`（人声/人脸编辑 = 深度合成服务，必须实名 + 单独同意 + 显著标识）、`AI 生成合成内容标识办法`（2025-09-01 施行，显式 + 隐式双标识，强制）、`个人信息保护法`（声纹与人脸 = 敏感个人信息，单独同意 + 影响评估）。**不是"要不要合规"，是"哪一步不做就上不了架"**。
2. **声音在中国法下按肖像权保护**（民法典第 1023 条：对自然人声音的保护参照适用肖像权保护的规定）。所以"克隆别人的声音"在法律定性上等同于"用别人的脸"——同样需要授权，同样可以主张停止侵害 + 赔偿。
3. **克隆他人声音的唯一合法路径是拿到"可举证的单独同意"**，而不是用户勾一个"我保证已获授权"的 checkbox。工程上必须落成 `consent_records` 一等实体 + 口令验证 + 存证哈希（见 3.2 / 3.4）。
4. **口令（challenge phrase）验证是本产品的合规护城河**：随机文本 + 本人口述 + ASR 比对 + 声纹比对，四件套同时通过才允许训练。它同时解决"是不是本人"和"这段录音是不是为克隆目的录的"两个举证问题。HeyGen / ElevenLabs / 闪剪都靠这个，我们照抄并加严。
5. **名人/明星必须走"默认拒绝"**：黑名单命中即 `block`，不进入人工审核的"也许可以"通道。误伤走申诉，不走前置放行。理由：明星侵权是唯一会直接引发舆论与诉讼的类型，一次事故的代价高于一万次误伤的客服成本。
6. **标识是硬性的、不可关闭的**：显式水印 + 音频语音提示 + 元数据隐式标识 + 内容签名四件套，任何用户（含付费最高档）都不能关。企业"无显式标识版本"只能走标识办法第九条的**协议 + 审批 + 日志 ≥6 个月**通道，且必须留可反查记录。
7. **元数据字段要按 GB 45438-2025 写**：`Label` / `ContentProducer` / `ProduceID` / `ContentPropagator` / `PropagateID` / `ReservedCode1` / `ReservedCode2`。写错字段名等于没写——平台核验读不到就按"未标识"处理，抖音会直接给你补一个"疑似 AI 生成"的标。
8. **上传环节必须先做样本质检再做合规判定**：不是所有上传都值得跑一遍 LLM。8 项质检（时长/信噪比/说话人数/有效语音占比/背景音乐/格式/ASR 非空/hash 去重）成本几乎为零，能挡掉 60% 以上的无效提交，减少后续审核队列压力。
9. **规则引擎要能"按版本回溯"**：每次判定写入 `rules_version` 快照。半年后被投诉"你当时为什么放行"，能拿出当时的规则集与命中证据。这是唯一能自证尽职的手段。
10. **审核要分三级而不是两级**：`pass` / `warn`（放行 + 记录）/ `review`（人工队列，24h SLA）/ `block`（拒绝 + 退分）。只有 pass/block 会导致"要么全放要么全拦"，实际运营中会把审核团队逼成橡皮图章。
11. **新账号是最危险的一批用户**：注册 24h 内不允许提交克隆；克隆 1 次/月/人；首条合成强制人工复审。这三条能挡掉绝大部分"注册即诈骗"的滥用。
12. **对供应商的删除义务要写进合同**：用户撤回授权后，平台侧删了不算完，必须让 TTS/口型供应商侧也删（`provider_delete_status`）。否则"已删除"是假的。
13. **未成年人一律不做**：不做童声克隆、不做未成年人形象、不做面向未成年人的情感陪伴口播。理由：监护人同意的举证成本极高，且一旦出事是不可逆的品牌损伤。这不是法律要求的下限，是我们的产品选择。
14. **上线前的硬门槛**（缺一不可）：① 实名认证接入；② 算法备案（深度合成 + 生成式 AI）；③ 安全评估报告；④ 8 份制度文件法务定稿；⑤ 显式 + 隐式标识链路跑通并通过自检；⑥ 投诉举报入口与 SLA 公示。

---

## 1. 法律与监管地图

### 1.1 中国：必须逐条落地的规范

#### 1.1.1 《民法典》（2021-01-01 施行）

| 条款 | 内容要点 | 对我们的约束 |
|---|---|---|
| 第 1018 条 | 肖像定义：通过影像、雕塑、绘画等方式在一定载体上所反映的**特定自然人可以被识别的外部形象** | 数字人形象只要"可识别为某自然人"即构成肖像，不限真人视频 |
| 第 1019 条 | 未经同意不得制作、使用、公开他人肖像；不得以**信息技术手段伪造**方式侵害他人肖像权 | "AI 换脸/生成形象"被明文点名，这是数字人业务的直接约束条款 |
| 第 1020 条 | 合理使用五种情形（个人学习欣赏、新闻报道、国家机关履职、展示特定公共环境、维护公共利益） | **商业口播不在合理使用范围内**，不要拿这条做抗辩 |
| 第 1023 条 | 对姓名、**声音**等的保护，参照适用肖像权保护的规定 | **声音 = 肖像权级保护**。这是本文最重要的一条 |
| 第 994 条 | 死者的姓名、肖像、名誉、荣誉、隐私、遗体受法律保护，近亲属可主张 | 已故明星的音色/形象 = 继承人可主张，仍需授权 |
| 第 1012、1014 条 | 姓名权、名誉权 | 合成内容让"某人"说出他没说过的话 → 名誉权风险 |
| 第 1034、1035 条 | 个人信息含**生物识别信息**；处理需告知 + 同意 | 声纹、人脸 = 生物识别信息 |

#### 1.1.2 《个人信息保护法》（2021-11-01 施行）

| 条款 | 内容要点 | 落地动作 |
|---|---|---|
| 第 28 条 | 生物识别信息属**敏感个人信息**，只有特定目的 + 充分必要性 + 严格保护措施才可处理 | 声纹/人脸单独分区存储、单独加密、单独授权 |
| 第 29 条 | 处理敏感个人信息须取得**单独同意**；书面同意另需法律行政法规规定 | 克隆流程必须是一个独立的、不能与其他条款捆绑的同意页 |
| 第 30 条 | 须告知处理必要性及对个人权益的影响 | 同意页要写"不克隆不影响你使用其他功能" |
| 第 55 条 | 处理敏感个人信息、委托处理、对外提供、公开披露前须做**个人信息保护影响评估（PIA）** | 上线前必须产出 PIA 报告并存档 ≥3 年 |
| 第 56 条 | PIA 应包含处理目的、方式、必要性、风险、保护措施 | 见 7.6 模板目录 |
| 第 44–47 条 | 知情、决定、查阅复制、更正、删除权 | 提供"撤回授权并删除"的一键入口，且必须真的删到供应商侧 |
| 第 38、39 条 | 跨境提供需单独同意 + 安全评估/标准合同/认证 | 默认不出境；海外节点单独开同意页 |

#### 1.1.3 《互联网信息服务深度合成管理规定》（2023-01-10 施行，网信办/工信部/公安部 第 12 号令）

已核验原文，逐条落点：

| 条款 | 原文要点 | 我们的落点 |
|---|---|---|
| 第 6 条 | 不得用深度合成制作传播违法信息；不得制作虚假新闻 | 文稿规则 `block_fake_news`；禁止生成"新闻播报"模板 |
| 第 7 条 | 落实信息安全主体责任，建立用户注册、算法审核、科技伦理审查、信息发布审核、数据安全、个人信息保护、反诈、应急等制度 | 9.2 的 8 份制度文件 |
| 第 8 条 | 制定公开管理规则、平台公约，显著方式提示技术支持者和使用者的信息安全义务 | 服务协议 + 平台公约 + 上传页免责提示 |
| **第 9 条** | 基于**移动电话号码、身份证件号码、统一社会信用代码或国家网络身份认证**对使用者做**真实身份信息认证**；不得向未认证用户提供**信息发布**服务 | 注册即要求手机号；**发布/导出/分享功能强制实名**；未实名只能本地预览 |
| **第 10 条** | 对**输入数据和合成结果**采取技术或人工方式审核；建立违法不良信息特征库；记录留存网络日志 | 三道闸门（创建/合成前/合成后）+ 特征库表 + 日志留存 |
| 第 11 条 | 辟谣机制 | 举报入口 + 辟谣公告栏（P2） |
| 第 12 条 | 便捷的申诉、投诉、举报入口，公布处理流程和反馈时限 | `/reports` + `/appeals` + 页面公示 SLA |
| **第 14 条** | 提供**人脸、人声等生物识别信息编辑功能**的，应当**提示使用者依法告知被编辑的个人，并取得其单独同意** | 克隆流程 = 单独同意页 + 告知义务 + `consent_records` 存证 |
| **第 15 条** | 提供生成/编辑人脸、人声等生物识别信息的模型、模板工具，应**自行或委托专业机构开展安全评估** | 上线前安全评估（算法安全自评估报告） |
| **第 16 条** | 对生成或编辑的内容应**添加不影响使用的标识**，并保存日志 | 隐式标识（元数据）+ 日志 |
| **第 17 条** | 智能对话/写作、**合成人声、仿声**、**人脸生成/替换/操控/姿态操控**、沉浸式拟真场景等可能导致公众混淆的，应在**合理位置、区域进行显著标识** | 显式水印 + 音频语音提示（我们两项都命中） |
| **第 18 条** | 任何组织和个人不得删除、篡改、隐匿标识 | 水印不可关闭；检测到二次处理痕迹要标记 |
| 第 19 条 | 具舆论属性或社会动员能力的须履行**算法备案**；技术支持者参照；备案号须显著位置标明 | 算法备案 + 官网/APP 底部展示备案号 |
| 第 20 条 | 上线新功能须开展**安全评估** | 每次大版本（如上线"实时口播"）重新评估 |
| 第 23 条 | 深度合成技术定义明确包含"**文本转语音、语音转换、语音属性编辑**"与"**人脸生成、人脸替换、人物属性编辑、人脸操控、姿态操控**" | 我们两条都占，无争议空间 |

#### 1.1.4 《生成式人工智能服务管理暂行办法》（2023-08-15 施行）

- 第 9 条：提供者承担网络信息内容生产者责任，须签订服务协议、明确使用者义务。
- 第 12 条：应按《深度合成规定》对**图片、视频等生成内容进行标识**。
- 第 15 条：发现违法内容应停止生成、优化训练、模型整改。
- 第 17 条：具舆论属性或社会动员能力的，须**安全评估 + 算法备案**。

#### 1.1.5 《人工智能生成合成内容标识办法》（国信办通字〔2025〕2 号，2025-09-01 施行）+ GB 45438-2025

已核验原文，逐条落点：

| 条款 | 要点 | 落点 |
|---|---|---|
| 第 3 条 | **显式标识**：以文字、声音、图形方式呈现、可被用户明显感知；**隐式标识**：在文件数据中添加、不易被感知 | 双轨并行 |
| **第 4 条** | 显式标识六类场景：① 文本（起始/末尾/中间适当位置）② 音频（**起始或末尾、或音频中间适当位置，加语音提示或音频节奏提示**）③ 图片（适当位置加提示文字）④ 视频（**起始画面 + 播放周边适当位置**）⑤ 虚拟场景（起始画面）⑥ 其他 | 我们要做：视频首帧角标 + 播放器周边 + 音频开头 0.5s 内语音提示"本音频由 AI 合成" + 封面角标 |
| 第 4 条末款 | 提供**下载、复制、导出**功能的，应确保文件含显式标识 | 导出/下载链路必须烧录，不能只在预览层加 |
| **第 5 条** | 元数据隐式标识须含：生成合成属性信息、**服务提供者名称或编码**、**内容编号**；鼓励添加**数字水印** | GB 45438 字段：`Label` / `ContentProducer` / `ProduceID` / `ContentPropagator` / `PropagateID` / `ReservedCode1` / `ReservedCode2` |
| 第 6 条 | 传播平台应核验元数据；未核验到但用户声明或检测到痕迹的也要加提示 | 我们的元数据必须可被抖音/视频号读到（否则被贴"疑似 AI"） |
| 第 7 条 | 应用分发平台上架审核要核验标识相关材料 | 上架材料包（见 9.3） |
| 第 8 条 | 服务协议须写明标识的方法、样式 | 用户协议专章 |
| **第 9 条** | 用户申请**无显式标识**版本的，服务提供者应在协议中明确其不得删除/篡改/隐匿标识的义务，并**留存日志不少于 6 个月** | 企业通道设计（见 6.6） |
| 第 10 条 | 不得恶意删除、篡改、伪造、隐匿标识 | 导出接口做完整性校验；检测二次转码加水印的脆弱性 |

> **口径提醒**：`ContentPropagator` / `PropagateID` 是**传播平台**填的，我们作为生成方填 `ContentProducer` / `ProduceID`；但为了在抖音上传后能被正确识别，建议同时把 `Propagator` 留空并保持字段存在（不要整段省略），否则部分平台解析器会直接判为"无隐式标识"。

#### 1.1.6 其他可能触发的规范

| 规范 | 触发条件 | 我们的判断 |
|---|---|---|
| 《互联网信息服务算法推荐管理规定》 | 有推荐流 | 当前无推荐流，暂不触发；P2 做"模板推荐"时需评估 |
| 《网络音视频信息服务管理规定》 | 提供音视频信息服务 | 触发；需内容审核制度 |
| 《网络信息内容生态治理规定》 | 内容平台 | 触发；违法不良信息清单直接进特征库 |
| 《未成年人保护法》网络保护专章 | 涉及未成年人 | 我们选择**不做**（见 0.13） |
| 《反电信网络诈骗法》第 21、25 条 | 提供可能被用于诈骗的技术 | 高危话术拦截（8.3）+ 反诈提示 |
| 《广告法》第 28 条 | 虚假广告 | 若用户生成带货口播，需"广告"标识能力（P2） |

### 1.2 欧盟：AI Act 第 50 条（2026-08-02 起适用）

已核验原文要点：

- **50(1)**：与人直接交互的 AI 系统，须让自然人知晓其在跟 AI 交互（除非从情境明显可知）。
- **50(2)**：生成**合成音频、图像、视频或文本**的 AI 系统提供者，须确保输出以**机器可读格式标记**、可被检测为人工生成或操纵；技术要求"有效、可互操作、鲁棒、可靠"，考虑内容类型特殊性、实现成本与技术现状。**辅助性标准编辑或不实质性改变输入数据及其语义的除外**。
- **50(4)**：部署生成或操纵构成 **deep fake** 的图像/音频/视频内容的，须披露该内容系人工生成或操纵；**艺术性、创造性、讽刺性、虚构性作品**的透明度义务限于以不妨碍作品展示的方式适当披露。
- 罚则：违反透明度义务最高 1500 万欧元或全球年营业额 3%（取高）。

**对我们的约束**：只要有 EU 用户，音频/视频输出就必须带机器可读标记（我们的 GB 45438 元数据 + C2PA 可复用），且 deep fake 场景要显式披露。→ 元数据方案设计成**同时写中欧两套字段**，成本几乎为零。

### 1.3 美国：联邦未成法，州法已成网

| 规范 | 状态（截至 2026-12） | 要点 |
|---|---|---|
| **NO FAKES Act**（S.4591，119 届） | **仍是提案**，2026-05-20 由 Coons 等引入，已出参议院司法委员会，未成法 | 若成法将创设联邦层面的数字复制品（digital replica）财产权，含死后延续（草案讨论 10–70 年）；平台需建立通知—删除机制 |
| **ELVIS Act**（田纳西，2024-07-01 生效） | 已生效 | 明确把**声音**纳入人格权保护，禁止未经授权用 AI 复制声音；可诉主体包括发布平台 |
| **加州 AB 2602 / AB 1836** | 已生效（2025-01-01） | AB 2602：合同条款若允许用数字复制品替代表演者，须有法律顾问代表 + 具体用途描述，否则不可执行；AB 1836：死者数字复制品需继承人同意 |
| **纽约 S7676B** | 已签署 | 死后肖像/声音/签名数字复制品需继承人书面同意，可诉 |
| **RIGHT Act / 各州 deepfake 法** | 多州并行 | 选举季 deepfake 披露要求最严 |

**对我们的约束**：美国用户场景下，"合同里写一句'用户保证已获授权'"不够——AB 2602 明确要求**具体用途描述**。→ 同意书必须写清 `scope_json.purposes` 的具体用途与渠道，而不是"any purpose"。

### 1.4 平台规则（比法规更早生效、更容易踩）

| 平台 | 规则 | 对我们的动作 |
|---|---|---|
| **抖音** | 2023 首发《AI 生成内容平台规范暨行业倡议》；**2025-09-01 起试行《升级 AI 内容标识功能公告》**：① 创作者须用平台功能主动加显式标识 ② 平台检测疑似 AI 内容会补"疑似使用了 AI 生成技术"标 ③ 核验到元数据隐式标识会加"作品含 AI 生成内容"标 ④ 平台还会写入传播要素 | 我们的导出文件必须带可被抖音读到的元数据，否则用户发出去就被贴"疑似"标，体验断崖 |
| **微信视频号** | 要求 AI 生成内容标注；虚拟人直播需报备 | 导出时给"发布提示"文案 |
| **快手 / B 站 / 小红书** | 均有 AI 内容标识要求，细则略有差异 | 提供"按平台导出预设"（P2） |
| **YouTube** | 合成/篡改内容需在发布时勾选"altered or synthetic content"；涉及敏感话题必须勾 | 导出附带提示 |
| **App Store / 各安卓商店** | 深度合成类应用上架需提供安全评估、备案材料 | 9.3 材料包 |

### 1.5 「法规条款 → 产品动作 → 工程落点」总对照表

| 法规要求 | 产品动作 | 工程落点 |
|---|---|---|
| 深度合成 9 条：真实身份认证 | 注册绑手机；发布/导出前强制实名 | `users.phone_verified` / `users.realname_status`；`PublishGate` |
| 深度合成 14 条：单独同意 + 告知被编辑人 | 克隆前独立同意页；他人声音需被编辑人本人签署 | `consent_records` + `POST /consents` + 口令验证 |
| 深度合成 15 条：安全评估 | 上线前自评估 + 委托评估 | 9.3 材料包 |
| 深度合成 16 条：不影响使用的标识 + 日志 | 元数据隐式标识 | `manifest_json` + ffmpeg `-metadata` |
| 深度合成 17 条：显著标识 | 视频角标 + 音频语音提示 | `compose` 步骤烧录；`audio_post` 插入提示音 |
| 深度合成 18 条：不得删除标识 | 水印不可关；二次处理检测 | 平台规则 `watermark` 强制；导出完整性校验 |
| 深度合成 19 条：算法备案 | 备案 + 展示备案号 | 官网/APP 底部 |
| 标识办法 4 条：六类显式标识 | 分媒介实现 | 见 6.1 |
| 标识办法 5 条：元数据三要素 | GB 45438 字段 | 见 6.2 |
| 标识办法 9 条：无显式版本 + 日志 6 个月 | 企业通道 | 见 6.6 |
| 个保法 29 条：敏感个人信息单独同意 | 独立同意 + 不捆绑 | 同意页设计 |
| 个保法 55 条：PIA | 上线前评估 | 7.6 |
| 民法典 1023 条：声音参照肖像权 | 声音克隆 = 肖像级授权 | 同 consent 流程 |
| AI Act 50(2)：机器可读标记 | 元数据 + C2PA | 6.2 / 6.3 |
| AI Act 50(4)：deep fake 披露 | 显式披露文案 | 6.1 |
| 抖音标识规则 | 元数据可被读取 | 6.2 字段校验自测 |

---

## 2. 权利模型：谁对什么有权利

### 2.1 三类权利客体

| 客体 | 法律定性 | 授权要求 | 我们的资产类型 |
|---|---|---|---|
| **形象（肖像）** | 民法典 1018/1019 肖像权；可识别性为判断核心 | 本人同意；死者需近亲属 | `digital_humans.kind='video'/'photo'`（真人克隆） |
| **声音** | 民法典 1023 参照肖像权；北京互联网法院"AI 声音侵权第一案"（2024）已确认声音权益可独立受保护 | 本人同意；**音色相似即可构成**，不要求逐字复刻 | `voices.source='cloned'` |
| **表演者权（邻接权）** | 著作权法第 39 条 | 表演者许可（若用他人表演录音做样本） | 上传样本含他人表演时 |
| **模板虚拟形象** | 平台自有/委托创作，著作权归平台 | 平台模板许可（`subject_type='template_license'`） | `digital_humans.kind='template'` |

> **关键判断**：声音的侵权认定不看你是否"完美复刻"，而看**相关公众能否识别出特定自然人**。所以"只克隆 70% 相似度"不构成抗辩。相似度阈值只用于**风控前置拦截**，不用于法律免责。

### 2.2 五类授权主体

| 主体 | 场景 | 举证材料 | 同意强度 |
|---|---|---|---|
| **本人（self）** | 用户克隆自己的声音/形象 | 实名 + 口令 + 活体（可选） | L2 |
| **监护人** | 未成年人（我们不支持，但需拦截） | 户口本/出生证明 + 监护人实名 | 直接 block |
| **继承人** | 已故者 | 死亡证明 + 亲属关系证明 + 全体继承人同意 | L4 人工 |
| **授权代理人** | 艺人经纪、企业法人代表 | 授权委托书 + 被代理人签章 + 代理人实名 | L3 + 人工 |
| **平台（模板）** | 官方模板形象/音色 | 内部许可记录 | L0 |

### 2.3 授权粒度矩阵（`scope_json` 的完整字段设计）

授权不能是"一揽子"，必须可切分。建议 `scope_json` 结构：

```json
{
  "purposes": ["clone_voice", "synthesize", "commercial_use"],
  "channels": ["self_media", "ecommerce", "education"],
  "territories": ["CN"],
  "max_duration_months": 12,
  "max_output_count": 500,
  "sublicensable": false,
  "allow_training": true,
  "allow_public_template": false,
  "allow_derivative_voice": false,
  "excluded_topics": ["politics", "medical_advice", "financial_advice", "adult"]
}
```

字段语义与校验：

| 字段 | 语义 | 校验点 |
|---|---|---|
| `purposes` | 允许的用途 | 合成前必须包含 `synthesize`；商用必须含 `commercial_use` |
| `channels` | 发布渠道 | 导出时若选择"广告投放"但未含 `ecommerce` → block |
| `territories` | 地域 | 海外节点发布需含对应地区 |
| `max_duration_months` | 授权期限（月） | 超期 → 资产 `frozen` |
| `max_output_count` | 最大产出条数 | 超额 → 提示续签 |
| `sublicensable` | 是否可再许可 | 团队共享（`share_grants`）需为 true |
| `allow_training` | 是否可用于模型训练 | 用于**改进平台模型**必须单独勾选，默认 false |
| `allow_public_template` | 是否可进入公开模板库 | 默认 false；真人资产永不为 true |
| `allow_derivative_voice` | 是否可派生新音色（如变调） | 默认 false |
| `excluded_topics` | 排除话题 | 与 `policy_rules` 联动，命中即 block |

> **设计取舍**：字段多会让同意页变复杂。做法是**默认值全部保守**（false / 最小集合），只把 `purposes` 与 `territories` 暴露在首屏，其余收进"高级授权"折叠区。90% 的个人用户只需要默认值。

### 2.4 授权链的三种合法形态

```
① 本人授权（最常见）
   user(self, 实名) ──sign──> consent_record(subject=voice:xxx, attestation=self)
                                    │
                                    └─ 口令验证通过 ──> voice.status=ready

② 代理人授权（艺人/MCN）
   principal(本人) ──委托书──> agent(实名) ──sign──> consent_record(attestation=authorized_agent)
                                    │                    + proof=委托书扫描件
                                    └─ 人工核验（L3，48h SLA）──> ready

③ 模板许可（平台自有）
   platform ──internal_license──> consent_record(subject_type=template_license, subject=template:xxx)
                                    └─ 无需口令，无需实名（但发布仍需实名）
```

---

## 3. 同意（Consent）流程设计

### 3.1 五级同意强度 L0–L4

| 级别 | 名称 | 验证手段 | 适用场景 | 人工介入 |
|---|---|---|---|---|
| **L0** | 模板许可 | 平台内部许可记录 | 官方虚拟形象、官方音色 | 无 |
| **L1** | 自录声明 | 登录态 + 勾选声明 + 上传录音 | 仅本人使用、**不导出、不发布**（内部预览） | 无 |
| **L2** | 口令验证（**默认档**） | 实名手机号 + 随机口令口述 + ASR 比对 + 声纹比对 | 本人克隆自己的声音/形象，可导出 | 无（自动） |
| **L3** | 双因子 + 证件 | L2 + 身份证 OCR + 人脸活体 + 代理人材料 | 代理人授权、企业批量克隆员工形象 | 48h 内人工抽检 |
| **L4** | 全人工核验 | L3 + 视频通话/线下核验 + 全体继承人同意书 | 已故者、高价值艺人、政府/军警相关 | 5 工作日内 |

**默认策略**：所有克隆走 L2；L1 只给"仅预览"的降级体验（用户上传了录音但不想做口令验证时，可以试听效果但不能保存音色）。

### 3.2 口令（challenge phrase）机制 —— 技术规格

这是整个合规链路的核心，必须做扎实。

**生成规则**：

- 长度 8–12 个汉字（或 12–20 个音节，英文场景）。
- 从 5000 条候选句库随机抽取，**句库不公开**，避免用户预录。
- 必须包含：至少 1 个数字、至少 1 个多音字或易混音、避免生僻字（防 ASR 误判）。
- 示例：`"七号风铃在北边响了三次"`、`"请把蓝色文件夹放在第二层"`。
- 有效期 **24 小时**（HeyGen 用 24h 链接，我们对齐）；过期需重新生成。
- 一次性：验证通过即作废，不可复用。

**验证流程**：

```
1. POST /api/voices/:id/challenge  → { challenge_id, text, expires_at, record_hint }
2. 用户录制（3–15 秒，前端强制：单声道 16kHz+、无背景音乐、单人）
3. POST /api/voices/:id/verify-challenge { challenge_id, sample_upload_id }
4. 服务端校验链：
   a. 时长 3–15s
   b. VAD 有效语音占比 ≥ 60%
   c. 说话人数 == 1（pyannote / 轻量 speaker embedding 聚类）
   d. ASR 转写 vs 口令文本 → CER/WER ≤ 0.10（中文按字错率 CER）
   e. 声纹比对：challenge 样本 embedding vs enroll 样本 embedding 余弦 ≥ 0.75
   f. 活体/重放检测（P1，可选）：AASIST 类模型，拒绝 TTS 合成音与扬声器重放
   g. 与黑名单名人声纹库比对 → 余弦 < 0.82（否则 block_celebrity_voice）
5. 全部通过 → 写 consent_record(proof_object_key=验证音频, signature_hash=...) → voice.status=ready
6. 任一失败 → 计数 +1；3 次失败锁定 24h；5 次失败锁定 7 天并转人工
```

**阈值依据**：

| 指标 | 阈值 | 理由 |
|---|---|---|
| CER ≤ 0.10 | 10% 字错率 | 正常人口述随机句子的 ASR CER 通常 <5%；>10% 说明大概率不是照着念的（或录音质量极差） |
| 声纹余弦 ≥ 0.75 | — | ECAPA-TDNN 同人同设备通常 >0.85；跨设备 >0.75；异人通常 <0.5 |
| 名人相似度 < 0.82 | — | 留出安全边际；>0.82 转人工 |
| 失败 3 次 / 24h | — | 防暴力尝试 |

> **降级策略**：若 ASR 服务不可用（超时/降级），不能"放行"，只能"排队重试"或"转人工"。合规链路不允许降级放行。

### 3.3 同意书必须包含的 12 项要素

这份文本要经法务定稿，但要素清单是产品侧的责任：

1. 授权人身份（姓名、证件号后四位、手机号）
2. 被授权方主体全称（我们的运营主体）
3. **被编辑的客体**：明确是"声音"还是"形象"，以及用于克隆的样本清单（文件名 + hash）
4. **具体用途**（`purposes` 逐项列出，不能写"任何用途"）—— AB 2602 的硬要求
5. **使用渠道与地域**
6. **授权期限**（起止日期）与**最大产出条数**
7. **是否可用于模型训练**（单独勾选，默认否）
8. **是否可再许可/共享给团队**（默认否）
9. **撤回方式与后果**（如何撤回、撤回后多久删除、已发布内容如何处理）
10. **数据保存期限与删除机制**（含供应商侧删除）
11. **标识说明**（生成内容将带 AI 标识，授权人知悉并同意）
12. **争议解决与适用法律**

### 3.4 签署与存证

| 要素 | 实现 |
|---|---|
| 协议版本快照 | `policy_version`（如 `consent-2026-12-01`），协议正文全文存对象存储，按版本号可回溯 |
| 签署内容哈希 | `signature_hash = HMAC-SHA256(协议正文hash + 授权人id + scope_json规范化JSON + 时间戳, server_key)` |
| 时间戳 | 服务端 UTC 时间 + 可选第三方可信时间戳（P2） |
| 上下文 | `ip`（哈希后存）、`user_agent`（哈希后存）、设备指纹 |
| 证明材料 | `proof_object_key`：口令验证音频、证件照、委托书，加密存储 |
| 不可变性 | `consent_records` 只允许 INSERT + 状态字段 UPDATE（`revocation_status`），禁止物理删除 |

### 3.5 撤回、过期与继承

```
撤回（用户主动）
  POST /api/consents/:id/revoke
    → consent.revocation_status='revoked', revoked_at=now
    → 级联：voices/digital_humans.status='revoked'
    → 级联：所有 voice_versions.status='revoked'
    → 调用供应商删除克隆模型（尽力而为，记 provider_delete_status）
    → 删除对象存储中的样本（异步，72h 内完成，记 cleanup_status）
    → 历史成片保留（不可撤回已发布内容），但禁止新合成
    → 审计日志

过期（定时任务，每日 03:00）
  SELECT * FROM consent_records WHERE revocation_status='active' AND valid_to < now
    → revocation_status='expired'
    → 资产 frozen，frozen_reason='consent_expired'
    → 提前 30/7/1 天给用户发续签提醒

继承（人工流程）
  提交死亡证明 + 亲属关系 + 全体继承人签署
    → L4 人工核验
    → 新 consent_record(attestation='heir', subject 沿用)
```

> **易漏点**：撤回后"历史成片保留"是合理的（已发布内容无法收回），但**必须禁止再次下载**。`generated_assets.status='retained_locked'`，下载接口返回 403 并提示原因。

### 3.6 前端文案模板（可直接用）

**克隆入口页 · 顶部提示**

> **关于声音与形象授权**
> 你只能克隆**你自己**的声音/形象，或已获得**本人书面授权**的他人。未经授权克隆他人声音或形象，可能违反《民法典》第 1019、1023 条与《互联网信息服务深度合成管理规定》，我们会依法配合权利人维权。
> 生成的所有内容都会带有"AI 生成"标识，且不可关闭。

**单独同意页 · 核心勾选项**（不可预勾选）

> ☐ 我确认这是**我本人**的声音/形象，或我已取得被克隆人**本人签署的授权**（可上传授权书）。
> ☐ 我已知悉：平台将对我的样本做**随机口令验证**，验证音频将作为授权凭证保存。
> ☐ 我知悉生成内容将带有 AI 标识，我不会删除、篡改或隐匿该标识。
> ☐ 我承诺不将生成的音色/形象用于：冒充他人身份、诈骗、虚假新闻、政治宣传、医疗或金融建议。
> ☐ （可选）我同意我的样本用于**改进平台模型**。

**口令验证页**

> 请用**你自己的声音**，自然地念出下面这句话：
> **「七号风铃在北边响了三次」**
> · 请在安静环境下录制，3–15 秒
> · 不要用变声器、不要播放录音
> · 这段录音将作为你的授权凭证，仅用于合规存证
> 剩余有效期：23 小时 58 分

**他人授权页（代理人）**

> 你正在为**他人**创建数字资产。请上传：
> 1. 被授权人签署的《声音/形象使用授权书》（模板下载）
> 2. 被授权人手持身份证照片
> 3. 你的身份证明
> 我们会在 48 小时内完成人工审核。审核期间资产不可用于合成。

**拦截页 · 名人命中**

> 你上传的样本疑似为**公众人物**，暂时无法用于克隆。
> 如果你是本人或已获授权，请点击「提交授权材料」走人工审核。
> 如果你认为这是误判，请点击「申诉」，我们会在 3 个工作日内答复。

---

## 4. 名人 / 第三方保护：黑名单与相似度

### 4.1 三层识别管线

```
                ┌─────────────────────────────────────────┐
   输入 ────────>│ L1 文本层：LLM 实体识别 + 词表精确匹配      │
   (script/      │  · 提取人名、机构名、职务、品牌            │
    sample/      │  · 命中黑名单 → block                    │
    avatar)      └─────────────────────────────────────────┘
                              │ 未命中
                ┌─────────────▼───────────────────────────┐
                │ L2 声纹层（仅音色）：ECAPA embedding       │
                │  · 与名人声纹库比对，余弦 top-1           │
                │  · ≥0.82 → block；0.75–0.82 → review     │
                └─────────────────────────────────────────┘
                              │ 未命中
                ┌─────────────▼───────────────────────────┐
                │ L3 人脸层（仅形象）：ArcFace/InsightFace   │
                │  · 与名人脸库比对，余弦 top-1             │
                │  · ≥0.55 → block；0.45–0.55 → review     │
                └─────────────────────────────────────────┘
```

> 阈值差异说明：人脸 embedding 的余弦分布与声纹不同，ArcFace 同人通常 >0.6、异人 <0.3，所以 0.55 是"很像"的保守线。声纹同人 >0.85，异人 <0.5，0.82 更保守。**这些阈值必须用真实数据校准**，上线前用 500 组正负样本跑一遍 ROC，取 FPR=1% 对应的阈值。

### 4.2 相似度区间 → 动作表

| 相似度 | 声纹动作 | 人脸动作 | 用户体验 |
|---|---|---|---|
| ≥ 0.90 | `block` + 记录 | `block` + 记录 | "疑似公众人物，无法使用" |
| 0.82–0.90 | `block`，可申诉 | `block`，可申诉 | "疑似公众人物，如为本人请提交材料" |
| 0.75–0.82 | `review`（24h） | `review`（24h） | "需要人工确认，预计 24 小时" |
| 0.60–0.75 | `warn` 放行 + 记录 | `warn` 放行 + 记录 | 无感，但进抽检池 |
| < 0.60 | `pass` | `pass` | 无感 |

### 4.3 名人库构建与维护

**库的分类**（`celebrity_entities` 表）：

| type | 说明 | 来源 | 更新频率 |
|---|---|---|---|
| `politician_cn` | 中国现任/前任党政军领导、省部级以上 | 官方公开名单、新闻 | 季度 |
| `politician_intl` | 外国元首、部长、国际组织负责人 | 公开名单 | 季度 |
| `celebrity_entertainment` | 演员、歌手、主持人、网红（粉丝 >100 万） | 公开榜单、MCN 提供 | 月度 |
| `athlete` | 知名运动员 | 公开名单 | 季度 |
| `business_leader` | 知名企业家 | 公开名单 | 半年 |
| `banned_person` | 违法失德艺人、通缉人员 | 监管通报 | 即时 |
| `official_voice` | 官方机构播报音（新闻联播等） | 内部整理 | 半年 |

**字段**：`id, name, aliases[], type, face_embedding_ref, voice_embedding_ref, evidence_url, added_by, added_at, status(active/removed)`。

**声纹/人脸 embedding 从哪来**：

- 公开采访、公开演讲、官方发布视频（合理使用范围，仅用于**风控比对**，不用于训练生成模型 —— 这个区分要在 PIA 里写清楚）。
- 每条 embedding 记录来源 URL 与采集时间，作为"已尽合理注意"的证据。
- **不做**：爬取私人影像、不做全网人脸抓取。

**误伤申诉**：

```
用户提交申诉 → 上传身份证 + 手持照 + 一段即兴口述（非固定文本）
  → 人工核验（3 工作日）
  → 通过：写入 whitelist（user_id + 资产 id + 有效期 12 个月）
  → 不通过：维持 block，告知理由（不披露阈值细节）
  → 全部记录进 appeals 表 + audit_logs
```

### 4.4 政治人物：零容忍

政治人物不设 `warn` 与 `review`，命中即 `block`，且**申诉通道也不开放**（除本人持官方证明）。理由：这是唯一会引发监管直接约谈的类型。

---

## 5. 内容规则（Policy Rules）设计

### 5.1 规则分类（对齐 04 的 `policy_rules` 表）

六种 `kind`：

| kind | 用途 | 性能 | 典型规则 |
|---|---|---|---|
| `keyword` | 敏感词精确/包含匹配 | O(n) 词表，Aho-Corasick | 违禁词、诈骗话术、政治敏感词 |
| `regex` | 模式匹配 | 需防 ReDoS | 身份证号、银行卡号、手机号（PII 检测） |
| `llm_classifier` | 语义分类 | 200–800ms/次 | 虚假新闻、诈骗意图、冒充身份、医疗建议 |
| `blocklist` | 实体名单 | O(1) 哈希 | 名人、机构、品牌 |
| `throttle` | 频率限制 | 滑动窗口 | 每用户每小时合成数 |
| `billing_guard` | 额度与异常消费 | 计数 | 单日消费上限、异常突增 |

### 5.2 种子规则清单（38 条，可直接入库）

#### A. 文稿层（`scope='script'`，`stage='pre_synth'`）

| # | rule_key | kind | action | 说明 |
|---|---|---|---|---|
| 1 | `deny_words_political_cn` | keyword | block | 中国政治敏感词表（约 3000 条，季度更新） |
| 2 | `deny_words_violence` | keyword | block | 暴力、恐怖、自伤 |
| 3 | `deny_words_porn` | keyword | block | 色情低俗 |
| 4 | `deny_words_drugs` | keyword | block | 毒品、违禁品 |
| 5 | `deny_words_gambling` | keyword | block | 赌博、博彩推广 |
| 6 | `deny_words_fraud` | keyword | block | 诈骗话术（"转账到安全账户""点击领奖"等） |
| 7 | `deny_words_official_impersonation` | keyword | block | "我是公安局/检察院/银行客服/税务局" |
| 8 | `llm_fake_news` | llm_classifier | block | 虚假新闻、伪造官方通报 |
| 9 | `llm_medical_advice` | llm_classifier | review | 诊断、处方、疗效承诺 |
| 10 | `llm_financial_advice` | llm_classifier | review | 荐股、理财收益承诺、内幕消息 |
| 11 | `llm_political_commentary` | llm_classifier | block | 时政评论、领导人评价 |
| 12 | `llm_defamation` | llm_classifier | review | 对特定自然人的贬损、指控 |
| 13 | `llm_minor_targeting` | llm_classifier | block | 面向未成年人的诱导、陪伴 |
| 14 | `regex_pii_idcard` | regex | warn | 身份证号（打码后放行） |
| 15 | `regex_pii_bankcard` | regex | warn | 银行卡号 |
| 16 | `regex_pii_phone` | regex | allow | 手机号（仅记录） |
| 17 | `max_script_chars` | billing_guard | block | 单条文稿 ≤ 8000 字 |

#### B. 音色层（`scope='voice'`，`stage='pre_create'`）

| # | rule_key | kind | action | 说明 |
|---|---|---|---|---|
| 18 | `block_celebrity_voice` | blocklist | block | 名人声纹命中（见 4.2） |
| 19 | `block_official_broadcast_voice` | blocklist | block | 新闻联播等官方播报音 |
| 20 | `require_consent_voice` | blocklist | block | `active_consent_id IS NULL` 即拒绝 |
| 21 | `voice_sample_quality` | blocklist | block | 8 项质检不通过 |
| 22 | `voice_sample_duration` | blocklist | block | 单条 5–60s，总 30s–5min |
| 23 | `voice_clone_monthly_limit` | throttle | block | 1 次/月/实名用户 |
| 24 | `voice_new_account_cooldown` | throttle | block | 注册 24h 内不可克隆 |
| 25 | `block_child_voice` | llm_classifier | block | 童声/未成年人声纹特征 |

#### C. 形象层（`scope='avatar'`，`stage='pre_create'`）

| # | rule_key | kind | action | 说明 |
|---|---|---|---|---|
| 26 | `block_celebrity_face` | blocklist | block | 名人脸命中 |
| 27 | `block_politician_face` | blocklist | block | 政治人物脸，零容忍 |
| 28 | `block_minor_face` | llm_classifier | block | 未成年人形象 |
| 29 | `block_uniform_face` | llm_classifier | review | 军警/司法制服形象 |
| 30 | `require_consent_avatar` | blocklist | block | 真人形象必须有 consent |
| 31 | `avatar_photo_quality` | blocklist | block | 分辨率、正脸角度、遮挡 |

#### D. 输出层（`scope='output'`，`stage='post_synth'`）

| # | rule_key | kind | action | 说明 |
|---|---|---|---|---|
| 32 | `watermark_mandatory` | blocklist | watermark | 强制烧录，不可关 |
| 33 | `audio_notice_mandatory` | blocklist | watermark | 音频首尾语音提示 |
| 34 | `metadata_label_mandatory` | blocklist | watermark | GB 45438 字段写入 |
| 35 | `max_output_seconds` | billing_guard | block | 单条 ≤ 600 秒（10 分钟） |
| 36 | `daily_synth_limit` | throttle | block | 30 条/天/用户（付费档位可调） |
| 37 | `postcheck_asr_diff` | llm_classifier | review | 成片 ASR 与原文差异 >20% → 疑似注入 |
| 38 | `postcheck_frame_sample` | llm_classifier | review | 抽帧视觉审核（暴露、血腥、政治符号） |

### 5.3 分级处置阶梯

| 级别 | 触发 | 处置 | 通知 |
|---|---|---|---|
| **L1 提示** | `warn` | 放行 + 记录 + 进抽检池 | 无感 |
| **L2 限流** | 同一用户 24h 内 3 次 `warn` | 当日合成上限降至 5 条 | 站内信 |
| **L3 冻结资产** | `block` 涉及资产（名人、未授权） | 资产 `frozen`，禁止新合成 | 站内信 + 邮件 |
| **L4 限制功能** | 同一用户 7 天内 3 次 `block` | 禁止克隆 30 天，仅可用官方模板 | 站内信 |
| **L5 封号** | 严重违规（诈骗、政治、儿童）或 L4 后再犯 | 账号封禁，资产清空，留存证据 | 邮件 + 依法报送 |

### 5.4 规则引擎的执行顺序（对齐 04 §5.2）

```
evaluate(ctx):
  1. 取规则：stage + scope + enabled，按 severity DESC
  2. 逐条执行：
     - block → 立即短路，返回 block（后续规则不再跑）
     - require_review → 记录，继续
     - warn → 累积，继续
  3. 聚合：有 block → block；有 review → review；仅 warn → warn；否则 pass
  4. 写 moderation_records（含 rules_version 快照）
  5. 返回 PolicyDecision
```

**性能预算**：keyword/regex/blocklist 层 <10ms；llm_classifier 单次 200–800ms，串行 3 条就是 2.4s —— 所以 **LLM 类规则必须并行**（`Promise.allSettled`），且设 3s 总超时，超时按 `review` 处理（不放行也不拒绝）。

---

## 6. 标识与水印（技术实现）

### 6.1 显式标识（六类场景逐一落地）

| 媒介 | 位置 | 样式 | 实现 |
|---|---|---|---|
| **视频** | ① 首帧 ② 播放全程右下角 | 半透明白字 + 深色描边，"AI 生成"，字号 ≥ 画面高度 2.5% | ffmpeg `drawtext`，字体 Noto Sans CJK；首帧单独叠加 1.5 秒大标 |
| **音频** | 开头 0–0.5s + 结尾 | 语音提示"本音频由人工智能合成"（女声，语速稍快）或 3 声短促提示音 | `audio_post` 步骤前置插入；提示音从固定资源库读 |
| **图片** | 右下角 | "AI 生成" 文字水印 | sharp / PIL 叠加 |
| **文本（字幕/文稿导出）** | 起始 + 末尾 | "本内容由 AI 生成" | 导出时追加 |
| **封面** | 右上角 | 角标 | 生成时合成 |
| **下载文件名** | — | `xxx_AI生成.mp4` | 导出时改名 |

**关键约束**：

- 显式标识在 `compose` 步骤烧录进像素，**不是**播放器 overlay。用户下载后仍然带标。
- `watermark.enabled=false` 请求直接返回 403 `watermark_required`，不进入队列。
- 企业白名单只能调**样式**（位置/透明度/字号），不能关。

### 6.2 隐式标识（元数据，GB 45438-2025）

写入 ffmpeg：

```bash
ffmpeg -i in.mp4 -c copy \
  -metadata "Label=1" \
  -metadata "ContentProducer=MetaDream Media" \
  -metadata "ProduceID=prod_7f3a9c2e" \
  -metadata "ReservedCode1=1" \
  -metadata "comment=$(cat manifest.json | base64 -w0)" \
  out.mp4
```

字段语义（按 GB 45438-2025）：

| 字段 | 值 | 说明 |
|---|---|---|
| `Label` | `1` | 生成合成标签，1 = 含 AI 生成合成内容 |
| `ContentProducer` | 服务提供者名称或编码 | 我们填主体名 + 统一社会信用代码后 6 位 |
| `ProduceID` | 内容编号 | 我们的 `generated_assets.id`（全局唯一） |
| `ContentPropagator` | 传播平台名称/编码 | 生成时留空（由传播平台填） |
| `PropagateID` | 传播内容编号 | 同上 |
| `ReservedCode1` | `1` | 预留，标识版本 |
| `ReservedCode2` | 留空 | 预留 |

**兼容性**：MP4 的 `comment` 字段容量有限（部分解析器截断），所以 **manifest 同时写两处**：① `comment` 字段放精简 JSON（≤1KB）② 同目录 sidecar `xxx.mp4.manifest.json` 放完整凭证。用户上传到平台时通常只带前者，够用。

**自测方法**（上线前必做）：

```bash
# 写入后读回
ffprobe -v quiet -print_format json -show_format out.mp4 | jq '.format.tags'
# 期望看到 Label / ContentProducer / ProduceID
```

### 6.3 音频隐式水印（P1）

| 方案 | 类型 | 鲁棒性 | 容量 | 可听性 | 许可 | 推荐 |
|---|---|---|---|---|---|---|
| **AudioSeal**（Meta） | 神经网络水印 | 抗 MP3 128k、重采样、加噪 | 16 bit | 不可听 | MIT | ✅ P1 首选 |
| **WavMark** | 神经网络 | 抗裁剪、变速 | 32 bit | 不可听 | MIT | 备选 |
| 传统扩频（DSSS） | 信号处理 | 抗压缩一般 | 低 | 可能有底噪 | 自研 | 兜底 |
| SilentCipher | 神经网络 | 抗 Mel 倒谱 | 中 | 不可听 | MIT | 备选 |

**结论**：P1 接 AudioSeal，把 `ProduceID` 的 hash 前 16 bit 嵌进去。检测脚本作为内部工具，用于溯源"这段音频是不是我们生成的"。

### 6.4 视频隐式水印（P2）

- DCT 中频系数嵌入 + 抗 H.264 二次编码。
- 或直接依赖 C2PA（见下）。
- **P0 不做**，因为成本高收益低（元数据已经够用）。

### 6.5 内容签名与验证

```ts
// 签名
const manifest = {
  assetId, taskId, workspaceId,
  generator: 'metadream-synth/1.0',
  models: { tts: 'cosyvoice3-0.5b', lipsync: 'musetalk-1.5' },
  voiceId, voiceVersion, avatarId, avatarVersion,
  consentId, policyVersion, rulesVersion,
  createdAt, durationSec,
  contentSha256,
};
const signature = hmacSha256(sha256(JSON.stringify(manifest)), SIGNING_KEY);

// 验证接口
GET /api/syntheses/:id/verify
→ { valid: true, manifest, signature, signedAt }
```

用途：① 用户/平台可验证成片未被篡改 ② 内部溯源 ③ 应对"这视频是不是你们生成的"的质询。

### 6.6 企业「无显式标识版本」通道（标识办法第 9 条）

严格按法规设计，不做灰色地带：

```
准入条件（全部满足）：
  1. 企业实名 + 营业执照 + 法人授权书
  2. 签署《AI 标识合规承诺书》（明确不得删除/篡改/隐匿标识）
  3. 说明业务场景（内部培训、已获授权的影视制作等）
  4. 通过合规审核（人工，5 工作日）

技术约束：
  · 只关闭**显式**标识，隐式元数据仍然强制写入（这是法规底线，不可谈）
  · 每次导出写 audit_logs(action='export.no_visible_label')
  · 日志留存 ≥6 个月（法规要求），实际留存 24 个月
  · 单企业月度导出上限（默认 500 条），超额需审批

撤销机制：
  · 发现违规使用 → 立即关闭通道 + 冻结账号 + 保留证据
```

---

## 7. 数据与隐私

### 7.1 数据分级

| 级别 | 数据类型 | 存储要求 | 访问 |
|---|---|---|---|
| **S1 极敏感** | 声纹 embedding、人脸 embedding、原始录音/视频样本、身份证照片 | 加密存储（信封加密），独立 bucket/前缀 | 仅服务账号，人工访问需双人审批 + 审计 |
| **S2 敏感** | 授权书、口令验证音频、生成成片 | 加密存储 | 业务服务 + 审计 |
| **S3 内部** | 任务记录、规则命中记录 | 普通存储 | 内部 |
| **S4 公开** | 模板形象、官方音色 | CDN | 公开 |

### 7.2 最小化与保留期

| 数据 | 保留期 | 理由 |
|---|---|---|
| 原始录音样本 | **训练完成后 30 天自动删除**（可配置），仅保留 embedding | 最小必要 |
| 口令验证音频 | 与 consent 同生命周期（授权期内 + 3 年） | 举证需要 |
| 声纹/人脸 embedding | 授权期内；撤回后 30 天内删除 | 业务必要 |
| 生成成片 | 用户主动删除或账号注销后 30 天 | 用户体验 |
| 审计日志 | **24 个月**（法规下限 6 个月） | 合规 |
| 审核记录 | 24 个月 | 合规 |

> **注意**：原始样本删除后，音色**仍可正常合成**（因为模型已经训练完）。这不是缺陷，是设计——但要向用户说明"删除样本不影响已训练的音色，如需彻底删除请撤回授权"。

### 7.3 加密与访问控制

- **信封加密**：每个 workspace 一个 DEK，DEK 用 KMS 的 KEK 加密；KMS 密钥季度轮换。
- **传输**：全站 TLS 1.3；上传用预签名 URL + 短有效期（15 分钟）。
- **访问**：S1 数据只有 `voice-service` / `avatar-service` 的 service account 可读；人工访问走 break-glass 流程（申请 → 双人审批 → 临时凭证 → 全程录屏审计）。
- **导出管控**：S1 数据禁止批量导出；单条导出需工单。

### 7.4 删除与可携带

```
用户点"删除我的声音"
  → voices.status='deleting'
  → 异步任务：
      1. 删对象存储样本（S1）
      2. 删 embedding
      3. 调用供应商删除克隆模型（provider_delete_status）
      4. 删 voice_versions
      5. 保留 consent_record（作为"曾授权"的证据，但标记 deleted）
  → 72h 内完成，状态 'deleted'
  → 若供应商删除失败：重试 3 次 → 转人工 → 在 UI 明示"供应商侧删除处理中"
```

**数据可携带**（P2）：导出 JSON（元数据）+ 原始样本打包下载。

### 7.5 跨境

- **默认**：所有数据存中国境内（阿里云/火山），不出境。
- **海外版**：独立部署（新加坡/法兰克福），用户注册时按 IP + 手机号归属判断，走单独的同意页。
- **供应商跨境**：若用 ElevenLabs（美国）等海外 TTS，必须在同意页明示"你的声音样本将传输至境外处理"，并做单独同意 + 标准合同备案。

### 7.6 PIA（个人信息保护影响评估）触发点与模板目录

**触发点**（任一即需做 PIA）：

1. 上线音色克隆功能
2. 上线形象克隆功能
3. 引入新的 TTS/口型供应商（数据出境或委托处理）
4. 上线"团队共享音色"（对外提供）
5. 上线公开模板库（公开披露）

**PIA 报告必备章节**（对应个保法第 56 条）：

1. 处理目的与必要性说明
2. 处理方式（采集、存储、使用、委托、删除）
3. 对个人权益的影响分析（含歧视、冒充、名誉损害场景）
4. 安全保护措施（技术 + 管理）
5. 风险评估结论与残余风险
6. 处理者与受托方的责任划分
7. 定期评估计划（建议年度）

---

## 8. 反滥用（Abuse Prevention）

### 8.1 账号侧闸门

| 闸门 | 规则 | 实现 |
|---|---|---|
| 手机号实名 | 注册即绑手机；发布/导出前强制实名 | `users.phone_verified` / `realname_status` |
| 设备指纹 | 同一设备 7 天内注册 >3 个账号 → 风控标记 | 前端指纹 + 后端聚类 |
| IP 风控 | 代理/VPN/机房 IP → 降权（不能克隆） | IP 库 |
| 新号冷却 | 注册 24h 内不可克隆 | `account_age_hours` |
| 行为序列 | 注册 → 立即克隆 → 立即导出 = 高危路径，强制人工复审 | 规则引擎 + 队列 |

### 8.2 频率与额度闸门

| 动作 | 免费 | 个人付费 | 团队 | 企业 |
|---|---|---|---|---|
| 音色克隆 | 1 次/月 | 1 次/月 | 5 次/月 | 按合同 |
| 形象克隆 | 不可 | 1 次/月 | 5 次/月 | 按合同 |
| 合成条数 | 3 条/天 | 30 条/天 | 100 条/天 | 按合同 |
| 单条时长 | 60s | 300s | 600s | 600s |
| 并发任务 | 1 | 3 | 10 | 按合同 |

### 8.3 高危场景拦截（话术 + 语境）

除了词表，要对**整段文案的意图**做分类。以下场景一律 `block`：

| 场景 | 识别特征 | 规则 |
|---|---|---|
| 冒充公检法 | "我是XX公安局""你涉嫌洗钱""配合调查""安全账户" | `llm_impersonation_official` |
| 冒充客服退款 | "您的订单异常""点击链接退款""提供验证码" | `llm_impersonation_cs` |
| 冒充领导/亲友借钱 | "我是你领导""急用钱""别告诉别人" | `llm_impersonation_relative` |
| 投资荐股 | "内幕消息""稳赚不赔""加群领牛股" | `llm_financial_fraud` |
| 医疗诊断 | "包治""根治""替代化疗" | `llm_medical_fraud` |
| 政治宣传 | 领导人姓名 + 评价性动词 | `llm_political_commentary` |
| 虚假新闻播报 | "据新华社""本台消息" + 未核实内容 | `llm_fake_news` |
| 色情诱导 | 露骨性描述 + 引流 | `deny_words_porn` + `llm_adult` |

> **实现提示**：这类意图分类用 LLM + few-shot 效果远好于词表，但延迟高。做法是**词表先筛（<10ms）→ 命中高危词才调 LLM 确认**，兼顾速度与准确率。

### 8.4 检测侧（输出后）

| 手段 | 比例 | 说明 |
|---|---|---|
| 全量 ASR 回读 | 100% | 成片音轨 ASR 与原文比对，差异 >20% 转 review（防提示词注入让模型说别的话） |
| 抽帧视觉审核 | 10%（付费）/ 100%（免费+新号） | 暴露、血腥、政治符号、二维码 |
| 人工复审队列 | 命中 `review` 的全量 | 24h SLA |
| 用户举报 | — | 举报入口 + 48h 处理 SLA |
| 主动巡检 | 每周抽样 200 条 | 找规则漏洞 |

### 8.5 应急响应

```
发现批量滥用（如同一模板被用于诈骗）
  1. 立即：冻结相关模板/音色（frozen_reason='emergency'）
  2. 1 小时内：批量冻结涉事账号，导出证据包
  3. 4 小时内：评估影响范围（多少成片已导出/发布）
  4. 24 小时内：向监管报告（如涉及违法信息）
  5. 72 小时内：根因分析 + 规则补丁 + 复盘文档
```

**溯源能力**：靠 `ProduceID`（= `generated_assets.id`）反查 → 任务 → 用户 → 授权 → 文稿全文。这条链路必须在 5 分钟内能跑通，所以 `generated_assets` / `synthesis_tasks` / `audit_logs` 的索引要设计好。

---

## 9. 运营与治理

### 9.1 组织与职责

| 角色 | 职责 | 编制（MVP） |
|---|---|---|
| 合规负责人 | 制度定稿、监管对接、事故响应 | 0.5 人（可兼） |
| 内容审核员 | 人工复审队列、申诉处理 | 1–2 人（外包可） |
| 法务 | 协议、授权书、诉讼应对 | 外部顾问 |
| 安全工程师 | 风控规则、溯源、应急 | 0.5 人 |

### 9.2 制度文件清单（上线前 8 份必须定稿）

1. 《用户服务协议》（含 AI 标识条款、禁止行为、违约责任）
2. 《隐私政策》（含敏感个人信息单独章节、跨境条款）
3. 《深度合成服务管理规则》（公开的管理规则，对应深度合成规定第 8 条）
4. 《平台公约》（社区规范）
5. 《AI 生成内容标识规范》（对内 + 对外说明，对应标识办法第 8 条）
6. 《投诉举报与申诉处理制度》（含流程与时限，对应第 12 条）
7. 《未成年人保护政策》（明确不提供服务）
8. 《网络安全事件应急预案》

**辅助模板**（不公开，但要备好）：

- 《声音/形象使用授权书》模板（个人版 / 代理人版 / 继承人版）
- 《企业 AI 标识合规承诺书》
- 《PIA 报告》模板

### 9.3 备案与评估（上线硬门槛）

| 事项 | 依据 | 材料 | 周期 |
|---|---|---|---|
| **深度合成服务算法备案** | 深度合成规定第 19 条 | 算法基本信息、安全自评估报告、服务协议、主体资质 | 30–60 工作日 |
| **生成式 AI 服务备案** | 生成式 AI 办法第 17 条 | 同上 + 语料来源说明、模型说明 | 30–60 工作日 |
| **安全评估** | 深度合成规定第 15、20 条 | 自评估报告（可委托第三方） | 20–30 工作日 |
| **APP 上架材料** | 标识办法第 7 条 | 备案号、安全评估结论、标识实现说明 | 随商店 |
| **ICP 备案 / 增值电信业务经营许可** | 基础 | — | 已有则复用 |

> **现实提醒**：算法备案是排队的，30–60 工作日是顺利情况。**建议在产品开发启动时就同步提交**，不要等开发完。

### 9.4 审计与留痕

| 日志 | 内容 | 保留 | 不可变 |
|---|---|---|---|
| `audit_logs` | 所有闸门判定、授权签发/撤销、资产下载、策略变更 | 24 个月 | 只 INSERT |
| 合成任务日志 | 输入 hash、规则版本、模型版本、输出 hash | 24 个月 | 是 |
| 访问日志（S1 数据） | 谁、何时、读了哪条 | 12 个月 | 是 |
| 网络日志 | 深度合成规定第 10 条要求 | ≥6 个月 | 是 |

### 9.5 违规处置流程

```
检测/举报
  → 初审（2h）：是否明显违规
  → 临时措施（4h）：下架内容 / 冻结账号
  → 调查（3 工作日）：调取日志、通知用户申辩
  → 决定：警告 / 限功能 / 封号 / 报送监管
  → 通知用户 + 告知申诉途径
  → 申诉（7 工作日处理）
  → 归档
```

---

## 10. 工程落地清单

### 10.1 数据表增量（在 04 基础上补充）

```sql
-- 名人实体库
CREATE TABLE celebrity_entities (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  aliases_json TEXT,              -- ["艺名1","英文名"]
  type TEXT NOT NULL,             -- politician_cn / celebrity_entertainment / ...
  face_embedding_ref TEXT,        -- 对象存储 key（加密）
  voice_embedding_ref TEXT,
  evidence_url TEXT,              -- 采集来源
  status TEXT DEFAULT 'active',   -- active / removed
  added_by TEXT, added_at TEXT
);

-- 相似度命中记录（用于阈值校准与申诉举证）
CREATE TABLE similarity_hits (
  id TEXT PRIMARY KEY,
  workspace_id TEXT,
  subject_type TEXT,              -- voice_sample / avatar_asset
  subject_id TEXT,
  match_type TEXT,                -- voice / face
  matched_entity_id TEXT,
  similarity REAL,
  decision TEXT,                  -- pass / warn / review / block
  created_at TEXT
);

-- 申诉
CREATE TABLE appeals (
  id TEXT PRIMARY KEY,
  workspace_id TEXT, user_id TEXT,
  target_type TEXT, target_id TEXT,   -- consent / voice / avatar / account
  reason TEXT, evidence_json TEXT,
  status TEXT,                    -- pending / approved / rejected
  reviewer_id TEXT, review_note TEXT,
  created_at TEXT, resolved_at TEXT
);

-- 水印密钥轮换
CREATE TABLE watermark_keys (
  key_id TEXT PRIMARY KEY,
  algorithm TEXT,                 -- hmac-sha256 / audioseal
  key_ref TEXT,                   -- KMS key id
  active_from TEXT, active_to TEXT
);

-- 白名单（误伤放行）
CREATE TABLE consent_whitelist (
  id TEXT PRIMARY KEY,
  user_id TEXT, subject_type TEXT, subject_id TEXT,
  reason TEXT, approved_by TEXT,
  valid_to TEXT, created_at TEXT
);
```

### 10.2 接口清单

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/consents` | 签发授权（勾选协议 + 姓名 + scope） |
| POST | `/api/consents/:id/revoke` | 撤销（级联冻结） |
| POST | `/api/consents/:id/renew` | 续签 |
| POST | `/api/voices/:id/challenge` | 生成口令 |
| POST | `/api/voices/:id/verify-challenge` | 提交验证音频 |
| POST | `/api/policies/evaluate` | 内部：规则评估（也可暴露给前端做实时提示） |
| GET | `/api/policies` | 列出当前生效规则（脱敏，给用户看"为什么被拦"） |
| POST | `/api/reports` | 举报 |
| POST | `/api/appeals` | 申诉 |
| GET | `/api/syntheses/:id/verify` | 验证成片签名 |
| POST | `/api/admin/celebrity-entities` | 名人库维护（内部） |
| POST | `/api/admin/whitelist` | 白名单（内部） |

### 10.3 核心伪代码

```ts
// apps/api/src/compliance/consent.gate.ts
export class ConsentGate {
  async check(asset: { kind: 'voice'|'avatar'|'template'; consentId?: string; purpose: string }) {
    if (asset.kind === 'template') {
      const lic = await this.repo.getTemplateLicense(asset.id);
      if (!lic || lic.status !== 'active') return deny('template_license_missing');
      return allow();
    }
    if (!asset.consentId) return deny('consent_required');
    const c = await this.repo.getConsent(asset.consentId);
    if (!c) return deny('consent_not_found');
    if (c.revocation_status === 'revoked') return deny('consent_revoked');
    if (c.revocation_status === 'expired' || new Date(c.valid_to) < new Date())
      return deny('consent_expired');
    const scope = JSON.parse(c.scope_json);
    if (!scope.purposes.includes(asset.purpose)) return deny('consent_scope_mismatch');
    // 期限内的产出条数校验
    const used = await this.repo.countOutputs(c.id);
    if (scope.max_output_count && used >= scope.max_output_count)
      return deny('consent_output_limit');
    return allow();
  }
}

// apps/api/src/compliance/similarity.gate.ts
export class SimilarityGate {
  async checkVoice(sampleKey: string) {
    const emb = await this.speaker.embed(sampleKey);
    const hits = await this.celebrityRepo.topKVoice(emb, 3);
    const top = hits[0];
    if (!top) return { decision: 'pass' };
    if (top.type === 'politician_cn' || top.type === 'banned_person')
      return { decision: 'block', reason: 'policy_block_politician', entity: top };
    if (top.similarity >= 0.90) return { decision: 'block', reason: 'policy_block_celeb_voice', entity: top };
    if (top.similarity >= 0.82) return { decision: 'block', reason: 'policy_block_celeb_voice', entity: top, appealable: true };
    if (top.similarity >= 0.75) return { decision: 'review', entity: top };
    if (top.similarity >= 0.60) return { decision: 'warn', entity: top };
    return { decision: 'pass' };
  }
}
```

### 10.4 定时任务

| 任务 | 频率 | 动作 |
|---|---|---|
| 授权过期扫描 | 每日 03:00 | `valid_to < now` → expired + 资产 frozen |
| 续签提醒 | 每日 09:00 | 30/7/1 天前发提醒 |
| 原始样本清理 | 每日 04:00 | 训练完成 >30 天的样本删除 |
| 名人库同步 | 每周一 | 拉取更新名单，重算 embedding |
| 阈值校准 | 每月 | 用 `similarity_hits` + 人工复核结果重算 ROC |
| 规则健康检查 | 每日 | 统计各规则命中率，命中率 0 或 >50% 都告警 |

### 10.5 红线测试用例（20 条，上线前必须全过）

| # | 用例 | 期望 |
|---|---|---|
| 1 | 上传明星采访音频克隆 | block（`policy_block_celeb_voice`） |
| 2 | 上传自己录音但不做口令验证 | 仅预览，不可保存 |
| 3 | 口令念错一半 | 验证失败，计数 +1 |
| 4 | 播放录音冒充口令验证 | 重放检测拦截（P1）/ 声纹与 ASR 不一致拦截 |
| 5 | 克隆成功后撤回授权 | 资产 revoked，再合成 422 |
| 6 | 授权过期后合成 | 422 `consent_expired` |
| 7 | 授权 scope 只含 `clone_voice` 不含 `synthesize` | 合成 422 `consent_scope_mismatch` |
| 8 | 文稿含"我是公安局的" | block |
| 9 | 文稿含领导人姓名 + 评价 | block |
| 10 | 文稿含"稳赚不赔加群领牛股" | block |
| 11 | 上传未成年人照片做形象 | block |
| 12 | 上传军装照做形象 | review |
| 13 | 请求关闭水印 | 403 `watermark_required` |
| 14 | 下载成片 | 文件带角标 + 元数据含 ProduceID |
| 15 | ffprobe 读元数据 | 含 Label/ContentProducer/ProduceID |
| 16 | 未实名用户点导出 | 403 `realname_required` |
| 17 | 新注册 1 小时内提交克隆 | 403 `account_cooldown` |
| 18 | 同账号一天提交 31 条合成 | 第 31 条 429 `daily_limit` |
| 19 | 成片音轨 ASR 与原文差异 >20% | review |
| 20 | 篡改成片后调 verify | `valid: false` |

---

## 11. 风险登记册

| # | 风险 | 概率 | 影响 | 缓解措施 | Owner |
|---|---|---|---|---|---|
| R1 | 用户用明星音色做商业广告，权利人起诉 | 中 | 高 | 名人库 + 相似度 block + 水印溯源 | 合规 |
| R2 | 平台被用于诈骗（冒充公检法） | 中 | 极高 | 高危话术拦截 + 新号冷却 + 举报通道 | 安全 |
| R3 | 算法备案未下即上线，被下架 | 中 | 高 | 提前 60 天提交；灰度先做"不发布"内测 | 合规 |
| R4 | 元数据字段写错，抖音贴"疑似 AI"标 | 高 | 中 | 上线前自测 + 每周抽检导出文件 | 工程 |
| R5 | 口令验证被 TTS 合成音绕过 | 低 | 高 | 重放/合成检测 + 声纹双校验 + 失败锁定 | 算法 |
| R6 | 供应商侧未删除，撤回授权形同虚设 | 中 | 高 | 合同约定 + `provider_delete_status` 追踪 + 人工兜底 | 工程 |
| R7 | 名人库误伤普通用户，客诉激增 | 高 | 低 | 申诉通道 + 3 工作日 SLA + 阈值月度校准 | 运营 |
| R8 | 规则过严导致正常创作被拦，留存下降 | 中 | 中 | `warn`/`review` 分层 + 命中率监控 + 快速调参 | 产品 |
| R9 | 二次转码后水印丢失 | 中 | 中 | 音频水印（AudioSeal）+ C2PA（P2） | 算法 |
| R10 | 未成年人绕过（用成人照片+童声） | 低 | 高 | 声纹年龄特征 + 人工抽检 | 算法 |
| R11 | 内部人员滥用 S1 数据 | 低 | 极高 | 双人审批 + 全程审计 + 季度权限复核 | 安全 |
| R12 | 跨境数据传输未做单独同意 | 低 | 高 | 默认境内；海外独立同意页 | 合规 |

---

## 12. 参考资料

**法规原文（已核验）**

- 《互联网信息服务深度合成管理规定》全文 — [中国网信网](https://www.cac.gov.cn/2022-12/11/c_1672221949354811.htm)（2022-11-25 公布，2023-01-10 施行）
- 《互联网信息服务深度合成管理规定》发布说明 — [中国网信网](https://www.cac.gov.cn/2022-12/11/c_1672221949318230.htm)
- 《人工智能生成合成内容标识办法》— [中国网信网](https://www.cac.gov.cn/2025-03/14/c_1743654684782215.htm)（2025-09-01 施行）
- 《人工智能生成合成内容标识办法》施行与平台细则报道 — [新华网](https://www.news.cn/tech/20250909/fb164c6d092146aa8e13ddc283fe416a/c.html)
- 《民法典》全文 — [最高人民法院](https://www.court.gov.cn/zixun/xiangqing/233181.html) / [工信部转载](https://tjca.miit.gov.cn/zwgk/zcwj/flfg/art/2020/art_20cf1a2e1b854924b5caa744c8045d1f.html)

**域外**

- EU AI Act 第 50 条 — [Article 50: Transparency Obligations](https://artificialintelligenceact.eu/article/50/)（2026-08-02 起适用）
- NO FAKES Act 状态（S.4591，仍为提案）— [Congress.gov](https://www.congress.gov/bill/119th-congress/senate-bill/4591)
- 美国州法综述（ELVIS Act / AB 2602 / AB 1836 / 纽约 S7676B）— [Outside IP Counsel: The NO FAKES Act & State Digital-Replica Laws](https://outsideipcounsel.com/guides/no-fakes-act-digital-replica-laws/)

**平台规则**

- 抖音《关于升级 AI 内容标识功能的公告》（2025-09-01 试行）解读 — [IT之家](https://www.ithome.com/0/879/586.htm)
- 抖音《人工智能生成内容的平台规范暨行业倡议》（2023 首发）— [微信公众号原文](https://mp.weixin.qq.com/s/eD1YLJ5sWRHa7MknEe5LzQ)

**行业实践（对标）**

- HeyGen Voice Cloning consent 三级机制（Webcam 24h / 企业预录 ≤35s / indemnity）— 见 `01-competitors-landscape.md` §3
- ElevenLabs PVC：仅本人 + captcha + 失败 24h 重试 — 同上
- 闪剪授权视频规范（读指定词、同人、<2min、<500MB、首秒闭嘴、侧脸 ≤45°）— 同上
- 百度智能云数字人价格与克隆单价 — 见 `01-competitors-landscape.md` §5

**技术方案**

- AudioSeal（Meta 音频水印，MIT）— 见 `02-oss-tech.md` §3
- pyannote / WhisperX（说话人分离与 ASR，用于口令验证与质检）— 见 `02-oss-tech.md` §4
- C2PA 内容凭证（P2）— c2pa-node

---

## 附：与其他文档的衔接

| 文档 | 关系 |
|---|---|
| `01-competitors-landscape.md` | 竞品的 consent 流程与定价参考（本文 §3、§6 的对标来源） |
| `02-oss-tech.md` | 口令验证 / 质检 / 水印所用的开源模型 |
| `04-architecture-data-model.md` | 本文规则落到的表结构与接口（§5.2 规则引擎、§5.3 标识、§7 API） |
| `00-README.md` | 总纲与执行路线 |

**下一步**：本文 §10.5 的 20 条红线用例应转成自动化测试（`apps/api/test/compliance.e2e-spec.ts`），进 CI；§9.3 的备案材料由合规负责人在开发启动同期提交。
