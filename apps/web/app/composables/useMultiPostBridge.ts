import { ref } from 'vue';

/**
 * MultiPost-Extension 外部桥（window.postMessage）。
 *
 * 协议来源：扩展 content script `src/contents/extension.ts` + `src/background/services/trust-domain.ts`
 * 请求：{ type: 'request', traceId, action: 'MULTIPOST_EXTENSION_*', data }
 * 响应：{ type: 'response', traceId, action, code, message, data }
 *   code 0 = 成功；403 = 扩展已装但本站未授权；500 = 扩展内部错误；无响应 = 没装扩展（或扩展刚装未刷新本页）
 *
 * 扩展的 action 是 fire-and-forget 语义的（PUBLISH 只回执「收到」），真正的发布结果在扩展弹窗里。
 * 原版（OSS）扩展没有逐平台结果回传通道，所以状态只到「已交给扩展」；P1 约定 fork 扩展新增
 * MULTIPOST_EXTENSION_GET_PUBLISH_RESULTS 返回 [{ platform, ok, reason?, url?, at? }]，
 * 读到就回写 success / failed，读不到（null）保持 sent。
 */

export type BridgeStatus = 'unknown' | 'checking' | 'not-installed' | 'untrusted' | 'connected' | 'error';

export interface BridgeResponse<T = any> {
  type: 'response';
  traceId: string;
  action: string;
  code: number;
  message: string;
  data: T;
}

export interface MpAccountInfo {
  provider: string;
  accountId: string;
  username: string;
  description?: string;
  profileUrl?: string;
  avatarUrl?: string;
  extraData?: any;
}

/** P1（fork 扩展）逐平台发布回执：platform 对应 SyncData.platforms[].name */
export interface MpPublishResult {
  platform: string;
  ok: boolean;
  reason?: string;
  url?: string;
  at?: string;
}

const bridgeStatus = ref<BridgeStatus>('unknown');
const bridgeVersion = ref('');
const bridgeEdition = ref('');
const bridgeMessage = ref('');

interface PendingEntry {
  resolve: (r: BridgeResponse | null) => void;
  timer: ReturnType<typeof setTimeout>;
}

const pending = new Map<string, PendingEntry>();
let listenerBound = false;

const newTraceId = () => {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch { /* 非安全上下文回退 */ }
  return `mp_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
};

function bindListener() {
  if (listenerBound || typeof window === 'undefined') return;
  listenerBound = true;
  window.addEventListener('message', (ev: MessageEvent) => {
    if (ev.source !== window) return;
    const d = ev.data as any;
    if (!d || typeof d !== 'object' || d.type !== 'response' || typeof d.traceId !== 'string') return;
    const entry = pending.get(d.traceId);
    if (!entry) return;
    pending.delete(d.traceId);
    clearTimeout(entry.timer);
    entry.resolve(d as BridgeResponse);
  });
}

/** 发一条桥请求；超时未响应返回 null（= 扩展不在场） */
export function bridgeRequest<T = any>(action: string, data?: any, timeoutMs = 1500): Promise<BridgeResponse<T> | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  bindListener();
  return new Promise((resolve) => {
    const traceId = newTraceId();
    const timer = setTimeout(() => {
      pending.delete(traceId);
      resolve(null);
    }, timeoutMs);
    pending.set(traceId, { resolve: resolve as (r: BridgeResponse | null) => void, timer });
    try {
      window.postMessage({ type: 'request', traceId, action, data }, window.location.origin);
    } catch {
      clearTimeout(timer);
      pending.delete(traceId);
      resolve(null);
    }
  });
}

/** 探测扩展：未装 / 已装未授权 / 已连接 */
export async function detectBridge(): Promise<BridgeStatus> {
  if (typeof window === 'undefined') return bridgeStatus.value;
  bridgeStatus.value = 'checking';
  bridgeMessage.value = '';
  const res = await bridgeRequest<any>('MULTIPOST_EXTENSION_CHECK_SERVICE_STATUS', undefined, 1500);
  if (!res) {
    bridgeStatus.value = 'not-installed';
    bridgeVersion.value = '';
    bridgeEdition.value = '';
    return bridgeStatus.value;
  }
  if (res.code === 403) {
    bridgeStatus.value = 'untrusted';
    bridgeMessage.value = '扩展已安装，但还没有授权本站点';
    return bridgeStatus.value;
  }
  if (res.code === 0) {
    bridgeStatus.value = 'connected';
    bridgeVersion.value = String(res.data?.extensionVersion ?? '');
    bridgeEdition.value = String(res.data?.edition ?? '');
    return bridgeStatus.value;
  }
  bridgeStatus.value = 'error';
  bridgeMessage.value = res.message || '扩展未就绪';
  return bridgeStatus.value;
}

/**
 * 请求扩展信任本站点：扩展会弹出确认窗口，由用户点「信任」。
 * 用户没点之前不返回（超时视为未确认），最长等 90 秒。
 */
export async function requestTrust(): Promise<{ trusted: boolean; timeout: boolean }> {
  const res = await bridgeRequest<any>('MULTIPOST_EXTENSION_REQUEST_TRUST_DOMAIN', undefined, 90_000);
  if (!res) return { trusted: false, timeout: true };
  const trusted = res.code === 0 && res.data?.trusted !== false;
  if (trusted) await detectBridge();
  return { trusted, timeout: false };
}

/** 扩展支持的平台名集合（SyncDataPlatform.name）；读不到返回 null */
export async function listPlatformNames(): Promise<Set<string> | null> {
  const res = await bridgeRequest<{ platforms?: any[] }>('MULTIPOST_EXTENSION_PLATFORMS', undefined, 8000);
  if (!res || res.code !== 0) return null;
  const list = res.data?.platforms;
  if (!Array.isArray(list)) return null;
  const names = new Set<string>();
  for (const p of list) {
    const name = typeof p === 'string' ? p : p?.name;
    if (typeof name === 'string' && name) names.add(name);
  }
  return names.size ? names : null;
}

/**
 * 读取本批发布逐平台回执（P1 fork 扩展新增 action）。
 * 原版扩展没有这个 action，返回 null 或 code≠0 —— 调用方保持「已交给扩展」不改状态。
 */
export async function getPublishResults(): Promise<MpPublishResult[] | null> {
  const res = await bridgeRequest<{ results?: any[] }>('MULTIPOST_EXTENSION_GET_PUBLISH_RESULTS', undefined, 3000);
  if (!res || res.code !== 0) return null;
  const list = res.data?.results;
  if (!Array.isArray(list)) return null;
  return list
    .filter((r) => r && typeof r.platform === 'string')
    .map((r) => ({
      platform: String(r.platform),
      ok: !!r.ok,
      reason: typeof r.reason === 'string' ? r.reason : undefined,
      url: typeof r.url === 'string' ? r.url : undefined,
      at: typeof r.at === 'string' ? r.at : undefined,
    }));
}

/** 读取扩展缓存的账号信息（不带刷新） */
export async function getAccountInfos(): Promise<Record<string, MpAccountInfo> | null> {
  const res = await bridgeRequest<{ accountInfo?: Record<string, MpAccountInfo> }>(
    'MULTIPOST_EXTENSION_GET_ACCOUNT_INFOS', undefined, 4000,
  );
  if (!res || res.code !== 0) return null;
  return res.data?.accountInfo ?? {};
}

/** 触发扩展刷新账号信息（会弹出扩展的「刷新账号」窗口，扩展自动读取各平台登录态） */
export async function refreshAccountInfos(): Promise<boolean> {
  const res = await bridgeRequest<{ status?: string }>(
    'MULTIPOST_EXTENSION_REFRESH_ACCOUNT_INFOS', { isFocused: true }, 4000,
  );
  return !!res && res.code === 0;
}

export type BridgePublishResult =
  | { ok: true; extensionId: string }
  | { ok: false; code: 'timeout' | 'untrusted' | 'bridge_error'; message: string };

/** 把 SyncData 交给扩展：扩展打开发布弹窗并逐平台打开标签页执行 inject */
export async function bridgePublish(syncData: any): Promise<BridgePublishResult> {
  const res = await bridgeRequest<{ status?: string; extensionId?: string }>(
    'MULTIPOST_EXTENSION_PUBLISH', syncData, 8000,
  );
  if (!res) {
    return { ok: false, code: 'timeout', message: '扩展没有响应，请确认 MultiPost 扩展已安装并已授权本站点' };
  }
  if (res.code === 403) return { ok: false, code: 'untrusted', message: 'MultiPost 扩展还没有授权本站点' };
  if (res.code !== 0) return { ok: false, code: 'bridge_error', message: res.message || '扩展返回了错误' };
  return { ok: true, extensionId: String(res.data?.extensionId ?? '') };
}

export const useMultiPostBridge = () => ({
  status: bridgeStatus,
  version: bridgeVersion,
  edition: bridgeEdition,
  message: bridgeMessage,
  detect: detectBridge,
  requestTrust,
  getAccountInfos,
  refreshAccountInfos,
  publish: bridgePublish,
  listPlatformNames,
  getPublishResults,
});
