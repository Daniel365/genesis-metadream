import { randomBytes } from 'node:crypto';

/** 解析结果：链路 ID、当前 span ID、采样标志、原始 header */
export interface Traceparent {
  traceId: string;
  spanId: string;
  flags: string;
  raw: string;
}

/** 严格匹配 version 00：00-<32位hex>-<16位hex>-<2位hex> */
const TRACEPARENT_RE = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const ZERO_16 = '0'.repeat(16);
const ZERO_32 = '0'.repeat(32);

/** 生成非全 0 的随机 hex，长度 = bytes * 2 */
function randomHex(bytes: number): string {
  for (;;) {
    const hex = randomBytes(bytes).toString('hex');
    if (hex !== ZERO_16 && hex !== ZERO_32) return hex;
  }
}

/** 严格校验并解析 traceparent；非法（格式错 / 全 0）返回 null */
export function parseTraceparent(header?: string): Traceparent | null {
  if (typeof header !== 'string') return null;
  const matched = TRACEPARENT_RE.exec(header);
  if (!matched) return null;
  const [, traceId, spanId, flags] = matched;
  // trace-id 与 span-id 均不能全 0
  if (traceId === ZERO_32 || spanId === ZERO_16) return null;
  return { traceId, spanId, flags, raw: header };
}

/** 生成全新的合法 traceparent（flags 固定 '01' 采样） */
export function generateTraceparent(): {
  header: string;
  traceId: string;
  spanId: string;
  flags: string;
} {
  const traceId = randomHex(16);
  const spanId = randomHex(8);
  const flags = '01';
  return { header: `00-${traceId}-${spanId}-${flags}`, traceId, spanId, flags };
}

/**
 * 出站透传：有合法 parent 则沿用其 traceId、生成新 spanId、保留 flags；
 * 无合法 parent 则新生成一条链路。
 */
export function childTraceparent(parent?: string): string {
  const parsed = parseTraceparent(parent);
  if (!parsed) return generateTraceparent().header;
  const childSpanId = randomHex(8);
  return `00-${parsed.traceId}-${childSpanId}-${parsed.flags}`;
}

/** 生成可直接 spread 到 fetch/httpx 的请求头 */
export function traceparentHeaders(incoming?: string): Record<string, string> {
  return { traceparent: childTraceparent(incoming) };
}
