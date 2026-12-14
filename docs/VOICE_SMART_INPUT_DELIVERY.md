# 全局语音 + 输入框语音识别 / AI 优化 —— 落地交付记录

> 承接两份调研：[VOICE_INPUT_RESEARCH.md](VOICE_INPUT_RESEARCH.md)（免费 STT 选型 + 交互范式）、[VOICE_INPUT_INTEGRATION_AUDIT.md](VOICE_INPUT_INTEGRATION_AUDIT.md)（全站输入框盘点 + 接入方案）。
> 本文只记录**实际落地了什么、怎么验证的、踩了什么坑**，不再重复选型论证。

用户需求（原话要点）：
1. 全局语音功能按什么按键触发？悬浮在按钮上加提示。
2. 全站输入框都增加语音输入识别 + 文案 AI 优化；要最好的免费语音识别，且能结合 AI 增强语料（仅输入框）；派子代理调研各大平台（重点参考 GPT 输入框交互、DeepSeek Harness），写文档，最后执行。

---

## 一、需求 1：全局语音触发键 + 悬浮提示（已交付）

- 快捷键：`⌘⇧K`（Mac）/ `Ctrl+Shift+K`（Win）。按住说话、松手发送；轻点开始、再点停止（只回填不发送）。
- 绑定位置：`apps/web/app/components/AppTopbar.vue:317-359`，捕获阶段 `window.addEventListener('keydown', onKey, true)`，输入框聚焦时也能触发（早于 composer 的 stopPropagation）。
- 提示：
  - 按钮 `title`（`:63-70`）："按住说话 / 轻点录音（⌘⇧K）"，录制中变"停止语音输入"。
  - hover 浮层（`:84-100`）：说明按住/轻点两种模式与快捷键 `kbd`，不支持浏览器时给降级提示。
- 验证：真机探针确认 aria/title 正确，快捷键绑定为捕获阶段。E2E `voice-ptt-spec.mjs` V-A/V-B 覆盖按住发送与轻点回填。

## 二、需求 2：全站输入框语音 + AI 优化（核心已交付并验证）

### 2.1 免费 STT 选型结论（详见调研文档）
- 主方案：浏览器原生 Web Speech API（`SpeechRecognition`）——**完全免费**，中文识别质量足够，无需后端、无需密钥。
- AI 增强语料：转写后调 `POST /api/copilot/polish` 做去口水词/断句/标点/同音纠错，五种 mode（polish/shorten/expand/rewrite/fix）。
- 不采用收费 ASR；隐私兜底（本地 SenseVoice ONNX）留作后续，P0 不上。

### 2.2 执行架构（四处改动）
1. **`apps/web/app/composables/useSmartInputTargets.ts`**（新增）：注册表。`registerSmartInput()` 让输入框登记 `{id, el, getValue, insert, supportsAI, aiMode, fieldHint}`；全局 `focusin` 监听锁定"最近聚焦的输入框"为 active，`focusout` 延时 120ms 保留（兼容点按钮时的 blur 竞态）。导出 `getActiveSmartInput` / `deliverTranscript` 分发入口。
2. **`apps/web/app/composables/useVoiceAssistant.ts`**（改）：四处原本硬编码"回填到副驾 composer"的点（onend 提交、confirm、tap、finishTap）统一改为 `deliverTranscript(text)`：有 active smart 输入框 → 回填该框并返回 `handled=true`；否则走原副驾路径。**完全兼容旧行为**。
3. **`apps/web/app/components/ui/InputActions.vue`**（新增）+ **`ui/Input.vue` / `ui/Textarea.vue`**（加 props）：`smart` / `targetId` / `supportsAI` / `aiMode` / `fieldHint`。smart 时右侧（input）或底部（textarea）渲染 Mic + Sparkles 双按钮；`supportsAI=false` 时只渲染 Mic（搜索/短词框）。AI 按钮有选区优化选区、无选区优化全文，回填后弹"已优化·撤销"条（undo 栈 10 条，4s 消失）。
4. **后端 `apps/api/src/common/ai.service.ts` + `ai.controller.ts`**（改）：`AiService.polish()` + `POST /api/copilot/polish`。model 不可用时 `rulePolish()` 规则兜底，永远返回可用文本。

### 2.3 页面接入
- P0 核心：`apps/web/app/pages/writing.vue` 8 个输入框（原稿全文、选题、补充要求、换案例、规避词、补充修改、定稿正文），field-hint / ai-mode 按字段配置，规避词框 `supports-ai=false`。
- P1/P2 推广：见下文「推广状态」。
- E2E 扩展：`e2e/voice-ptt-spec.mjs` 新增 `V-S1` —— 聚焦 smart 草稿框后 tap 语音，断言文字回填到该框且 `/copilot/agent/run` 提交次数为 0。

### 2.4 验证结果
- `apps/api` tsc 通过；`apps/web` `npx nuxt build` 通过。
- `POST /api/copilot/polish` 直连：`{"text":"嗯那个这个语音输入功能它其实挺好用的然后呢","mode":"fix"}` → `{"text":"这个语音输入功能它其实挺好用的。","source":"fallback","mode":"fix"}`。
- 真机（ego-browser）：writing 草稿框渲染双按钮（aria/title 正确）；点 AI 优化 → 值回填 + 撤销条出现；点撤销 → 原文完整恢复；语音 E2E **5/5 PASS**（含新增 smart 回填专项）。

---

## 三、踩坑记录（重要）

### 坑 1：AI 优化按钮点了没反应 —— 根因是 codex CLI 冷启动，不是前端逻辑
现象：点 AI 优化后请求发出但 promise 挂起，`aria-busy` 卡在 `true`，值不回填。排查走了很多弯路（怀疑 `useApi().post`、怀疑 devProxy 连接池、重启 3100/3101），最后靠"带 body 的请求 ~8s、无 body 秒回"定位到：`apps/api/.env` 配了 `AI_LOCAL_AGENT=codex`，`polish()` 经 `chat()` 走本机 codex CLI 子进程，每次冷启动 ~8 秒，远超前端等待。
**修复**：`polish()` 输入框高频低延迟场景**绝不走 codex**，改为只走云端 OpenAI-compatible 通道（8s timeout），未配置云端直接 `rulePolish()` 兜底。改后响应 ~2-20ms。
教训：输入框润色是低延迟路径，必须和"长文生成走 codex"的链路分开；`chat()` 里的 `AI_LOCAL_AGENT=codex` 对短文本是灾难。

### 坑 2：`Input.vue` / `Textarea.vue` 的 attrs 处理
Vue 3 `inheritAttrs:false` 后必须显式 `v-bind="inputAttrs"`（`useAttrs()` 剔除 `class` 后的剩余），只写 `:class` 会把 placeholder/maxlength 等原生属性全丢掉。已重写正确版本。

### 坑 3：`supportsAI` prop 大小写不匹配导致 `:supports-ai="false"` 失效
现象：全局搜索框 / 规避词框标了 `:supports-ai="false"`，真机却仍显示 AI 优化按钮，且 DOM 上出现脏属性 `supports-ai="false"`（字符串 truthy）。
根因：prop 声明为 `supportsAI`（全大写 AI），模板绑定 `:supports-ai` 经 Vue `camelize` 得到 `supportsAi`（小写成 Ai），两者不相等 → prop 未识别 → 被当作普通 attribute 透传到原生 input。
修复：全仓库统一重命名为 Vue 约定的 camelCase `supportsAi`（涉及 useSmartInputTargets.ts / Input.vue / Textarea.vue / InputActions.vue），模板继续用 `:supports-ai`。修复后真机确认 `writing.avoid`、`global.search` 只剩语音按钮、无脏属性。
教训：Vue prop 里连续大写缩写（AI/URL/ID）要写成 `supportsAi`/`siteUrl`/`userId`，模板 kebab 才对得上；否则静默失效极难发现。

### 坑 4：调试探针
- ego-browser 的 `page` 对象无 `.on()` 方法（`TypeError: page.on is not a function`）；监听 fetch 用 `page.evaluate()` 内包装 `window.fetch`。
- 页面内用原生 setter 触发 v-model：`Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el, val)` + `dispatchEvent(new Event('input',{bubbles:true}))`。

### 坑 5（用户真机反馈，重要）：`fallbackToKeyboard()` 无条件弹 Agent —— "还没说话就弹副驾"
现象：用户点全局语音按钮，一句话还没说就弹出 Agentic Copilot 对话窗。ego lite 真机复现：麦克风权限被拒 / 非安全上下文 / 引擎启动失败时，`preflight()` 或 `onerror` 走 `fallbackToKeyboard()`，而该函数第 103 行无条件 `openAgenticCopilot('chat')` 并抢焦点到 `copilot-composer-input`。
根因：把"语音降级到键盘输入"错误地等同于"打开副驾对话"。降级 = 根本没产生任何文本，此时弹 Agent 是自作主张。
修复：`apps/web/app/composables/useVoiceAssistant.ts` 的 `fallbackToKeyboard()` 删除所有 `openAgenticCopilot()` / focus 逻辑，只保留 `notify(reason)` 提示。真正拿到定稿文本后的去向（回填 smart 框 / 回填副驾）由 `confirm`/`toggle`/`onend` 各自负责，与降级路径彻底解耦。
教训：任何"失败降级"路径都不应触发有副作用的主流程（弹窗、发送、跳转）；降级只做提示和状态清理。

### 需求澄清：输入框语音 = 纯语音识别转文字，不调用 Agent
用户明确："输入框的语音输入是不调用 agent 的能力的，就只需要语音识别转文字"。核查确认：输入框 Mic（`ui/InputActions.vue` @click → `voice.toggle('button')`）的 `deliverTranscript()` 有 active smart 框就 `insert(text,'at-cursor')` 返回 handled=true，`onend`/`confirm` 都不再 fallback 到副驾——只回填文字、不发请求。ego 真机验证：`writing.draftText` 点 Mic 转写后文字回填本框，`copilot-composer-input` 不存在、`/copilot/agent/run` 提交数=0。之前唯一的越界是坑 5 的降级路径，已一并修掉。

### 回归加固：e2e 新增 V-D / V-E
`e2e/voice-ptt-spec.mjs` 新增两条断言防退化：
- **V-D1**：`navigator.permissions.query('microphone')` 强制 denied → 点全局语音 → 断言 agent 窗口不可见 + 有键盘降级提示 + 无提交。
- **V-E1**：`writing.draftText` 聚焦 + 注入 fake 引擎 → 点输入框 Mic 两次 → 断言文字回填本框 + agent 窗口不可见 + 无提交。
ego lite 全量 7/7 PASS（原 5 条 + V-D1 + V-E1）；web build=0。

---

## 四、推广状态
- P0 全局搜索 + 命令面板（AppTopbar / CommandPalette，仅语音）：由子代理 `p0-global-p2` 接入中。
- P1 长文本页面（production / cover / repurpose / styles / publish / settings）：由子代理 `p1-pages` 接入中。
- P2 批量组件：按审计文档优先级后续覆盖（搜索/词表类一律 `supportsAI=false`）。

> 子代理完成后本节更新最终清单与构建结果。

---

## 五、语音识别「还是不行」根治（后端 STT 主引擎）

> 承接用户反馈「语音识别还是不行，你再看看」。前面几轮只修了误弹 Agent 和输入框行为，**识别本身一直没真正可用**。这一节是根治。

### 根因：全程依赖浏览器原生 SpeechRecognition，且从未跑过真实识别
- 原 `useVoiceAssistant.ts` 只用 `webkitSpeechRecognition`，所有 e2e 都是**注入 fake 引擎**测状态机，从没验证真实识别。
- ego 真机用真实引擎诊断：`start()` 后 4 秒内 `onstart:0 / onerror:[] / onend:0 / results:[]` —— 引擎既不成功也不报错，直接被 2500ms 超时降级。无头/缺麦克风/引擎厂商服务不通时必现。
- 即便真机可用，`continuous=false` + Chrome 静音强停 + final 结果晚于 onend 到达，也会丢字/误判「没有识别到内容」。
- 调研文档 `VOICE_INPUT_RESEARCH.md` 早就写了正解（SenseVoice/Whisper 类 STT + 原生降级），但一直没落地。

### 方案：MediaRecorder 录音 → 后端 faster-whisper 转写为主，原生降级
- **后端**：`apps/api/scripts/transcribe_upload.py`（ffmpeg 转 16kHz/mono/WAV → faster-whisper small，本机已缓存可离线、零 API Key、中文准确）+ `TranscribeService` + `POST /api/ai/transcribe`（base64 上传，20mb body limit）。
- **前端**：新增 `apps/web/app/composables/useRemoteTranscribe.ts`（MediaRecorder 录音 + getUserMedia 4s 超时防挂起 + 上传转写）；`useVoiceAssistant.ts` 的 `wake()` 优先走远程主引擎，原生 SpeechRecognition 与 e2e 注入工厂降级保留。
- **body 限制**：Nest 默认 100kb 会让 base64 音频 413；`main.ts` 改为手动注册 express.json（20mb + verify 保留 rawBody），MCP 验签不受影响。

### 实测证据
- 后端 API：`POST /api/ai/transcribe`（真实中文音频 base64）→ `{"text":"你好,这是语音转写的端道端验证测试。","ok":true,"provider":"faster-whisper"}`，耗时约 3.7s。
- 真实 webm/opus（浏览器 MediaRecorder 格式）经 ffmpeg→whisper 同样准确。
- ego 真机全链路（fake MediaRecorder 产出真实音频）：`{starts:1, stops:1}`，输入框回填 `你好,这是语音转写的端道端验证测试。`，不弹 Agent、不发送。
- e2e `voice-ptt-spec.mjs` 新增 **V-R1**（远程主引擎链路：fake MediaRecorder + mock /ai/transcribe → 文本回填副驾），全量 **8/8 PASS**；API build=0、web build=0。
- MCP rawBody 验签回归：无签名请求正常返回「签名密钥未配置」，未崩溃。

### 关键坑（复用价值）
- e2e 用 `__mdVoiceEngineFactory` 注入假引擎测状态机时，**必须注入可 `new` 的 class 本身**，不能是箭头函数（getCtor() 返回值会被 `new Ctor()` 调用，否则报 `Ctor is not a constructor`）。
- 远程主引擎用 `state.pushToTalk` 区分「松手 confirm 提交」与「点选回填」，stop 完成后要 `setPhase('transcribing')` 才与原生 onend 语义一致。
- `configureRemoteTranscribe(base)` 在 setup 阶段注入 apiBase，避免在事件回调里调用 `useRuntimeConfig()` 丢上下文。
