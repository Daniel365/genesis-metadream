/**
 * 双鉴权安全模块统一出口。
 * 纯函数（可脱离 NestJS 单测） + 一层薄 NestJS 封装（供 controller 注入）。
 */
import { Injectable, Module } from '@nestjs/common';

import {
  computeSignature,
  signRequest,
  verifyRequest,
  type SignRequestOptions,
  type SignedHeaders,
  type VerifyRequestOptions,
  type VerifyRequestResult,
} from './backend-signer';
import {
  signUserTicket,
  verifyUserTicket,
  DEFAULT_TICKET_TTL_SECONDS,
  type VerifyUserTicketOptions,
  type VerifyUserTicketResult,
} from './user-ticket';
import {
  loadBackendKeys,
  loadTicketSecrets,
  getPrimaryBackendKey,
  getPrimaryTicketSecret,
  reloadKeys,
  PRIMARY_BACKEND_KID,
} from './keys';

export {
  computeSignature,
  signRequest,
  verifyRequest,
  signUserTicket,
  verifyUserTicket,
  loadBackendKeys,
  loadTicketSecrets,
  getPrimaryBackendKey,
  getPrimaryTicketSecret,
  reloadKeys,
  PRIMARY_BACKEND_KID,
  DEFAULT_TICKET_TTL_SECONDS,
};
export type {
  SignRequestOptions,
  SignedHeaders,
  VerifyRequestOptions,
  VerifyRequestResult,
  VerifyUserTicketOptions,
  VerifyUserTicketResult,
};

/** 兼容 Node req.headers（小写）与原始 X- 头名；数组取第一项。 */
function header(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const direct = headers[name] ?? headers[name.toLowerCase()] ?? headers[`x-${name.toLowerCase().replace(/^x-/, '')}`];
  const value = Array.isArray(direct) ? direct[0] : direct;
  return typeof value === 'string' ? value : undefined;
}

/** controller 可直接注入的服务：内部从 env 读取密钥，封装两个纯函数。 */
@Injectable()
export class SecurityService {
  verifyRequest(
    headers: Record<string, string | string[] | undefined>,
    method: string,
    path: string,
    body?: Buffer,
    windowSeconds?: number,
  ): VerifyRequestResult {
    return verifyRequest({
      keys: loadBackendKeys(),
      method,
      path,
      timestamp: header(headers, 'X-Timestamp'),
      nonce: header(headers, 'X-Nonce'),
      signature: header(headers, 'X-Signature'),
      kid: header(headers, 'X-Kid'),
      body,
      windowSeconds,
    });
  }

  verifyUserTicket(authHeaderOrTicket: string | null | undefined): VerifyUserTicketResult {
    const raw = (authHeaderOrTicket ?? '').trim().replace(/^Bearer\s+/i, '');
    return verifyUserTicket(raw, loadTicketSecrets());
  }

  signRequest(options: Omit<SignRequestOptions, 'secret'> & { secret?: string }): SignedHeaders {
    return signRequest({ ...options, secret: options.secret ?? getPrimaryBackendKey() });
  }

  signUserTicket(userUuid: string, ttlSeconds: number = DEFAULT_TICKET_TTL_SECONDS): string {
    return signUserTicket(userUuid, getPrimaryTicketSecret(), ttlSeconds);
  }
}

@Module({
  providers: [SecurityService],
  exports: [SecurityService],
})
export class SecurityModule {}
