import { ref } from 'vue';

/**
 * 一键发布 API 封装（/api/workspaces/:id/publish/*）。
 * 与 MultiPost 扩展桥相关的逻辑在 useMultiPostBridge，本文件只管后端接口。
 */

export interface PublishPlatformMeta {
  key: string;
  label: string;
  mp_account_key: string;
  detectable: boolean;
  targets: Record<string, string>;
  compliance: boolean;
  /** 支持复盘数据导入（发布成功后一键登记复盘账号） */
  review: boolean;
}

export interface PublishMeta {
  platforms: PublishPlatformMeta[];
  content_kinds: Array<{ key: string; label: string }>;
  media_ttl_minutes: number;
}

export interface PublishAccount {
  id: string;
  platform: string;
  label: string;
  mp_account_key: string;
  detectable: boolean;
  account_id: string;
  nickname: string;
  avatar_url: string;
  profile_url: string;
  detect_source: 'extension' | 'manual' | string;
  bound_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublishBlocker {
  code: string;
  message: string;
}

export interface PublishCompliance {
  verdict: 'pass' | 'review' | 'blocked';
  summary: { block: number; warn: number; info: number; total: number };
  top: Array<{ word: string; level: string; label: string; suggestion: string }>;
}

export interface PublishPreflightPlatform {
  platform: string;
  label: string;
  mp_platform: string | null;
  detectable: boolean;
  supported: boolean;
  account: {
    id: string;
    nickname: string;
    account_id: string;
    avatar_url: string;
    profile_url: string;
    detect_source: string;
    detect_source_label: string;
  } | null;
  blockers: PublishBlocker[];
  warnings: PublishBlocker[];
  compliance: PublishCompliance | null;
}

export interface PublishPreflightResult {
  ok: boolean;
  source: {
    source_type: string;
    source_id: string;
    content_kind: 'video' | 'article' | 'dynamic';
    content_kind_label: string;
    format: string | null;
    default_title: string;
    default_content: string;
    default_tags: string[];
    excerpt: string;
    media_missing: string | null;
  };
  available: string[];
  platforms: PublishPreflightPlatform[];
}

export type PublishItemStatus = 'pending' | 'sent' | 'success' | 'failed';
export type PublishJobStatus = 'pending' | 'sent' | 'partial' | 'done' | 'failed';

export interface PublishJobItem {
  id: string;
  platform: string;
  label: string;
  mp_platform: string;
  mp_account_key: string;
  account_id: string;
  account_verified: boolean;
  status: PublishItemStatus;
  error: string;
  /** 逐平台回执附加信息（P1）：作品链接 / 回执时间 */
  result?: { url?: string; at?: string } | null;
  updated_at: string;
}

export interface PublishJob {
  id: string;
  workspace_id: string;
  source_type: string;
  source_id: string;
  title: string;
  content_kind: 'video' | 'article' | 'dynamic';
  content_kind_label: string;
  mode: 'fill' | 'auto';
  status: PublishJobStatus;
  error: string;
  /** P1：重试来源任务 id（非重试任务为空串） */
  retry_of?: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  items: PublishJobItem[];
  payload?: any;
}

/**
 * 指纹浏览器本地 API（后端代理 /api/workspaces/:id/publish/fingerprint/:vendor/*）。
 * vendor: adspower（默认 50325）| bitbrowser（默认 54345）| morelogin（默认 40000，需 API ID/Key）
 */
export type FingerprintVendor = 'adspower' | 'bitbrowser' | 'morelogin';

export interface FingerprintProfile {
  id: string;
  name: string;
  group_name: string;
  remark: string;
  ip: string;
  running: boolean;
  debug_port: number | null;
  started_at: string;
  /** 本次启动是否已把本站载入该环境窗口 */
  opened_url?: string | null;
}

export interface FingerprintProfilesResult {
  vendor: FingerprintVendor;
  ok: boolean;
  base_url: string;
  message: string;
  profiles: FingerprintProfile[];
}

export interface FingerprintStartResult {
  vendor: FingerprintVendor;
  ok: boolean;
  profile_id: string;
  debug_port: number | null;
  ws: Record<string, string> | null;
  message: string;
  opened_url: string | null;
  open_message: string;
}

const metaCache = ref<PublishMeta | null>(null);
let metaPromise: Promise<PublishMeta | null> | null = null;

const asList = (data: any): any[] => (Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : Array.isArray(data?.accounts) ? data.accounts : []);

export const usePublish = () => {
  const api = useApi();

  const loadMeta = async (workspaceId: string): Promise<PublishMeta | null> => {
    if (metaCache.value) return metaCache.value;
    if (!metaPromise) {
      metaPromise = api.get<PublishMeta>(`/workspaces/${workspaceId}/publish/meta`)
        .then((m) => { metaCache.value = m; return m; })
        .catch(() => { metaPromise = null; return null; });
    }
    return metaPromise;
  };

  const listAccounts = async (workspaceId: string): Promise<PublishAccount[]> => {
    const data = await api.get(`/workspaces/${workspaceId}/publish/accounts`);
    return asList(data) as PublishAccount[];
  };

  const bindAccount = (workspaceId: string, payload: {
    platform: string;
    account_id?: string;
    nickname: string;
    avatar_url?: string;
    profile_url?: string;
    detect_source: 'extension' | 'manual';
  }) => api.post<PublishAccount>(`/workspaces/${workspaceId}/publish/accounts`, payload);

  const unbindAccount = (workspaceId: string, accountRowId: string) =>
    api.del(`/workspaces/${workspaceId}/publish/accounts/${accountRowId}`);

  const preflight = (workspaceId: string, payload: {
    source_type: string;
    source_id: string;
    platforms: string[];
    overrides?: { title?: string; content?: string; tags?: string[] };
  }) => api.post<PublishPreflightResult>(`/workspaces/${workspaceId}/publish/preflight`, payload);

  const createJob = (workspaceId: string, payload: {
    source_type: string;
    source_id: string;
    platforms: string[];
    mode: 'fill' | 'auto';
    overrides?: { title?: string; content?: string; tags?: string[] };
  }) => api.post<{ job: PublishJob; sync_data: any; media_ttl_minutes: number }>(`/workspaces/${workspaceId}/publish/jobs`, payload);

  const reportItems = (
    workspaceId: string, jobId: string,
    items: Array<{ id: string; status: 'sent' | 'success' | 'failed'; error?: string; result?: { url?: string; at?: string } }>,
  ) => api.post<PublishJob>(`/workspaces/${workspaceId}/publish/jobs/${jobId}/items`, { items });

  /** P1：单平台 / 部分平台重试（新建一条发布任务，返回结构与 createJob 一致） */
  const retryJob = (workspaceId: string, jobId: string, payload: {
    platforms?: string[];
    mode?: 'fill' | 'auto';
    overrides?: { title?: string; content?: string; tags?: string[] };
  }) => api.post<{ job: PublishJob; sync_data: any; media_ttl_minutes: number; retry_of: string }>(
    `/workspaces/${workspaceId}/publish/jobs/${jobId}/retry`, payload,
  );

  /** P1：把已绑定的发布账号登记到复盘 */
  const registerReview = (workspaceId: string, accountRowId: string, payload: { handle?: string } = {}) =>
    api.post<{ ok: boolean; created: boolean; account: { id: string; platform: string; handle: string; label: string } }>(
      `/workspaces/${workspaceId}/publish/accounts/${accountRowId}/register-review`, payload,
    );

  const listJobs = async (workspaceId: string, limit = 30): Promise<PublishJob[]> => {
    const data = await api.get(`/workspaces/${workspaceId}/publish/jobs?limit=${limit}`);
    return asList(data) as PublishJob[];
  };

  const jobDetail = (workspaceId: string, jobId: string) =>
    api.get<PublishJob>(`/workspaces/${workspaceId}/publish/jobs/${jobId}`);

  /** 指纹浏览器（本地 API）：环境列表 / 启动环境 / 关闭环境 */
  const fpBase = (workspaceId: string, vendor: FingerprintVendor) =>
    `/workspaces/${workspaceId}/publish/fingerprint/${vendor}/profiles`;

  const listFingerprintProfiles = (workspaceId: string, vendor: FingerprintVendor) =>
    api.get<FingerprintProfilesResult>(fpBase(workspaceId, vendor));

  const startFingerprintProfile = (workspaceId: string, vendor: FingerprintVendor, profileId: string, openUrl?: string) =>
    api.post<FingerprintStartResult>(
      `${fpBase(workspaceId, vendor)}/${encodeURIComponent(profileId)}/start`,
      openUrl ? { open_url: openUrl } : {},
    );

  const stopFingerprintProfile = (workspaceId: string, vendor: FingerprintVendor, profileId: string) =>
    api.post<{ ok: boolean; profile_id: string; message: string }>(
      `${fpBase(workspaceId, vendor)}/${encodeURIComponent(profileId)}/stop`, {},
    );

  return {
    loadMeta, listAccounts, bindAccount, unbindAccount, preflight, createJob, reportItems, retryJob, registerReview,
    listJobs, jobDetail,
    listFingerprintProfiles, startFingerprintProfile, stopFingerprintProfile,
  };
};
