/**
 * 专用通道四层防护的自测。
 *
 * 跑法：node dist/security/internal-guard.selftest.js
 * 不依赖 Nest、不依赖网络、不依赖数据库。
 */
import { NonceStore, nonceKey } from './nonce-store';
import { parseAllowlist, checkAllowlist, normalizeIp, ipv4ToInt } from './ip-allowlist';
import { parseScopeMap, checkScope } from './scope';
import { computeSignature } from './backend-signer';

let pass = 0;
let fail = 0;
const ok = (name: string, cond: boolean, detail = '') => {
  if (cond) { pass++; console.log(`  PASS  ${name}${detail ? `  — ${detail}` : ''}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail ? `  — ${detail}` : ''}`); }
};

console.log('\n===== ① nonce 防重放 =====');
{
  const store = new NonceStore({ ttlSeconds: 60 });
  const k = nonceKey('kid1', 'abc123');
  ok('首次 nonce 放行', store.claim(k) === true);
  ok('重复 nonce 拒绝', store.claim(k) === false);
  ok('不同 kid 同一 nonce 互不影响', store.claim(nonceKey('kid2', 'abc123')) === true);
  ok('不同 nonce 互不影响', store.claim(nonceKey('kid1', 'xyz789')) === true);
  ok('记录数正确', store.size() === 3, `size=${store.size()}`);

  // 过期后应可复用
  const shortStore = new NonceStore({ ttlSeconds: 1 });
  const sk = nonceKey('k', 'n');
  ok('短 TTL 首次放行', shortStore.claim(sk) === true);
  ok('短 TTL 立即重复拒绝', shortStore.claim(sk) === false);
}

console.log('\n===== ② IP 白名单 =====');
{
  ok('ipv4ToInt 正确', ipv4ToInt('192.168.1.1') === 0xc0a80101);
  ok('ipv4ToInt 高位不变负', ipv4ToInt('255.255.255.255') === 0xffffffff);
  ok('非法 IP 返回 null', ipv4ToInt('999.1.1.1') === null);
  ok('归一化 ::ffff: 前缀', normalizeIp('::ffff:203.0.113.7') === '203.0.113.7');

  const rules = parseAllowlist('203.0.113.0/24, 10.0.0.5, *');
  ok('解析出 3 条规则', rules.length === 3, `got ${rules.length}`);

  const cidrOnly = parseAllowlist('203.0.113.0/24');
  ok('CIDR 内放行', checkAllowlist('203.0.113.99', cidrOnly).allowed === true);
  ok('CIDR 外拒绝', checkAllowlist('203.0.114.1', cidrOnly).allowed === false);
  ok('IPv4-mapped 也能匹配', checkAllowlist('::ffff:203.0.113.5', cidrOnly).allowed === true);

  const single = parseAllowlist('10.0.0.5');
  ok('单 IP 精确匹配', checkAllowlist('10.0.0.5', single).allowed === true);
  ok('单 IP 邻位拒绝', checkAllowlist('10.0.0.6', single).allowed === false);

  const wide = parseAllowlist('0.0.0.0/0');
  ok('/0 放行所有', checkAllowlist('8.8.8.8', wide).allowed === true);

  const empty = parseAllowlist('');
  ok('空配置放行（兼容）', checkAllowlist('1.2.3.4', empty).allowed === true);

  const any = parseAllowlist('*');
  ok('通配放行', checkAllowlist('1.2.3.4', any).allowed === true);
  ok('空 IP 拒绝', checkAllowlist('', cidrOnly).allowed === false);
}

console.log('\n===== ③ scope 权限 =====');
{
  const map = parseScopeMap('metadream-web=douyin:hot;data-pipeline=douyin:*,xiaohongshu:search');
  ok('解析出 2 个 kid', map.size === 2, `size=${map.size}`);

  ok('web 能调 douyin:hot', checkScope('metadream-web', 'douyin', 'hot', map).allowed === true);
  ok('web 不能调 douyin:search', checkScope('metadream-web', 'douyin', 'search', map).allowed === false);
  ok('web 不能调 xhs:hot', checkScope('metadream-web', 'xiaohongshu', 'hot', map).allowed === false);

  ok('pipeline 能调 douyin:search', checkScope('data-pipeline', 'douyin', 'search', map).allowed === true);
  ok('pipeline 通配 douyin:*', checkScope('data-pipeline', 'douyin', 'comments', map).allowed === true);
  ok('pipeline 能调 xhs:search', checkScope('data-pipeline', 'xiaohongshu', 'search', map).allowed === true);
  ok('pipeline 不能调 xhs:hot', checkScope('data-pipeline', 'xiaohongshu', 'hot', map).allowed === false);
  ok('pipeline 不能调 bili:hot', checkScope('data-pipeline', 'bilibili', 'hot', map).allowed === false);

  ok('未知 kid 拒绝', checkScope('stranger', 'douyin', 'hot', map).allowed === false);
  ok('无 kid 拒绝', checkScope('', 'douyin', 'hot', map).allowed === false);

  const emptyMap = parseScopeMap('');
  ok('空 scope 配置放行（兼容）', checkScope('anyone', 'douyin', 'hot', emptyMap).allowed === true);

  const starMap = parseScopeMap('admin=*');
  ok('裸 * 全放行', checkScope('admin', 'xiaohongshu', 'comments', starMap).allowed === true);
}

console.log('\n===== ④ 重放攻击端到端 =====');
{
  // 模拟：攻击者抓到一次完整请求，原样重放
  const secret = 'test-secret';
  const method = 'POST';
  const path = '/internal/collect/hot';
  const body = Buffer.from(JSON.stringify({ platform: 'douyin' }));
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = 'deadbeefdeadbeef';
  const sig = computeSignature(secret, method, path, ts, nonce, body);

  const store = new NonceStore({ ttlSeconds: 600 });
  const key = nonceKey('kid-a', nonce);

  ok('原始请求验签成功', computeSignature(secret, method, path, ts, nonce, body) === sig);
  ok('首次登记放行', store.claim(key) === true);
  ok('重放被拒', store.claim(key) === false, '同一 nonce 第二次');

  // 篡改 body 后签名必然不同
  const tampered = Buffer.from(JSON.stringify({ platform: 'xiaohongshu' }));
  ok('篡改 body 后签名不符', computeSignature(secret, method, path, ts, nonce, tampered) !== sig);
  // 换密钥后签名也不同
  ok('换密钥后签名不符', computeSignature('other-secret', method, path, ts, nonce, body) !== sig);
}

console.log(`\n===== 结果：${pass} 通过 / ${fail} 失败 =====`);
process.exit(fail ? 1 : 0);
