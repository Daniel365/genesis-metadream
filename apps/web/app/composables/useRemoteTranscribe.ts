/**
 * 远程语音转写（主方案）：MediaRecorder 录音 → POST /api/ai/transcribe → 本地 faster-whisper 中文文本。
 *
 * 与浏览器原生 webkitSpeechRecognition 的区别：
 * - 原生在无头浏览器/缺麦克风/引擎不发事件时会静默卡死（实测 start 后无 onstart/onend），
 *   这就是「语音识别还是不行」的根因；本方案用真实 MediaRecorder 录音 + 后端模型转写，结果稳定可复现。
 * - 音频不上传第三方（走自家后端），零 API Key，中文准确。
 *
 * 交互：start(onPartial?) 开始录音 → 录音中每 ~3s 增量转写并回调 onPartial（实时文字）
 * → stop() 结束并做最终转写返回定稿文本 → cancel() 丢弃。
 *
 * 增量转写为何用「累积式」而非「分段独立」：MediaRecorder 的 timeslice 分片单独存 Blob
 * 往往缺 EBML/webm 头，ffmpeg 解不开；累积到当前时刻的全部 chunks 才是合法容器。
 * 故每段 partial 转写的是「从头到当前」的完整音频，结果是完整文本，直接整体替换 interim，
 * 而不是片段追加。代价是重复转写前文、延迟随长度递增，对短语音（10-30s）可接受；
 * 真正逐字 interim 需 streaming ASR，见 docs/VOICE_LIVE_TRANSCRIPT_RESEARCH.md §3。
 */
import { ref } from 'vue';

/** 由 useVoiceAssistant 在 setup 阶段注入 apiBase，避免在事件回调里调用 useRuntimeConfig() */
let apiBaseResolver: () => string = () => '/api';
export function configureRemoteTranscribe(base: string) {
  apiBaseResolver = () => base;
}

type RecState = 'idle' | 'recording' | 'transcribing';

const PARTIAL_INTERVAL_MS = 3000;

const state = ref<RecState>('idle');
const error = ref('');
const duration = ref(0);

let recorder: MediaRecorder | null = null;
let stream: MediaStream | null = null;
let chunks: Blob[] = [];
let currentMime = 'audio/webm';
let timer: ReturnType<typeof setInterval> | null = null;
let partialTimer: ReturnType<typeof setInterval> | null = null;
let partialInFlight = false;
let partialText = '';
let partialCallback: ((text: string) => void) | null = null;
let startedAt = 0;
let cancelled = false;
let micTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
let micTimedOut = false;

function pickMime(): string {
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
  for (const m of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(m)) return m;
  }
  return '';
}

function cleanup() {
  if (timer) { clearInterval(timer); timer = null; }
  if (partialTimer) { clearInterval(partialTimer); partialTimer = null; }
  try { stream?.getTracks().forEach((t) => t.stop()); } catch { /* noop */ }
  stream = null;
  recorder = null;
  chunks = [];
  duration.value = 0;
  partialInFlight = false;
  partialText = '';
  partialCallback = null;
}

export function remoteTranscribeSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as any).MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? '').split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('音频读取失败'));
    reader.readAsDataURL(blob);
  });
}

/** 把一段音频交给后端转写，成功返回文本；失败原样抛错（含后端明确原因）。partial 与 final 共用。 */
async function transcribeBlob(blob: Blob, mime: string): Promise<string> {
  if (!blob.size) return '';
  const base64 = await blobToBase64(blob);
  const res = await fetch(`${apiBaseResolver().replace(/\/$/, '')}/ai/transcribe`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ audio: base64, mime }),
  });
  if (!res.ok) throw new Error(`转写请求失败（${res.status}）`);
  const data = await res.json() as { text?: string; ok?: boolean; error?: string };
  // 后端给了明确原因（静音/没识别到）就原样抛出去，让上层 toast 给用户，而不是吞成空串静默关闭。
  if (!data?.ok || !data?.text?.trim()) {
    throw new Error(data?.error || '没有识别到内容，请靠近麦克风再说一次');
  }
  return data.text.trim();
}

/** 录音期间的增量转写：把累计音频整体转写，结果作为「到目前为止的完整文本」回调给上层显示。 */
async function flushPartial(): Promise<void> {
  if (partialInFlight || cancelled || state.value !== 'recording' || !chunks.length) return;
  partialInFlight = true;
  const snapshot = chunks.slice();
  const blob = new Blob(snapshot, { type: currentMime });
  try {
    const text = await transcribeBlob(blob, currentMime);
    partialText = text;
    if (!cancelled && state.value === 'recording') partialCallback?.(text);
  } catch {
    // 增量失败（静音/网络抖动/后端忙）静默忽略，不打断录音；final 阶段再统一报错给用户。
  } finally {
    partialInFlight = false;
  }
}

async function start(onPartial?: (text: string) => void): Promise<void> {
  if (state.value === 'recording' || state.value === 'transcribing') return;
  if (!remoteTranscribeSupported()) {
    error.value = '当前浏览器不支持录音，请用 Chrome / Edge';
    throw new Error(error.value);
  }
  error.value = '';
  cancelled = false;
  micTimedOut = false;
  try {
    // 无头/缺设备时 getUserMedia 可能长期挂起，加超时快速失败。
    // 用独立 micTimedOut 标志判断迟到 stream：不能比较 stream !== late，
    // 因为 micPromise.then 的回调先于 await Promise.race 给 stream 赋值执行，
    // 那一刻 stream 仍是 null，条件必然成立，会把刚拿到的麦克风轨道 stop 掉，
    // 导致 MediaRecorder.start() 拿到 ended 轨道抛 NotSupportedError。
    const micPromise = navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
    });
    micPromise.then((late) => {
      if (micTimedOut) late.getTracks().forEach((t) => t.stop());
    }).catch(() => { /* 权限拒绝由 race 主路径处理，这里吞掉避免 unhandled rejection */ });
    stream = await Promise.race([
      micPromise,
      new Promise<never>((_, reject) => {
        micTimeoutTimer = setTimeout(() => { micTimedOut = true; reject(new Error('MIC_TIMEOUT')); }, 4000);
      }),
    ]).finally(() => {
      if (micTimeoutTimer !== null) { clearTimeout(micTimeoutTimer); micTimeoutTimer = null; }
    });
  } catch (e: any) {
    if (micTimeoutTimer !== null) { clearTimeout(micTimeoutTimer); micTimeoutTimer = null; }
    error.value = e?.message === 'MIC_TIMEOUT'
      ? '麦克风无响应，请检查设备或改用键盘输入'
      : e?.name === 'NotAllowedError'
        ? '麦克风权限被拒绝，请在浏览器地址栏允许后重试'
        : '无法访问麦克风，请检查输入设备';
    throw new Error(error.value);
  }
  const mime = pickMime();
  currentMime = mime || 'audio/webm';
  recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  chunks = [];
  partialText = '';
  partialCallback = onPartial ?? null;
  partialInFlight = false;
  recorder.ondataavailable = (ev) => { if (ev.data?.size) chunks.push(ev.data); };
  recorder.onerror = () => { error.value = '录音出错，请重试'; };
  recorder.start(250); // 每 250ms 一片，stop 时能拿到完整数据
  startedAt = Date.now();
  state.value = 'recording';
  timer = setInterval(() => { duration.value = Math.round((Date.now() - startedAt) / 100); }, 100);
  // 每 ~3s 增量转写一次，让用户边说边看到文字
  partialTimer = setInterval(flushPartial, PARTIAL_INTERVAL_MS);
}

async function stop(): Promise<string> {
  if (state.value !== 'recording' || !recorder) return '';
  // 停止增量：不再回调（final 阶段写入由上层 settleStop 统一处理），清 partial 定时器
  partialCallback = null;
  if (partialTimer) { clearInterval(partialTimer); partialTimer = null; }
  const r = recorder;
  const mime = r.mimeType || currentMime || 'audio/webm';
  const audio = await new Promise<Blob>((resolve) => {
    r.onstop = () => resolve(new Blob(chunks, { type: mime }));
    r.stop();
  });
  if (cancelled || !audio.size) {
    state.value = 'idle';
    return '';
  }
  state.value = 'transcribing';
  try {
    const text = await transcribeBlob(audio, mime);
    state.value = 'idle';
    cleanup();
    return text;
  } catch (e) {
    // 后端明确原因（静音/麦克风没声音/识别失败）透传给上层 toast，不再吞成空串静默关闭。
    const msg = e instanceof Error ? e.message : '转写失败';
    error.value = msg;
    state.value = 'idle';
    cleanup();
    throw new Error(msg);
  }
}

function cancel(): void {
  cancelled = true;
  partialCallback = null;
  if (partialTimer) { clearInterval(partialTimer); partialTimer = null; }
  try { recorder?.stop(); } catch { /* noop */ }
  state.value = 'idle';
  cleanup();
}

export function useRemoteTranscribe() {
  return { state, error, duration, start, stop, cancel, supported: remoteTranscribeSupported };
}
