/** 服务级 HMAC-SHA256 签名：与 Python signer.py 逐字节一致。 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export interface SignedHeaders {
  'X-Timestamp': string;
  'X-Nonce': string;
  'X-Signature': string;
  'X-Kid'?: string;
}

export interface SignRequestOptions {
  secret: string;
  method: string;
  path: string;
  body?: Buffer;
  kid?: string;
}

export interface VerifyRequestOptions {
  /** 密钥列表：kid -> secret。非空时按 kid 精确匹配；未指定 kid 时逐个尝试。 */
  keys: Map<string, string>;
  method: string;
  path: string;
  timestamp?: string | null;
  nonce?: string | null;
  signature?: string | null;
  /** 请求携带的 kid；存在时只用对应密钥验签。 */
  kid?: string | null;
  body?: Buffer;
  /** 时间窗口（秒），默认 300，与 Python 一致。 */
  windowSeconds?: number;
}

export interface VerifyRequestResult {
  ok: boolean;
  reason: string;
  /** 401=鉴权失败；503=密钥未配置。 */
  statusCode: number;
}

/** payload = METHOD\nPATH\nTIMESTAMP\nNONCE\nsha256(body).hexdigest()，全 UTF-8。 */
export function computeSignature(
  secret: string,
  method: string,
  path: string,
  timestamp: string,
  nonce: string,
  body: Buffer,
): string {
  const bodyHash = createHash('sha256').update(body).digest('hex');
  const payload = [method.toUpperCase(), path, timestamp, nonce, bodyHash].join('\n');
  return createHmac('sha256', Buffer.from(secret, 'utf8')).update(payload, 'utf8').digest('hex');
}

/** 签发请求头；nonce 为 8 字节随机 hex（16 位），与 Python secrets.token_hex(8) 等价。 */
export function signRequest(options: SignRequestOptions): SignedHeaders {
  const { secret, method, path, body = Buffer.alloc(0), kid } = options;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = randomBytes(8).toString('hex');
  const signature = computeSignature(secret, method, path, timestamp, nonce, body);
  const headers: SignedHeaders = {
    'X-Timestamp': timestamp,
    'X-Nonce': nonce,
    'X-Signature': signature,
  };
  if (kid) headers['X-Kid'] = kid;
  return headers;
}

/** 对两个 hex 字符串做恒定时间比较；长度不等直接判不等。 */
function safeHexEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** 验签：缺头/时间戳非法/超窗/签名不符 => 401；无任何密钥 => 503。 */
export function verifyRequest(options: VerifyRequestOptions): VerifyRequestResult {
  const {
    keys, method, path, timestamp, nonce, signature, kid,
    body = Buffer.alloc(0), windowSeconds = 300,
  } = options;

  const candidates: string[] = [];
  if (kid) {
    const secret = keys.get(kid);
    if (secret) candidates.push(secret);
  } else {
    candidates.push(...new Set(keys.values()));
  }
  if (!candidates.length) return { ok: false, reason: '签名密钥未配置', statusCode: 503 };

  if (!timestamp || !nonce || !signature) {
    return {
      ok: false,
      reason: '缺少签名头（X-Timestamp / X-Nonce / X-Signature）',
      statusCode: 401,
    };
  }
  if (!/^-?\d+$/.test(timestamp.trim())) {
    return { ok: false, reason: 'X-Timestamp 格式非法', statusCode: 401 };
  }
  const ts = Number(timestamp);
  if (!Number.isSafeInteger(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > windowSeconds) {
    return { ok: false, reason: `请求时间戳超出窗口（±${windowSeconds}s）`, statusCode: 401 };
  }

  for (const secret of candidates) {
    const expected = computeSignature(secret, method, path, timestamp, nonce, body);
    if (safeHexEqual(expected, signature)) return { ok: true, reason: '', statusCode: 200 };
  }
  return { ok: false, reason: '签名校验失败', statusCode: 401 };
}
