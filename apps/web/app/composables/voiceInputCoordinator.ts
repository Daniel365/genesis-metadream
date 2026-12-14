/**
 * 语音输入仲裁（实例级）
 *
 * 同一时刻只允许一个 VoiceInput 实例持有麦克风 token。新实例 acquire 时，
 * 旧持有者会收到 preempt 回调，自行 abort + 回滚临时文本 + 释放轨道。
 * 每次 partial/final 写值前，实例都应校验自己仍持有 token，避免抢占竞态把文本串到别的输入框。
 *
 * 这是全局单例，但只持有「谁是持有者」这一个事实，不持有任何文本 / UI / 引擎状态。
 */
export type VoiceInputToken = symbol;

interface Holder {
  id: string;
  token: VoiceInputToken;
  priority: number;
}

let holder: Holder | null = null;
const preemptListeners = new Set<(id: string, token: VoiceInputToken) => void>();

/**
 * 申请录音权。
 * - 若当前无人持有，或新实例优先级更高，则抢占成功并返回 token；旧持有者收到 preempt 回调。
 * - 若已有更低/同级持有者且未被高优先级抢占，返回 null（调用方应提示「其它输入框正在录音」）。
 */
export function acquireVoiceInput(id: string, priority = 0): VoiceInputToken | null {
  if (holder && holder.id !== id && holder.priority > priority) return null;
  if (holder && holder.id !== id) {
    // 通知旧持有者：它即将被抢占，必须立刻 abort 并释放轨道
    const old = holder;
    preemptListeners.forEach((fn) => {
      try { fn(old.id, old.token); } catch { /* noop */ }
    });
  }
  const token = Symbol(`voice-input:${id}`);
  holder = { id, token, priority };
  return token;
}

export function releaseVoiceInput(token: VoiceInputToken | null): void {
  if (token && holder?.token === token) holder = null;
}

export function isVoiceInputHolder(token: VoiceInputToken | null): boolean {
  return !!token && holder?.token === token;
}

export function activeVoiceInputId(): string | null {
  return holder?.id ?? null;
}

/** 订阅抢占事件；返回取消订阅函数。组件在 onBeforeUnmount 时调用。 */
export function onVoiceInputPreempt(fn: (id: string, token: VoiceInputToken) => void): () => void {
  preemptListeners.add(fn);
  return () => { preemptListeners.delete(fn); };
}
