# 语音输入组件化重构调研：`VoiceInput.vue` + `useVoiceRecorder`

> 日期：2026-12-14
> 任务来源：用户批评现有语音实现「没有组件思维，是混合用的」——`InputActions.vue` 里的 Mic 按钮与长按逻辑、`useVoiceAssistant.ts` 全局单例状态机、`useRemoteTranscribe.ts` 录音+后端转写、`VoiceOverlay.vue` 全局浮层四者互相缠绕。本文只做调研与契约设计，**不改任何代码**。
> 目标场景：①全局搜索框（`Dialog.vue`，Cmd+F 搜索素材/稿件）；②写作页草稿输入框（`writing.draftText`）；③全局 AI 助手（Agentic Copilot）输入框。
> 取证方式：`web_search` 命中候选 → `mcp__scrapling__make_request` 抓官方正文（多数官方站直连被 SSRF 拦截到 `198.18.0.x`，故走 stealth 请求）。每条平台结论附真实 URL；抓不到正文的一律标注「证据不足」，不补编细节。

---

## 0. 结论先行

1. **行业已经分化成两种明确范式**：聊天工具（微信/Telegram）是「按住录音 → 松手发送语音条 → 另行转文字」，输入框 AI 助手（ChatGPT/Claude/Chrome talk-to-type/Google Docs）是「点按或长按开启 → 边说边把文字写进输入框 → 显式确认」。本项目三个场景都属于后者，应该统一成**一个可复用输入组件**，而不是四套状态机。
2. **「边说边出字」有两种技术前提**：浏览器 Web Speech `interimResults=true`（逐字 interim，但 *limited availability*，Firefox 缺位、无头环境静默卡死）或服务端流式 ASR（WebSocket 分片 + 增量 decoding，延迟 200–600ms）。本项目主引擎是**非流式 faster-whisper**，当前靠每 3s「累积式整体重转」逼近，实测延迟 3–6s，属于「半句级出字」而非逐字。
3. **组件化边界必须把「录音/转写状态」下沉到实例内，把「发送/提交/AI 处理」留在外部**，全局单例只保留一个**互斥仲裁器**（同一时刻只允许一个实例持有麦克风），不再用 `useVoiceAssistant` 的大 singleton 直接写 DOM。
4. **三场景互不污染靠三件事**：实例级状态 + `voiceInputCoordinator` token 抢占 + `onBeforeUnmount` 强制 stop/revoke（尤其 Dialog 关闭时）。焦点锁定从「全局 activeId 注册表」降级为兼容层，组件自带 focus 归属判断。
5. **迁移风险集中在音频分片**：`MediaRecorder.start(250)` 产生的分片缺 webm 头，不能直接拼接成独立可转写段；这是「累积式重转」的根因，也是升级到真正流式前必须先解决的工程点。

---

## 1. 平台交互调研（逐条附来源）

### 1.1 微信 / Telegram：按住说话、松手发送、上滑取消

| 平台 | 已证实的交互 | 证据强度 | 来源 |
|---|---|---|---|
| 微信 | 官方帮助页写明：录音时**手指按住并向上滑，然后松开，即可把语音转成文字**；语音转文字按微信界面语言识别；支持普通话、英语、粤语 | 强（官方帮助正文已取到） | [微信帮助中心](https://help.wechat.com/cgi-bin/micromsg-bin/oshelpcenter?Channel=helpcenter&id=120813euejvf141023mnrqzf&lang=en&opcode=2&plat=2&t=help_center%2Fw_topic_detail)；另有中文条目 [如何发送语音讯息](https://cs.help.wechat.com/hc/zh-cn/articles/11915240382863-%E8%A6%81%E5%A6%82%E4%BD%95%E4%BC%A0%E9%80%81%E8%AF%AD%E9%9F%B3%E8%AE%AF%E6%81%AF) |
| Telegram | 官方 FAQ / 平台 spec 确认语音消息、后台录音、录音计时与波形；项目既有调研记录「向左滑动取消」手势 | 中（FAQ 未给完整手势细节，滑动取消来自项目已有调研的 spec 引用） | [Telegram FAQ](https://telegram.org/faq)；[Telegram 语音消息 spec](https://core.telegram.org/blackberry/chat-voice) |
| Discord | 官方帮助只确认文字频道/语音频道两类，**未找到语音消息「按住-松手-上滑取消」的官方手势说明** | 证据不足 | [Discord Beginner's Guide](https://support.discord.com/hc/en-us/articles/360045138571-Beginner-s-Guide-to-Discord) |

**可借鉴点**：PTT 三态心智（按住=录音中，松手=提交，上滑/侧滑=撤销）已经足够稳定；视觉上必须有录音条 + 计时/波形 + 「松开发送 / 上滑取消」提示。注意这两个平台产出的是**语音条**，文字是二次动作；本项目要的是**文字直接进输入框**，不能照搬「松手发送语音」。

### 1.2 ChatGPT / Claude / Gemini 网页版输入框

| 平台 | 触发 | interim 上屏 | 结束 / 取消 | 来源 |
|---|---|---|---|---|
| ChatGPT | 2026-11-18 上线 **Live Dictation**：说话时文字实时成稿；说话过程中**点/点按波形可显示或隐藏文字**；取消 10 分钟上限；覆盖 iOS/Android/web/desktop | ✅ 边说边出字 | 波形显隐控制；无硬时长截断 | [ChatGPT Release Notes](https://help.openai.com/en/articles/6825453-chatgpt-release-notes) |
| Claude（web/desktop voice mode） | 点输入框右下**声波图标**进入语音模式；「开始说话，prompt 会自动填充到聊天输入框」 | ✅ prompt 自动 populate | 点右下 Stop 结束；移动端语音模式有 hands-free（自然停顿）与 **push-to-talk**（按住说、松手停）两模式 | [Use voice mode](https://support.claude.com/en/articles/11101966-use-voice-mode) |
| Claude（移动端 dictation） | 输入框右侧**麦克风图标**点按开始；文字自动出现在聊天输入框 | ✅ 自动成文 | 箭头发送；**点 X 取消不发送** | [Use dictation on Claude Mobile](https://support.claude.com/en/articles/10065434-use-dictation-on-claude-mobile)（官方语言列表不含中文，非中文场景需按 beta 处理） |
| Gemini / Chrome | `Go Live` 进入双向语音；可开 **live captions**（实时字幕），说话中可打断补充；另有 talk-to-type 走任意输入框 | ✅ captions / talk-to-type | 切回 text mode；talk-to-type 点 Done 或再按热键；**切标签页自动停止并把已说内容写回原输入框** | [Go Live with Gemini in Chrome](https://support.google.com/gemini/answer/16363185?hl=en)；[Use talk to type in Chrome](https://support.google.com/chrome/answer/18479367?hl=en) |

**要点**：ChatGPT 的「波形=隐私开关」与 Claude 的「hands-free / PTT 双模式」是两处值得直接抄进组件的设计——前者映射为 `interimVisible` 切换，后者映射为 `trigger: 'tap-toggle' | 'press-and-hold'` 两种 props 预设。

### 1.3 Google Docs / iOS / macOS 听写：interim 展示与修正

| 平台 | 交互细节 | 来源 |
|---|---|---|
| Google Docs 语音输入 | Tools → Voice typing，点麦克风开始/再点停止；浏览器做 STT 并把文字送进文档；**录音不关时可以把光标移到错处直接改，改完移回继续说**；带灰下划线的词有候选替换；说 "Stop listening" 停止；命令词会短暂出现在文档里 | [Google Docs Help](https://support.google.com/docs/answer/4492226?hl=en) |
| Chrome talk-to-type | 任意输入框右键选 Talk to Type，或 mac `Option+Space` / win `Ctrl+Space`；活动时显示**波形动作条**；自动清理口语、补标点；光标处插入；**选中已有文字后激活可语音改写** | [Chrome Help](https://support.google.com/chrome/answer/18479367?hl=en) |
| macOS 听写 | 任何可键入处使用；按/松听写键开始，长按激活 Siri；光标处高亮跳动表示在听；听不清的词标**蓝色下划线**可点选替代；Esc / 再按听写键 / 快捷键停止，30s 无语音自动停；Apple Silicon 可边听写边用键盘 | [Apple 官方指南](https://support.apple.com/en-cn/guide/mac-help/mh40584/mac) |

**可借鉴点**：interim 不是「浮层里的一行预览」，而是**有正确插入语义的光标位文本**（`insert-at-cursor` / `replace-selection`），并且允许在录音期间修改。错误修正是三层：边说边改、说完再改、一键重说。

### 1.4 豆包 / 通义千问 / 讯飞星火 / 飞书 / Slack：中文场景

| 平台 | 可证实内容 | 证据强度 | 来源 |
|---|---|---|---|
| 讯飞星火 | 官方页面写明大模型语音识别：短音频（≤60s）精准识别，支持 37 语种自动判别，**说话过程中可无缝切换语种并实时返回文字结果**；页面正文抓取为空，仅有搜索摘要 | 中（搜索摘要，正文未取到） | [讯飞星火 SpeechLLM](https://xinghuo.xfyun.cn/speechllm/) |
| 豆包 | 官方交互细节未取到；但存在多个第三方工具把**豆包 Web 端 ASR 封装成 press-to-talk、松手自动插入任意输入框**，反向佐证其 Web 端已具备低延迟流式转写能力 | 弱（第三方项目佐证） | [dou-voice](https://github.com/veritas501/dou-voice)；[DoubaoVoiceIME](https://github.com/yc-2018/DoubaoVoiceIME)；[voicekey](https://github.com/j3n5en/voicekey) |
| 通义千问 | 确认 App 端支持语音提问（麦克风入口），网页端手势细节未见官方说明 | 弱 | [通义 App 语音输入指南](https://www.aiyizu.cn/question/tongyi-qianwen-voice-input-837/) |
| 飞书 | 官方帮助条目存在但正文未取到，语音输入手势与 interim 行为**证据不足** | 证据不足 | [飞书帮助中心条目](https://www.feishu.cn/hc/zh-CN/articles/041910901604-) |
| Slack | 官方 `Record and share audio clips` 链接返回 404；Slack 语音消息/听写交互细节未取得有效来源 | 证据不足 | （原链接失效，故不列为来源） |

**结论**：中文 AI 助手阵营公开可核验的交互文档滞后于英文阵营；能确定的是讯飞走「实时返回」路线，豆包的能力被第三方以 PTT 形式复用。对本项目而言，中文场景的设计应以 Google Docs / Chrome / ChatGPT 的通用范式为准，中文平台仅作能力存在性佐证。

### 1.5 谁「边说边出字」、谁「松手后出字」，技术前提是什么

| 范式 | 代表 | 技术前提 | 典型延迟 |
|---|---|---|---|
| 边说边出字（逐字 interim） | ChatGPT Live Dictation、Google Docs、macOS 听写、Chrome talk-to-type、讯飞 SpeechLLM | 浏览器 Web Speech `interimResults=true` + `continuous=true`，或服务端流式 ASR（WebSocket 音频分片 + 增量 decoding） | Web Speech 本地引擎 ~100–500ms；服务端流式 ~200–600ms |
| 松手后出字（整段） | 微信/Telegram 语音条转文字、Claude 移动端 dictation 的「自动成文」描述更接近一次性提交 | 整段音频录完一次性 POST 到 ASR（faster-whisper `transcribe()` 批次模式） | 录音时长 + 模型推理（本机 small 1–3s） |
| 折中：半句级 interim | 本项目当前实现 | `MediaRecorder` 切片 + 每 3s 累积式整体重转（详见 §4） | ~3s 切片 + 1–3s 推理 = 3–6s |

**Web Speech 能力边界（必须能力检测 + 降级）**：
- `interimResults` 控制是否返回 `isFinal=false` 的临时结果，默认 `false`；`continuous` 默认 `false`（一句话后结束），长输入要设 `true`。来源：[MDN interimResults](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/interimResults)、[MDN continuous](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/continuous)、[Chrome for Developers 介绍](https://developer.chrome.com/blog/voice-driven-web-apps-introduction-to-the-web-speech-api)、[AssemblyAI 解析](https://assemblyai.com/blog/speech-recognition-javascript-web-speech-api)。
- 该 API 标为 *limited availability*，Chrome/Edge/Safari 可用，Firefox 默认不提供；无头环境/缺音频设备时可能**不触发任何事件而静默卡住**。这正是项目既有选型文档 [VOICE_INPUT_RESEARCH.md](./VOICE_INPUT_RESEARCH.md) 把原生引擎降为兜底的原因。
- 工程顺序坑：先 `getUserMedia` 拿权限再 `start()` 识别，否则 Chrome 可能中断。来源：[Browser voice input gotchas](https://netalith.com/blogs/ai-tools/browser-voice-input-speech-recognition-gotchas)。

---

## 2. 现有实现盘点（为什么必须重构）

| 文件 | 现状职责 | 耦合问题 |
|---|---|---|
| `apps/web/app/components/ui/InputActions.vue` | Mic 按钮；`TAP_THRESHOLD_MS=250` 区分 tap / hold；`onVoiceDown()` 调 `voice.pressToTalk('push-to-talk')`；`watch(voice.interim)` 里 `applyLive(text)` **直接拼 DOM 值并 dispatch `input`、手动 `setSelectionRange`**；`onVoiceUp()` tap 则 `voice.setTapMode()`、长按 `insert(text,'at-cursor')` | 输入组件持有全局语音状态与 DOM 操作，换输入框就要复制一套；AI polish 与语音混在同一组件 |
| `apps/web/app/composables/useVoiceAssistant.ts` | 单例 `state = reactive({ phase, interim, finalText, error, reason, source, startedAt, pushToTalk })`；`VoicePhase` 含 `waking/listening/transcribing/submitted/speaking/abort`；`deliverTranscript()` 优先 `getActiveSmartInput()?.insert()` 否则回填 copilot | 一个单例同时承担「引擎」「业务路由」「全局浮层状态」三种角色，三场景互相污染；`state` 是全应用共享的 |
| `apps/web/app/composables/useRemoteTranscribe.ts` | `MediaRecorder` → `POST /api/ai/transcribe` → faster-whisper；`PARTIAL_INTERVAL_MS=3000`；`recorder.start(250)`；partial 用 `chunks.slice()` **累积整体转写**（分片缺 webm 头不能直接拼）；`flushPartial()` 防重；4s `MIC_TIMEOUT` 与迟到 stream 保护 | 录音/切片/转写调度/网络全在一个 composable，无法被三个场景独立实例化 |
| `apps/web/app/components/voice/VoiceOverlay.vue` | Teleport body 浮层，props `visible/phase/interim/finalText/pushToTalk`，emits `confirm/retry/cancel/release/press` | 只读全局单例状态，不能作为某个输入框自身的 interim 渲染层 |
| `apps/web/app/composables/useSmartInputTargets.ts` | 全局 `targets Map` + `activeId`，`focusin/focusout` 延迟 120ms 锁定最近聚焦输入框 | 用「最近聚焦」隐式决定回填目标；Dialog 开关、Copilot 与写作页并存时归属靠猜 |

`apps/web/app/pages/writing.vue:39,44,47` 三处 `Textarea v-model="draftText" ... smart target-id="writing.draftText"` 共用同一个 `target-id`（实际是三个不同字段），本身就是全局注册表模型的隐患。

---

## 3. 组件契约设计（核心）

### 3.1 分层

```
VoiceInput.vue            ← 唯一对外 UI 组件，每个输入框一个实例
  ├─ useVoiceRecorder()   ← 实例级：权限、MediaRecorder、切片、interim 调度、倒计时、取消手势
  ├─ voiceInputCoordinator ← 全局单例：只做「谁在录音」token 仲裁，不持有文本/UI
  └─ VoiceOverlay.vue     ← 默认 overlay slot 实现（也可换成内联 ghost 文本）
```

外部业务（发送 prompt、AI polish、写 `draftText`、打开/关闭 Dialog）**不进组件**；组件只负责「把音频变成一段文本，并把它按约定语义写回 `v-model:value`」。

### 3.2 Props

| Prop | 类型 | 默认 | 说明 |
|---|---|---|---|
| `value` / `modelValue` | `string` | `''` | 支持 `v-model:value` 与 `v-model` 双写；组件**不**直接改外部业务状态以外的东西 |
| `disabled` | `boolean` | `false` | 禁用麦克风（如正在提交、只读态） |
| `locale` | `string` | `'zh-CN'` | 传给转写后端 / Web Speech `lang`；`auto` 时由浏览器语言决定 |
| `id` | `string` | 自动生成 | 实例标识，用于 coordinator 抢占与 e2e 定位；**必填于三场景** |
| `size` | `'sm' \| 'md' \| 'lg'` | `'md'` | 按钮/波形尺寸预设，不承载业务语义 |
| `trigger` | `'press-and-hold' \| 'tap-toggle'` | `'press-and-hold'` | 长按=松手结束；点按=再点结束（Claude 双模式） |
| `insertMode` | `'at-cursor' \| 'replace-selection' \| 'append' \| 'replace'` | `'at-cursor'` | interim/final 如何写入 `value`；写作页用 `at-cursor`，搜索框用 `replace` |
| `strategy` | `'interim-live' \| 'final-only'` | `'interim-live'` | `final-only` 时录音期间不写 value，只发 `interim-change` |
| `interimStyle` | `'inline-ghost' \| 'overlay' \| 'hidden'` | `'inline-ghost'` | ghost 用浅色/下划线临时文本，final 到达时替换；overlay 用浮层（对齐 ChatGPT 波形显隐） |
| `interimVisible` | `boolean` | `true` | 对应 ChatGPT「点波形显隐文字」，false 时仅显示波形 |
| `engine` | `'remote' \| 'web-speech' \| 'auto'` | `'auto'` | `auto`：优先 remote（MediaRecorder→faster-whisper），失败降级 Web Speech |
| `cancelGesture` | `'swipe-up' \| 'swipe-left' \| 'none'` | `'swipe-up'` | 与微信/Telegram 手势对齐；`none` 时只保留取消按钮 |
| `maxDurationMs` | `number` | `60000` | 超时自动 finalize；对齐讯飞 ≤60s 与「取消硬上限」的取舍 |
| `autoSubmit` | `boolean` | `false` | `true` 时 final 后 emit `submitted`，由外部决定是否真的发送（Copilot 场景） |
| `ariaLabel` | `string` | `'语音输入'` | 无障碍标签 |

### 3.3 Emits

| Event | Payload | 时机与归属 |
|---|---|---|
| `update:value` / `update:modelValue` | `string` | interim/final 按 `insertMode` 写回时触发；业务只接这个事件 |
| `interim-change` | `{ text, isFinal: false, source }` | 每轮 partial 转写或 Web Speech interim 到达 |
| `finalized` | `{ text, durationMs, source }` | final 转写落定，value 已更新 |
| `submitted` | `{ text }` | 仅 `autoSubmit` 时；外部执行发送/提交 |
| `recording-change` | `{ recording: boolean, id }` | 开始/结束录音，供外部禁用其他输入 |
| `state-change` | `{ phase: VoicePhase, id }` | 状态机迁移，供浮层/日志 |
| `cancelled` | `{ reason: 'gesture' \| 'button' \| 'preempted' \| 'unmount' }` | 取消时；**不写 value**，由组件回滚临时文本 |
| `error` | `{ code: 'permission' \| 'no-speech' \| 'timeout' \| 'network' \| 'unsupported', message }` | 组件内映射文案；外部只决定要不要 toast |
| `released` | `{ id }` | 释放麦克风 token，coordinator 可交给下一实例 |

### 3.4 Slots

| Slot | 用途 |
|---|---|
| `trigger` | 自定义麦克风按钮（可接现有 Mic 图标 / Copilot 恢复键） |
| `interim` | 自定义临时文本渲染（`{ text, isFinal }`）；默认 inline-ghost |
| `overlay` | 自定义浮层；默认 `VoiceOverlay.vue`（Teleport body） |
| `hint` | 手势提示条，默认「松开发送 · 上滑取消」 |

### 3.5 状态机边界

```
idle → requesting-permission → recording ⇄ transcribing → finalizing → idle
                ↘ error        ↘ cancelled         ↘ preempted
```

**组件内持有**（实例级，不共享）：麦克风流与 `MediaRecorder`、权限状态、interim 文本缓冲与基线值（`baseValue`）、插入位置与光标偏移、倒计时/静音检测、取消手势阈值、错误文案映射、token 持有状态。

**外部持有**：业务值（`v-model`）、发送/提交、AI polish、路由与 Dialog 开关、是否 toast、会话历史。

**关键约束**：`interim` 写入前必须记录 `baseValue` + `selectionStart`，每次用 `baseValue` 重建而不是在上一次 interim 上累加（现有 `InputActions.vue:applyLive` 已这样做，需原样搬进 composable）；final 到达时用 final 文本**替换**临时段而非追加，避免重复（现有 `L3b` 用例验证过）。

### 3.6 三场景互不污染

| 风险 | 机制 |
|---|---|
| 三个实例同时录音 | `voiceInputCoordinator.acquire(id)` 返回 `Symbol token`；同一时刻仅一个有效 token。`acquire` 失败时新实例进入 `error: 'busy'` 或直接禁用按钮；已有持有者被高优先级场景（如 Copilot）抢占时收到 `preempted` 并自动 `abort()` |
| 焦点归属错乱 | 组件仅在**自身 root 的 focusin** 时锁定插入目标；全局 `useSmartInputTargets` 只作为「全局 ⌘⇧K 快捷键没有明确挂载点」时的兼容回退，不再作为组件间主通道 |
| Dialog 关闭后麦克风还开着 | `onBeforeUnmount` 调 `stop({ silent: true })` + `stream.getTracks().forEach(stop)` + `release(token)`；Chrome talk-to-type 的「切标签自动停止并写入」是同类要求 |
| 单例状态串味 | `useVoiceRecorder()` 每次调用创建全新 `reactive` 状态；`useVoiceAssistant.ts` 收缩为「全局引擎适配器 + coordinator 门面」，只服务顶栏/快捷键，不再被三个输入框直接引用 |
| 取消手势冲突 | `cancelGesture` 由 prop 决定；上滑阈值和 tap/hold 阈值都在实例内，不读全局常量 |

---

## 4. 实时转写架构：非流式 faster-whisper 如何逼近「边说边出字」

### 4.1 现状与根因

`useRemoteTranscribe.ts` 当前：`recorder.start(250)` 产生 250ms 分片；`PARTIAL_INTERVAL_MS=3000` 时 `flushPartial()` 把 `chunks.slice()` 打成 Blob 整体 POST。因为 MediaRecorder 分片**不含 webm 容器头**，分片不能直接拼成合法音频，只能「从头到当前整体重转」，然后整体替换 interim。后果：

- 延迟 ≈ 3s 切片 + 1–3s 本机 small 模型推理 ≈ **3–6s**；
- 长语音重复转写，耗时 O(n²)，越说越卡；
- `partialInFlight` 防重导致忙时跳过若干 partial，出现「卡住又跳字」。

### 4.2 三档路线

| 档位 | 做法 | 延迟预期 | 改造成本 | 适用 |
|---|---|---|---|---|
| A. 累积式重转（现状） | 每 3s 把从头到当前的音频整体转写并整体替换 interim | 3–6s | 已实现 | PTT 短句（写作草稿补一句） |
| B. VAD 分段独立转写 | 用 Silero VAD（faster-whisper 内置）在静音处切段；每段输出**独立完整 webm**（每段 `MediaRecorder.start/stop` 或补齐容器头），段结果 append 到 interim，段间用 overlap 去重 | ≈ 段时长 0.8–2s + 单段推理 0.5–1.5s → **1.5–3s**，且不再 O(n²) | 中（要处理容器头/段边界） | 搜索框、Copilot 中等长度输入 |
| C. WebSocket 流式 ASR | 前端按 16kHz PCM 分片推送，后端接 sherpa-onnx / WeNet / 阿里云百炼实时 ASR / streaming-whisper，返回逐字 `isFinal` 事件 | **200–600ms** 逐字 | 高（后端新增流式通道） | 真正的「边说边出字」，作为二期 |

### 4.3 推荐落地顺序

1. **先抽象引擎接口**：`useVoiceRecorder` 只认 `start({onPartial, onFinal})` / `stop()` / `abort()`；remote 与 web-speech 都是实现。这样 B/C 替换不碰组件。
2. **B 档先行**：给现有 `/api/ai/transcribe` 增加「段边界」约定；前端每段用独立 MediaRecorder 实例保证容器合法；interim 用 `baseValue + 已定稿段 + 当前段` 重建，不累加。
3. **C 档预留**：props 已支持 `engine`，后端就绪后新增 `streamingEngine` 实现即可；`interim-change` 的 `{text,isFinal}` 语义与 Web Speech 结果天然对齐。
4. **体验兜底**：无论哪档，录音态先给波形 + 「正在听」；首个 segment 返回即上屏；超时/静音走独立文案（对齐 Docs 的 "We're having trouble hearing you" 与 macOS 蓝色下划线修正）。

### 4.4 延迟口径（诚实标注）

- A 档：3–6s（本机 small 实测推理 1–3s/段，见 [VOICE_LIVE_TRANSCRIPT_RESEARCH.md §3](./VOICE_LIVE_TRANSCRIPT_RESEARCH.md)）。
- B 档：1.5–3s，取决于 VAD 段长；不是逐字。
- C 档：200–600ms 逐字，需服务端流式支持。
- Web Speech 降级：本地引擎 100–500ms，但浏览器覆盖不全、无头不可靠，**只作兜底**。

---

## 5. 迁移方案

### 5.1 迁移步骤（按依赖顺序）

| 步骤 | 动作 | 验收 |
|---|---|---|
| 1 | 新建 `app/composables/useVoiceRecorder.ts`：从 `useRemoteTranscribe.ts` 抽出权限/录音/切片/partial 调度，改为**工厂函数**（每次调用独立状态），保留 4s `MIC_TIMEOUT` 与迟到 stream 保护 | 旧 `voice-ptt-spec` 9/9 不回归 |
| 2 | 新建 `app/composables/voiceInputCoordinator.ts`：token 仲裁 + `preempted` 广播 | 单测：并发 acquire 只有一个成功 |
| 3 | 新建 `app/components/ui/VoiceInput.vue`：实现 §3 props/emits/slots + §3.5 状态机；先接 **writing.draftText**（单实例、最简） | `voice-live-transcript-spec` 的 L3/L3b（增量回填、final 不重复）通过 |
| 4 | 接入 **Dialog.vue 搜索框**：重点验证关闭 Dialog 时 `onBeforeUnmount` 释放麦克风、不回填到已卸载输入框 | 新增用例：开关 Dialog 各 3 次，无 active 轨道残留 |
| 5 | 接入 **Copilot 输入框**：`autoSubmit=true`，final 后 emit `submitted`，外部执行发送；PTT 松手自动提交语义与现有 `⌘⇧K` 一致 | L2 用例（松手自动提交、拿定稿全文）通过 |
| 6 | 精简 `useVoiceAssistant.ts`：保留全局引擎适配器与快捷键入口，删掉对 `InputActions.vue` DOM 的直接写入；`deliverTranscript` 只在无组件实例时走 `useSmartInputTargets` 兼容回退 | 顶栏/快捷键仍可用；三场景不再引用单例 state |
| 7 | `InputActions.vue` 改为 `<VoiceInput>` 的 trigger slot；移除 `TAP_THRESHOLD_MS`、`applyLive`、`watch(voice.interim)` 等散落逻辑 | 组件行数下降，DOM 拼值逻辑只存在 composable 一处 |
| 8 | `VoiceOverlay.vue` 保留为默认 overlay slot；`useSmartInputTargets.ts` 标记 deprecated，待全局快捷键改造后删除 | e2e 全绿后执行 |

### 5.2 迁移清单（勾选式）

- [ ] `useVoiceRecorder` 工厂化，移除模块级可变状态
- [ ] `voiceInputCoordinator` token 抢占 + release
- [ ] `VoiceInput.vue` props/emits/slots 落地（含 `interimStyle`、`interimVisible`）
- [ ] `insertMode` 四种语义均有单测，光标位置正确
- [ ] final 替换 interim 而非追加（L3b）
- [ ] 取消手势：上滑 / 取消按钮 / `preempted` / `unmount` 四条路径都不写 value
- [ ] `onBeforeUnmount` stop + track.stop + release token
- [ ] writing.draftText 三处 `target-id` 拆成真实不同 id（`writing.draftText.main` 等）
- [ ] Dialog 场景卸载清理验证
- [ ] Copilot `autoSubmit` 与现有 `⌘⇧K` 行为对齐
- [ ] `useVoiceAssistant` 降级为适配器，删除 DOM 拼值
- [ ] 保留 Web Speech 兜底与 Firefox 能力检测
- [ ] 真机 ego lite 回归：不 mock MediaRecorder（延续 `OFFLINE_ASR_SPEC` 铁律）
- [ ] 文档同步：`VOICE_INPUT_INTEGRATION_AUDIT.md` / `VOICE_SMART_INPUT_DELIVERY.md` 更新指向新组件

### 5.3 风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| 分片缺 webm 头导致无法独立成段 | B 档无法落地，只能停在 O(n²) 重转 | 每段用独立 `MediaRecorder` 实例（start/stop 各一次），或补写容器头；先写段边界单测 |
| 累积式 interim 长语音越转越慢 | 写作页长草稿卡顿 | `maxDurationMs=60000` + B 档 VAD 切段；超长提示分段输入 |
| Web Speech 静默卡死 / Firefox 不支持 | 降级路径不可用 | 能力检测 + 超时兜底；`engine='auto'` 时 remote 优先 |
| 权限弹窗必须跟随用户手势 | `pointerdown` 外调用 `getUserMedia` 被拒 | 麦克风权限请求必须在 `pointerdown`/click 同步栈内发起 |
| 三场景抢占麦克风产生竞态 | 两段文本串到同一输入框 | coordinator token 校验每次写 value 前都重新确认仍持有 token |
| 现有 e2e 依赖旧全局 API | 迁移期红测 | 分两步：先加新组件并行运行，旧入口保持一个版本；全绿后再删旧代码 |
| 中文标点与热词错误 | 搜索框命中率下降 | 搜索场景用 `insertMode='replace'` 并在 final 后交给外部清洗；不做组件内业务纠错 |

---

## 6. 来源清单

1. 微信帮助中心（语音转文字手势）：https://help.wechat.com/cgi-bin/micromsg-bin/oshelpcenter?Channel=helpcenter&id=120813euejvf141023mnrqzf&lang=en&opcode=2&plat=2&t=help_center%2Fw_topic_detail
2. 微信帮助中心（中文条目）：https://cs.help.wechat.com/hc/zh-cn/articles/11915240382863-%E8%A6%81%E5%A6%82%E4%BD%95%E4%BC%A0%E9%80%81%E8%AF%AD%E9%9F%B3%E8%AE%AF%E6%81%AF
3. Telegram FAQ：https://telegram.org/faq
4. Telegram 语音消息 spec：https://core.telegram.org/blackberry/chat-voice
5. OpenAI — ChatGPT Release Notes（Live Dictation）：https://help.openai.com/en/articles/6825453-chatgpt-release-notes
6. Claude Help — Use voice mode：https://support.claude.com/en/articles/11101966-use-voice-mode
7. Claude Help — Use dictation on Claude Mobile：https://support.claude.com/en/articles/10065434-use-dictation-on-claude-mobile
8. Google Gemini Help — Go Live with Gemini in Chrome：https://support.google.com/gemini/answer/16363185?hl=en
9. Google Chrome Help — Use talk to type in Chrome：https://support.google.com/chrome/answer/18479367?hl=en
10. Google Docs Editors Help — Type & edit with your voice：https://support.google.com/docs/answer/4492226?hl=en
11. Apple 官方指南 — 在 Mac 上听写：https://support.apple.com/en-cn/guide/mac-help/mh40584/mac
12. MDN — SpeechRecognition.interimResults：https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/interimResults
13. MDN — SpeechRecognition.continuous：https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/continuous
14. Chrome for Developers — Voice driven web apps：https://developer.chrome.com/blog/voice-driven-web-apps-introduction-to-the-web-speech-api
15. AssemblyAI — Speech recognition in the browser：https://assemblyai.com/blog/speech-recognition-javascript-web-speech-api
16. Browser voice input gotchas：https://netalith.com/blogs/ai-tools/browser-voice-input-speech-recognition-gotchas
17. 讯飞星火 SpeechLLM：https://xinghuo.xfyun.cn/speechllm/
18. dou-voice（豆包 Web ASR 的 PTT 封装）：https://github.com/veritas501/dou-voice
19. Discord Beginner's Guide：https://support.discord.com/hc/en-us/articles/360045138571-Beginner-s-Guide-to-Discord
20. SYSTRAN/faster-whisper：https://github.com/SYSTRAN/faster-whisper
21. 项目内既有调研：[VOICE_LIVE_TRANSCRIPT_RESEARCH.md](./VOICE_LIVE_TRANSCRIPT_RESEARCH.md)、[VOICE_INPUT_RESEARCH.md](./VOICE_INPUT_RESEARCH.md)、[OFFLINE_ASR_SPEC.md](./OFFLINE_ASR_SPEC.md)

**证据不足、未当作强结论的项**：飞书语音输入手势（[帮助条目](https://www.feishu.cn/hc/zh-CN/articles/041910901604-) 正文未取到）、Slack 语音消息交互（原官方链接 404）、Discord 语音条手势（官方帮助未提及）、通义千问网页端细节。
