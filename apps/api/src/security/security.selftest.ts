/**
 * 双鉴权自测：node:test + node:assert，无 jest/vitest。
 * 运行：cd apps/api && ./node_modules/.bin/tsx src/security/security.selftest.ts
 *   或：pnpm --filter @metadream/api exec tsx src/security/security.selftest.ts
 */
import { createHmac } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';

import { computeSignature, signRequest, verifyRequest } from './backend-signer';
import { signUserTicket, verifyUserTicket, DEFAULT_TICKET_TTL_SECONDS } from './user-ticket';
import {
  loadBackendKeys,
  loadTicketSecrets,
  getPrimaryBackendKey,
  getPrimaryTicketSecret,
  PRIMARY_BACKEND_KID,
} from './keys';

// ---------- 服务级签名 ----------

const METHOD = 'POST';
const PATH = '/api/agentic/run';
const BODY = Buffer.from('{"a":1}', 'utf8');

test('computeSignature 与 Python signer.py 固定向量一致', () => {
  // 由 Python 侧 hmac.new(...).hexdigest() 生成：
  const expected = '8138aaab736fa233012dac3e03d4652e6a88ca3cf340e25b5bd2ca0728a1f756';
  assert.equal(
    computeSignature('test-secret', 'post', PATH, '1700000000', '0123456789abcdef', BODY),
    expected,
  );
});

test('signRequest → verifyRequest 成功', () => {
  const secret = 'svc-secret';
  const headers = signRequest({ secret, method: METHOD, path: PATH, body: BODY, kid: PRIMARY_BACKEND_KID });
  assert.equal(headers['X-Kid'], PRIMARY_BACKEND_KID);
  assert.match(headers['X-Timestamp'], /^\d+$/);
  assert.match(headers['X-Nonce'], /^[0-9a-f]{16}$/);

  const result = verifyRequest({
    keys: new Map([[PRIMARY_BACKEND_KID, secret]]),
    method: METHOD,
    path: PATH,
    timestamp: headers['X-Timestamp'],
    nonce: headers['X-Nonce'],
    signature: headers['X-Signature'],
    kid: headers['X-Kid'],
    body: BODY,
  });
  assert.equal(result.ok, true);
  assert.equal(result.statusCode, 200);
});

test('篡改 body / 签名 / nonce 均验签失败', () => {
  const secret = 'svc-secret';
  const keys = new Map([[PRIMARY_BACKEND_KID, secret]]);
  const headers = signRequest({ secret, method: METHOD, path: PATH, body: BODY });
  const base = {
    keys,
    method: METHOD,
    path: PATH,
    timestamp: headers['X-Timestamp'],
    nonce: headers['X-Nonce'],
    signature: headers['X-Signature'],
    body: BODY,
  };

  const badBody = verifyRequest({ ...base, body: Buffer.from('{"a":2}', 'utf8') });
  assert.equal(badBody.ok, false);
  assert.equal(badBody.statusCode, 401);

  const sig = headers['X-Signature'];
  const badSig = verifyRequest({ ...base, signature: sig.slice(0, -1) + (sig.endsWith('a') ? 'b' : 'a') });
  assert.equal(badSig.ok, false);
  assert.equal(badSig.reason, '签名校验失败');

  const badNonce = verifyRequest({ ...base, nonce: headers['X-Nonce'].slice(0, -1) + '0' });
  assert.equal(badNonce.ok, false);
  assert.equal(badNonce.statusCode, 401);
});

test('时间戳超窗、非数字、缺头、无密钥均失败', () => {
  const secret = 'svc-secret';
  const keys = new Map([[PRIMARY_BACKEND_KID, secret]]);
  const now = Math.floor(Date.now() / 1000);
  const oldTs = String(now - 1000);
  const oldSig = computeSignature(secret, METHOD, PATH, oldTs, '0123456789abcdef', BODY);

  const expired = verifyRequest({
    keys, method: METHOD, path: PATH,
    timestamp: oldTs, nonce: '0123456789abcdef', signature: oldSig, body: BODY,
  });
  assert.equal(expired.ok, false);
  assert.match(expired.reason, /超出窗口/);

  const nonNumeric = verifyRequest({
    keys, method: METHOD, path: PATH,
    timestamp: 'not-a-number', nonce: '0123456789abcdef', signature: oldSig, body: BODY,
  });
  assert.equal(nonNumeric.ok, false);
  assert.equal(nonNumeric.reason, 'X-Timestamp 格式非法');

  const missing = verifyRequest({
    keys, method: METHOD, path: PATH,
    timestamp: String(now), nonce: undefined, signature: oldSig, body: BODY,
  });
  assert.equal(missing.ok, false);
  assert.match(missing.reason, /缺少签名头/);

  const noKeys = verifyRequest({
    keys: new Map(), method: METHOD, path: PATH,
    timestamp: String(now), nonce: '0123456789abcdef', signature: oldSig, body: BODY,
  });
  assert.equal(noKeys.ok, false);
  assert.equal(noKeys.statusCode, 503);
});

// ---------- 用户票据 ----------

test('票据 sig 计算与 Python 固定向量一致（base64url 去 padding 取前 32）', () => {
  const sig = createHmac('sha256', Buffer.from('ticket-secret', 'utf8'))
    .update('v1.user-uuid-1.1700000120', 'utf8')
    .digest('base64url')
    .replace(/=+$/, '')
    .slice(0, 32);
  assert.equal(sig, 'dphteGpMR43BhcdRJ_zQYF4x3ZdWSXMl');
  assert.equal(sig.length, 32);
});

test('signUserTicket → verifyUserTicket 成功（默认 TTL 120）', () => {
  const ticket = signUserTicket('user-uuid-1', 'ticket-secret');
  assert.equal(DEFAULT_TICKET_TTL_SECONDS, 120);
  assert.equal(ticket.split('.').length, 4);
  assert.equal(ticket.split('.')[0], 'v1');

  const result = verifyUserTicket(ticket, ['ticket-secret']);
  assert.equal(result.ok, true);
  assert.equal(result.userUuid, 'user-uuid-1');
  assert.equal(result.statusCode, 200);
});

test('票据篡改签名、过期、TTL 过长、无密钥均失败', () => {
  const ticket = signUserTicket('user-uuid-1', 'ticket-secret', 120);
  const parts = ticket.split('.');
  const badSig = parts[3].slice(0, -1) + (parts[3].endsWith('A') ? 'B' : 'A');
  const tampered = verifyUserTicket(`${parts[0]}.${parts[1]}.${parts[2]}.${badSig}`, ['ticket-secret']);
  assert.equal(tampered.ok, false);
  assert.equal(tampered.reason, '票据签名无效');

  const expiredTicket = signUserTicket('user-uuid-1', 'ticket-secret', -120);
  const expired = verifyUserTicket(expiredTicket, ['ticket-secret']);
  assert.equal(expired.ok, false);
  assert.equal(expired.reason, '票据已过期');

  const longTicket = signUserTicket('user-uuid-1', 'ticket-secret', 1000);
  const tooLong = verifyUserTicket(longTicket, ['ticket-secret']);
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.reason, '票据有效期过长');

  const noSecrets = verifyUserTicket(ticket, []);
  assert.equal(noSecrets.ok, false);
  assert.equal(noSecrets.statusCode, 503);
});

test('票据多 secret 轮换：第二个 secret 签的票能被数组验过', () => {
  const ticket = signUserTicket('user-uuid-2', 'ticket-secret-2', 120);
  const result = verifyUserTicket(ticket, ['ticket-secret-1', 'ticket-secret-2']);
  assert.equal(result.ok, true);
  assert.equal(result.userUuid, 'user-uuid-2');

  const wrongOnly = verifyUserTicket(ticket, ['ticket-secret-1']);
  assert.equal(wrongOnly.ok, false);
});

// ---------- kid 轮换 ----------

test('kid2 签名带 X-Kid=kid2 验过；不带 X-Kid 遍历也验过', () => {
  const keys = new Map([['kid1', 'secret-1'], ['kid2', 'secret-2']]);
  const headers = signRequest({ secret: 'secret-2', method: METHOD, path: PATH, body: BODY, kid: 'kid2' });
  const base = {
    method: METHOD,
    path: PATH,
    timestamp: headers['X-Timestamp'],
    nonce: headers['X-Nonce'],
    signature: headers['X-Signature'],
    body: BODY,
  };

  const byKid = verifyRequest({ ...base, keys, kid: 'kid2' });
  assert.equal(byKid.ok, true);

  const byTraversal = verifyRequest({ ...base, keys });
  assert.equal(byTraversal.ok, true);

  const wrongKid = verifyRequest({ ...base, keys, kid: 'unknown-kid' });
  assert.equal(wrongKid.ok, false);
  assert.equal(wrongKid.statusCode, 503);
});

test('环境变量解析：跳过空项/无冒号项，trim 空白，保留 secret 中的冒号', () => {
  const saved = {
    backendKeys: process.env.BACKEND_API_KEYS,
    backendKey: process.env.BACKEND_API_KEY,
    ticketSecrets: process.env.SERVICE_USER_TICKET_SECRETS,
    ticketSecret: process.env.SERVICE_USER_TICKET_SECRET,
  };
  try {
    process.env.BACKEND_API_KEYS = ' kid1:  s1  , , baditem, :empty, kid2:s2:withcolon ';
    process.env.BACKEND_API_KEY = '  primary-secret  ';
    process.env.SERVICE_USER_TICKET_SECRETS = ' k1: t1 , , broken, k2:t2, k3:t1 ';
    process.env.SERVICE_USER_TICKET_SECRET = '  primary-ticket  ';

    const backend = loadBackendKeys();
    assert.equal(backend.size, 3);
    assert.equal(backend.get(PRIMARY_BACKEND_KID), 'primary-secret');
    assert.equal(backend.get('kid1'), 's1');
    assert.equal(backend.get('kid2'), 's2:withcolon');
    assert.equal(getPrimaryBackendKey(), 'primary-secret');

    const tickets = loadTicketSecrets();
    assert.deepEqual(tickets, ['primary-ticket', 't1', 't2']);
    assert.equal(getPrimaryTicketSecret(), 'primary-ticket');
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
