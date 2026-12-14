import 'reflect-metadata';
import { Injectable } from '@nestjs/common';
import { parseTraceparent, traceparentHeaders } from './trace-context';

/**
 * 轻量 Trace 服务：无状态，入站 header 由调用方从 request 传入。
 * 提供 childHeaders 供出站请求透传，currentTraceId 便于日志关联。
 */
@Injectable()
export class TraceService {
  /** 出站请求头：延续入站链路并生成新的子 span */
  childHeaders(incomingTraceparent?: string): Record<string, string> {
    return traceparentHeaders(incomingTraceparent);
  }

  /** 便捷方法：取当前链路的 traceId（非法入站则视为新链路，生成并返回新的 traceId） */
  currentTraceId(incomingTraceparent?: string): string {
    const parsed = parseTraceparent(incomingTraceparent);
    if (parsed) return parsed.traceId;
    // 无合法入站链路：生成一个新链路并返回其 traceId
    const fresh = parseTraceparent(this.childHeaders(incomingTraceparent).traceparent);
    return fresh ? fresh.traceId : '';
  }
}
