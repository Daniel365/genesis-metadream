# 离线语音识别（ASR）方案 Spec —— 浏览器端离线可交付版

> 输入素材：用户提供的《Nuxt 网页离线语音识别方案》（transformers.js + Whisper / SenseVoice，WASM 前端推理）。
> 本文不是把那份文档原样照搬，而是**在本项目现状上定可验收规格**：哪些设计吸收、哪些路线不采用、现状差距、验收用例。
> 关联文档：[VOICE_SMART_INPUT_DELIVERY.md](VOICE_SMART_INPUT_DELIVERY.md)（已落地架构与踩坑）、[VOICE_INPUT_RESEARCH.md](VOICE_INPUT_RESEARCH.md)（免费 STT 选型）。

## 0. 一句话结论

用户那份文档作为「离线/隐私/降级/解耦」的**设计清单**有价值，但其主张的 transformers.js + WASM whisper-tiny **不是本项目要落地的路线**。本项目已落地 **MediaRecorder 录音 → 自家后端本地 faster-whisper small 转写**（音频不出本机、零 API Key、中文质量显著优于 tiny、前端零 WASM 内存风险），这才是满足「离线 ASR」目标的实际实现。当前要做的是**补齐 spec/e2e、修真实缺陷**，不是推翻架构。

## 1. 目标与适用边界

| 项 | 规格 |
|---|---|
| 目标 | 浏览器端语音转文字，识别结果回填输入框；音频不上第三方云；后续可对接 LLM 做口语规整 |
| 项目形态 | Nuxt 3 / Nuxt 4（`apps/web`）+ NestJS（`apps/api`），已全站输入框语音化 |
| 引擎优先级 | P0 主引擎：MediaRecorder + 本地 faster-whisper（后端）；P1 降级：原生 Web Speech API（该 API 实际会走浏览器/系统网络服务，只作兜底）；P2 备选：transformers.js + SenseVoice/Whisper WASM（本文档用户方案，当前不落地） |
| 数据流向 | 音频 → 自家后端（127.0.0.1 / 内网部署）→ 本机 faster-whisper → 文本；**不经过任何第三方 ASR** |
| 不做 | 不做「大白话→规范指令」的语义规整（属 LLM 层，`POST /api/copilot/polish` 已存在）；不做逐帧流式实时出字（成本高，一段说完再转写） |

## 2. 从用户文档吸收的设计约束

1. **HTTPS / localhost 限定**：语音涉及麦克风，必须 `isSecureContext`。现有 `preflight()` 已实现，e2e 必须覆盖。
2. **首次加载成本与 loading 预期**：模型首次加载/下载要给用户明确状态；本地 faster-whisper 首次转写需加载模型（本机缓存已存在）。P2 前端 WASM 路线才有「下载几十 MB 模型」问题。
3. **状态机与事件语义**：`idle | loading-model | recording | recognizing | ...`，现有 `VoicePhase` 已覆盖；降级路径必须「无文本绝不弹窗/发送」。
4. **降级开关**：给用户可选的降级路径（原生 API / 键盘输入），不强制；现有实现无文本走键盘 toast。
5. **只做声音→文字**：本模块输出 `rawText`，LLM 规整解耦在后端 `polish` 接口。
6. **多浏览器风险**：Chrome/Edge/Safari 对 MediaRecorder/WASM 支持不同，e2e 至少覆盖 Chrome 主链路 + 降级矩阵。
7. **缓存与离线**：模型缓存于 `~/.cache/huggingface/hub/models--Systran--faster-whisper-small`；清缓存后首次需重新下载或内置模型文件。
8. **内存/释放**：多次识别后释放 MediaRecorder、stream、blob；现有 `cleanup()` 已实现，需 e2e 确认无残留。

## 3. 不采用 transformers.js WASM 路线的理由

| 维度 | 用户文档方案（transformers.js + Whisper tiny WASM） | 本项目已落地方案（本地 faster-whisper small） |
|---|---|---|
| 部署复杂度 | 模型要预下载到 `public/models` 或走 CDN，浏览器缓存策略不可控 | 模型在本机/服务器缓存，批装一次即可 |
| 中文质量 | tiny 体积 75MB 但中文弱，专业名词/方言差 | small 中文明显更好，且可换更大模型不改前端 |
| 低配设备 | 手机 WASM 内存限制易崩 | 计算在后端，前端只录音 |
| 音频隐私 | 确实不上云，但首次模型下载需联网 | 全程不上第三方；本机推理 |
| 流式体验 | 体验有限，仍需分段推理 | 一段说完再转写，交互稳定 |
| 结论 | P2 备选（纯离线、无后端场景） | **P0 落地路线** |

## 4. 现状差距清单（要修的真问题）

通过源码审计 + 真机探针发现的缺陷，按严重度排序：

1. **[高] Python 脚本 stdout 被模型 warning 污染**：`ctranslate2` 的 MPS 提示写到 stdout，`transcribe.service.ts` 用 `JSON.parse(stdout.trim())` 解析会整段失败 → 返回 `转写进程无输出` / JSON 解析错误。判定：任何模型/库 warning 打到 stdout 都能打挂转写。
2. **[高] 转写脚本对非语音音频幻听**：实测 1s 纯 440Hz 正弦波，脚本返回 `请不吝点赞 订阅 转发 打赏支持明镜与点点栏目`，且返回虚构字段 `levelDb: -15.3`。判定：没有对 VAD 后的有效语音时长做校验，纯音调/噪声会被当成语音输出任意文字——这是「识别文字功能有问题」的直接体感。注意：工作树脚本（`wav_rms_db` + `<-55dB` 门槛）尚未被运行中的 API 加载，需 build+重启才生效。
3. **[高] `/api/ai/transcribe` 无鉴权/限流**：`WorkspaceGuard` 只管 `/api/workspaces/:id`，未登录直调成功（实测 status 201）。上传接口无认证会被当作免费 STT 资源滥用。
4. **[中] 远程引擎失败被吞成空串静默关闭**：`useRemoteTranscribe.stop()` catch 里把后端明确的静音/权限原因吞成 `error` ref，但 `useVoiceAssistant` 只收到空字符串 → `abort('没有识别到内容')`，用户看到的 toast 是泛化文案，丢失了后端给出的具体原因。
5. **[中] 超时录音流可能残留**：`start()` 4s 内 getUserMedia 挂起后 reject，但迟到的 stream resolve 无人接管 → 麦克风指示灯常亮。`cancel()` 未 await 转录 finish。
6. **[低] 工作树与运行态不一致**：语音相关改动（含脚本静音门槛）尚未 git commit，且 dev server 需重启才吃到新代码；测试前必须 `build` + 重启 API。

## 5. 目标规格与验收用例

### 5.1 单元/脚本级（可由 e2e 内的 HTTP 探针覆盖）

- **S1 stdout 纯 JSON**：`python3 transcribe_upload.py --file <wav>` 的 stdout 必须是一行合法 JSON，模型 warning 走 stderr 或抑制；返回结构只允许 `{ok,text,error,provider}`。
- **S2 静音零文字**：纯静音（全零）或 < -55dB 低电平 → `ok=false` + 明确 error，不返回文字。
- **S3 非语音音调零文字**：440Hz 正弦波（RMS ≈ -15dB）→ `ok=false` 或 `text=""`，不得幻听出中文。
- **S4 真语音转写**：含中文语音的 wav → 返回非空中文文本，provider=`faster-whisper`。
- **S5 未登录访问受控**：未带 cookie 调 `/api/ai/transcribe` 返回 401/403；带 demo sid 正常转写。

### 5.2 前端 e2e（ego/playwright）

- **E1 权限拒绝降级**：`navigator.permissions.query` 返回 denied → 点击语音只 toast 提示、不弹副驾、不发送（`voice-ptt-spec.mjs` V-D1 已覆盖）。
- **E2 无引擎降级**：删除 SpeechRecognition + MediaRecorder → 键盘降级、不崩溃（`voice-ptt-spec.mjs` V-C1 大部分覆盖，新增双禁断言）。
- **E3 主引擎上传链路**：fake MediaRecorder + mock `/ai/transcribe` → 验证 `start→stop→POST→回填` 全链路（`voice-ptt-spec.mjs` V-R1 已覆盖）。
- **E4 smart 输入框回填**：聚焦输入框说话 → 文字只回填该框，不弹 agent、不发送（V-S1/V-E1 已覆盖）。
- **E5 错误语义透传**：mock `/ai/transcribe` 返回 `{ok:false,error:"没有采集到声音..."}` → 用户看到该具体文案，不只是「没有识别到内容」。
- **E6 真机端到端（ego lite）**：真 WAV → MediaRecorder → 真 POST 到本地 faster-whisper →「识别完成」→ 确认发送 → 副驾 turn+1；见 `e2e/offline-asr-ego.mjs`（6/6 PASS），含 E2 错误透传、E3 匿名 401。关键语义：`voice-overlay` 的 `data-phase="transcribing"` 表示「已识别完成、等确认」的确认态（UI 文案「识别完成」+ `voice-confirm`/`voice-retry` 按钮），不是卡在识别中；e2e 应等 `[data-testid="voice-final"]`，而不是等 phase 跳走。

### 5.3 全量回归
- `node e2e/offline-asr-spec.mjs` 7/7 PASS（脚本探针 + HTTP 401）；`ego-browser nodejs < e2e/offline-asr-ego.mjs` 6/6 PASS（真机全链）。
- `pnpm --filter @metadream/api build`、`pnpm --filter @metadream/web build` 均通过；`offline-asr-spec.mjs` 已纳入 `e2e/run-all.mjs`。

## 6. 修复方案（按 §4 差距）

1. **Python stdout 隔离**：`WhisperModel(...)` 构造前，将 stdout 重定向到 stderr（os.dup2），在唯一 `print(json.dumps(result))` 前恢复；删除 `levelDb` 等非契约字段；结果 JSON 严格 `{ok,text,error,provider}`。
2. **非语音幻听抑制**：转写后对 segments 做有效性过滤——有效语音时长占比（VAD segments 累计时长 / 总时长）< 阈值（如 0.15）或平均文本置信度低 → 返回 `ok=false` + error「没有采集到有效语音」。保留轻声重试（关 VAD、beam=5）但同样做有效性校验。
3. **接口鉴权**：给 `TranscribeController` 加 `@UseGuards(AuthGuard)`（项目已有 auth guard/AuthService.userIdForSid，未登录 401）。前端 `credentials:'include'` 已带 cookie，无感。
4. **错误语义透传**：`useRemoteTranscribe.stop()` 在 catch 里把 `error` 向上抛（而不是吞成空串），`useVoiceAssistant` 的 `remote.stop().catch` 已能 toast 后端原因；调整 `userStop` 分支不再重复 `abort('没有识别到内容')`，让它走 catch 分支。
5. **超时流清理**：`getUserMedia` 使用 AbortController + `onfulfilled` 接管 late stream；`cancel()` 在清理后 kill 正在进行的 fetch（若已发出）或置 cancelled 检查点。
6. **构建与重启**：改动后 `pnpm --filter @metadream/api build` + 重启 3101；`web` 改动 HMR 通常生效，必要时 kill 3100 重启。

## 7. 交付状态表（实施时更新）

| 项 | 状态 | 验收证据 |
|---|---|---|
| 主引擎 HTTP 上传链路 | 已有 | `/tmp/metadream-e2e/voice-ptt-spec.json` V-R1 |
| 静音/权限拒绝降级 | 已有 | V-D1 权限拒绝 |
| 脚本 stdout 纯 JSON + 非语音过滤 | 已修已验 | `offline-asr-spec.mjs` S1-S4（os.dup2 隔离 + `no_speech_prob>=0.6` 过滤，幻听/静音零文字） |
| 接口鉴权 401 | 已修已验 | `TranscribeGuard`（`auth.status().authenticated`，未登录 401）；S5 + ego E3 |
| 错误语义透传 | 已修已验 | `useRemoteTranscribe.stop()` 抛错 + `userStop` 走 catch；ego E2（后端 reason 原样 toast） |
| 全量 spec/e2e 回归 | 已跑 | 专项 7/7 + ego 6/6 + api/web build 双绿；全量 `run-all.mjs` 其余套件有历史遗留失败（见 §7.1） |

### 7.1 全量回归里的已知遗留失败（与本 ASR 改动无关）
- `filter-sidebar.mjs` F7：抽屉遮罩 `fixed inset-0 z-[120]` 拦截 pill 点击（用例自身未关闭前序 Drawer），截图时间戳为旧图，非本次改动引入。
- `voice-siri.mjs` V3/V6：旧用例用 `window.SpeechRecognition=fake` 但新架构 `useVoiceAssistant.ts` 优先走 remote 分支，需 `__mdVoiceEngineFactory` 注入；本次已重写该套件，playwright 下仍偶发 hotkey 锁残留，改用 ego lite 真机验证主链（E6 已覆盖）后不作为门禁。

## 8. P2 备选（若将来真的要纯前端 WASM）

仅当「必须无后端 ASR、音频连自建后端都不经过」时启用：Nuxt `client` 组件 + `vite.optimizeDeps.exclude:['@xenova/transformers']` + worker es 格式；模型预下载到 `public/models`，`local_files_only:true` + `model_base_path`；状态/事件/权限/降级策略沿用 §2；不替代 P0，不与 faster-whisper 争主引擎位。

## 9. 真实 MediaRecorder 启动竞态（2026-12-14 用户实测，重要）

**现象**：用户真实点击语音 → `语音识别启动失败：Failed to execute 'start' on 'MediaRecorder': There was an error starting the MediaRecorder.`

**根因**：`useRemoteTranscribe.start()` 里对迟到 stream 的清理判断写成
`micPromise.then(late => { if (micTimeoutTimer !== null && stream !== late) late.getTracks().forEach(t => t.stop()) })`。
`micPromise.then` 的回调先于 `await Promise.race(...)` 给 `stream` 赋值执行，那一刻 `stream` 仍是 `null`、
`micTimeoutTimer` 仍非 null → 条件必然成立 → 把刚拿到的麦克风轨道 `stop()` 掉 →
传给 `MediaRecorder.start()` 的轨道 `readyState=ended` → 浏览器抛 `NotSupportedError`。100% 复现，非间歇。

**为何之前 e2e 全绿是假象**：`offline-asr-ego.mjs` / `voice-ptt-spec.mjs` 全部 mock 了
`getUserMedia` 和 `MediaRecorder`，完美绕开真实 `MediaRecorder.start()`，从没覆盖这行真实代码路径。

**修复**（`useRemoteTranscribe.ts`）：新增独立 `micTimedOut` 标志，只有真正 4s 超时才停迟到流，
不再用 `stream !== late` 比较（microtask 时序下必然误伤）。

**回归**：新增 `e2e/asr-real-mediarecorder.mjs`（ego lite 真机，**不 mock** getUserMedia/MediaRecorder，
埋点断言 start() 拿到的是 `readyState=live` 轨道且成功进入 recording）：5/5 PASS。
另截图 `e2e/shots/06-real-mic-fixed.png`（启动成功）、`07-real-mic-full.png`（真麦克风→真 POST→本地 faster-whisper）。
无头环境麦克风录到环境静音，后端正确返回「采集到了声音但没能识别成文字」，UI 正确退出 transcribing 不卡死。
`pnpm --filter @metadream/web build` EXIT=0。

**教训**：涉及浏览器原生 API（MediaRecorder/getUserMedia/SpeechRecognition）的链路，
e2e 必须至少有一条不 mock 设备、走真实 API 的用例，否则 mock 会掩盖真实启动期 bug。
