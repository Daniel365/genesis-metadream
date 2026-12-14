/**
 * 实例级语音录音器（VoiceInput 的内部引擎）
 *
 * 每次调用返回一个全新的状态机：权限 → 录音 → 增量转写 → 定稿/取消。
 * 通过 start({onPartial,onFinal}) / stop() / abort() 与组件交互，不碰任何 DOM / v-model。
 *
 * 实时转写策略（两级，参照 Trae 的流式 ASR 链路）：
 *  1) 主路径：Web Audio 从同一麦克风流抽 PCM 16k mono 分片（~200ms 一片）→
 *     POST /api/ai/transcribe/stream（本地 Vosk 常驻 worker）→ 增量 partial 立即上屏。
 *     Trae 的做法是 getUserMedia → PCM16k → WebSocket → 流式 ASR 返回整段 currentText；
 *     这里保持同一范式（流式分片、结果整体替换），传输改为 HTTP 分片（本地/离线、零新增依赖）。
 *  2) 兜底：Web Audio 不可用（无音频轨 / e2e fake stream）时回退到累积式重转
 *     （MediaRecorder → /ai/transcribe，首个 FIRST_PARTIAL_MS，之后 PARTIAL_INTERVAL_MS，
 *     上一次返回后再调度下一次，避免请求堆积）。
 * 定稿始终走 MediaRecorder → faster-whisper（更准、带标点）。
 */
import { readonly, ref } from 'vue';

export type RecorderPhase = 'idle' | 'requesting' | 'recording' | 'transcribing';

const FIRST_PARTIAL_MS = 1000; // 首个 partial 提前上屏，避免用户按住前几秒像卡死
const PARTIAL_INTERVAL_MS = 1500; // 之后每 1.5s 刷新一次（上一次返回后再调度，不堆积）
const MIC_TIMEOUT_MS = 4000;
const MAX_DURATION_MS = 60000;

export interface RecorderCallbacks {
  onPartial?: (text: string) => void;
  onFinal?: (text: string) => void;
  onError?: (code: 'permission' | 'timeout' | 'network' | 'unsupported', message: string) => void;
  onPhase?: (phase: RecorderPhase) => void;
  /** 达到 maxDurationMs 上限：由调用方决定如何收尾（走 finish() 走定稿，不能只调内部 stop()） */
  onTimeout?: () => void;
}

function resolveApiBase(): string {
  try {
    const config = useRuntimeConfig();
    return String(config.public.apiBase || '/api');
  } catch {
    return '/api';
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? '').split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('音频读取失败'));
    reader.readAsDataURL(blob);
  });
}

function pickMime(): string {
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
  for (const m of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(m)) return m;
  }
  return '';
}

export function voiceRecorderSupported(): boolean {
  return typeof window !== 'undefined'
    && typeof (window as any).MediaRecorder !== 'undefined'
    && !!(navigator as any)?.mediaDevices?.getUserMedia;
}

export function useVoiceRecorder(options: { maxDurationMs?: number } = {}) {
  const maxDurationMs = options.maxDurationMs ?? MAX_DURATION_MS;
  const apiBase = resolveApiBase();

  const phase = ref<RecorderPhase>('idle');
  const interim = ref('');
  const durationMs = ref(0);

  let recorder: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let chunks: Blob[] = [];
  let currentMime = 'audio/webm';
  let firstTimer: ReturnType<typeof setTimeout> | null = null;
  let partialTimer: ReturnType<typeof setTimeout> | null = null;
  let durationTimer: ReturnType<typeof setInterval> | null = null;
  let maxTimer: ReturnType<typeof setTimeout> | null = null;
  let micTimer: ReturnType<typeof setTimeout> | null = null;
  let micTimedOut = false;
  let partialInFlight = false;
  let cancelled = false;
  let stopping = false;
  let startedAt = 0;
  let callbacks: RecorderCallbacks = {};
  let finalPromise: Promise<string> | null = null;
  let resolveFinal: ((text: string) => void) | null = null;

  // ---- 流式增量字幕（Vosk）相关状态 ----
  let audioCtx: AudioContext | null = null;
  let tapSource: MediaStreamAudioSourceNode | null = null;
  let tapNode: ScriptProcessorNode | null = null;
  let tapSink: GainNode | null = null;
  let streamSession = '';
  let streamActive = false;
  let streamFailures = 0;
  let pcmPending: Int16Array = new Int16Array(0);
  let streamChain: Promise<void> = Promise.resolve();
  const STREAM_CHUNK_SAMPLES = 3200; // 16k 下 200ms 一片
  const STREAM_MIN_CHUNK = 800; // 停止/取消前 <50ms 的尾巴丢弃

  function setPhase(p: RecorderPhase) {
    phase.value = p;
    callbacks.onPhase?.(p);
  }

  function clearPartialTimers() {
    if (firstTimer !== null) { clearTimeout(firstTimer); firstTimer = null; }
    if (partialTimer !== null) { clearTimeout(partialTimer); partialTimer = null; }
  }

  function clearTimers() {
    clearPartialTimers();
    if (durationTimer !== null) { clearInterval(durationTimer); durationTimer = null; }
    if (maxTimer !== null) { clearTimeout(maxTimer); maxTimer = null; }
    if (micTimer !== null) { clearTimeout(micTimer); micTimer = null; }
  }

  function releaseTracks() {
    try { stream?.getTracks().forEach((t) => t.stop()); } catch { /* noop */ }
    stream = null;
    recorder = null;
  }

  async function transcribeBlob(blob: Blob, mime: string, timeoutMs = 20000): Promise<string> {
    if (!blob.size) return '';
    const base64 = await blobToBase64(blob);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${apiBase.replace(/\/$/, '')}/ai/transcribe`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ audio: base64, mime }),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`转写请求失败（${res.status}）`);
      const data = await res.json() as { text?: string; ok?: boolean; error?: string };
      if (!data?.ok || !data?.text?.trim()) throw new Error(data?.error || '没有识别到内容，请靠近麦克风再说一次');
      return data.text.trim();
    } catch (e: any) {
      if (e?.name === 'AbortError') throw new Error('转写超时，请重试');
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  // ---------------- 流式增量字幕（Web Audio PCM → Vosk） ----------------

  function int16ToBase64(pcm: Int16Array): string {
    const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    let bin = '';
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + step)) as any);
    }
    return btoa(bin);
  }

  async function postStream(payload: Record<string, unknown>, timeoutMs = 8000): Promise<{ ok?: boolean; partial?: string; text?: string; error?: string }> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${apiBase.replace(/\/$/, '')}/ai/transcribe/stream`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });
      if (!res.ok) return { ok: false, error: `stream http ${res.status}` };
      return await res.json() as any;
    } catch (e: any) {
      return { ok: false, error: e?.name === 'AbortError' ? 'timeout' : String(e?.message ?? e) };
    } finally {
      clearTimeout(timer);
    }
  }

  function toInt16(samples: Float32Array): Int16Array {
    const out = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i += 1) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  function appendPcm(next: Int16Array) {
    if (!next.length) return;
    const merged = new Int16Array(pcmPending.length + next.length);
    merged.set(pcmPending, 0);
    merged.set(next, pcmPending.length);
    pcmPending = merged;
    while (pcmPending.length >= STREAM_CHUNK_SAMPLES) {
      const chunk = pcmPending.slice(0, STREAM_CHUNK_SAMPLES);
      pcmPending = pcmPending.slice(STREAM_CHUNK_SAMPLES);
      enqueueStreamChunk(chunk);
    }
  }

  function enqueueStreamChunk(chunk: Int16Array) {
    const sid = streamSession;
    if (!sid || !streamActive) return;
    const b64 = int16ToBase64(chunk);
    streamChain = streamChain.then(async () => {
      if (!streamActive || streamSession !== sid || cancelled) return;
      const res = await postStream({ op: 'chunk', sessionId: sid, pcm: b64 });
      if (!streamActive || streamSession !== sid || cancelled) return;
      if (res?.ok) {
        streamFailures = 0;
        const text = String(res.partial ?? '').trim();
        if (text && activeRecording()) {
          interim.value = text;
          callbacks.onPartial?.(text);
        }
      } else {
        streamFailures += 1;
        if (streamFailures >= 3) {
          // 流式连续失败：安静退回累积式重转，不让用户卡死
          streamActive = false;
          if (activeRecording()) schedulePartial();
        }
      }
    }).catch(() => { /* 单次失败忽略，由上面的计数兜底 */ });
  }

  function stopStreamingTap(sendCancel = true) {
    const sid = streamSession;
    streamSession = '';
    const wasActive = streamActive;
    streamActive = false;
    pcmPending = new Int16Array(0);
    try { if (tapNode) tapNode.onaudioprocess = null; } catch { /* noop */ }
    try { tapSource?.disconnect(); } catch { /* noop */ }
    try { tapNode?.disconnect(); } catch { /* noop */ }
    try { tapSink?.disconnect(); } catch { /* noop */ }
    try { if (audioCtx && audioCtx.state !== 'closed') void audioCtx.close(); } catch { /* noop */ }
    audioCtx = null;
    tapSource = null;
    tapNode = null;
    tapSink = null;
    if (sid && wasActive && sendCancel) {
      void postStream({ op: 'cancel', sessionId: sid }, 3000).catch(() => undefined);
    }
  }

  /** 打开 Web Audio 抽 PCM 的旁路；返回是否成功接管实时字幕。失败时由调用方回退累积式重转。 */
  async function startStreamingTap(): Promise<boolean> {
    const AudioCtor: typeof AudioContext | undefined = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtor || !stream) return false;
    // e2e 的 fake stream（只有 getTracks）没有真实音频轨：退回累积式重转保持可测
    const tracks = typeof (stream as any).getAudioTracks === 'function' ? stream.getAudioTracks() : [];
    if (!tracks.length) return false;

    const sid = `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      audioCtx = new AudioCtor({ sampleRate: 16000 });
      await audioCtx.resume?.();
      tapSource = audioCtx.createMediaStreamSource(stream);
      tapNode = audioCtx.createScriptProcessor(2048, 1, 1);
      tapSink = audioCtx.createGain();
      tapSink.gain.value = 0; // 不把麦克风回放出来
      tapNode.onaudioprocess = (ev) => {
        if (!streamActive || cancelled) return;
        try {
          const input = ev.inputBuffer.getChannelData(0);
          // 部分浏览器忽略 AudioContext({sampleRate:16000})：按实际采样率做均值降采样
          if (Math.abs((audioCtx?.sampleRate ?? 16000) - 16000) < 1) {
            appendPcm(toInt16(input));
          } else {
            const rate = audioCtx?.sampleRate ?? 48000;
            const ratio = rate / 16000;
            const outLen = Math.floor(input.length / ratio);
            const out = new Float32Array(outLen);
            for (let i = 0; i < outLen; i += 1) {
              const s0 = Math.floor(i * ratio);
              const s1 = Math.min(input.length, Math.max(s0 + 1, Math.floor((i + 1) * ratio)));
              let sum = 0;
              for (let j = s0; j < s1; j += 1) sum += input[j];
              out[i] = sum / Math.max(1, s1 - s0);
            }
            appendPcm(toInt16(out));
          }
        } catch { /* 单帧异常忽略 */ }
      };
      tapSource.connect(tapNode);
      tapNode.connect(tapSink);
      tapSink.connect(audioCtx.destination);

      const started = await postStream({ op: 'start', sessionId: sid }, 10000);
      if (!started?.ok) {
        stopStreamingTap(false);
        return false;
      }
      streamSession = sid;
      streamActive = true;
      streamFailures = 0;
      streamChain = Promise.resolve();
      return true;
    } catch {
      stopStreamingTap(false);
      return false;
    }
  }

  function activeRecording(): boolean {
    return !cancelled && !stopping && phase.value === 'recording';
  }

  /** 一次 partial：累积式整体重转，结果整体替换 interim。完成后才调度下一次。 */
  async function runPartial() {
    partialTimer = null;
    if (!activeRecording()) return;
    if (partialInFlight) { scheduleNextPartial(); return; }
    partialInFlight = true;
    const snapshot = chunks.slice();
    try {
      if (snapshot.length) {
        const text = await transcribeBlob(new Blob(snapshot, { type: currentMime }), currentMime);
        if (activeRecording() && text) {
          interim.value = text;
          callbacks.onPartial?.(text);
        }
      }
    } catch {
      // partial 失败（静音/网络抖动）不打断录音，final 再统一报错
    } finally {
      partialInFlight = false;
    }
    scheduleNextPartial();
  }

  function scheduleNextPartial() {
    if (!activeRecording()) return;
    if (partialTimer !== null) clearTimeout(partialTimer);
    partialTimer = setTimeout(() => { void runPartial(); }, PARTIAL_INTERVAL_MS);
  }

  function schedulePartial() {
    clearPartialTimers();
    firstTimer = setTimeout(() => {
      firstTimer = null;
      void runPartial();
    }, FIRST_PARTIAL_MS);
  }

  function settle(text: string) {
    resolveFinal?.(text);
    resolveFinal = null;
    finalPromise = null;
  }

  async function start(cb: RecorderCallbacks = {}): Promise<void> {
    if (phase.value !== 'idle') return;
    callbacks = cb;
    cancelled = false;
    stopping = false;
    micTimedOut = false;
    interim.value = '';
    durationMs.value = 0;
    setPhase('requesting');

    if (!voiceRecorderSupported()) {
      const msg = '当前浏览器不支持录音，请用 Chrome / Edge';
      callbacks.onError?.('unsupported', msg);
      setPhase('idle');
      throw new Error(msg);
    }

    try {
      // 迟到 stream 保护（延续 §9 铁律）：超时/取消后迟到的麦克风轨道必须立即 stop。
      // 不能用 stream !== late 比较——then 回调先于 await 赋值，那时 stream 还是 null，
      // 会把刚拿到的麦克风停掉，导致 MediaRecorder.start() 拿到 ended 轨道抛 NotSupportedError。
      const micPromise = navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
      });
      micPromise.then((late) => {
        if (micTimedOut || cancelled) late.getTracks().forEach((t) => t.stop());
      }).catch(() => { /* 权限拒绝由主路径处理 */ });
      stream = await Promise.race([
        micPromise,
        new Promise<never>((_, reject) => {
          micTimer = setTimeout(() => { micTimedOut = true; reject(new Error('MIC_TIMEOUT')); }, MIC_TIMEOUT_MS);
        }),
      ]).finally(() => {
        if (micTimer !== null) { clearTimeout(micTimer); micTimer = null; }
      });
    } catch (e: any) {
      if (cancelled) { setPhase('idle'); return; }
      const msg = e?.message === 'MIC_TIMEOUT'
        ? '麦克风无响应，请检查设备或改用键盘输入'
        : e?.name === 'NotAllowedError'
          ? '麦克风权限被拒绝，请在浏览器地址栏允许后重试'
          : '无法访问麦克风，请检查输入设备';
      callbacks.onError?.(e?.message === 'MIC_TIMEOUT' ? 'timeout' : 'permission', msg);
      setPhase('idle');
      throw new Error(msg);
    }

    // 权限等待期间被取消/抢占：拿到轨道后立刻归还麦克风，不进入录音
    if (cancelled) {
      try { stream?.getTracks().forEach((t) => t.stop()); } catch { /* noop */ }
      stream = null;
      setPhase('idle');
      return;
    }

    try {
      const mime = pickMime();
      currentMime = mime || 'audio/webm';
      recorder = new MediaRecorder(stream as MediaStream, mime ? { mimeType: mime } : undefined);
      chunks = [];
      recorder.ondataavailable = (ev) => { if (ev.data?.size) chunks.push(ev.data); };
      recorder.onerror = () => { callbacks.onError?.('network', '录音出错，请重试'); };
      recorder.start(250);
    } catch {
      if (!cancelled) callbacks.onError?.('network', '录音启动失败，请重试');
      setPhase('idle');
      releaseTracks();
      throw new Error('录音启动失败，请重试');
    }
    startedAt = Date.now();
    setPhase('recording');
    durationTimer = setInterval(() => { durationMs.value = Date.now() - startedAt; }, 100);
    // 主路径：PCM 流式增量字幕；Web Audio 不可用时回退累积式重转
    void startStreamingTap().then((ok) => {
      if (!ok && activeRecording()) schedulePartial();
    });
    maxTimer = setTimeout(() => {
      maxTimer = null;
      if (callbacks.onTimeout) callbacks.onTimeout();
      else void stop();
    }, maxDurationMs);
  }

  /** 停止录音并做最终转写。重复调用复用同一个 Promise（重复松手/取消不重复转写）。 */
  function stop(): Promise<string> {
    if (finalPromise) return finalPromise;
    if (phase.value !== 'recording') return Promise.resolve('');
    stopping = true;

    clearTimers();
    stopStreamingTap(true); // 实时字幕到此为止，定稿交给 faster-whisper

    finalPromise = new Promise<string>((resolve) => { resolveFinal = resolve; });
    const done = finalPromise;
    const r = recorder;
    if (!r) { settle(''); setPhase('idle'); return done; }
    const mime = r.mimeType || currentMime || 'audio/webm';

    const finish = async (text: string) => {
      if (!cancelled && text) {
        interim.value = text;
        callbacks.onFinal?.(text);
      }
      settle(text);
      setPhase('idle');
      releaseTracks();
    };

    const audioPromise = new Promise<Blob>((resolve) => {
      let settled = false;
      const doneOnce = () => {
        if (settled) return;
        settled = true;
        resolve(new Blob(chunks, { type: mime }));
      };
      if (r.state === 'inactive') { doneOnce(); return; }
      // 用 onstop 赋值（真实 MediaRecorder 与测试 FakeMR 都支持；addEventListener 在 fake 上不存在）
      (r as any).onstop = doneOnce;
      try { r.stop(); } catch { doneOnce(); }
      // onstop 迟到兜底：不让 final Promise 永挂
      setTimeout(doneOnce, 1500);
    });

    audioPromise.then(async (audio) => {
      if (cancelled || !audio.size) { await finish(''); return; }
      setPhase('transcribing');
      try {
        const text = await transcribeBlob(audio, mime);
        await finish(text);
      } catch (e) {
        const msg = e instanceof Error ? e.message : '转写失败';
        callbacks.onError?.('network', msg);
        await finish('');
      }
    });
    return done;
  }

  /** 丢弃：不提交、不回填；回滚临时文本由组件负责。 */
  function abort() {
    cancelled = true;
    stopping = false;
    clearTimers();
    stopStreamingTap(true);
    try { if (recorder && recorder.state !== 'inactive') recorder.stop(); } catch { /* noop */ }
    settle('');
    interim.value = '';
    setPhase('idle');
    releaseTracks();
  }

  return {
    phase: readonly(phase),
    interim: readonly(interim),
    durationMs: readonly(durationMs),
    supported: voiceRecorderSupported,
    start,
    stop,
    abort,
  };
}
