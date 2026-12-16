/**
 * 调用方权限范围（scope）。
 *
 * 为什么需要：如果所有内部服务共用一个 secret，metadream-web 被攻破后，
 * 攻击者能用同一个 secret 调用**全部**采集能力。按 kid 分配 scope 后，
 * web 只能调热榜，拿不到小红书、拿不到评论。
 *
 * 配置格式（环境变量 SCOPE_MAP）：
 *   kid1=douyin:hot,douyin:url;kid2=douyin:*
 *
 * 通配规则：
 *   douyin:*        该平台全部场景
 *   *:hot           全部平台的 hot
 *   *               全部（谨慎使用）
 */

export interface ScopeGrant {
  /** 平台：douyin / xiaohongshu / * */
  platform: string;
  /** 场景：hot / search / ... / * */
  scene: string;
}

/** 解析 "kid1=douyin:hot,douyin:url;kid2=*" */
export function parseScopeMap(raw: string | undefined | null): Map<string, ScopeGrant[]> {
  const out = new Map<string, ScopeGrant[]>();
  if (!raw) return out;

  for (const block of raw.split(';')) {
    const s = block.trim();
    if (!s) continue;
    const eq = s.indexOf('=');
    if (eq <= 0) continue;
    const kid = s.slice(0, eq).trim();
    const list = s.slice(eq + 1);
    if (!kid) continue;

    const grants: ScopeGrant[] = [];
    for (const item of list.split(',')) {
      const g = item.trim();
      if (!g) continue;
      const colon = g.indexOf(':');
      if (colon < 0) {
        // 裸写 "*" 视为全平台全场景
        grants.push({ platform: g, scene: '*' });
      } else {
        const platform = g.slice(0, colon).trim() || '*';
        const scene = g.slice(colon + 1).trim() || '*';
        grants.push({ platform, scene });
      }
    }
    if (grants.length) out.set(kid, grants);
  }
  return out;
}

function grantCovers(grant: ScopeGrant, platform: string, scene: string): boolean {
  const p = grant.platform === '*' || grant.platform === platform;
  const s = grant.scene === '*' || grant.scene === scene;
  return p && s;
}

export interface ScopeResult {
  allowed: boolean;
  reason: string;
}

/**
 * 校验某 kid 能否执行某平台的某场景。
 *
 * 未配置 scope map 时放行——保持向后兼容，避免现有调用方被锁死。
 * 生产环境应显式配置。
 */
export function checkScope(
  kid: string | null | undefined,
  platform: string,
  scene: string,
  scopeMap: Map<string, ScopeGrant[]>,
): ScopeResult {
  if (!scopeMap.size) return { allowed: true, reason: '未配置 scope（放行）' };
  const key = kid || '';
  if (!key) return { allowed: false, reason: '缺少 X-Kid，无法确定调用方权限' };

  const grants = scopeMap.get(key);
  if (!grants || !grants.length) {
    return { allowed: false, reason: `kid=${key} 未分配任何权限` };
  }
  for (const g of grants) {
    if (grantCovers(g, platform, scene)) {
      return { allowed: true, reason: '' };
    }
  }
  return { allowed: false, reason: `kid=${key} 无权访问 ${platform}:${scene}` };
}

/** 列出某 kid 的全部授权（设置页展示用） */
export function describeGrants(kid: string, scopeMap: Map<string, ScopeGrant[]>): string[] {
  return (scopeMap.get(kid) ?? []).map((g) => `${g.platform}:${g.scene}`);
}
