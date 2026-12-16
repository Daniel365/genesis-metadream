import {
  Body, Controller, HttpCode, HttpException, HttpStatus, Inject, Logger, Post, Req,
} from '@nestjs/common';
import { Request } from 'express';
import { SecurityService } from '../security';
import { McpService } from './mcp.service';

/**
 * MCP JSON-RPC 2.0 门面：Python ai-agent 的全部业务写操作入口。
 * 双鉴权：HMAC 服务签名（覆盖原始 body 字节）+ 用户票据（Bearer）。
 * 与 Python mcp/client.py _headers / _rpc 逐字节对齐。
 */
@Controller('v1/mcp')
export class McpController {
  private readonly logger = new Logger(McpController.name);

  constructor(
    private readonly mcp: McpService,
    private readonly security: SecurityService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  async handle(@Req() req: Request, @Body() body: any): Promise<any> {
    // 1) 服务签名 + nonce 防重放：必须用 rawBody 字节，签名 payload=METHOD\nPATH\nTS\nNONCE\nsha256(body)
    //    原来只验签不防重放：抓到一次请求就能在时间窗口内无限重放。
    //    verifyInternalRequest 在验签之后登记 nonce，重复即拒。
    const raw = (req as any).rawBody as Buffer | undefined;
    const bodyBuf = raw ?? Buffer.from(JSON.stringify(body ?? {}), 'utf8');
    const path = '/api/v1/mcp';
    const sig = this.security.verifyInternalRequest({
      headers: req.headers as Record<string, string | string[] | undefined>,
      method: 'POST',
      path,
      body: bodyBuf,
      req: req as any,
    });
    if (!sig.ok) throw new HttpException(sig.reason, sig.statusCode || HttpStatus.UNAUTHORIZED);

    // 2) 用户票据：Authorization: Bearer v1.<uuid>.<exp>.<sig>
    const auth = req.headers.authorization ?? '';
    const ticket = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const user = this.security.verifyUserTicket(ticket);
    if (!user.ok) throw new HttpException(user.reason, user.statusCode || HttpStatus.UNAUTHORIZED);
    const userId = user.userUuid;

    // 3) JSON-RPC 2.0 分发
    const id = body?.id ?? null;
    const method = String(body?.method ?? '');
    const params = (body?.params && typeof body.params === 'object') ? body.params : {};
    try {
      const result = await this.dispatch(userId, method, params);
      return { jsonrpc: '2.0', id, result };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`MCP ${method} 失败：${message}`);
      return { jsonrpc: '2.0', id, error: { code: -32000, message } };
    }
  }

  private async dispatch(userId: string, method: string, params: Record<string, any>): Promise<any> {
    switch (method) {
      case 'approval.create': {
        const tool = String(params.tool ?? '');
        if (!this.mcp.hasTool(tool)) throw new Error(`未注册的工具：${tool}`);
        return this.mcp.createApproval(userId, tool, params.params ?? {}, String(params.reason ?? ''));
      }
      case 'approval.consume': {
        const approvalId = String(params.approvalId ?? '');
        const key = String(params.idempotencyKey ?? '');
        if (!approvalId) throw new Error('approvalId 不能为空');
        return this.mcp.consumeApproval(userId, approvalId, key);
      }
      case 'tools/call': {
        const tool = String(params.name ?? '');
        if (!this.mcp.hasTool(tool)) throw new Error(`未注册的工具：${tool}`);
        const args = (params.arguments && typeof params.arguments === 'object') ? params.arguments : {};
        const key = String(params.idempotencyKey ?? '');
        if (!key) throw new Error('idempotencyKey 不能为空');
        return this.mcp.callTool(userId, tool, args, key);
      }
      default:
        throw new Error(`未知 method：${method}`);
    }
  }
}
