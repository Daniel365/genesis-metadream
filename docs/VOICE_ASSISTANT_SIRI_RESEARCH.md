# 全局语音助手重做调研（对标 macOS Siri）

> 调研日期：2026-12-13；范围：`metadream-media` Nuxt4 + NestJS 仓库的全局语音入口、Web Speech API 能力边界、Siri/ChatGPT Voice/Gemini Live/Claude Voice/Raycast Dictation/Cursor Voice 交互范式。
> 本文只做取证与设计，不含任何代码改动。行号对应当前工作树版本；证据强度标注为 **强**（一手文档/源码直读）、**中**（厂商技术博客，细节可复核）、**弱**（搜索摘要/issue，未逐篇全文核对）。

## 0 结论先行

1. **现状不是「一个功能」，而是两套互不对齐的实现**：`AppTopbar.vue` 的 `SpeechRecognitionLike` 单例在 `onend` 里直接 `sendAgenticCopilot(spoken, {api, routePath})` 自动提交（`apps/web/app/components/AppTopbar.vue:186-270`），而 `useAgenticCopilot.ts → copilotActions.ts` 又暴露了一套 `voiceStart/voiceStop → CopilotVoiceBridge → Promise<string>` 的工具桥（`apps/web/app/composables/useAgenticCopilot.ts:1155-1167`；`apps/web/app/composables/copilotActions.ts:76-83,357-376`）。AppTopbar 注册的 bridge 的 `start/stop` 返回 `void`，**违反桥接契约**，通过副驾工具调用语音时永远拿不到文本（`apps/web/app/components/AppTopbar.vue:286-299`）。
2. **功能"有问题"的最大根因是 `continuous=true` + `onend` 无条件提交 + 无重启/无用户意图标志**：Chrome 即使在 `continuous=true` 下也会周期性/静音后强制 `end`（AssemblyAI 2026-11-19 明确说明），当前实现把每次被动 `onend` 当作"用户说完"，于是出现误提交、半句提交、语音意外停止后不再监听等问题（`apps/web/app/components/AppTopbar.vue:229,252-263`）。副驾 `submit()` 忙碌时又只入队不打断（`apps/web/app/composables/useAgenticCopilot.ts:841-856`），语音请求会排在正在执行的任务后面，用户感知为"说了没反应/很久才反应"。
3. **目标方案应是显式的状态机 + 用户意图驱动的结束判定**：`idle → waking → listening → transcribing → submitted → speaking → idle`（任意态可 `abort`）。监听态必须有独立浮层（波纹/电平 + 中间文字 + 明确"取消/确认"提示），结束由用户按键/静音超时双重判定，`stop()`=提交、`abort()`=丢弃（`SpeechRecognition.abort()` 的语义见 MDN），并区分"引擎自己 end"与"用户主动 end"。Siri 的可借鉴点是三种唤醒 + 明确监听态反馈 + 语音/静音回应可选（`support.apple.com`），ChatGPT/Gemini 的可借鉴点是全双工/可打断，Raycast/Cursor 的可借鉴点是 hotkey + 波形/计时 + 「确认/取消」按钮 + push-to-talk。Web Speech API 只能作为过渡引擎：Firefox/in-app browser/Electron 基本不可用、音频发给浏览器厂商、无词表定制、行为随浏览器版本漂移（MDN + AssemblyAI）。
4. **对"完整功能"的最低要求**（用户总要求：多做 spec、e2e、保证完整性）：P0 修契约与误提交、补齐监听反馈/取消/权限降级；P1 补执行中语音确认/取消、播报、多语言；P2 评估可替换的自有 STT 引擎（WebSocket 流式）以脱离浏览器边界。第 5 节给出 ≥10 条 e2e 验收清单。

## 1 现状取证与 bug 根因假设（文件:行号）

### 1.1 现行代码路径

- 全局入口：`apps/web/app/components/AppTopbar.vue:54-70` 麦克风按钮（`aria-label` = `voiceActive ? '停止全局语音' : '开始全局语音'`），点击调用 `toggleVoice()`；`apps/web/app/components/AppTopbar.vue:272-281` 全局 `keydown`：`(meta|ctrl) && shift && key==='k'` → `toggleVoice()`；注意 `Cmd/Ctrl+K`（无 shift）由 `apps/web/app/composables/useCommandPalette.ts:91-103` 处理，二者并存且 Topbar 用 `stopPropagation`。
- 构造函数：`apps/web/app/components/AppTopbar.vue:220-270`。`window.SpeechRecognition || window.webkitSpeechRecognition`（L221），`lang='zh-CN'`（L228），`continuous=true`（L229），`interimResults=true`（L230）。`onresult` 从 `event.resultIndex` 迭代（L235），把 final 追加到本地 `transcript`（L242），把 `transcript+interim` 通过 `setAgenticCopilotInput(preview)` 写进副驾输入框（L245）。`onerror` 对 `no-speech`/`aborted` 直接 return，其他错误 `openVoiceFallback()`（L247-251）。`onend` 清空 `voiceActive`，取 `transcript.trim()` 调用 `sendAgenticCopilot(spoken, {api, routePath})`（L252-263）。
- 桥接：`apps/web/app/components/AppTopbar.vue:286-299` 注册 `{start(){...}, stop(){...}}`，二者均为 `void`；`onBeforeUnmount` 只 `recognition?.stop()`（L302-307）。
- 副驾侧：`apps/web/app/composables/useAgenticCopilot.ts:1140-1167`：`setAgenticCopilotInput()` 只设置 `state.input/open/mode`；`sendAgenticCopilot(text?, injected?)` → `submit(message, {injected: injected ?? {api: cachedApi}})`；`registerAgenticVoiceBridge/startCopilotVoice/stopCopilotVoice` 期望 `Promise<string>`。
- 桥接契约：`apps/web/app/composables/copilotActions.ts:76-83` 定义 `CopilotVoiceBridge { start(opts?) => Promise<string>|string; stop() => Promise<string>|string }`；L357-376 的 `voiceStart`/`voiceStop` action 返回桥接文本，无桥接时提示"当前环境未注册语音桥接，可直接输入文本"。
- 提交/打断：`apps/web/app/composables/useAgenticCopilot.ts:841-857` `submit()` 忙碌时入队（`ui.notify('已排队（N 条）')`）；L908-917 `abortTurn()` 设 `state.stopped=true`、`phase='stopped'`；L1049-1074 `confirmAction(confirmed)` 处理待确认工具调用（纯 UI 入口）。API 侧 `apps/api/src/agentic/tools.registry.ts:204-221` 把 `voiceStart/voiceStop` 注册为模型可调用工具（`continuous` 默认 true）。

### 1.2 Bug 根因假设（按影响排序）

| # | 假设 | 证据位置 | 推理链 |
|---|---|---|---|
| B1 | `continuous=true` 下浏览器强制 `end` 被当作"用户说完"，触发半句/重复误提交；且无 `onend → start()` 重启，第一次自动 end 后语音永久失效，除非用户再次按键 | `AppTopbar.vue:229,252-263`；AssemblyAI 博客"onend restart loop is not optional" | 浏览器结束时 `onend` 无差别提交；用户只说了一半 → 请求发出；之后 recognition 停止但 `voiceActive=false`，用户需重新唤醒 |
| B2 | `stop()` 与 `abort()` 语义混用：用户按按钮"停止"也走 `onend → send`，无法真正取消；组件卸载只 `stop()` 不 `abort()` | `AppTopbar.vue:208-218,295-298,302-307`；MDN `SpeechRecognition.abort()` / `stop()` 定义 | `stop()` 会"返回目前为止的结果"进而触发 onend；想丢弃这段语音时也会提交；无显式 mic track 释放路径 |
| B3 | 桥接契约不一致：类型要求 `Promise<string>`，实现返回 `void`；副驾工具 `voiceStart/voiceStop` 永远得到空串 | `copilotActions.ts:76-83,357-376` vs `AppTopbar.vue:286-299`；`useAgenticCopilot.ts:1161-1167` | 模型调用 voiceStart 后拿不到转写文本，工具链断掉 |
| B4 | 与输入框 submit/队列竞争：语音 end 自动提交时若正在流式/忙碌，仅入队不打断，也没有 steer 标志 | `useAgenticCopilot.ts:841-856`；`AppTopbar.vue:261` | 用户看到"语音提交后半天没反应"，或多个语音片段排队造成重复执行 |
| B5 | 中间结果直接写进正式输入框：`setAgenticCopilotInput()` 把 preview 当作可编辑输入，用户若此时按 Enter/Cmd+Enter，`CopilotComposer.vue:161-195` 会把未定稿文本提交 | `AppTopbar.vue:245`；`useAgenticCopilot.ts:1140-1145`；`CopilotComposer.vue:161-195` | 手指在键盘、嘴在说话时，中间态可能被抢先提交；且写操作会覆盖用户已输入内容 |
| B6 | 权限/安全上下文无预检：没有 `navigator.permissions.query({name:'microphone'})`、没有 HTTPS/localhost 判断；`not-allowed`/`service-not-allowed`/`network` 错误只打 console 或打开 chat，界面无可见说明 | `AppTopbar.vue:201-206,247-251`；AssemblyAI"need a secure context" | 用户看到按钮没反应或"语音失败"，不知道要去浏览器授权/切 HTTPS |
| B7 | 快捷键无 `e.repeat`、输入框焦点、`isComposing` 保护；`Cmd+Shift+K` 长按会反复 toggle，可能与 `Cmd+K` 面板互相抢占 | `AppTopbar.vue:272-281`；`useCommandPalette.ts:91-103`；`CopilotComposer.vue:161-181`（输入侧有 repeat/composing 保护的对比） | 长按快捷键出现 start/stop/start 抖动；中文输入法组合态误触发 |
| B8 | 几乎无监听态反馈：只有按钮图标/颜色变化，`interim` 文本藏在输入框里；没有"正在听/已听到/请确认"的明确状态，也没有电平/波纹 | `AppTopbar.vue:54-70,243-245` | 用户不知道麦克风是否开着、系统是否听到；误以为"卡住了" |
| B9 | 语言硬编码 `zh-CN`，无多语言配置，且无 `phrases`/词表提示（当前浏览器大多不支持） | `AppTopbar.vue:228`；MDN `SpeechRecognition.phrases`（Limited availability） | 英文/混合术语识别差，无法按用户语言切换 |
| B10 | 执行中"语音确认/取消"缺失：`awaitingConfirm` 和 `abortTurn()` 只能 UI 点击；`stopPlan` 只是 UI action | `useAgenticCopilot.ts:908-917,1049-1074,1095` | Siri/ChatGPT 式"说出确认/取消"无入口，破坏 hands-free 闭环 |

> 取证边界：以上是静态源码 + 文档推理，未做运行时复现；B1/B4/B6 属于"高度可能的直接原因"，B3 是"确定存在的契约缺陷"，B10 是"明确的功能缺口"。

## 2 Siri 与主流产品对比（带链接）

| 产品 | 唤醒 | 监听/反馈 | 结束/打断 | 确认与取消 | 结果播报 | 来源与证据强度 |
|---|---|---|---|---|---|---|
| macOS Siri | 按住功能键麦克风键 / 自定义快捷键；点菜单栏 Siri 图标；说"嘿 Siri"/"Siri"（可用性与地区相关） | 激活后直接说话；可设置为"始终显示请求"；回应可选"语音"/"静音" | `Siri，挂断`、控制类语音命令；按住唤醒松开可结束（按键语义） | 对部分动作（如发送信息）有确认流程，设置里可调整无需确认的自动发送 | 语音/静音回应可选，可改变体/声音/语言 | [在 Mac 上打开和激活 Siri](https://support.apple.com/en-cn/guide/mac-help/mchlb66b4ad6/mac)（强）；[在 Mac 上自定义 Siri](https://support.apple.com/en-cn/guide/mac-help/mchl31570551/27/mac/27)（强）；[使用 Siri 查找信息和处理事务](https://support.apple.com/en-cn/guide/mac-help/mchl6b029310/mac)（强） |
| ChatGPT Voice（Live / GPT-Live） | Web 消息框 "Start Voice"；App Voice 图标；移动端可"Start with Voice" | Voice 在 chat 内进行，文字同步显示；麦克风控件可静音/取消静音；圆形波形态 | **全双工**：Live 可同时听和说，用户可随时插话打断；过度重叠/噪音会影响识别 | 需要批准的动作会在屏幕上确认；**官方明确"spoken approval is not supported"**（ spoken approval 不支持） | 语音回答 + 文字同步；支持选声音/语言；语音解释"mhmm"等反馈 | [ChatGPT Voice 官方帮助](https://help.openai.com/en/articles/20001274-chatgpt-voice)（强）；[Retiring Advanced and Standard Voice](https://help.openai.com/en/articles/20001638-retiring-advanced-and-standard-voice-in-chatgpt)（强） |
| Gemini Live | Android App 底部 Live / 左滑；"Hey Google, let's talk Live"；Pixel Buds 语音启动 | 对话中可开关字幕、切声音；Hold=暂停、Mute=静音（保持上下文） | 说话即可打断（设置里可开关"Interrupt Live responses"；关闭后仍可点屏幕打断）；End 结束并留 transcript | 通过 Connected Apps 执行动作，可语音 "undo"；无统一 spoken-confirm 说明 | 语音回答 + 字幕；移动端为主，Web 当时不支持 | [Talk naturally with Gemini Live](https://support.google.com/gemini/answer/15274899?hl=en)（强） |
| Claude Voice | 网页/Desktop 右下声波；App 输入框声波；与文字在同一会话切换 | 提示词自动填入输入框；声波/Stop 控件 | **Hands-free**：自然停顿结束；被误打断可继续说；**Push-to-talk**：按住说松开结束 | 未见通用语音确认；有 Stop 按钮 | 语音回答 + 多语言（非英语 beta）；默认不保留音频，仅保留文字 transcript | [Use voice mode — Claude Help Center](https://support.claude.com/en/articles/11101966-use-voice-mode)（强） |
| Raycast Dictation | 全局 hotkey（可单键/组合键）；支持 push-to-talk（按住说松开结束）；macOS 可用 `fn` 键（需系统设置让出） | Dictation Pill：实时波形 + 计时器；AI Chat 中文字实时进入输入框 | 再按 hotkey=接受，`Esc`=取消；AI Chat 中 `Ctrl/Cmd+M` 或 Enter=接受，`Esc`=取消 | "接受/取消"是明确二元操作；可设置自动提交（Disabled/Always/**On Keyword**——说关键词即提交并移除该词） | 只转文字，不朗读；支持历史/重试/样式/词表 | [Raycast Manual — Dictation](https://manual.raycast.com/ai/dictation)（强） |
| Cursor Voice Input | 聊天输入框麦克风；Agents Window 按住 `Ctrl+M` | 录音时 UI 有波形、计时、取消/确认按钮 | 松开结束；**整段录音 + batch STT** 提升准确性与可靠性 | 录音中可取消/确认 | 文字回填，不朗读 | [Cursor Changelog 3.1 — Upgraded voice input](https://cursor.com/changelog/3-1)（强） |

**归纳出的设计准则**：

- 唤醒必须是显式且可配置的（按键/长按/语音词三者选其一或组合），且按键要做 `repeat` 去抖；Raycast 的"单键 hotkey + push-to-talk"与 Siri 的"按住麦克风键"是同一模式。
- 监听态必须有"看得见"的反馈（Siri 波纹 / Raycast Pill 波形+计时 / Cursor 波形+计时），并把中间文字与"可提交文本"分开呈现。
- 结束判定不要只看静音：Claude 明确"自然停顿不失联"，Cursor 改为整段 batch STT + 确认按钮；Raycast 支持说完关键词自动提交——本方案采用"**用户主动结束 + 静音宽限 + 显式确认**"组合，而非 `onend` 直接提交。
- 全双工打断是 ChatGPT Live/Gemini Live 的高级形态，需后端流式音频支持；当前 Web Speech API 是半双工，只能做到"说话中按一下打断/播报中语音检测"，应在文档与 e2e 中把预期写清。
- 播报是可选能力且必须提供静音模式（Siri 的"首选静音回应"、ChatGPT 的文字同步、Raycast 的纯文字）。

## 3 Web Speech API 能力边界与坑

### 3.1 规范/能力（MDN，证据强度：强）

[MDN — SpeechRecognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition)（最后修改 2026-11-16）：

- 顶部标注 **Limited availability**："This feature is not Baseline because it does not work in some of the most widely-used browsers."。
- 属性：`lang`、`continuous`（默认 false）、`interimResults`、`maxAlternatives`、`phrases`、`processLocally`（实验/有限支持）、`unspokenPunctuation`；部分属性属非基线能力，不能假设可用。
- 方法：`start()`、`stop()`（"attempts to return a result based on the audio captured so far"）、`abort()`（"Stops … and doesn't attempt to return a SpeechRecognitionResult"）——**本方案据此把 stop 定义为"提交"、abort 定义为"丢弃/取消"**。
- 事件：`start`、`audiostart`/`audioend`、`soundstart`/`soundend`、`speechstart`/`speechend`、`result`、`nomatch`、`error`、`end`。当前实现只用了 `result/error/end`，缺少 `start`/`audiostart` 等可用于精确状态切换的事件。
- 隐私：MDN 指出部分浏览器默认使用服务端识别引擎，离线不可用，除非要求本地处理（`processLocally`）。

### 3.2 生产常见坑（AssemblyAI 2026-11-19，证据强度：中——厂商博客，但代码与行为描述可逐条复核）

来源：[Speech recognition in the browser using the Web Speech API](https://www.assemblyai.com/blog/speech-recognition-javascript-web-speech-api)。

1. **强制结束**："Chrome terminates recognition sessions on its own, regardless of `continuous = true` — after a stretch of silence, and periodically even during continuous speech." 长会话必须在 `onend` 里根据"是否用户主动停止"决定是否 `start()` 重启。
2. **累计结果**：`event.results` 是累积的，必须从 `event.resultIndex` 开始迭代；"skipping this is the single most common bug"（当前代码 L235 已正确使用）。
3. **错误分类**：`no-speech`（短暂停顿）和 `aborted`（正常 stop）不是真失败，不应直接弹降级；`not-allowed`/`service-not-allowed`/`network` 才需要显式提示。
4. **安全上下文**：HTTPS 或 localhost；`file://` 在 Chrome 不工作；iframe 需 `allow="microphone"`（也可参考 [textintoaudio 浏览器支持页](https://textintoaudio.com/speech-recognition-browser-support)，证据强度：弱）。
5. **浏览器矩阵**：Chrome/Edge/Safari/Chrome Android 可用但都带前缀且行为不同；Firefox 实际不可用；App 内 webview 常直接拒绝麦克风；Electron/嵌入 webview 通常没有识别服务。→ 降级路径必须是产品级路径，不是一个 toast。
6. **无法控制模型**：无词表提示/领域适配、无版本锁定、无说话人分离、只能用默认麦克风、音频交给浏览器厂商；噪音/口音/远场退化明显；静默失败（无结果、不触发事件）难排查。
7. **端点检测靠静音**：纯静音计时会把思考中的停顿当结束；生产级替代方案用语义完整性 + 可调 silence 阈值 + `end_of_turn_confidence`（这是替换引擎的论据，不是当前 Web Speech API 的能力）。

### 3.3 与项目直接相关的坑映射

- B1 ← 坑 1；B2 ← MDN `stop`/`abort` 语义；B5 ← 坑 2（当前正确）+ `interim` 处理位置不当；B6 ← 坑 3/4/5。
- iOS/Safari 特别注意：Safari 的识别引擎与 Chrome 不同且用户手势要求更严格（坑 5）；社区 issue 报告 Safari iOS 在播放 `<audio>/<video>` 后识别停止（[WebKit Bug 321436](https://bugs.webkit.org/show_bug.cgi?id=321436)，证据强度：弱，未逐条复现），Chrome 也有 `network` 报错的 issue（[Google Issue 435768577](https://issuetracker.google.com/issues/435768577)，证据强度：弱）。把这些放入 e2e 的"真机矩阵"而非 P0 逻辑假设。

## 4 目标状态机与详细 spec

### 4.1 状态机

```
                    wake(hotkey/button)          onstart/audiostart
  idle ───────────────────────────────► waking ──────────────────────► listening
   ▲                                     │                                │
   │                             permission/error                    result(interim)
   │                                     ▼                                ▼
   │                                  error ──► idle          listening(interim 文本更新/电平)
   │                                                                      │
   │              abort(hotkey/Esc/按钮/页面隐藏)                      final+userStop
   │                                                                      ▼
   │                                                             transcribing (短确认窗)
   │                                                                      │
   │                                                        confirm / silence-grace 超时
   │                                                                      ▼
   └───────────────────────────────────────────────────────────────── submitted
                                                                           │ (runTurn/stream)
                              voice "stop/cancel" 或 UI abort  ◄─────────────┤
                                     ▼                                       ▼
                                   idle ◄───────────────────────────────── speaking (可选 TTS)
```

**状态定义与迁移表**

| 状态 | 进入条件 | UI 反馈 | 允许事件 → 目标 |
|---|---|---|---|
| `idle` | 初始 / 播报完成 / abort 完成 | 按钮默认态，无浮层 | `wake`→`waking` |
| `waking` | 用户按 `Cmd/Ctrl+Shift+K` 或点击按钮；权限预检通过 | 浮层出现 + 波纹"准备中"；麦克风权限请求中显示说明 | `engineStart`→`listening`；`permissionDenied/notSupported`→`idle`+降级说明；`abort`→`idle` |
| `listening` | `onstart`/`audiostart` 触发 | 波纹/电平（由 `onaudiostart`/`speechstart`/音量模拟）、中间文字、计时、Esc/按钮"取消"提示 | `interimResult`→本态更新；`userStop`→`transcribing`；`abort`→`idle` 丢弃；`engineEnd(非用户)`→按策略重启或进 `transcribing`；`no-speech` 宽限计时→`transcribing`（无文字则 `idle`） |
| `transcribing` | 用户主动 stop 或宽限结束 | "正在整理你说的话…"；显示定稿文本 + 「确认发送 / 重说 / 取消」；可配置 800ms 自动确认（Raycast "On Keyword" 模式的简化） | `confirm`→`submitted`；`abort/cancel`→`idle`；`retry`→`waking` |
| `submitted` | 确认后调用 `sendAgenticCopilot` | 浮层收敛为小状态条"已发送"；副驾进入 streaming | `turnDone`→`speaking` 或 `idle`；`voiceCancel/stopPlan`→`abortTurn()`→`idle` |
| `speaking` | 可选 TTS 播报开始 | 字幕/文本优先展示；播报中麦克风保持可唤醒 | `ttsEnd`→`idle`；`bargeIn`（语音/按键）→停 TTS→`listening`；`abort`→`idle` |
| `abort`（横切动作） | Esc / 再次按键 / 点击取消 / 页面隐藏 / 权限撤销 / `visibilitychange` | 立即停止波纹，清空 interim，显示"已取消"一闪 | →`idle`；**必须调用 `abort()` 而非 `stop()`**，避免触发 `onend → send` |

### 4.2 接口契约（目标）

```ts
// 语音引擎适配器：隔离浏览器差异，便于未来替换 STT
interface VoiceEngine {
  start(opts: { lang: string; continuous: boolean; interimResults: boolean }): Promise<void>;
  stop(): Promise<string>;     // 用户确认结束：返回最终转写
  abort(): void;               // 丢弃当前会话，绝不返回文本
  onInterim(cb: (text: string, level?: number) => void): () => void;
  onState(cb: (e: { type: 'start'|'end'|'error'; error?: string; intentional: boolean }) => void): () => void;
  dispose(): void;             // abort + 释放 getUserMedia track（若自行采集）
}

// 状态机 API（composable：useGlobalVoice）
interface VoiceController {
  phase: VoicePhase;             // idle|waking|listening|transcribing|submitted|speaking|abort
  interim: string;               // 仅中间态，禁止直接写入正式输入框
  finalText: string;
  error: string | null;
  wake(source: 'hotkey'|'button'|'voice'): Promise<void>;
  confirm(): Promise<void>;      // → sendAgenticCopilot(finalText, {api, routePath})，仅空闲/可打断时直接跑
  cancel(): void;                // abort + 清空
  retry(): Promise<void>;
}
```

与副驾的契约修正（必须同时改，否则功能仍断）：

1. 统一 `CopilotVoiceBridge.start/stop` 的返回值为 `{ text: string }` 或 `string`，AppTopbar 侧返回 `Promise<string>`（消除 B3）；废弃"两套语音路径"，让 `sendAgenticCopilot` 成为唯一提交口。
2. `submit()` 增加 `source: 'voice'` 与 `interruptIfBusy` 语义：语音提交遇到 busy 时要么 `abortTurn()` 后 steer 插队，要么明确提示"当前任务执行中，已排队/已打断"（消除 B4）。
3. 语音确认/取消映射到既有 `confirmAction(true/false)`（`useAgenticCopilot.ts:1049-1074`）；语音 stop/cancel 映射到 `abortTurn()`（L908-917），二者不可混用。
4. `setAgenticCopilotInput()` 不再被 `onresult` 直接调用；只在 `confirm()` 后把定稿文本作为一条消息提交，避免覆盖用户输入与 Enter 抢提交（消除 B5）。

### 4.3 UI 反馈（参考 Siri，但不复制其视觉资产）

- **唤醒**：屏幕底部/右上独立浮层（非输入框），出现 120–180ms 的"点亮/展开"动效；波纹使用抽象同心圆/扫光而非 Siri 彩色球体；macOS 上可用 ` Cmd+Shift+K`（保持现有快捷键）并显示按钮 tooltip。
- **监听中**：三要素同时可见——① 波形/电平（可用 `speechstart`/`soundstart` 事件粗粒度驱动，若自采集则用 WebAudio Analyser 精确驱动）；② 中间文字（灰色斜体，标注"识别中"）；③ 明确退出方式（"按 Esc 取消" / "再按一次快捷键发送"）。
- **定稿**：中间文字转黑并显示"说完啦？确认发送 / 重说 / 取消"；自动确认窗口（默认 800ms，可关）只在用户主动 stop 且文本非空时启动；纯静音导致的 end 必须先进入确认，不可静默提交。
- **执行中**：状态条"正在执行…"，语音可说"取消/停止"触发 `abortTurn()`；`awaitingConfirm` 时语音可说"确认/取消"触发 `confirmAction(true/false)`；识别到命令词后在浮层显示"听到：取消"，给用户 500ms 可见反馈再执行。
- **播报**：默认关闭（跟随用户设置）；开启时用 `speechSynthesis`，显示字幕，允许按键/语音打断（barge-in）；播报期间不阻塞麦克风。
- **无障碍**：`role="status"` + `aria-live="polite"` 播报状态变化；按钮 `aria-pressed` 反映 voiceActive；键盘可完成唤醒/确认/取消全流程。

### 4.4 权限与降级

- 唤醒前预检：① `window.isSecureContext`（HTTPS/localhost）；② 构造器存在；③ `navigator.permissions.query({name:'microphone' as PermissionName})`（若支持）。不支持/拒绝时进入"降级模式"：打开副驾输入框并把焦点放进去，浮层明确写原因（"当前浏览器不支持语音识别，请用键盘输入" / "麦克风权限被拒绝，请在浏览器地址栏允许麦克风后重试" / "需要 HTTPS 或 localhost"）——对应 B6。
- `not-allowed` → 引导授权；`service-not-allowed` → 检查站点权限；`network` → 提示网络/浏览器服务；`no-speech`/`aborted` → 状态机内部消化，不弹错误。
- 无语音 API（Firefox、Electron、App 内 webview）时，快捷键行为改为：打开副驾输入框 + 预填空 + 焦点，用户键盘输入；Raycast 式的"hotkey 仍能唤起输入界面"保证快捷键不失效。
- 组件卸载/`visibilitychange`/路由切换：`abort()` + 事件监听清理 +（若使用自采集）`track.stop()` 释放麦克风。

### 4.5 多语言

- `lang` 从用户设置读取，默认 `zh-CN`；支持 `en-US`/`ja-JP` 等常用值；识别语言与 TTS 语言独立设置（参考 Claude 的 voice language 与 display language 分离）。
- 中英混说场景：zh-CN 引擎对英文术语可能退化；P1 增加"语言切换"入口，P2 评估支持多语言/词表 bias 的流式 STT。
- 所有用户可见文案走 i18n；错误原因、浮层提示、e2e 断言均按语言键而非硬编码。

## 5 e2e 验收清单（≥10 条）

| # | 场景 | 步骤 | 通过标准 |
|---|---|---|---|
| E01 | 快捷键唤醒（mac） | 在任意页面按 `Cmd+Shift+K` 一次 | 浮层进入 `listening`；按钮 `aria-pressed=true`；只唤醒一次（长按不抖动，`e.repeat` 被忽略） |
| E02 | 按钮唤醒（Windows/Linux） | 点击 Topbar 麦克风 | 同上；tooltip 显示 `Ctrl Shift K` |
| E03 | 监听态反馈 | 唤醒后说话但不结束 | 波纹/电平可见；中间文字逐字更新且标注"识别中"；正式输入框内容未被改写 |
| E04 | 说完自动/确认提交 | 说话 → 用户主动停止 → 确认窗 | 定稿文本正确；确认或宽限超时后只产生 **一条** 副驾消息；消息内容 = 定稿文本；不出现重复/半句 |
| E05 | 引擎强制 end 不误提交 | 用 mock 在 `listening` 中触发非用户 `end`（模拟 Chrome 静音强制结束） | 不自动提交；浮层保持 `listening` 并自动重启引擎或进入确认态；无"已排队"提示 |
| E06 | 说话中打断/取消 | `listening` 时按 `Esc` / 再按一次快捷键 / 点取消 | 调 `abort()` 而非 `stop()`；浮层回 `idle`；无文本提交；麦克风指示释放 |
| E07 | 执行中语音取消 | 提交一个长任务，执行中说"取消/停止" | 命中 `abortTurn()`；副驾 `phase='stopped'`；浮层显示"已取消"；无二次执行 |
| E08 | 执行中语音确认 | 触发 `awaitingConfirm` 的工具调用，说"确认" / "取消" | 分别调用 `confirmAction(true/false)`；工具侧收到正确结果；浮层回显"听到：确认/取消" |
| E09 | 无权限降级 | 浏览器拒绝麦克风后按快捷键 | 浮层显示"麦克风权限被拒绝"；打开副驾输入框并聚焦；无控制台未捕获异常；键盘输入可正常提交 |
| E10 | 无 API 降级 | Firefox / Electron webview 中按快捷键 | 检测不到构造器 → 直接打开输入框并聚焦，提示"当前环境不支持语音识别"；快捷键仍可用 |
| E11 | 安全上下文 | `http://非localhost` 打开页面 | 预检失败并提示需要 HTTPS；不调用 `start()` |
| E12 | 播报与打断（可选能力） | 开启播报，提交后 TTS 开始；说话插话 | 文字字幕同步；插话即停 TTS 并回到 `listening`；关闭播报时全程静音 |
| E13 | 快捷键冲突 | 在副驾输入框用中文输入法组合态按 `Cmd/Ctrl+Shift+K`；另测 `Cmd/Ctrl+K` | 组合态不误唤醒；`Cmd/Ctrl+K` 仍打开命令面板；两个快捷键互不抢焦点 |
| E14 | 页面卸载释放 | `listening` 中切换路由/关闭页面 | 触发 `abort()`；无遗留监听；若自采集则 mic track 停止；无 `onend → send` 残留提交 |
| E15 | 多语言切换 | 设置切到 `en-US` 后说英文短句 | `lang` 生效；浮层文案走 i18n；提交文本为英文；TTS 语言与识别语言独立生效 |

> 测试实现建议：用 Playwright + 注入 fake `SpeechRecognition`（可控触发 `onstart/onresult/onend/onerror`，暴露 `abort()` 调用计数）覆盖 E01–E09/E11/E13–E15；E10/E12 用真机/真浏览器矩阵手动验收。

## 6 P0/P1/P2 分期

**P0 — 修复"语音功能有问题"（必须上线）**

1. 区分用户 stop 与引擎 end；`stop()`=提交、`abort()`=丢弃；非用户 end 按策略重启或进入确认，禁止直接 `send`（B1/B2）。
2. 统一 `CopilotVoiceBridge` 返回契约；让 `sendAgenticCopilot` 成为唯一提交口，消除双路径（B3）。
3. 语音提交与副驾队列的竞争处理（busy 时明确打断/插队/提示，不再默默排队）（B4）。
4. 独立监听浮层：波纹/中间文字/取消提示；中间结果不再写正式输入框（B5/B8）。
5. 权限与安全上下文预检 + 可见降级文案；错误分类（`no-speech/aborted` 消化）（B6）。
6. 快捷键 `e.repeat`、输入法组合态、输入框焦点保护（B7）。
7. e2e 骨架 + fake SpeechRecognition（E01–E09、E11、E13、E14）。

**P1 — 完整 Siri 式闭环**

1. 用户确认窗（确认/重说/取消）+ 可配置自动确认（Raycast 模式）。
2. 执行中语音确认/取消（接 `confirmAction`/`abortTurn`）；浮层回显命令词（E07/E08）。
3. 可选 TTS 播报 + barge-in 打断 + 字幕（E12）。
4. 多语言设置与 i18n；语言与声音独立（E15）。
5. 真机矩阵：Chrome/Edge/Safari(macOS/iOS)/Android/iOS webview 的证据表与已知问题清单。

**P2 — 脱离浏览器边界**

1. 评估自采集音频 + WebSocket 流式 STT（AssemblyAI/Deepgram/自建 Whisper 等）作为第二引擎，保留 Web Speech API 作为低成本降级；重点解决强制 end、词表、准确率、跨浏览器一致性。
2. 语义端点检测（end-of-turn confidence）替代纯静音超时；支持长语音/多人场景之外的明确边界声明。
3. 全双工语音（listen+speech 同时）需后端实时音频协议支持，对齐 ChatGPT Live/Gemini Live；此阶段再讨论"打断正在播报"的完整体验。

## 7 未取证项

1. **运行时复现**：B1–B10 基于静态代码与外部文档推理，尚未用真实麦克风/浏览器录制复现日志；需在 P0 前用 fake + 真机各跑一遍。
2. **Chrome 强制 end 的具体周期**：AssemblyAI 给出"周期性/静音后"的定性描述，未给出所有版本统一阈值；社区有 ~60s 的说法（[testmuai](https://www.testmuai.com/learning-hub/speech-recognition-api-browser-support)，弱），需实测。
3. **Safari/iOS 特有问题**：WebKit Bug 321436（播放媒体后停止）等只在搜索摘要层核对（弱），需真机验证。
4. **Raycast/Cursor 的实现细节**：仅依据一手文档/更新日志推断其用 batch STT；具体端点检测、模型、延迟均未公开取证。
5. **`phrases`/`processLocally` 的实际可用性**：MDN 标注有限支持，当前 Chrome/Safari 稳定版本是否可用需在目标浏览器验证。
6. **用户偏好**：是否开启播报、自动确认窗口时长、唤醒键是否改为 push-to-talk，需产品确认后写入默认配置（本文给出建议默认值）。
7. **e2e 数据**：尚未建立中文/英文/中英混说及噪音场景的标准语料与断言阈值。

## 8 落地补录：Push-to-Talk（按住说话）实现与验证（2026-12-13）

用户定版口径：「语音是不是靠按键来保持，聆听？ego lite 是可以的」。据此把语音交互从「点击切换」改为 **PTT 按住说话**（对讲机/Siri 式）：按住保持聆听、松手自动提交。

**交互契约**
- 按住状态：`pressToTalk(source)` → `wake()`，`state.pushToTalk=true`，浮层显示「按住中…松手发送」。
- 松手状态：`releaseToTalk()` → 若 `waking/listening/transcribing` 则 `stop()`（保留转写文本），随后仅当 `state.pushToTalk && phase==='transcribing'` 时 `confirm()` 一次提交。`releaseSeq` 防重复提交。
- 两条唤醒路径都走 PTT：①顶栏语音按钮 `pointerdown→pressToTalk` / `pointerup|pointercancel→releaseToTalk`（AppTopbar.vue:176/181）；②全局热键 `⌘/Ctrl+Shift+K` keydown→pressToTalk、keyup→releaseToTalk（AppTopbar.vue:264/278）。
- 点「说完，发送」仍是两段式（stop 后停在 transcribing 等二次确认），只有按住松手才自动发——区分显式长按意图与点按确认。

**关键实现坑（已修）**
1. **全局热键在副驾输入框聚焦时失效**：CopilotComposer.vue:161-178 的 `onKeydown` 对按键 `stopPropagation`，输入框聚焦时 KeyK 的 keydown 到不了冒泡监听。修复：AppTopbar.vue 的 keydown/keyup 监听改用**捕获阶段** `addEventListener(..., true)`，并在 `onKey` 的 `isVoiceHotkey` 分支去掉 `isEditableTarget` 早退——显式组合键不与打字冲突，输入框聚焦也应唤醒。ego 真机捕获监听日志证据：`keys:[{capture K ctrl shift},{capture Control},{capture Shift}]` 无 bubble K（修复前），修复后 hasRec:true/listening→松手 submitted→turns 0→1。
2. **e2e V6 状态污染**：V3/V4/V5 会留下 turn 与聚焦/clarify 状态，V6 原地按 Esc 会走 composer 的 clarify 分支导致 PTT 未唤醒（`1→1`）。修复：V6 开头用 `gotoApp(page,'#sources')` 重新导航拿干净副驾态，再真键盘 `Ctrl+Shift+K` 按住→feed→松手。

**验证**
- ego lite 真机（skill v2.2.1，taskSpace 83）：顶栏按钮 PTT 与全局热键 PTT 两条路径均 `listening→submitted→turn 0→1`。
- `node e2e/voice-siri.mjs`：V1–V6 **6/6 PASS**（V6=按住聆听/松手自动提交且只提交一次）。
- 修复点落在 `apps/web/app/composables/useVoiceAssistant.ts`（pressToTalk/releaseToTalk/pushToTalk 状态）与 `apps/web/app/components/AppTopbar.vue`（热键捕获监听 + PTT 按钮事件）。

**未做（P1 预留）**：TTS 播报 / barge-in / 多语言 i18n 仍是接口位（`voiceExtensions.tts/language/externalEngine`），本轮不含。
