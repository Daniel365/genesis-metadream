# 语音输入实时转写交互调研与改造方案

> 日期：2026-12-14
> 触发：用户反馈两件事——①全局语音「识别完/识别中要看到文字，才知道说的对不对」；②输入框语音「交互不好，理想是长按一直识别+实时转写」。要求先调研各大平台、写文档、再实现。
> 本文是 `VOICE_INPUT_RESEARCH.md`（选型）、`OFFLINE_ASR_SPEC.md`（后端根治）的续篇，聚焦**实时转写体验**。
> 调研方式：子代理经 web_search/web_fetch 抓取官方页面（部分站点直连被 SSRF 拦截，改 stealth 浏览器取正文），下方「来源」均为实际抓到或搜索命中的真实 URL；抓不到正文的条目标注「信息不足」。

---

## 0. 一句话结论

全局语音：主引擎走的是 MediaRecorder→本地 faster-whisper 的**非流式批次**转写，`state.interim` 从头到尾没被写过，所以浮层 listening 阶段永远是「说点什么…」占位——这就是用户看不到文字的直接原因。输入框：Mic 按钮是 `@click` toggle（点一下开、再点关），没有长按、没有实时回填。改造方向：**分块录音 + 分段增量转写**逼近实时（不引入流式 ASR 大改），把 interim/final 两段文本贯穿到全局浮层与输入框，输入框改长按 PTT + 实时回填。

---

## 1. 平台对比表

| 平台 | 触发方式 | 实时文字反馈 | 结束 / 取消方式 | 可借鉴点 |
|---|---|---|---|---|
| 微信（已验证） | 聊天框左侧声音图标，按住说话 | 按住时显示录音条与时长/波形；文字转写需松手后点「语音转文字」，非边说边上屏 | 松开即发送；上滑取消（低确定性，公开帮助页未抓到正文） | PTT 三态心智：按住=录音、松手=提交、上滑=撤销 |
| Telegram（已验证，官方 spec） | 按住输入框旁麦克风 | 录音计时/波形；语音消息不实时转文字 | 松开发送；**向左滑动取消** | 明确滑动取消 + 可视反馈 |
| iOS / macOS 原生听写 | 听写键/快捷键，边说边听写 | 实时上屏（帮助页正文抓取跳首页，细节信息不足） | 再点一次停止 | 作为「实时上屏」体验锚点 |
| Google Docs 语音输入（已验证） | Tools → Voice typing，点麦克风开始 | 文字实时入文档；麦克风开着可移动光标纠错；**灰下划线词有替代建议** | 说「Stop listening」或点停止；错误提示 "We're having trouble hearing you" | 实时回填光标位 + 边说边改 + 替代词 + 显式错误文案 |
| Chrome talk-to-type（已验证） | 右键输入框选 Talk to Type / 全局热键（mac `Option+Space`，win `Ctrl+Space`） | **波形动作条**表示在听；自动清理口语、补标点 | 点 Done/再按热键；**切标签页自动停止并写入原输入框** | 任意输入框通用 + 波形信号 + 失焦自动收尾防丢字 |
| ChatGPT（已验证，release notes） | 2026-11-18 Live Dictation | 说话实时转写；**点波形可显示/隐藏文字** | 取消 10 分钟上限 | 波形切换文字显隐（隐私/简洁）；长语音不硬截断 |
| Notion（已验证，有限） | Notion Agents app 内 Voice dictation | 帮助页确认支持，长按手势细节未抓到 | 信息不足 | 仅作移动端语音发消息存在性佐证 |
| faster-whisper / 端侧流式 | 非交互，是后端能力 | CTranslate2 重写，`transcribe()` 返回 **segments 生成器**，`word_timestamps`，内置 Silero VAD | — | 分段生成器 + VAD 断句逼近增量；社区 Whisper-Streaming/WhisperLive 可参考 |

**信息不足**：Apple 听写正文、飞书桌面端语音输入、钉钉、Slack 语音消息手势——仅确认能力存在，不纳入强结论。

---

## 2. 两个场景的设计原则

### 2.1 全局 PTT（悬浮按钮 / 快捷键）

1. **三态有限状态机**：待机 → 按住录音 → 松手确认。录音态强可见反馈（波形 + 计时 + 品牌色高亮）。
2. **实时 transcript + 波形双通道**：文字校对内容，波形确认「没哑火」；默认展示实时转写（Chrome 波形动作条、ChatGPT 点波形切显隐）。
3. **松手给「确认 / 重说 / 取消」三出口**：全局语音往往触发动作，误识别代价高，识别完成先展示结果供确认；取消用手势（微信上滑 / Telegram 左滑）或 X 按钮。
4. **错误显式化**：无声/听不清/超时/权限拒绝各有独立文案，保留已识别部分而非整段丢弃（Docs 范本）。
5. **失焦/切页自动收尾**：参照 Chrome，窗口失焦自动结束并落文本或提示，避免录音悬空。

### 2.2 输入框长按语音

1. **长按持续听 + 实时回填光标位**：按住期间边说边把文字写进输入框，不从光标覆盖已有文字（Chrome、Docs）。
2. **流式 / interim 并区分临时与最终**：Web Speech `interimResults=true` 才有 `isFinal=false` 的临时结果；`continuous=true` 持续多段。UI 临时文本浅色/下划线，final 转实色（Docs 灰下划线词）。**注意**：该 API 为 *Limited availability*，Chrome/Edge/Safari 支持较好、Firefox 通常不支持，必须能力检测+降级。
3. **纠错三条路**：①边说边改（加项）；②说完再改（必备）；③一键重说（必备）。
4. **VAD 静音断句 + 时长管理**：停顿处切分，避免超长音频延迟堆积；ChatGPT 已取消 10 分钟硬上限，靠分段而非硬截断。
5. **取消手势可发现**：长按时上滑到取消区取消，过程中给「松开发送 / 上滑取消」提示条。

---

## 3. 关键技术回答：faster-whisper 非流式后端如何逼近实时

faster-whisper 是批次转写（`transcribe()` 返回 segments 生成器，需迭代才真正转写），没有 token 级 interim。逼近方案按投入排序：

1. **分块录音 + 分段转写（本次采用）**：MediaRecorder 录音期间每 ~2.5s 把已录数据切成一段 POST 到 `/ai/transcribe`，段级结果增量拼成 interim；松手后对最后一段做 final 转写。延迟 ≈ 块时长 + 转写耗时（本机 small 实测 1-3s/段），比逐字慢半拍但可接受。
2. **重叠窗口去重**：相邻块加 overlap，按词/句去重减少切词断裂（二期）。
3. **借用内置 VAD**：faster-whisper 集成 Silero VAD，`vad_parameters.min_silence_duration_ms` 可调小做细断句（本次不改后端参数，靠前端分块）。
4. **现成近实时轮子**：Whisper-Streaming / WhisperLive / speeches 支持 streaming，作为二期评估，不在本次范围。
5. **体验缓解**：录音态先显示波形 + 首个 segment 返回即上屏，让用户感知「在实时转写」；追求真正逐字 interim 需 streaming ASR（Sherpa-ONNX/WeNet），二期。

**为何不重复走 Web Speech 原生**：`VOICE_INPUT_RESEARCH.md` 已论证原生在无头/缺设备/引擎不发事件时静默卡死，故主引擎固定 MediaRecorder→本地 faster-whisper，原生只做不支持录音时的降级。

---

## 4. 改造落点（现状 → 目标）

| 模块 | 现状 | 目标 |
|---|---|---|
| `useRemoteTranscribe.ts` | 只有 `start/stop`，整段录完才转写；无 interim 回调 | 新增 `onPartial` 回调：录音中每 ~2.5s 切一段增量转写，结果累加为 interim；`stop()` 做 final 段转写 |
| `useVoiceAssistant.ts` | 主引擎路径从不写 `state.interim`；`settleStop` 只处理 final | 主引擎把 `onPartial` 的文本写进 `state.interim`；松手 final 转写完成前浮层已能显示 interim |
| `VoiceOverlay.vue` | listening 显示占位「说点什么…」，transcribing 才显示 finalText | listening 阶段 display interim（有值高亮+光标），transcribing 阶段若 interim 有值也一并展示，用户全程看得见文字 |
| `InputActions.vue` 的 Mic | `@click` toggle，无长按无实时回填 | 改 pointerdown/up 长按 PTT：按住持续识别，增量文本实时回填到输入框；松手 final 定稿；上滑/拖出取消 |
| 状态/事件 | `state.interim`/`finalText` 已有 | 复用，不新增状态字段；保持 `deliverTranscript` 单一回填口 |

---

## 5. 验收用例（spec / e2e）

- **全局语音实时文字**：按住说话→listening 阶段 `voice-interim` 从占位变为增量文本；松手→按 PTT「松手即发送」语义自动提交，浮层给出「已发送给副驾」回执（确认态走浮层「说完，发送」按钮分支）。
- **输入框长按实时回填**：pointerdown 麦克风→持续 recording；期间增量文本逐步出现在输入框（不覆盖已有内容）；pointerup→定稿；已有光标位插入正确。
- **取消手势**：长按中 pointerleave/上滑→取消，不回填不提交。
- **降级**：无 MediaRecorder 时 Web Speech / 键盘路径仍可用（沿用既有降级）。
- **真机不 mock**：至少一条 ego lite 用例不 mock 设备，走真实 MediaRecorder（延续 OFFLINE_ASR_SPEC §9 铁律）。

### 5.1 实测结果（2026-12-14，ego-browser 真机）

- `e2e/voice-live-transcript-spec.mjs`（本次新增专项）：**6/6 PASS**
  - L1 listening 阶段 interim 增量上屏 ✅
  - L2 全局 PTT 松手自动提交、拿定稿全文、不丢字 ✅
  - L3 输入框长按增量回填、不覆盖已有内容、浮条实时显示 ✅
  - L3b 松手定稿替换临时文本、不重复 ✅
  - L4 上滑取消不回填 ✅
  - L5 不 mock：真实 MediaRecorder.start 拿到 live 轨道、无 NotSupportedError ✅
- `e2e/voice-ptt-spec.mjs`（旧回归，本次修 V-E 长按事件）：**9/9 PASS**
  - V-A 正常 PTT、V-B 轻点 tap、V-S smart 回填、V-C 无 API 降级、V-D 权限拒绝降级、V-E 输入框只转文字、V-R 远程主引擎、V-R2 静音反馈 ✅
- 构建：`pnpm --filter @metadream/web build` EXIT=0（Nuxt 4.7.1）。
- 增量转写为「累积式整体转写」（见 §3）：每 ~3s 把从头到当前的音频整体转写并整体替换 interim；短语音可接受，逐字流式属二期。

---

## 6. 来源

1. MDN — SpeechRecognition.interimResults：https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/interimResults
2. MDN — SpeechRecognition.continuous：https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/continuous
3. Can I use — Speech Recognition API 支持表：https://caniuse.com/speech-recognition
4. 微信帮助中心 — 如何发送语音消息：https://cs.help.wechat.com/hc/zh-cn/articles/11915240382863-%E8%A6%81%E5%A6%82%E4%BD%95%E4%BC%A0%E9%80%81%E8%AF%AD%E9%9F%B3%E8%AE%AF%E6%81%AF
5. Telegram 官方 — 语音消息手势 spec：https://core.telegram.org/blackberry/chat-voice
6. Google Docs Editors Help — Type & edit with your voice：https://support.google.com/docs/answer/4492226?hl=en
7. Google Chrome Help — Use talk to type in Chrome：https://support.google.com/chrome/answer/18479367?hl=en
8. OpenAI Help — ChatGPT Release Notes（Live Dictation）：https://help.openai.com/en/articles/6825453-chatgpt-release-notes
9. Notion Help — Notion AI app for iOS：https://www.notion.com/help/notion-ai-app-for-ios
10. SYSTRAN/faster-whisper GitHub：https://github.com/SYSTRAN/faster-whisper

**信息不足项**（仅确认能力存在，未取到手势正文）：飞书 https://www.feishu.cn/hc/zh-CN/articles/041910901604- ；Apple 听写 https://support.apple.com/zh-cn/guide/iphone/iphd6a1ca390/ios 。
