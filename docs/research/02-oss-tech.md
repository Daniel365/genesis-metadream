# MetaDream Media 技术选型调研：音色克隆 / 情感 TTS / 数字人唇形驱动

> 调研日期：2026-12-14（Asia/Shanghai）　调研人：research-oss-tech 子代理
> 方法：GitHub REST API（`/repos/{owner}/{repo}`、HuggingFace API）、README/LICENSE 原文、厂商定价页与官方文档直抓；所有外部数字均视为调研时点的公开口径，标注「未核实」的为未拿到原页或口径冲突项。
> 关联文档：[DIGITAL_HUMAN_RESEARCH.md](<../DIGITAL_HUMAN_RESEARCH.md>)（2026-12-12 版，本文 D 节在其基础上做增量更新，不重复展开）。

---

## 0. 结论摘要（10 条）

1. **开源中文情感 TTS 第一梯队 = IndexTTS-2.5 + CosyVoice3-0.5B-2512 + VoxCPM2**。IndexTTS2 独有「情感-音色解耦 + 8 维情感向量 + emo_alpha 强度 + 文本自动生成情感」；CosyVoice3 支持 instruct 自然语言指令（情感/方言/语速）+ 150ms 级双流式；VoxCPM2 用括号文本描述控制克隆（"Controllable Cloning"）且输出 48kHz。三者仓库均为商用友好许可（IndexTTS 为 B 站自定义协议：免费商用，MAU>1 亿或年收入>10 亿元需单独授权；CosyVoice / VoxCPM 为 Apache-2.0）。
2. **情感表达路径首选「文本 → LLM 情感标注 → 模型原生情感条件」**：IndexTTS2 的 `use_emo_text/emo_text/emo_alpha` 或 CosyVoice3 的 `instruct` 文本指令，最贴合「文案自动带感情朗读」；参考音频情绪迁移（emo_audio_prompt）与 8 维情感向量（vec1–8）作为第二种精细控制；SSML `<mstts:express-as>` 仅走 Azure/火山等商业接口。
3. **注意许可证雷区**：F5-TTS 代码 MIT 但预训练权重 CC-BY-NC（Emilia 非商用数据）；Spark-TTS 仓库 Apache-2.0 但 HF 权重 cc-by-nc-sa-4.0；ChatTTS AGPL-3.0 + 权重 CC-NC；Higgs Audio v2/v3、Fish Speech S2-Pro / Fish Audio Drama 3 权重为研究/社区协议（商用需书面许可或年收入阈值）；Sonic CC-BY-NC-SA-4.0 不可商用；LivePortrait 代码 MIT 但依赖 InsightFace 检测模型（非商用，商用需替换）——这几项上生产前必须过「模型许可台账」。
4. **样本门槛已极低**：GPT-SoVITS zero-shot 5 秒、Fish Speech 10–30 秒、CosyVoice3/IndexTTS2/VoxCPM2 数秒到十几秒参考音频；而 ElevenLabs IVC <2 分钟、PVC ≈30 分钟（Creator $22/月 起）；Duix/Fish-Speech 微调一般 10 秒–1 分钟。
5. **开源侧「情感可控」成熟度排序**：IndexTTS2 (emo vector/text/ref/alpha) ≥ VoxCPM2 (bracket 描述) ≈ CosyVoice3 (instruct + RL) > Fish S2-Pro（自然语言标签）> GPT-SoVITS v3/v5pro（靠参考音频）≈ F5-TTS；ChatTTS 只有韵律 token 无情绪控制；Kokoro 无克隆。
6. **商业 API 选型**：中文情感 + 克隆 + 合规三优 = **火山引擎豆包语音（声音复刻 2.0 + 情感预测）**与**阿里百炼 CosyVoice 商业版**；全球出海 = **ElevenLabs（v4，v3 alpha 已被迭代）**、**Cartesia Sonic 3（低延迟）**、**Hume Octave（副语言描述，注：已停止 API 访问）**；需要 instructions 自然语言控制但不克隆的 = **OpenAI gpt-4o-mini-tts（已标 deprecated，2027-01-06 关停，迁移到 gpt-realtime-2.1-mini）**；**讯飞超拟人语音**以「超拟人 + 副语言现象」为卖点但单价与复刻门槛需在后台确认（页面为 JS 渲染未抓到价格，未核实）。
7. **数字人驱动实时性排序**：Duix-Mobile（端侧 <120ms 响应延迟，需 15 秒–2 分钟视频）> MuseTalk 1.5（V100 30fps+，4GB 显存可跑）> LatentSync 1.6（512×512 唇部局部重绘，嘴型最清晰，推理需 18GB / 1.5 版 8GB，**不支持实时**）；**HunyuanVideo-Avatar / InfiniteTalk / Wan2.2-S2V** 属「高质量离线」档；**LiveAvatar** 是唯一 14B 级「长时实时流式」开源模型，但 4 步采样需 5×H800（v1.1 FP8 可 48GB 单卡跑）。
8. **开源数字人商用许可区分**：Apache-2.0 = EchoMimicV2/V3、FantasyTalking、HunyuanVideo-Avatar（仓库 NOASSERTION，需核 LICENSE 原文为腾讯许可，未核实细节）、InfiniteTalk、MultiTalk、LiveAvatar、Duix-Avatar（README 写明免费商用，>10 万用户或年收入>1000 万美元需签协议）；MIT = MuseTalk、LivePortrait（替换 InsightFace 后）、JoyVASA、Hallo2/3；**非商用/不可商用** = Sonic、LivePortrait 的 InsightFace 检测模型；ChatTTS 为 AGPL 代码 + CC-BY-NC 权重，按当前权重许可不可商用。注意 README 中 MuseTalk「实时」是 30fps 生成，但首帧延迟与离线批量需走队列。
9. **质检/预处理工具链**：**WhisperX**（BSD-2，26.8k★，强制对齐+说话人分离）、**pyannote.audio**（MIT 仓库，10.9k★，**模型权重需 HuggingFace 同意条款**，diarization 生产需付费或自托管权重）、**Demucs**（MIT，10.4k★，人声分离去背景音）；三者用于「样本清洗 → 克隆质量」的质检闭环。
10. **推荐落地组合（三档）**：**MVP（云 API）** 以火山豆包语音复刻 + 即梦数字人 API 在 2–4 人日上线；**P1 混合**（6–10 人日）本地 IndexTTS-2.5 或 CosyVoice3 负责「文案自动带感情」，唇形用 MuseTalk 1.5（实时交互）/ LatentSync 1.6（高质量离线）或云即梦 API 兜底；**P2 全栈自托管**（需 1× RTX 4090 24GB 跑 TTS + 1× L40S/A100 控唇形，月 GPU 成本约 ¥2,000–6,000 自建或 ¥4,000–12,000 租用，视并发）。对一个 NestJS + FastAPI + Nuxt 的自媒体工作台，**P1 混合档最划算**：体验可控、许可风险最低、可逐步替换。

---

## 1. 开源 TTS / 音色克隆对比大表

> ★ 为 2026-12-14 GitHub API 实测值；显存为官方 README/论文口径或注明的估算；「未核实」表示未拿到原始数据。

| 模型 | 开发者 | ★ | 代码许可 | 权重许可 | 克隆样本 | 中文 | 情感/风格控制 | 流式/实时 | 显存 | 活跃度 |
|---|---|---|---|---|---|---|---|---|---|---|
| **IndexTTS2 / 2.5** | B 站 Index 团队 | 25,563 | Bilibili Model Use License（自定义） | 同左（免费商用；MAU>1 亿或年收入>10 亿元需单独书面许可；不得用其改进其它 AI 模型） | 数秒–十余秒参考音频（zero-shot） | ✅ 中英日西阿 | ⭐ **最强**：情感-音色解耦、`emo_audio_prompt` 参考情绪迁移 + `emo_alpha` 强度、8 维情感向量、`use_emo_text` 按文案自动生成情感、`duration_factor` 0.5–2.0 控速 | 批量离线；vLLM 部署（未承诺实时） | 官方称 BF16 降显存；单卡 16GB+ 可跑（具体值未核实） | 2026-09 push |
| **CosyVoice2 / CosyVoice3-0.5B-2512** | 阿里 FunAudioLLM（现 QwenAudio） | 24,751 | Apache-2.0 | Apache-2.0 | 3–10 秒（0-shot 跨语种） | ✅ 9 语 + 18 方言/口音 | instruct 文本指令：语言/方言/情感/语速/音量；参考音频情绪；RL 版 CER 0.81 | ✅ Bi-Streaming 150ms 级（文本入流+音频出流） | 0.5B→fp16 ≈1.2GB，含依赖 8GB 足够 | 2026-12 push |
| **GPT-SoVITS** | RVC-Boss（bilibili 迁移仓） | 64,605 | MIT | MIT（预训练数据版权另计） | 5 秒 zero-shot；1 分钟微调 | ✅ 中英日韩粤 | ⚠️ 靠参考音频表达情绪；README TODO 中「增强情感控制」未完成；v3 更易带情感、v5pro 相似度更高 | 一次性合成；RTF 0.028（4060Ti）/0.014（4090）/0.526（M4 CPU） | ~6–8GB（估算，未核实） | 2026-11 push |
| **F5-TTS** | SWivid / 上海交大 | 15,752 | MIT | ⚠️ **CC-BY-NC**（Emilia 非商用数据） | 5–10 秒 | ✅ | 弱：靠参考音频 + 语速；无显式情绪 | Triton/TRT-LLM 加速推理（非流式） | 4–8GB 估算 | 2026-12 活跃 |
| **Fish Speech / Fish Audio S2-Pro / Drama 3** | Fish Audio | 34,157 | FISH AUDIO COMMUNITY LICENSE v1.0（2026-10-13） | 研究/非商用免费；年收入低于阈值有限商用；商用与托管需书面许可 | 10–30 秒；微调 1–10 分钟 | ✅ 约 100 语，中文 WER 0.54% | ✅ 自然语言标签 `[whisper] [angry] [laughing] [pause] [excited]`，Drama 3 多角色剧本 | ✅ 约 100ms 首包，单 H200 RTF 0.195（S2-Pro） | SGLang-Omni 部署，24GB+ | 2026-12 push |
| **Spark-TTS** | SparkAudio | 10,968 | Apache-2.0 | ⚠️ **cc-by-nc-sa-4.0**（HF 口径与仓库冲突） | 3–10 秒 | ✅ 中英 | 可控性别/音高/语速（属性级，非情绪） | Triton+TRT-LLM 加速 | ~6–8GB 估算 | ⚠️ 最后 push 2025-04-09 |
| **MegaTTS3** | 字节 Seed | 6,113 | Apache-2.0 | Apache-2.0（**WaveVAE encoder 参数不公开**） | 需作者预提取 latent（`A.wav + A.npy`）或走 Voice Request Queue（≤24s） | ✅ 中英 | VoiceTailor 口音控制；情绪弱 | 离线 | 学术向 | 2026-06 push |
| **MaskGCT** | OpenMMLab Amphion | 10,365（Amphion） | MIT | CC-BY-NC（未核实） | zero-shot 数秒 | ✅ 中英 | 靠参考音频 | 非流式 | 8GB+ 估算 | 2024 末发布，低活跃 |
| **OpenVoice V2** | MyShell | 38,435 | MIT | MIT | 数秒 | ✅ 多语（中英西法日韩） | 风格控制 emotion/accent/rhythm/pauses/intonation | 非实时 | CPU/GPU 均可 | 最后 push 2025-04-19 |
| **ChatTTS** | 2noise | 40,066 | ⚠️ **AGPL-3.0** | ⚠️ **CC-BY-NC 4.0** | 不支持克隆（音色随机/种子） | ✅ 中英 | 韵律 token `[laugh] [uv_break] [lbreak]`；情绪控制未实现 | ✅ 流式 | 4GB 起（30s 音频） | 低活跃 |
| **XTTS-v2** | Coqui | 46,338（coqui-ai/TTS，已归档 2024-08） | MPL-2.0 | Coqui Public Model License（**非商用**） | 6 秒 | ✅ 17 语含中文（中文质量一般） | 靠参考音频 + 语速 | 流式 | 4–8GB | ❌ 已停更 |
| **Kokoro-82M** | hexgrad | 10,799 | Apache-2.0 | Apache-2.0 | ❌ 无克隆（固定音色） | ✅（misaki[zh]） | 无情绪，仅 speed | ✅ CPU/ONNX 可实时 | <1GB，CPU 可跑 | 2025-08 后低活跃 |
| **Chatterbox（Turbo / Multilingual V3 / Nano）** | Resemble AI | 28,752 | MIT | MIT | 数秒 | ✅ 23+ 语含中文 | 副语言标签 `[cough] [laugh] [chuckle]`；exaggeration 参数 | ✅ Turbo 350M 单步解码；Nano 110M CPU 3× 实时 | 1–4GB | ⚠️ README 标「学术归档」，pushed 2026-11-04 |
| **VoxCPM2** | OpenBMB | 44,098 | Apache-2.0 | Apache-2.0 | zero-shot 数秒 | ✅ 30 语 + 9 种中文方言，48kHz | ✅ Voice Design（文本造音色）；Controllable Cloning（参考音频+括号文本描述情感/语速/风格） | ✅ 4090 RTF≈0.3；Nano-vLLM≈0.13；OpenAI 兼容 `/v1/audio/speech` | 2B→bf16 ≈4GB+，8–12GB 可跑 | 2026-11 push |
| **Higgs Audio v2 / v3** | Boson AI | 8,416 | Apache-2.0（代码） | ⚠️ v2 研究许可；v3 为 Boson Higgs Audio v3 Research and Non-Commercial License（商用需单独许可） | zero-shot 数秒 | v3 100+ 语 | v3 行内情感/风格/韵律控制 | SGLang-Omni 部署 | 4B→24GB 推荐 | 2026-12 push |
| **MOSS-TTSD / MOSS-TTS** | OpenMOSS | 1,435 | Apache-2.0 | Apache-2.0 | zero-shot 短参考音频 | ✅ 中英日+欧语 | 多说话人对话 `[S1]–[S5]`；播客/长旁白 | ✅ v0.7 SGLang 5s 流式 | 8GB+ 估算 | 2026-12 push |
| **Maya1** | Maya Research | 无官方 GitHub（社区节点 66★） | 模型卡 Apache-2.0 | Apache-2.0（组件许可细节未核实） | ❌ 无参考音频克隆（voice design 路线） | ❌ 英文为主 | ⭐ 强：自然语言 voice description + 行内标签 `<laugh> <cry> <scream> <snort>` 等 20+ | 24kHz 自回归，非流式优化 | 3.3B BF16，单卡 16GB+ | HF likes 945 |

**补充说明**
- 阿里 CosyVoice 仓库 2026-12 已重定向至 `QwenAudio/CosyVoice`，README 同时列出 Fun-CosyVoice3-0.5B-2512（含 RL 版）；论文 CER/SSIM 对比表：CosyVoice3 CER 1.21 / SS 78.0（RL：0.81 / 77.4），IndexTTS2 1.03 / 76.5，VoxCPM 0.93 / 77.2，HiggsAudio-v2 1.50 / 74.0，Spark-TTS 1.2 / 66.0，F5-TTS 1.52 / 74.1。
- 「参考音频情绪迁移」和「文本驱动情感」是两条不同的能力：只有 IndexTTS2、CosyVoice3、VoxCPM2、Fish S2-Pro、Higgs v3、Maya1 能直接接受文本/标签级情绪指令；GPT-SoVITS / F5-TTS / OpenVoice / MaskGCT 需要你提供「带目标情绪的参考音频」来间接控制。
- 显存列中未标注出处的均为按参数规模推算的工程估算，部署前用 `nvidia-smi` 实测并写进模型台账。

---

## 2. 情感表达技术路径与选型建议（重点）

### 2.1 五条技术路径对比

| 路径 | 机制 | 代表模型/接口 | 可控粒度 | 优点 | 缺点 | 适合场景 |
|---|---|---|---|---|---|---|
| **A. 文本情感条件注入**（emotion embedding / instruct / prompt） | LLM 把文案切句并打标签（如「惊喜/0.8」），模型用文本条件或情感向量生成 | IndexTTS2 `use_emo_text`/`emo_text`/`emo_alpha`/8 维向量；CosyVoice3 `instruct`（"用开心的语气，稍快"）；VoxCPM2 `(laughing)` 括号；Fish S2-Pro `[excited]`；ElevenLabs v4 音频标签；OpenAI `instructions` | 句/段级，可连续混合 | 最贴合「文案自动带感情」；不需要人工录参考情绪音频 | 依赖模型原生支持；各模型标签词汇不统一 | ⭐ **产品主路径** |
| **B. 参考音频风格迁移** | 提供一段带目标情绪的音频，模型迁移其情绪/韵律同时保留音色 | IndexTTS2 `emo_audio_prompt` + `emo_alpha`；CosyVoice3 prompt 音频；GPT-SoVITS/F5 参考音频；Azure `mstts:express-as` 的 styledegree 也走预设风格 | 段级 | 效果自然、直观 | 每种情绪需准备音频；情绪强度靠 alpha 调；版权要明确 | 产品主路径的**补充**（固定「主播情绪包」） |
| **C. SSML / 标签** | 在文本中插 `<prosody rate pitch volume>`、`<break>`、`<emphasis>`；Azure `<mstts:express-as style="cheerful" styledegree="1.5">`；火山语音合成 SSML | Azure Speech HD、火山引擎豆包语音、Amazon Polly SSML、Google SSML | 词/句级，停顿/语速/重音精确 | 精细可控停顿、重音、多音字；商业 API 通用 | 开源模型大多不支持 SSML，需前端解析成模型调用参数 | 需要精确停顿/重音/多音字修正时 |
| **D. 韵律 / 语速 / 停顿 / 重音** | 时长因子、语速、插入静音、音素标注（拼音/CMU/假名） | IndexTTS2 `duration_factor` 0.5–2.0 + 拼音/CMU/假名；CosyVoice3 拼音/CMU 发音修复；Kokoro `speed`；所有 TTS 的 `<break>` | 音素级 | 修正多音字、英文缩写读法、口播卡点 | 不改变情绪本身 | 全部档位必备的「文本归一化层」 |
| **E. 副语言（笑声/叹气/咳嗽/抽泣）+ 后处理** | 行内标签生成非语言声音；后期 EQ/压缩/混响/降噪统一听感 | Chatterbox `[cough][laugh]`、Fish `[laughing]`、Maya1 `<laugh><cry><scream>`、ChatTTS `[laugh]`；FFmpeg/Audacity 或 WebAudio 后处理链 | 词级 | 极大提升「人味」；成本低 | 部分模型标签不稳定，过犹不及 | 短视频口播的点缀，每 30 秒 ≤1 次 |

### 2.2 产品目标「文案自动带感情朗读」的推荐流水线

```
文案 → ① LLM 分段 + 情感标注（JSON：段文本/emotion/emo_alpha/speed/pause_ms/多音字校正）
     → ② 文本归一化（数字、单位、英文缩写、人名 → 拼音/CMU，人工可改）
     → ③ TTS 适配层（Provider Adapter，见下）
     → ④ 后处理：去静音、LUFS 响度归一（-16 LUFS 短视频）、轻 EQ/压缩、可选混响 → ⑤ 音频 + 时间戳
```

**适配层接口建议**（与现有 `DigitalHumanDriver` 风格一致）：

```ts
// packages/voice/src/tts-driver.ts
export type Emotion = 'neutral' | 'happy' | 'sad' | 'angry' | 'surprised' | 'fearful' | 'tender' | 'excited';
export interface TTSRequest {
  text: string;
  voiceId: string;               // 克隆音色或预置音色
  emotion?: Emotion;             // 主情绪
  intensity?: number;            // 0–1，映射到 emo_alpha / styledegree
  speed?: number;                // 0.5–2.0
  pauses?: { afterChar: number; ms: number }[]; // 或 SSML break
  pronunciation?: Record<string, string>;       // "重庆" -> "chong2 qing4"
  referenceEmotionAudio?: string;               // 路径 C 备用
  format?: 'mp3' | 'wav' | 'pcm';
}
export interface TTSResult { audioUrl: string; durationMs: number; words?: { w: string; startMs: number; endMs: number }[]; cost?: number; }
export interface TTSDriver {
  readonly id: 'indextts2' | 'cosyvoice3' | 'volc' | 'aliyun-cosyvoice' | 'elevenlabs' | 'openai' | 'minimax' | 'azure' | 'fish';
  synthesize(req: TTSRequest): Promise<TTSResult>;
  cloneVoice?(sampleUrl: string): Promise<{ voiceId: string; status: 'pending' | 'ready' | 'failed' }>;
  maxCharsPerRequest(): number;  // 火山/阿里按句切分、ElevenLabs 按字符计费
}
```

**字段映射示例**
- IndexTTS2：`emotion` → `use_emo_text=true, emo_text="happy (strong)"` 或 `use_emo_vector` 填 8 维向量；`intensity` → `emo_alpha`（0–1）；`speed` → `duration_factor = 1/speed`；`pauses` 在文本中用标点/分段实现。
- CosyVoice3：`instruct = "用{emotion}的语气，{'语速稍快' if speed>1.1 else '语速稍慢' if speed<0.9 else '语速适中'}，方言{若有}"`。
- VoxCPM2：在克隆文本中插入 `(laughing)` / `(sad)` / `(excited)` 括号描述，或 `Voice Design` 直接描述音色。
- 火山豆包语音：按官方控制台参数传 `emotion`（如 `happy`/`angry`/`surprise`）与 `emotion_scale`（0–5，部分音色支持），配合 SSML `<break>`。
- Azure Speech：`<mstts:express-as style="cheerful" styledegree="1.5">`（仅部分 HD/Neural 音色支持，需按音色表查询）。
- ElevenLabs：文本中插入音频标签 `[laughs] [whispers] [excited]`（v3 alpha 起的特性，v4 继续支持，具体标签集以文档为准）+ `stability`/`style` 参数。
- OpenAI gpt-4o-mini-tts：`instructions="Speak in a cheerful, warm tone, slightly faster."`

### 2.3 LLM 情感标注 Prompt 模板（可直接进 NestJS 服务）

```text
你是短视频配音导演。将下面文案拆成适合一句一合成的段落（每段 8–40 字，遇到转折/感叹号/问号单独成段），
对每段输出 JSON 数组，字段：text, emotion(neutral|happy|sad|angry|surprised|fearful|tender|excited),
intensity(0-1), speed(0.8-1.2), pauseAfterMs(0-600), note(多音字/读法提示)。
规则：陈述句默认 neutral；感叹句按语义给 excited/surprised/angry；连续同类情绪时第二段强度降 0.15；
每 4 段最多 1 段带 intensity>=0.8；不要编造原文没有的情绪词。
文案："""{{script}}"""
```

### 2.4 选型建议

- **主路径组合**：LLM 标注（路径 A）+ 模型原生情感参数 + 文本归一化（路径 D）+ 少量副语言（路径 E，按模型能力开关）。这套流程天然是 Provider 无关的，切云端/自托管只换 `TTSDriver` 实现。
- **什么时候用路径 B**：签约主播有固定的「温柔/激情/回忆」三段参考音频时，用 IndexTTS2 `emo_audio_prompt` + `emo_alpha` 迁移，比文本指令更贴近真人口播的呼吸和尾音。
- **不要依赖**：单一模型的多情绪「一键切换」黑盒；应在 DB 里存 `segment.emotion / emo_params`，方便重生成与人工微调。
- **验收指标**：请 3 位编辑盲听 20 段文案，打分自然度、情绪贴合度、多音字正确率；同时跑一项客观指标——ASR 回识的字错率（CER）用于检测情感过强导致的吞字/破音。

---

## 3. 商业 TTS / 克隆 API 对比表

> 价格均为 2026-12-14 官网抓取口径或注明的估算；汇率按 ¥7.2/$1（估算）。

| 服务/模型 | 声音克隆 | 情绪/风格控制 | 中文效果 | 定价（2026-12 官网口径） | 克隆门槛与审核 | 接入形态 |
|---|---|---|---|---|---|---|
| **ElevenLabs（v4；原 v3 alpha）** | ✅ IVC（<2 分钟样本，推理时 conditioning）/ PVC（≈30 分钟高质量音频微调） | ⭐ 音频标签 `[laughs][whispers]` + stability/style 参数 + 多语音色设计 | 好（多语言 v3 起支持中文） | Free $0（10k credits/月，无商用）；Starter $5/月（年付，30k credits，含商用+IVC）；Creator $22/月（121k credits，含 PVC）；Pro $99/月（600k）；Scale $299/月（1.8M）；Business $990/月（6M credits，低延迟 TTS 至 $0.05/分钟）；Enterprise 定制 | IVC 需 voice-captcha 验证；PVC 需 Creator 以上；克隆前需声明授权 | REST / WebSocket 流式 |
| **OpenAI gpt-4o-mini-tts** | ❌（仅 11 个内置音色） | ✅ `instructions` 自然语言控制语气/情感/语速 | 好（多语） | 文本输入 $0.6/1M tokens，音频输出 $12/1M tokens（约 $0.015/分钟，估算） | 无克隆；要求披露 AI 生成语音 | ⚠️ **已标 deprecated，2027-01-06 停用**，迁移至 `gpt-realtime-2.1-mini`（Realtime API） |
| **Azure Speech（HD voices + SSML `mstts:express-as`）** | ✅ Custom Neural Voice（专业版，需审批）/ Personal Voice（有限访问，需申请） | ✅ SSML `<mstts:express-as style styledegree>` + 多风格 | 好（zh-CN 多音色） | 官网价格由 JS 渲染未抓全（未核实）：Neural 0.5M 字符/月免费；Neural HD、Custom Voice 按 1M 字符计费；Avatar Standard 按分钟 | Custom Voice 需授权声明+审核；Personal Voice 需申请 | REST / SDK，国内需 Azure 国际版账号 |
| **Google Cloud TTS（Chirp 3 HD / Gemini-TTS）** | ✅ Instant Custom Voice | Chirp 3 HD 多语发声；Gemini-TTS 支持自然语言提示控制风格 | 好 | **Chirp 3 HD $30/1M 字符**（前 1M 免费）；Instant Custom Voice **$60/1M 字符**；Gemini 3.8 Flash TTS Preview（到 2026-12-31）：输入 $0.50/1M text tokens + 输出 $9/1M audio tokens（25 tokens=1s 音频，约合 $0.225/分钟，估算）；2027-01-01 起翻倍 | Instant Custom Voice 需授权确认；Gemini-TTS Preview 无免费额度 | REST / gRPC |
| **Amazon Polly（Neural / Generative）** | ✅ 支持克隆（基于输入音频生成，按 Generative 费率计费） | SSML `<prosody><break><emphasis><amazon:effect name="whispered">`；情绪控制弱 | 有中文普通话音色（Neural 数量少，自然度一般） | Standard $4/1M 字符；Neural $16/1M；Long-Form $100/1M；Generative $30/1M；克隆创建免费，合成按 Generative 费率 | 需在控制台授权；中文支持有限 | AWS SDK / REST |
| **MiniMax speech-2.x / T2A** | ✅（上传 10 秒级样本克隆） | 情绪参数/语调标签；speech-2.x 情感更自然（官方口径，具体参数未核实） | ⭐ 很好（中文语感强） | 未核实（第三方汇总称 $60/1M 字符起，需以控制台为准） | 需实名；克隆音色需授权 | REST / WebSocket |
| **火山引擎豆包语音（声音复刻 2.0 / 情感预测）** | ✅ 声音复刻 2.0（数秒–十几秒样本，控制台完成） | ✅ 情感预测（自动带感情）+ 音色情绪参数；SSML | ⭐ 国内效果前列 | 未核实（页面为 JS 渲染；豆包语音合成常见口径约 1–5 元/万字符，复刻音色单独计费，务必以控制台报价为准） | 实名认证 + 音色授权书；复刻有审核 | REST / WebSocket，国内节点首选 |
| **阿里云百炼 CosyVoice 商业版** | ✅ 声音复刻 | ✅ instruct 指令（情感/方言/语速）+ 参考音频情绪 | ⭐ 好（同开源 CosyVoice3 血统） | 未核实（百炼按模型独立计费，需在控制台查 `cosyvoice-v2`/`cosyvoice-v3` 单价） | 实名 + 克隆授权 | DashScope REST/WS，国内可用 |
| **腾讯云 TTS** | ✅ 声音复刻（需申请） | 支持部分音色的情绪风格；SSML | 好 | 页面抓取为空（未核实） | 实名 + 复刻授权审核 | REST |
| **讯飞超拟人语音** | ✅ 声音复刻（需授权） | ⭐ 卖点「模拟人类副语言现象」（笑声/叹气/语气词） | 很好 | 未核实（活动页仅见「88 元新客首购优惠」，单价需查 `smart-tts?target=price`） | 需实名与授权书 | WebSocket 流式 |
| **Fish Audio API** | ✅ 10–30 秒样本 | ✅ 自然语言标签 `[emotion]`、`[pause]`；多角色 | ⭐ 好 | 未核实（官网定价页 JS 渲染；第三方汇总按 1M 字符计费） | 需登录 + 授权声明 | REST / 流式，开源同源 |
| **Cartesia Sonic（Sonic 3）** | ✅ 声音克隆 | 情绪/风格自然语言指令 + 低延迟 | 多语（中文可用性需实测） | 第三方汇总 $65/1M 字符起（未核实） | 需实名 | WebSocket 流式，超低延迟 |
| **Hume Octave** | ✅ 15 秒样本克隆 | ⭐ 自然语言描述表演（副语言丰富） | 英文为主 | ⚠️ 第三方资料显示 Hume 已于 **2026-11-13 结束其 TTS API 访问**（未从官网直接核实，选型需避开） | — | — |

**商业 API 结论**：
- 面向国内自媒体工作台：**火山豆包语音**（情感预测强、中文自然、复刻门槛低）与**阿里百炼 CosyVoice**（同开源血统，便于日后切回自托管）作双供应商；讯飞超拟人作为「副语言/高表现力」备选。
- 面向海外用户/出海：ElevenLabs（v4）/ Cartesia / OpenAI Realtime（替代即将关停的 gpt-4o-mini-tts）。
- 所有商业 API 必须处理：**计费粒度不同**（按字符 / 按 token / 按 credits / 按分钟）→ 在 `TTSDriver` 里统一折算成「每千字成本」写入账单表；**审核与授权书**存档；**数据出境**评估（Azure/Google/ElevenLabs 国内直连稳定性与合规）。

---

## 4. 数字人 / 唇形驱动 / 形象克隆模型对比表（增量更新，截至 2026-12）

> 本节仅补充/更新 [DIGITAL_HUMAN_RESEARCH.md](<../DIGITAL_HUMAN_RESEARCH.md>) 未覆盖或已变化的部分。已有内容（MuseTalk/LivePortrait/SadTalker/DUIX/火山即梦、HeyGen/Synthesia/D-ID 商业 API、A/B/C 档路线）不再重复。

| 模型 | 仓库 / 许可 | ★ | 输入 → 输出 | 质量与能力 | 全身/手势/头动 | 实时性 | 显存 | 国内可用 | 商用风险 |
|---|---|---|---|---|---|---|---|---|---|
| **MuseTalk 1.5**（更新） | TMElyralab/MuseTalk · MIT/权重 MIT条件需核 | 7,227 | 视频或图像序列 + 音频 → 口播视频（256×256 面部区域重绘） | 实时口播主流基线；中英日多语；V15 加感知/GAN/sync loss 提升清晰度与唇形精度 | 头动继承原视频，无手势生成 | ⭐ V100 30fps+；RTX 3050 Ti 4GB fp16 8 秒视频约 5 分钟（离线） | 推理 ≥4GB（官方最低测试） | ✅ 全本地 | 低（MIT） |
| **LatentSync 1.5 / 1.6**（新增） | bytedance/LatentSync · Apache-2.0 | 6,404 | 视频 + 音频 → 唇形重绘视频 | 基于 SD 的音频条件 latent diffusion，无中间运动表示；1.6 训练于 512×512 缓解模糊，1.5 提升时序一致性与中文视频效果 | 无（仅口型） | ❌ 离线（分段生成，非实时） | **1.5 推理 8GB；1.6 推理 18GB；stage2 训练 20GB** | ✅ | 低（Apache-2.0） |
| **MuseTalk+ 云 API**（即梦/火山） | 商业 API | — | 单图 + 音频 → 480P 视频 | 官方口径「快速模式」 | 无 | RTF≈20（离线） | 无 GPU | ✅ | 需计费与授权（1 元/秒，见旧文档） |
| **SadTalker / Wav2Lip / DUIX**（旧文档已有） | NOASSERTION | 14k+ / 7k+ | 单图 + 音频 | 口型可用，头动生硬或画质差 | 弱 | 离线 | 4–6GB | ✅ | 需逐项核对感知器/人脸检测器许可（InsightFace 非商用） |
| **LivePortrait**（更新） | KwaiVGI/LivePortrait · 代码 MIT，README 明确：**InsightFace 模型非商用，商用需移除并替换其检测模型** | 19,763 | 肖像（图/视频）+ 驱动信号 → 动画 | 表情/眼神/头姿迁移强，非口播专用 | 头动 ✅，无全身 | 近实时（离线/半实时） | 8GB+（估算，未核实） | ✅ | ⚠️ 需替换 InsightFace 检测模型 |
| **Hallo2 / Hallo3** | fudan · **MIT**（基座 CogVideoX/SVD 另按各自许可） | 3,766 / 1,428 | 图（1:1 或 3:2）+ **英文**音频 → 高分辨率长视频 | Hallo2 长时长高分辨率；Hallo3 用视频扩散 Transformer，质量高但慢 | 头动 ✅ 表情 ✅，无全身 | ❌ 离线（H100 测试） | Hallo3 需 ≥24GB（实测口径未核实） | ✅ 自建 | 中（基座模型许可需叠加审查） |
| **EchoMimicV2**（更新） | antgroup/echomimic_v2 · Apache-2.0 | 4,701 | 图/视频 + 音频 → **半身**动画 | CVPR2025，带手势的半身口播；加速版 `infer_acc.py` A100 120 帧从 ~7 分钟降到 ~50 秒（9×） | ⭐ 半身 + 手势生成 | ❌ 离线（加速推理） | ≥16GB（估算，官方未列；A100 测试） | ✅ | 低（Apache-2.0） |
| **EchoMimicV3**（新增） | antgroup/echomimic_v3 · Apache-2.0 | 1,160 | 图/视频 + 音频 → 头部/半身 | AAAI 2026，1.3B 统一框架；最高 768×768；talking head 5 步、talking body 15–25 步；>138 帧长视频 CFG | ⭐ 头部 + 半身 | ❌ 离线（多步扩散） | **12GB（GradioUI）/ 16GB（ComfyUI）；测试卡 A100 80G、4090D 24G、V100 16G** | ✅ | 低（Apache-2.0，声明不主张生成内容权利） |
| **FantasyTalking** | Fantasy-AMAP · Apache-2.0 | 1,631 | 单图 + 音频 + prompt → 人物动画 | 基于 Wan2.1-I2V-14B，prompt 控制手部动作与物体互动（如 "hands continuously waving"） | ⭐ 手势/交互 | ❌ 离线 | **bf16 全量 40GB（512×512 81 帧 15.5s/it）；7B 20GB（32.8s/it）；0 持久参数 5GB（42.6s/it）** | ❌ 需大卡自建 | 低（Apache-2.0） |
| **Sonic** | jixiaozhong/Sonic · **CC BY-NC-SA 4.0（非商用）** | 3,284 | 单图 + 音频 → Portrait 动画 | CVPR2025，基于 SVD-xt | 头动/表情 | ❌ 离线（单 32G GPU） | 32GB | 自建 | ⚠️ **不可商用**；README 推荐商用走云厂商视频创作大模型 |
| **MEMO** | 仓库未定位（未核实） | — | 图 + 音频 → 表情丰富口播 | 论文 MEMO: Memory-Guided Diffusion，表情/唇形解耦 | 头动 | 离线 | 未核实 | — | 未核实 |
| **JoyVASA** | jdh-algo/JoyVASA · MIT | 890 | 肖像/动物图 + 音频 → 动画 | LivePortrait 外观 + diffusion transformer，面部动态+头动；human/animal 模式 | 头动 + 表情（动物） | ❌ 离线（未来才做实时） | **A100 / RTX 4060 Laptop 8GB** | ✅ | 低（MIT） |
| **HunyuanVideo-Avatar** | Tencent-Hunyuan · 仓库 NOASSERTION（腾讯许可，Apache 细节未核实） | 2,236 | 单图（多风格：肖像/半身/全身，可多角色）+ 音频 → 视频 | ⭐ **Audio Emotion Module：可用情感参考图迁移情绪**；多角色对话 | 头动/表情 ✅，全身场景 | ❌ 离线 | 单 GPU 最低 10GB（Wan2GP TeaCache 口径）；官方推荐多卡 | 自建（模型较大） | 中（腾讯许可需逐条核对；权重 2025-05-28 开源，最后 push 2025-12-16） |
| **Wan2.2-S2V-14B** | Wan-Video/Wan2.2 · Apache-2.0 | 19,879 | 图 + 音频 → 480P/720P 视频 | 2025-08-26 发布，电影级音频驱动，兼容 CosyVoice TTS 输入 | 头动/表情 | ❌ 离线（官方命令 `--offload_model True --convert_model_dtype` 单卡可跑） | S2V 建议单卡 80GB（官方口径，未逐项核实） | 自建 | 低（Apache-2.0） |
| **InfiniteTalk** | MeiGen-AI/InfiniteTalk · Apache-2.0 | 8,552 | 视频/图 + 音频 → 任意长度口播 | 同步口型 + 头动 + 身体姿态 + 表情，减少手/身体畸变；2026-05-21 发布 LongCat-Video-Avatar-1.5（Whisper-Large，8 步蒸馏） | ⭐ 头动 + 身体姿态 | ❌ 离线（Wan2GP 低显存 / ComfyUI） | Wan2GP 低显存路径可 8GB 级（估算） | 自建 | 低（Apache-2.0） |
| **MultiTalk** | MeiGen-AI/MultiTalk · Apache-2.0 | 3,051 | 多人音频 + 图/视频 → 对话视频 | NeurIPS 2025，480p/720p，最长 15 秒；支持低显存（4090 480P）、multi-GPU、TeaCache 2–3× | 头动 + 身体 | ❌ 离线 | Wan2GP 8GB | 自建 | 低（Apache-2.0） |
| **LiveAvatar** | Alibaba-Quark/LiveAvatar · Apache-2.0 | 2,585 | 图 + 音频 + 可选文本提示 → **无限长流式**数字人 | ECCV 2026 Spotlight，14B 扩散模型流式实时数字人，1 万+ 秒 | 头部/上半身（未宣称全身手势） | ⭐ **H800 多卡 45 FPS（4 步采样）**；单 GPU 离线需 80GB；v1.1 FP8 可 48GB 单卡；实时 TPP 需 5×H800 | 80GB（实时）/48GB（FP8 离线，未核实 FP8 是否实时） | 自建，门槛高 | 低（Apache-2.0） |
| **Duix-Avatar / HeyGem** | duixcom/Duix-Avatar（原 HeyGem.ai）· 仓库 NOASSERTION，README §9 链 LICENSE | 16,801 | 真人视频 15 秒–2 分钟克隆形象 + 文本/音频 → 视频 | 全离线 Windows/Ubuntu 工具，中文为主，内置 fish-speech-ziming TTS | 口播（脸+上半身） | 离线合成；端侧实时交互见 Duix-Mobile | **32GB 内存 + 100GB+ 磁盘（Docker 约 70GB 下载）+ RTX 4070 推荐** | ✅ 国内热门 | README 写明「全球免费商用；>10 万用户或年收入 >1000 万美元需签商业协议」，但 LICENSE 原文需录入台账 |
| **Duix-Mobile** | duixcom/Duix-Mobile · NOASSERTION | 8,381 | 端侧 SDK，15 秒–2 分钟视频定制 | 实时交互数字人，支持流式音频与打断（barge-in） | 口播 | ⭐ **骁龙 8 Gen 2 上响应延迟 <120ms** | 端侧 | ✅ | 需核 LICENSE |
| **Linly-Talker / Linly-Talker-Stream** | Kedreamix · MIT / Apache-2.0 | 3,490 / 157 | 图 + 文本/音频 → 交互数字人 | 集成 TTS/ASR/LLM/唇形的全家桶 | 头部 | Stream 版主打实时（未核实帧率） | 8GB+ | ✅ | 低（MIT） |
| **HeyGen Avatar IV**（商业，技术路线） | 商业 | — | 单张照片 + 音频/文本 → 动态口播 | HeyGen 官方称 Avatar IV 用「单图 + 音频驱动全身/表情/手势」的生成式模型；国内访问受限 | ⭐ 全身 + 手势 | 云端加速，按生成时长计费 | 无 GPU | ❌ 需海外网络 | 平台条款，素材授权使用 |

**数字人增量结论**
- 若工作台只需要「口播」：**MuseTalk 1.5（实时/低成本） + LatentSync 1.6（离线高质量唇部）** 是最稳的本地组合，两者均可在国内合规自建。
- 若需要「半身 + 手势」：本地可试 **EchoMimicV3（16GB 起）** 或 **InfiniteTalk**；想要质量天花板且能接受昂贵 GPU，**HunyuanVideo-Avatar / Wan2.2-S2V / FantasyTalking**。
- 若需要「实时对话数字人」（如 AI 主播直播互动）：开源只有 **Duix-Mobile（端侧） / LiveAvatar（多 H800，成本极高）** 两条路，否则走云 API。
- 许可证上：**Sonic（非商用）直接排除**；**LivePortrait 必须替换 InsightFace**；**HunyuanVideo-Avatar 和 Duix 的 LICENSE 原文需人工核对并记入台账**。

---

## 5. 三档落地组合与成本估算、部署拓扑建议

### 5.1 三档组合

| 档位 | 组成 | 工期 | 适用 | 许可风险 | 质量 |
|---|---|---|---|---|---|
| **① MVP 快速上线（全云 API）** | TTS：火山豆包语音（声音复刻 2.0 + 情感预测）或阿里百炼 CosyVoice；备选 ElevenLabs（出海）；数字人：即梦/火山数字人快速 API 或 HeyGen（海外） | 2–4 人日 | 验证需求、拿到种子用户 | 低（商业 API，需授权书） | 中高，稳定 |
| **② P1 混合（自托管 TTS + 云/本地唇形）** | TTS：本地 **IndexTTS-2.5**（情感最强）或 **CosyVoice3-0.5B**（流式）跑在 FastAPI + GPU worker；唇形：**MuseTalk 1.5**（通用/实时）或 **LatentSync 1.6**（高质量），失败兜底走云即梦 API；LLM 情感标注服务 + 后处理（FFmpeg LUFS/EQ） | 6–10 人日 | 主力生产形态 | 低–中（IndexTTS 协议需存档；MuseTalk/LatentSync MIT/Apache） | 高，可调 |
| **③ P2 全栈自托管** | TTS：IndexTTS-2.5 + CosyVoice3 双模型并存 + OpenVoice/Chatterbox 作为副语言补充；唇形：MuseTalk 1.5 / LatentSync 1.6 / EchoMimicV3（半身手勢）；质检：WhisperX + pyannote + Demucs；全套 Docker Compose + 任务队列（BullMQ 或 Redis） | 15–25 人日 | 规模化、数据不出境、成本敏感 | 中（需完整许可台账与 InsightFace 替换） | 最高，可定制 |

### 5.2 GPU 需求（② P1 混合档）

| 组件 | 推荐 GPU | 显存占用（估算） | 并发/延迟 |
|---|---|---|---|
| IndexTTS-2.5 / CosyVoice3 推理 | RTX 4090 24GB 或 L40S 48GB | 8–12GB（FP16，估算） | 单卡 1–2 路并发，一段 60 秒文案约 2–6 秒（RTF≈0.2–0.3，估算） |
| MuseTalk 1.5 | 同卡共享或 RTX 3090 | 4–6GB | V100 30fps+，本地 4090 实时可期 |
| LatentSync 1.6（离线高质量） | 同卡或 A100 | 18GB | 分段，每 10 秒片段约 1–3 分钟（估算） |
| EchoMimicV3（可选） | 24GB | 16GB | 离线，5 步 head / 15–25 步 body |
| 质检（WhisperX/pyannote/Demucs） | CPU 或低端 GPU | 2–4GB | 异步 |

**结论**：P1 混合档最低需要 **1 台 RTX 4090 24GB 机器**（TTS + MuseTalk 分时共享，LatentSync 在夜间批量），若要求 TTS 与高质量唇形并行则加 **1 张 24–48GB 卡**。P2 全栈建议 **2 台**：A 机 24GB 跑 TTS + 实时 MuseTalk；B 机 48GB（L40S）跑 LatentSync/EchoMimicV3 离线批量。

### 5.3 成本估算模型

**用量假设**：一个自媒体工作台早期 20 条/天短视频口播，每条 90 秒 ≈ 400 字 → 8,000 字/天 ≈ 24 万字/月。

| 项目 | 单价口径 | 月成本（MVP 全云） | 月成本（P1 混合） | 月成本（P2 全栈） |
|---|---|---|---|---|
| TTS 合成 | 火山/阿里约 ¥1–5/万字符（未核实，按 ¥3/万字符估算） | 24 万字 × ¥3/万 ≈ **¥72**（ElevenLabs Business $0.05/分钟 ≈ ¥0.36/分钟 → 90 秒/条 ×20×30=900 分钟 ≈ **$45/月**） | 0（自托管） | 0 |
| 声音复刻/克隆 | 一次性或按音色计费（未核实） | ¥0–500/月 | 0 | 0 |
| 数字人视频 | 即梦 1 元/秒；MuseTalk/LatentSync 自托管 | 900 秒/天 ×30 × ¥1 = **¥27,000/月**（太高） | 0（自托管，仅电费/折旧） | 0 |
| GPU 租用（替代自购） | 4090 云租 ¥1.5–3/元/时（估算） | 0 | 1 台 × ¥2/小时 × 24×30 ≈ **¥1,440/月** | 2 台 ≈ **¥2,900–4,300/月** |
| GPU 自购折旧 | 4090 约 ¥13,000–16,000，按 36 个月折旧 | 0 | ≈ **¥400/月** + 电费 ≈ ¥150/月 | 2 台 ≈ **¥800–1,200/月** + 电费 |
| LLM 情感标注 | 按 token（自选模型） | ¥20–50/月 | ¥20–50/月 | ¥20–50/月 |
| 对象存储/带宽 | 音频+视频（估算） | ¥100–300/月 | ¥100–300/月 | ¥100–300/月 |
| **合计（估算）** | | **≈ ¥700 + 数字人按量（若只用云数字人 900 秒/天则 ¥27,000/月不可行）→ 因此 MVP 应限制数字人用量，或直接用自托管 MuseTalk** | **≈ ¥2,000–3,000/月（租用）或 ¥1,000–1,500/月（自购折旧）** | **≈ ¥3,500–6,000/月（租用）或 ¥1,500–2,500/月（自购）** |

> **关键发现**：云数字人 1 元/秒看似便宜，但按 20 条/天 × 90 秒/条算就是 900 秒/天 = ¥27,000/月，远超 GPU 自托管成本（一台 4090 约 ¥1,500/月租用）。因此 **MVP 阶段云数字人只用于少量精品/试水；一旦日更，P1 自托管 MuseTalk 立即回本**。TTS 云 API 月成本仅百元级，自托管 TTS 的驱动力是「情感可控性与数据不出境」，而非省钱。

### 5.4 部署拓扑建议（结合现有 NestJS + FastAPI + Nuxt 栈）

```
┌─────────────────────────────┐
│  Nuxt Web (apps/web)        │  文案编辑器 / 情感标注面板 / 口播工作台
└──────────────┬──────────────┘
               │ HTTP / WS
┌──────────────▼──────────────┐
│  NestJS API (apps/api)      │  鉴权、积分、任务编排（BullMQ/Redis 或现有队列）
│  - ScriptService（LLM 分段+情感标注）
│  - TTSOrchestrator → TTSDriver(volc|aliyun-cosyvoice|indextts2|cosyvoice3|elevenlabs)
│  - AvatarDriver(musetalk|latentsync|jimeng|heygen)
│  - CostLedger（每千字成本入账）
└──────────────┬──────────────┘
               │ 内部 REST（带 JWT/内网 token）
┌──────────────▼──────────────┐
│  FastAPI GPU Worker (worker-ai) │
│  - /tts/synthesize  (IndexTTS2 / CosyVoice3, vLLM 或原生)
│  - /voice/clone     (采样→清洗→克隆，WhisperX/pyannote/Demucs 预处理)
│  - /avatar/lipsync  (MuseTalk 1.5 实时 / LatentSync 1.6 批量)
│  - 任务落盘 → MinIO/本地存储 → 回传 URL
└──────────────┬──────────────┘
               │
        NVIDIA RTX 4090 24GB（P1：1 台；P2：+1 台 L40S 48GB）
```

- **Provider Adapter**：`TTSDriver` / `AvatarDriver` 与前文 `DigitalHumanDriver` 保持同一模式：`submit → poll / webhook`，便于在一套任务系统里无缝切换云端与自托管。
- **文本归一化层**：放在 NestJS `ScriptService` 与 TTSDriver 之间，维护多音字词典与缩写规则（如 "AI" → "A I" 或 "人工智能"），所有模型共享。
- **质检环节**：克隆前用 Demucs 去背景音、pyannote 做说话人切分、WhisperX 生成对齐文本；合成后用 WhisperX 回识算 CER，超阈值自动重生成或提示人工。
- **可观测与降级**：每个 provider 记录 RTF、失败率、每千字成本；云 API 超时/限流时自动回退到自托管模型。

---

## 6. 参考资料

**开源仓库与模型卡（GitHub / HuggingFace，2026-12-14 访问）**
- IndexTTS：https://github.com/index-tts/index-tts ｜模型卡：https://huggingface.co/IndexTeam/IndexTTS-2 ｜IndexTTS-2.5 发布说明见仓库 README（2026-08-10）
- CosyVoice：https://github.com/QwenAudio/CosyVoice（原 FunAudioLLM/CosyVoice）｜https://huggingface.co/FunAudioLLM/Fun-CosyVoice3-0.5B-2512
- GPT-SoVITS：https://github.com/RVC-Boss/GPT-SoVITS（重定向至 bilibili/GPT-SoVITS）
- F5-TTS：https://github.com/SWivid/F5-TTS
- Fish Speech：https://github.com/fishaudio/fish-speech ｜https://huggingface.co/fishaudio/s2-pro
- Spark-TTS：https://github.com/SparkAudio/Spark-TTS ｜权重许可：https://huggingface.co/SparkAudio/Spark-TTS-0.5B
- MegaTTS3：https://github.com/bytedance/MegaTTS3 ｜https://huggingface.co/ByteDance/MegaTTS3
- OpenVoice：https://github.com/myshell-ai/OpenVoice ；ChatTTS：https://github.com/2noise/ChatTTS ；Kokoro：https://github.com/hexgrad/kokoro
- Chatterbox：https://github.com/resemble-ai/chatterbox ；VoxCPM2：https://github.com/OpenBMB/VoxCPM ；Higgs Audio：https://github.com/boson-ai/higgs-audio
- MOSS-TTSD：https://github.com/OpenMOSS/MOSS-TTSD ；Maya1：https://huggingface.co/maya-research/maya1
- 数字人：MuseTalk https://github.com/TMElyralab/MuseTalk ｜LatentSync https://github.com/bytedance/LatentSync ｜LivePortrait https://github.com/KwaiVGI/LivePortrait ｜SadTalker https://github.com/OpenTalker/SadTalker ｜Hallo2/3 https://github.com/fudan-generative-vision/hallo2 、hallo3 ｜EchoMimicV2/V3 https://github.com/antgroup/echomimic_v2 、echomimic_v3 ｜FantasyTalking https://github.com/Fantasy-AMAP/fantasy-talking ｜Sonic https://github.com/jxiaozhong/Sonic ｜JoyVASA https://github.com/jdh-algo/JoyVASA ｜HunyuanVideo-Avatar https://github.com/Tencent-Hunyuan/HunyuanVideo-Avatar ｜Wan2.2-S2V https://github.com/Wan-Video/Wan2.2 ｜InfiniteTalk https://github.com/MeiGen-AI/InfiniteTalk ｜MultiTalk https://github.com/MeiGen-AI/MultiTalk ｜LiveAvatar https://github.com/Alibaba-Quark/LiveAvatar ｜Duix-Avatar https://github.com/duixcom/Duix-Avatar ｜Duix-Mobile https://github.com/duixcom/Duix-Mobile ｜Linly-Talker https://github.com/Kedreamix/Linly-Talker
- 质检工具：WhisperX https://github.com/m-bain/whisperX ｜pyannote.audio https://github.com/pyannote/pyannote-audio ｜Demucs https://github.com/adefossez/demucs

**商业 API 官方文档与定价页（2026-12-14 访问）**
- ElevenLabs 定价：https://elevenlabs.io/pricing ；克隆文档：https://elevenlabs.io/docs/product-guides/voices/voice-cloning
- OpenAI TTS：https://platform.openai.com/docs/guides/text-to-speech （gpt-4o-mini-tts deprecated 说明）
- Azure Speech 定价：https://azure.microsoft.com/en-us/pricing/details/cognitive-services/speech-services/ （页面为动态渲染，具体单价未抓到，标注未核实）
- Google Cloud TTS 定价：https://cloud.google.com/text-to-speech/pricing（Chirp 3 HD $30/1M characters、Instant custom voice $60/1M characters、Gemini-TTS 价格）
- Amazon Polly 定价：https://aws.amazon.com/polly/pricing/ （Standard $4 / Neural $16 / Long-Form $100 / Generative $30 per 1M characters）
- MiniMax：https://platform.minimax.io/docs/pricing/overview ；Cartesia：https://cartesia.ai/pricing ；Hume：https://docs.hume.ai/docs/tts
- 火山引擎豆包语音：https://www.volcengine.com/docs/6561 （声音复刻 2.0 文档与价格在控制台）
- 阿里云百炼：https://help.aliyun.com/zh/model-studio/models ；讯飞超拟人：https://www.xfyun.cn/services/smart-tts
- 腾讯云 TTS：https://cloud.tencent.com/document/product/1073 ；Fish Audio：https://fish.audio/pricing

**本仓库关联文档**
- [DIGITAL_HUMAN_RESEARCH.md](<../DIGITAL_HUMAN_RESEARCH.md>)（2026-12-12，数字人口播基础调研）
- 同目录 `research/04-architecture-data-model.md`（未在本次调研范围内）

> 免责说明：本表价格和性能数据来自公开页面，可能变动；标「未核实」的条目在正式采购/部署前须以厂商控制台或官方 LICENSE 原文为准，并记入项目「模型许可台账」。
