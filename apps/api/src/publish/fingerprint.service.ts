import {
  BadGatewayException, BadRequestException, HttpException, Injectable, Logger,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { ConfigService } from '../system/config.service';

/**
 * 指纹浏览器本地 API 接入：AdsPower / BitBrowser（比特浏览器）/ MoreLogin。
 *
 * 三家都是「本机回环端口上的 HTTP 服务」，接口差异只在：地址、鉴权、路径与返回结构：
 *   - AdsPower    GET  /api/v1/user/list · /api/v1/browser/start?user_id= · /api/v1/browser/stop?user_id= · 无鉴权
 *   - BitBrowser  POST /health · /browser/list · /browser/open（newPageUrl 直接指定页面）· /browser/close · 无鉴权
 *   - MoreLogin   POST /api/env/page · /api/env/start · /api/env/close · Header 带 X-Api-Id / X-Nonce-Id / Authorization
 *
 * 打开环境后统一用 CDP（调试端口上的 PUT /json/new）把本站载进新窗口；BitBrowser 直接用 open 的 newPageUrl。
 * 本服务只允许打开与调用方同源或本机回环的地址，避免被当成打开任意网址的跳板。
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
  ok: true;
  profile_id: string;
  debug_port: number | null;
  ws: Record<string, string> | null;
  message: string;
  opened_url: string | null;
  open_message: string;
}

interface RunningInfo {
  debug_port: number | null;
  started_at: string;
}

const UNREACHABLE_CODE = 'FP_UNREACHABLE';
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

const isLoopbackHost = (host: string) => LOOPBACK_HOSTS.has(host.toLowerCase());

/** 品牌中文名：错误与提示文案里用这个，不要暴露内部英文 key */
const VENDOR_LABEL: Record<FingerprintVendor, string> = {
  adspower: 'AdsPower',
  bitbrowser: '比特浏览器',
  morelogin: 'MoreLogin',
};

/** 地址白名单：同源，或 http(s) 的本机回环地址 */
function safeUrl(rawUrl: string | undefined, origin: string | undefined): string | null {
  const target = String(rawUrl ?? '').trim();
  if (!target) return null;
  let u: URL;
  try {
    u = new URL(target);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  let originHost = '';
  try {
    originHost = origin ? new URL(origin).hostname : '';
  } catch {
    originHost = '';
  }
  if (originHost && u.hostname === originHost) return u.toString();
  if (isLoopbackHost(u.hostname)) return u.toString();
  return null;
}

function unreachable(base: string, extra: string): Error {
  const err: any = new Error(`未检测到本地 API（${base}）。${extra}`);
  err.code = UNREACHABLE_CODE;
  return err;
}

@Injectable()
export class FingerprintService {
  private readonly logger = new Logger(FingerprintService.name);
  /** 本次进程内通过我们启动过的环境（多数列表接口不返回运行状态） */
  private readonly running = new Map<string, RunningInfo>();

  constructor(private readonly config: ConfigService) {}

  private keyOf(vendor: FingerprintVendor, id: string) {
    return `${vendor}:${id}`;
  }

  /** 系统设置（DB）> 环境变量 > 代码默认；地址去掉尾部斜杠 */
  private cfg(key: string, envAlias: string | undefined, fallback: string) {
    const configured = String(this.config?.get(key, '') ?? '').trim();
    if (configured) return configured;
    const alias = envAlias ? String(process.env[envAlias] ?? '').trim() : '';
    return alias || fallback;
  }

  baseUrl(vendor: FingerprintVendor): string {
    const defaults: Record<FingerprintVendor, [string, string, string]> = {
      adspower: ['ADSPOWER_API_BASE', 'ADSPOWER_LOCAL_API', 'http://127.0.0.1:50325'],
      bitbrowser: ['BITBROWSER_API_BASE', '', 'http://127.0.0.1:54345'],
      morelogin: ['MORELOGIN_API_BASE', '', 'http://127.0.0.1:40000'],
    };
    const [key, alias, fallback] = defaults[vendor];
    return this.cfg(key, alias || undefined, fallback).replace(/\/+$/, '');
  }

  private settingsHint(vendor: FingerprintVendor) {
    const label: Record<FingerprintVendor, string> = {
      adspower: '请启动 AdsPower 客户端并开启「本地 API」',
      bitbrowser: '请启动比特浏览器并确认 Local Server 已运行（默认 54345 端口）',
      morelogin: '请启动 MoreLogin 客户端并登录，「开发者与 AI Agent → 开发者」里确认 API 状态',
    };
    return `${label[vendor]}；地址可在「系统设置 → 发布」里修改。`;
  }

  /* ------------------------------------------------------------- HTTP */

  private async request(
    vendor: FingerprintVendor,
    pathname: string,
    init: { method: 'GET' | 'POST'; body?: any; timeoutMs: number; headers?: Record<string, string> },
  ): Promise<any> {
    const base = this.baseUrl(vendor);
    let res: Response;
    try {
      res = await fetch(base + pathname, {
        method: init.method,
        headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(init.timeoutMs),
      });
    } catch (e: any) {
      throw unreachable(base, this.settingsHint(vendor));
    }
    const text = await res.text();
    try {
      return this.parseJson(text);
    } catch {
      throw new Error(`${VENDOR_LABEL[vendor]} 返回了非 JSON 响应（HTTP ${res.status}）`);
    }
  }

  /**
   * MoreLogin 的环境 ID 是雪花 ID（19 位），超过 JS 安全整数；直接 JSON.parse 会被改写成
   * 1795695767353204736 这类已丢精度的数，再拼进请求就找不到环境。这里把超范围数字按原文保留成字符串。
   */
  private parseJson(text: string) {
    return JSON.parse(text, (_key, value, context?: { source?: string }) => {
      if (typeof value === 'number' && !Number.isSafeInteger(value) && context?.source) return context.source;
      return value;
    });
  }

  private assertId(vendor: FingerprintVendor, raw: string) {
    const id = String(raw ?? '').trim();
    // AdsPower / BitBrowser 是 32 位十六进制串，MoreLogin 是雪花 ID
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new BadRequestException(`${VENDOR_LABEL[vendor]} 环境 ID 无效`);
    return id;
  }

  /* -------------------------------------------------------- AdsPower */

  private async adsPowerProfiles(): Promise<FingerprintProfilesResult> {
    const base = this.baseUrl('adspower');
    const raw: any[] = [];
    let total = 0;
    for (let page = 1; page <= 20; page += 1) {
      const u = new URL(`${base}/api/v1/user/list`);
      u.searchParams.set('page', String(page));
      u.searchParams.set('page_size', '100');
      let res: Response;
      try {
        res = await fetch(u, { method: 'GET', signal: AbortSignal.timeout(8000) });
      } catch {
        throw unreachable(base, this.settingsHint('adspower'));
      }
      const json = this.parseJson(await res.text());
      if (Number(json?.code) !== 0) {
        return { vendor: 'adspower', ok: false, base_url: base, message: String(json?.msg || 'AdsPower 返回错误'), profiles: [] };
      }
      const list = Array.isArray(json?.data?.list) ? json.data.list : [];
      total = Number(json?.data?.total) || total;
      raw.push(...list);
      if (!list.length || list.length < 100 || (total > 0 && raw.length >= total)) break;
    }
    return { vendor: 'adspower', ok: true, base_url: base, message: `已读取 ${raw.length} 个 AdsPower 环境`, profiles: this.mergeRunning('adspower', raw) };
  }

  private mergeRunning(vendor: FingerprintVendor, list: any[]): FingerprintProfile[] {
    const seen = new Set<string>();
    const out: FingerprintProfile[] = [];
    for (const p of list) {
      const id = String(p?.id ?? '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push({ ...p, running: false, debug_port: null, started_at: '' });
    }
    for (const item of out) {
      const run = this.running.get(this.keyOf(vendor, item.id));
      if (run) Object.assign(item, { running: true, debug_port: run.debug_port, started_at: run.started_at });
    }
    return out;
  }

  private async adsPowerStart(id: string, target: string | null): Promise<{ debug_port: number | null; ws: Record<string, string> | null; opened_url: string | null; open_message: string }> {
    const json = await this.request('adspower', `/api/v1/browser/start?user_id=${encodeURIComponent(id)}`, { method: 'GET', timeoutMs: 90_000 });
    if (Number(json?.code) !== 0) throw new BadGatewayException(`AdsPower 启动环境失败：${json?.msg || '未知错误'}`);
    const data = json?.data ?? {};
    const debugPort = Number(data.debug_port) || null;
    const ws = data.ws && typeof data.ws === 'object' ? data.ws : null;
    if (!target) return { debug_port: debugPort, ws, opened_url: null, open_message: '' };
    if (!debugPort) {
      return { debug_port: null, ws, opened_url: null, open_message: '环境已启动，但 AdsPower 没有返回调试端口，请在新窗口里手动访问本站' };
    }
    const r = await this.openViaCdp(debugPort, target);
    return { debug_port: debugPort, ws, opened_url: r.ok ? target : null, open_message: r.message };
  }

  private async adsPowerStop(id: string): Promise<string> {
    const json = await this.request('adspower', `/api/v1/browser/stop?user_id=${encodeURIComponent(id)}`, { method: 'GET', timeoutMs: 20_000 });
    if (Number(json?.code) !== 0) return `已移除本地运行记录（AdsPower：${json?.msg || '环境未在运行'}）`;
    return 'AdsPower 环境已关闭';
  }

  /* ----------------------------------------------------- BitBrowser */

  private async bitBrowserProfiles(): Promise<FingerprintProfilesResult> {
    const base = this.baseUrl('bitbrowser');
    const raw: any[] = [];
    let total = 0;
    for (let page = 0; page < 20; page += 1) {
      const json = await this.request('bitbrowser', '/browser/list', {
        method: 'POST',
        body: { page, pageSize: 100 },
        timeoutMs: 15_000,
      });
      if (json?.success !== true) {
        return { vendor: 'bitbrowser', ok: false, base_url: base, message: String(json?.msg || '比特浏览器返回错误'), profiles: [] };
      }
      const list = Array.isArray(json?.data?.list) ? json.data.list : [];
      total = Number(json?.data?.total) || total;
      raw.push(...list);
      if (!list.length || list.length < 100 || (total > 0 && raw.length >= total)) break;
    }
    const mapped = raw.map((p) => ({
      id: String(p?.id ?? ''),
      name: String(p?.name ?? p?.remark ?? p?.id ?? '未命名窗口'),
      group_name: String(p?.groupName ?? ''),
      remark: String(p?.remark ?? ''),
      ip: String(p?.host ?? ''),
      seq: p?.seq,
    }));
    return { vendor: 'bitbrowser', ok: true, base_url: base, message: `已读取 ${mapped.length} 个比特浏览器窗口`, profiles: this.mergeRunning('bitbrowser', mapped) };
  }

  private async bitBrowserStart(id: string, target: string | null): Promise<{ debug_port: number | null; ws: Record<string, string> | null; opened_url: string | null; open_message: string }> {
    const body: any = { id, queue: true };
    if (target) {
      body.ignoreDefaultUrls = true;
      body.newPageUrl = target;
    }
    const json = await this.request('bitbrowser', '/browser/open', { method: 'POST', body, timeoutMs: 90_000 });
    if (json?.success !== true) throw new BadGatewayException(`比特浏览器启动窗口失败：${json?.msg || '未知错误'}`);
    const data = json?.data ?? {};
    const httpAddr = String(data.http ?? '');
    const portMatch = httpAddr.match(/:(\d+)$/) ?? String(data.ws ?? '').match(/:(\d+)\//);
    const debugPort = portMatch ? Number(portMatch[1]) || null : null;
    const ws = data.ws ? { browser: String(data.ws) } : null;
    if (!target) return { debug_port: debugPort, ws, opened_url: null, open_message: '' };
    // newPageUrl 已让新窗口直接载入本站，无需再走 CDP
    return {
      debug_port: debugPort,
      ws,
      opened_url: target,
      open_message: '已在比特浏览器里打开本站页面',
    };
  }

  private async bitBrowserStop(id: string): Promise<string> {
    const json = await this.request('bitbrowser', '/browser/close', { method: 'POST', body: { id }, timeoutMs: 20_000 });
    if (json?.success !== true) return `已移除本地运行记录（比特浏览器：${json?.msg || '窗口未在运行'}）`;
    return '比特浏览器窗口已关闭';
  }

  /* ------------------------------------------------------- MoreLogin */

  private moreLoginHeaders() {
    const apiId = String(this.config?.get('MORELOGIN_API_ID', '') ?? '').trim();
    const apiKey = String(this.config?.get('MORELOGIN_API_KEY', '') ?? '').trim();
    const headers: Record<string, string> = {};
    if (apiId && apiKey) {
      const nonce = `${Date.now()}:${randomUUID().replace(/-/g, '')}`;
      headers['X-Api-Id'] = apiId;
      headers['X-Nonce-Id'] = nonce;
      headers.Authorization = createHash('md5').update(`${apiId}${nonce}${apiKey}`).digest('hex');
    }
    return headers;
  }

  private async moreLoginProfiles(): Promise<FingerprintProfilesResult> {
    const base = this.baseUrl('morelogin');
    const raw: any[] = [];
    let total = 0;
    for (let page = 1; page <= 20; page += 1) {
      const json = await this.request('morelogin', '/api/env/page', {
        method: 'POST',
        headers: this.moreLoginHeaders(),
        body: { pageNo: page, pageSize: 100 },
        timeoutMs: 15_000,
      });
      if (Number(json?.code) !== 0) {
        return { vendor: 'morelogin', ok: false, base_url: base, message: String(json?.msg || 'MoreLogin 返回错误'), profiles: [] };
      }
      const list = Array.isArray(json?.data?.dataList) ? json.data.dataList : [];
      total = Number(json?.data?.total) || total;
      raw.push(...list);
      if (!list.length || list.length < 100 || (total > 0 && raw.length >= total)) break;
    }
    const mapped = raw.map((p) => ({
      id: String(p?.id ?? ''),
      name: String(p?.envName ?? p?.id ?? '未命名环境'),
      group_name: p?.groupId ? String(p.groupId) : '',
      remark: String(p?.remark ?? ''),
      ip: '',
    }));
    return { vendor: 'morelogin', ok: true, base_url: base, message: `已读取 ${mapped.length} 个 MoreLogin 环境`, profiles: this.mergeRunning('morelogin', mapped) };
  }

  private async moreLoginStart(id: string, target: string | null): Promise<{ debug_port: number | null; ws: Record<string, string> | null; opened_url: string | null; open_message: string }> {
    const json = await this.request('morelogin', '/api/env/start', {
      method: 'POST',
      headers: this.moreLoginHeaders(),
      body: { envId: id },
      timeoutMs: 90_000,
    });
    if (Number(json?.code) !== 0) throw new BadGatewayException(`MoreLogin 启动环境失败：${json?.msg || '未知错误'}`);
    const debugPort = Number(json?.data?.debugPort) || null;
    if (!target) return { debug_port: debugPort, ws: null, opened_url: null, open_message: '' };
    if (!debugPort) {
      return { debug_port: null, ws: null, opened_url: null, open_message: '环境已启动，但 MoreLogin 没有返回调试端口，请在新窗口里手动访问本站' };
    }
    const r = await this.openViaCdp(debugPort, target);
    return { debug_port: debugPort, ws: null, opened_url: r.ok ? target : null, open_message: r.message };
  }

  private async moreLoginStop(id: string): Promise<string> {
    const json = await this.request('morelogin', '/api/env/close', {
      method: 'POST',
      headers: this.moreLoginHeaders(),
      body: { envId: id },
      timeoutMs: 20_000,
    });
    if (Number(json?.code) !== 0) return `已移除本地运行记录（MoreLogin：${json?.msg || '环境未在运行'}）`;
    return 'MoreLogin 环境已关闭';
  }

  /* ---------------------------------------------------------- CDP 打开 */

  /**
   * 通过调试端口让浏览器新开一个标签页。Chrome 132+ 的 /json/new 只接受 PUT，老版本只接受 GET。
   * 失败不抛异常：环境已启动，只是没自动打开页面。
   */
  private async openViaCdp(debugPort: number, url: string): Promise<{ ok: boolean; message: string }> {
    const endpoint = `http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(url)}`;
    for (const method of ['PUT', 'GET'] as const) {
      try {
        const res = await fetch(endpoint, { method, signal: AbortSignal.timeout(6000) });
        if (res.ok) {
          await res.text().catch(() => '');
          return { ok: true, message: '已在指纹浏览器里打开本站页面' };
        }
      } catch {
        /* 换下一种方法 */
      }
    }
    return { ok: false, message: '环境已启动，但没有自动打开本站页面，请在新窗口里手动访问' };
  }

  /* ---------------------------------------------------------- 对外接口 */

  private normalizeVendor(raw: string): FingerprintVendor {
    const v = String(raw ?? '').trim().toLowerCase();
    if (v === 'adspower' || v === 'bitbrowser' || v === 'morelogin') return v;
    throw new BadRequestException(`不支持的指纹浏览器：${raw || '（空）'}。可选：adspower / bitbrowser / morelogin`);
  }

  async profiles(rawVendor: string): Promise<FingerprintProfilesResult> {
    const vendor = this.normalizeVendor(rawVendor);
    try {
      if (vendor === 'adspower') return await this.adsPowerProfiles();
      if (vendor === 'bitbrowser') return await this.bitBrowserProfiles();
      return await this.moreLoginProfiles();
    } catch (e: any) {
      if (e?.code === UNREACHABLE_CODE) {
        return { vendor, ok: false, base_url: this.baseUrl(vendor), message: e.message, profiles: [] };
      }
      this.logger.warn(`${vendor} profiles failed: ${e?.message ?? e}`);
      return { vendor, ok: false, base_url: this.baseUrl(vendor), message: e?.message ?? '本地 API 调用失败', profiles: [] };
    }
  }

  async start(rawVendor: string, rawId: string, openUrl?: string, origin?: string): Promise<FingerprintStartResult> {
    const vendor = this.normalizeVendor(rawVendor);
    const id = this.assertId(vendor, rawId);
    const target = safeUrl(openUrl, origin);
    if (String(openUrl ?? '').trim() && !target) {
      throw new BadRequestException('只能让指纹浏览器打开本站自己的页面地址');
    }
    try {
      const r = vendor === 'adspower'
        ? await this.adsPowerStart(id, target)
        : vendor === 'bitbrowser'
          ? await this.bitBrowserStart(id, target)
          : await this.moreLoginStart(id, target);
      this.running.set(this.keyOf(vendor, id), { debug_port: r.debug_port, started_at: new Date().toISOString() });
      return {
        vendor,
        ok: true,
        profile_id: id,
        debug_port: r.debug_port,
        ws: r.ws,
        message: `${VENDOR_LABEL[vendor]} 环境已启动`,
        opened_url: r.opened_url,
        open_message: r.open_message,
      };
    } catch (e: any) {
      if (e instanceof HttpException) throw e;
      if (e?.code === UNREACHABLE_CODE) throw new BadGatewayException(e.message);
      this.logger.warn(`${vendor} start failed: ${e?.message ?? e}`);
      throw new BadGatewayException(`${VENDOR_LABEL[vendor]} 启动环境失败：${e?.message ?? '未知错误'}`);
    }
  }

  async stop(rawVendor: string, rawId: string): Promise<{ vendor: FingerprintVendor; ok: true; profile_id: string; message: string }> {
    const vendor = this.normalizeVendor(rawVendor);
    const id = this.assertId(vendor, rawId);
    try {
      const message = vendor === 'adspower'
        ? await this.adsPowerStop(id)
        : vendor === 'bitbrowser'
          ? await this.bitBrowserStop(id)
          : await this.moreLoginStop(id);
      this.running.delete(this.keyOf(vendor, id));
      return { vendor, ok: true, profile_id: id, message };
    } catch (e: any) {
      if (e?.code === UNREACHABLE_CODE) throw new BadGatewayException(e.message);
      this.logger.warn(`${vendor} stop failed: ${e?.message ?? e}`);
      throw new BadGatewayException(`${VENDOR_LABEL[vendor]} 关闭环境失败：${e?.message ?? '未知错误'}`);
    }
  }
}
