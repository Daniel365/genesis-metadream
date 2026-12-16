/**
 * IP 白名单：专用通道的第一道门。
 *
 * 为什么选白名单而不是只靠签名：公网部署下，secret 迟早会泄露
 * （日志、抓包、仓库、离职员工）。白名单是「网络层的位置限制」，
 * 即使签名被破解，攻击者也得先能从这个 IP 发请求。
 *
 * 但白名单**不能单独用**——IP 可以伪造（X-Forwarded-For）、可以跳板。
 * 所以它是第一道门，签名是第二道门，两者都要过。
 *
 * 支持：
 *   - 单个 IPv4：203.0.113.7
 *   - CIDR 段：203.0.113.0/24
 *   - IPv4-mapped IPv6：::ffff:203.0.113.7（Node 常见形态）
 *   - 通配：* （显式放开，便于本地开发）
 */

export interface ParsedRule {
  /** 原始字符串，报错时回显 */
  raw: string;
  /** 通配规则 */
  any: boolean;
  /** IPv4 地址转成的 32 位整数 */
  base: number;
  /** 掩码位数（0–32） */
  bits: number;
}

/** 把 "a.b.c.d" 转成 32 位无符号整数；非法返回 null */
export function ipv4ToInt(ip: string): number | null {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v < 0 || v > 255) return null;
    n = (n * 256) + v;
  }
  // >>> 0 转成无符号，避免超过 2^31 时变负数
  return n >>> 0;
}

/**
 * 归一化客户端地址。
 * Node 在双栈监听下会把 IPv4 报成 ::ffff:1.2.3.4，这里剥掉前缀。
 */
export function normalizeIp(ip: string): string {
  const s = (ip ?? '').trim();
  if (!s) return '';
  const mapped = s.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (mapped) return mapped[1];
  return s;
}

/** 解析一条白名单规则 */
export function parseRule(raw: string): ParsedRule | null {
  const s = raw.trim();
  if (!s) return null;
  if (s === '*') return { raw: s, any: true, base: 0, bits: 0 };

  const slash = s.indexOf('/');
  const ipPart = slash >= 0 ? s.slice(0, slash) : s;
  const bitsPart = slash >= 0 ? s.slice(slash + 1) : '32';

  const base = ipv4ToInt(normalizeIp(ipPart));
  if (base === null) return null;

  if (!/^\d{1,2}$/.test(bitsPart)) return null;
  const bits = Number(bitsPart);
  if (bits < 0 || bits > 32) return null;

  return { raw: s, any: false, base, bits };
}

/** 解析逗号分隔的规则串 */
export function parseAllowlist(raw: string | undefined | null): ParsedRule[] {
  if (!raw) return [];
  const out: ParsedRule[] = [];
  for (const item of raw.split(',')) {
    const rule = parseRule(item);
    if (rule) out.push(rule);
  }
  return out;
}

/** 掩码：bits 位高位保留，其余清零 */
function maskOf(bits: number): number {
  if (bits <= 0) return 0;
  if (bits >= 32) return 0xffffffff;
  return ((0xffffffff << (32 - bits)) >>> 0);
}

/** 判断 ip 是否落在规则内 */
export function matchRule(ip: string, rule: ParsedRule): boolean {
  if (rule.any) return true;
  const n = ipv4ToInt(normalizeIp(ip));
  if (n === null) return false;
  const mask = maskOf(rule.bits);
  return ((n & mask) >>> 0) === ((rule.base & mask) >>> 0);
}

export interface AllowlistResult {
  allowed: boolean;
  reason: string;
  /** 命中的规则（便于日志定位） */
  matched?: string;
}

/**
 * 校验一个请求来源。
 *
 * 空列表 = 不启用白名单（放行）。这是刻意的：没配就不拦，
 * 否则本地开发和单机部署会被直接锁死。
 * 但生产环境应该显式配置，并在启动时告警。
 */
export function checkAllowlist(ip: string, rules: ParsedRule[]): AllowlistResult {
  if (!rules.length) return { allowed: true, reason: '未配置白名单（放行）' };
  const clientIp = normalizeIp(ip);
  if (!clientIp) return { allowed: false, reason: '无法识别请求来源 IP' };
  for (const rule of rules) {
    if (matchRule(clientIp, rule)) {
      return { allowed: true, reason: '', matched: rule.raw };
    }
  }
  return { allowed: false, reason: `来源 IP ${clientIp} 不在白名单内` };
}

/**
 * 从 Express 请求里取真实客户端 IP。
 *
 * 注意：X-Forwarded-For 可以伪造。只有在你**确认**自己部署在
 * 可信的反向代理后面时才能信它。这里默认信，是因为本项目
 * 通过 nginx 转发；直连场景应改用 socket 地址。
 */
export function clientIpOf(req: {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
  socket?: { remoteAddress?: string };
}): string {
  const xff = req.headers?.['x-forwarded-for'];
  const first = Array.isArray(xff) ? xff[0] : xff;
  if (typeof first === 'string' && first.trim()) {
    // XFF 可能是 "client, proxy1, proxy2"，取最左（最原始客户端）
    return normalizeIp(first.split(',')[0]);
  }
  return normalizeIp(req.ip || req.socket?.remoteAddress || '');
}
