/** 用户票据：v1.<userUuid>.<expUnixSec>.<sig>，与 Python signer.py 逐字节一致。 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const TICKET_VERSION = 'v1';
const SIGNATURE_LENGTH = 32;
export const DEFAULT_TICKET_TTL_SECONDS = 120;

export interface VerifyUserTicketOptions {
  /** 票据有效期上限（秒），默认 120。 */
  maxTtlSeconds?: number;
  /** 时钟偏移容差（秒），默认 60。 */
  clockSkewSeconds?: number;
}

export interface VerifyUserTicketResult {
  ok: boolean;
  userUuid: string;
  reason: string;
  /** 401=票据非法；503=密钥未配置。 */
  statusCode: number;
}

/** sig = base64url(HMAC_SHA256(secret, "v1.<uuid>.<exp>"))，去 '='，取前 32 字符。 */
function computeTicketSignature(userUuid: string, exp: number, secret: string): string {
  const payload = `${TICKET_VERSION}.${userUuid}.${exp}`;
  return createHmac('sha256', Buffer.from(secret, 'utf8'))
    .update(payload, 'utf8')
    .digest('base64url')
    .slice(0, SIGNATURE_LENGTH);
}

/** 签发用户票据；userUuid 或 secret 为空时返回空串，与 Python 一致。 */
export function signUserTicket(
  userUuid: string,
  secret: string,
  ttlSeconds: number = DEFAULT_TICKET_TTL_SECONDS,
): string {
  if (!userUuid || !secret) return '';
  const exp = Math.floor(Date.now() / 1000) + Math.floor(ttlSeconds);
  const payload = `${TICKET_VERSION}.${userUuid}.${exp}`;
  return `${payload}.${computeTicketSignature(userUuid, exp, secret)}`;
}

/** 恒定时间比较票据签名（字符串字节）。 */
function safeStringEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** 验票：遍历 secrets，任一签名通过即继续校验有效期。 */
export function verifyUserTicket(
  ticket: string | null | undefined,
  secrets: string[],
  options: VerifyUserTicketOptions = {},
): VerifyUserTicketResult {
  const { maxTtlSeconds = DEFAULT_TICKET_TTL_SECONDS, clockSkewSeconds = 60 } = options;
  const usable = (secrets ?? []).filter((s): s is string => typeof s === 'string' && s.length > 0);
  if (!usable.length) {
    return { ok: false, userUuid: '', reason: '未配置用户票据密钥，已拒绝处理', statusCode: 503 };
  }

  const parts = (ticket ?? '').trim().split('.');
  if (parts.length !== 4 || parts[0] !== TICKET_VERSION) {
    return { ok: false, userUuid: '', reason: '票据格式非法', statusCode: 401 };
  }
  const [, userUuid, expRaw, signature] = parts;
  if (!/^-?\d+$/.test(expRaw.trim())) {
    return { ok: false, userUuid: '', reason: '票据格式非法', statusCode: 401 };
  }
  if (!userUuid || !signature) {
    return { ok: false, userUuid: '', reason: '票据格式非法', statusCode: 401 };
  }
  const exp = Number(expRaw);
  if (!Number.isSafeInteger(exp)) {
    return { ok: false, userUuid: '', reason: '票据格式非法', statusCode: 401 };
  }

  let matched = false;
  for (const secret of usable) {
    if (safeStringEqual(computeTicketSignature(userUuid, exp, secret), signature)) {
      matched = true;
      break;
    }
  }
  if (!matched) {
    return { ok: false, userUuid: '', reason: '票据签名无效', statusCode: 401 };
  }

  const now = Math.floor(Date.now() / 1000);
  if (exp <= now - clockSkewSeconds) {
    return { ok: false, userUuid: '', reason: '票据已过期', statusCode: 401 };
  }
  if (exp > now + maxTtlSeconds + clockSkewSeconds) {
    return { ok: false, userUuid: '', reason: '票据有效期过长', statusCode: 401 };
  }
  return { ok: true, userUuid, reason: '', statusCode: 200 };
}
